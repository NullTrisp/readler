import type { LibraryItem } from '@/domain/models';
import { extractBookMetadata } from '../book-metadata.web';

const item = { format: 'cbz', localUri: 'blob:book', size: 100 } as LibraryItem;
const originalFetch = global.fetch;

afterEach(() => { global.fetch = originalFetch; });

it('skips missing files and rejects oversized books before fetching', async () => {
  global.fetch = jest.fn();
  await expect(extractBookMetadata(item, null)).resolves.toEqual({});
  await expect(extractBookMetadata({ ...item, size: 513 * 1024 * 1024 })).rejects.toThrow('too large');
  expect(global.fetch).not.toHaveBeenCalled();
});

it('reports failed reads without attempting to parse the file', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 404 });
  await expect(extractBookMetadata(item)).rejects.toThrow('could not be read (404)');
});

it('rejects files whose reported content length exceeds the indexing limit', async () => {
  const arrayBuffer = jest.fn();
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, headers: { get: () => String(513 * 1024 * 1024) }, arrayBuffer,
  });
  await expect(extractBookMetadata(item)).rejects.toThrow('too large');
  expect(arrayBuffer).not.toHaveBeenCalled();
});

it('extracts metadata from a CBZ archive without a cover', async () => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  archive.file('ComicInfo.xml', '<ComicInfo><Title>Example</Title><PageCount>12</PageCount></ComicInfo>');
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  await expect(extractBookMetadata(item)).resolves.toMatchObject({ title: 'Example', pageCount: 12, coverUri: null });
});

it('extracts EPUB metadata from a package in a nested directory', async () => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  archive.file('META-INF/container.xml', '<container><rootfile full-path="OPS/book.opf" /></container>');
  archive.file('OPS/book.opf', '<package><metadata><dc:title>Browser book</dc:title><dc:creator>Ada</dc:creator></metadata></package>');
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  await expect(extractBookMetadata({ ...item, format: 'epub' })).resolves.toMatchObject({ title: 'Browser book', author: 'Ada', coverUri: null });
});

it('rejects an archive with a parent traversal entry', async () => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  archive.file('../outside.txt', 'data');
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  await expect(extractBookMetadata(item)).rejects.toThrow('unsafe archive path');
});

it('reports a missing EPUB container', async () => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  await expect(extractBookMetadata({ ...item, format: 'epub' })).rejects.toThrow('no META-INF/container.xml');
});

it('extracts PDF metadata and releases the loading task', async () => {
  const cleanup = jest.fn();
  const destroy = jest.fn().mockResolvedValue(undefined);
  const page = { getViewport: () => ({ width: 100, height: 200 }), cleanup };
  const getDocument = jest.fn(() => ({
    promise: Promise.resolve({
      numPages: 42,
      getMetadata: async () => ({ info: { Title: 'PDF title', Author: 'Writer', CreationDate: 'D:20250102', Keywords: 'Art; History' }, metadata: null }),
      getPage: async () => page,
    }),
    destroy,
  }));
  (jest as typeof jest & { unstable_mockModule: (name: string, factory: () => unknown) => void })
    .unstable_mockModule('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument }));
  const oldDocument = globalThis.document;
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ getContext: () => null }) } });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(8) });
  try {
    await expect(extractBookMetadata({ ...item, format: 'pdf' })).resolves.toMatchObject({
      title: 'PDF title', author: 'Writer', publishedAt: '2025-01-02', subjects: ['Art', 'History'], pageCount: 42, coverUri: null,
    });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: oldDocument });
  }
});

it('scales a CBZ cover and counts image pages', async () => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  archive.file('10.png', 'page ten');
  archive.file('2.png', 'page two');
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  const oldDocument = globalThis.document;
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  const drawImage = jest.fn();
  const fillRect = jest.fn();
  const context = { fillStyle: '', fillRect, drawImage };
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: jest.fn(() => 'data:image/jpeg;base64,cover') };
  const image = { naturalWidth: 640, naturalHeight: 960, onload: () => {}, onerror: () => {}, set src(_value: string) { this.onload(); } };
  URL.createObjectURL = jest.fn(() => 'blob:cover');
  URL.revokeObjectURL = jest.fn();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: (type: string) => type === 'img' ? image : canvas } });
  try {
    await expect(extractBookMetadata(item)).resolves.toMatchObject({ pageCount: 2, coverUri: 'data:image/jpeg;base64,cover' });
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(480);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 320, 480);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover');
  } finally {
    URL.createObjectURL = oldCreate;
    URL.revokeObjectURL = oldRevoke;
    Object.defineProperty(globalThis, 'document', { configurable: true, value: oldDocument });
  }
});

it.each([
  ['<container><rootfile full-path="../outside.opf" /></container>', 'package path is invalid'],
  ['<container><rootfile full-path="OPS/missing.opf" /></container>', 'package document is missing'],
])('reports invalid EPUB package references', async (container, error) => {
  const JSZip = (await import('jszip')).default;
  const archive = new JSZip();
  archive.file('META-INF/container.xml', container);
  const bytes = await archive.generateAsync({ type: 'arraybuffer' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes });
  await expect(extractBookMetadata({ ...item, format: 'epub' })).rejects.toThrow(error);
});
