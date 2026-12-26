import type { LibraryItem } from '@/domain/models';

const item = (overrides: Partial<LibraryItem> = {}) => ({
  id: 'item-1', sourceId: 'source-1', sourceKind: 'drive', providerKey: 'file-1', format: 'cbz',
  name: 'Book.cbz', title: 'Book', author: null, series: null, seriesNumber: null, publisher: null,
  publishedAt: null, language: null, subjects: [], pageCount: null, metadataExtracted: false,
  coverExtractionVersion: 0, relativePath: 'Book.cbz', mimeType: 'application/zip', size: 100,
  modifiedAt: '2026-01-01T00:00:00.000Z', coverUri: null, localUri: null,
  available: true, downloadStatus: 'none', downloadProgress: 0, ...overrides,
}) as LibraryItem;

function setup(zipEntries: { name: string; uncompressedSize: number }[] = []) {
  const copied: string[] = [];
  class MockDirectory {
    exists = false;
    uri: string;
    constructor(...parts: (string | MockDirectory)[]) {
      this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/');
    }
    create() { this.exists = true; }
    list() { return []; }
  }
  class MockFile {
    exists = false;
    uri: string;
    constructor(...parts: (string | MockDirectory | MockFile)[]) {
      this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/');
    }
    async copy(destination: MockFile) { copied.push(this.uri); destination.exists = true; }
    delete() { this.exists = false; }
  }
  const readZipEntry = jest.fn(async (entry: { name: string }) => {
    if (entry.name === 'META-INF/container.xml') return new TextEncoder().encode('container');
    if (entry.name === 'OPS/package.opf') return new TextEncoder().encode('package');
    return Uint8Array.from([1, 2, 3]);
  });
  jest.doMock('expo-file-system', () => ({
    Directory: MockDirectory, File: MockFile, Paths: { document: new MockDirectory('file:///documents') },
  }));
  jest.doMock('expo-image-manipulator', () => ({
    ImageManipulator: { manipulate: jest.fn(() => ({
      resize: jest.fn(), renderAsync: jest.fn(async () => ({
        saveAsync: jest.fn(async () => ({ uri: 'file:///cache/preview.jpg' })),
      })),
    })) },
    SaveFormat: { JPEG: 'jpeg' },
  }));
  jest.doMock('@/data/repository', () => ({
    getSetting: jest.fn(async () => '256'), invalidateCoverCacheFiles: jest.fn(async () => undefined),
  }));
  jest.doMock('../drive-auth', () => ({ getDriveAccessToken: jest.fn(async () => 'drive-token') }));
  jest.doMock('../drive-range', () => ({ readDriveRange: jest.fn(async () => Uint8Array.from([9, 8, 7])) }));
  jest.doMock('../partial-zip', () => ({
    listZipEntries: jest.fn(async () => zipEntries), readZipEntry,
  }));
  jest.doMock('@/utils/epub-metadata', () => ({
    parseEpubContainer: jest.fn(() => 'OPS/package.opf'),
    parseEpubPackage: jest.fn(() => ({ coverHref: 'Images/cover.png' })),
    resolveEpubResource: jest.fn(() => 'OPS/Images/cover.png'),
  }));
  return { copied, readZipEntry };
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.resetModules();
  jest.restoreAllMocks();
});

it('extracts and persists the naturally first CBZ cover', async () => {
  const { copied, readZipEntry } = setup([
    { name: 'pages/10.jpg', uncompressedSize: 10 },
    { name: 'pages/2.png', uncompressedSize: 10 },
  ]);
  const { cacheDriveCover } = await import('../drive-cover');

  await expect(cacheDriveCover(item())).resolves.toContain('/documents/covers/drive-');
  expect(readZipEntry).toHaveBeenCalledWith(expect.objectContaining({ name: 'pages/2.png' }), expect.any(Function));
  expect(copied).toEqual(['file:///cache/preview.jpg']);
});

it('uses the declared EPUB cover and caches a credentialed PDF thumbnail', async () => {
  const { readZipEntry } = setup([
    { name: 'META-INF/container.xml', uncompressedSize: 10 },
    { name: 'OPS/package.opf', uncompressedSize: 10 },
    { name: 'OPS/Images/cover.png', uncompressedSize: 10 },
  ]);
  const fetchMock = jest.fn(async () => ({
    ok: true,
    headers: new Headers({ 'content-type': 'image/png' }),
    arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer,
  }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const { cacheDriveCover } = await import('../drive-cover');

  await expect(cacheDriveCover(item({ format: 'epub', size: 300 }))).resolves.toContain('/documents/covers/drive-');
  expect(readZipEntry).toHaveBeenCalledWith(expect.objectContaining({ name: 'OPS/Images/cover.png' }), expect.any(Function));
  await expect(cacheDriveCover(item({ format: 'pdf', coverUri: 'https://drive.example/thumbnail' })))
    .resolves.toContain('/documents/covers/drive-');
  expect(fetchMock).toHaveBeenCalledWith('https://drive.example/thumbnail', expect.objectContaining({
    headers: { Authorization: 'Bearer drive-token' }, signal: expect.any(AbortSignal),
  }));
});

it('returns no cover for unsupported items, missing covers, or failed thumbnails', async () => {
  setup([]);
  const fetchMock = jest.fn(async () => ({ ok: false, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const { cacheDriveCover } = await import('../drive-cover');

  await expect(cacheDriveCover(item({ sourceKind: 'android-folder' }))).resolves.toBeNull();
  await expect(cacheDriveCover(item({ format: 'cbz', size: null }))).resolves.toBeNull();
  await expect(cacheDriveCover(item({ format: 'pdf', coverUri: 'https://drive.example/thumbnail' }))).resolves.toBeNull();
});
