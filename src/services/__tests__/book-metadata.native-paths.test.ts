import type { LibraryItem } from '@/domain/models';

const item = { id: 'item', providerKey: 'key', format: 'cbz', size: 100, localUri: 'file:///books/book.cbz' } as LibraryItem;

function setup(files: Record<string, string> = {}, options: { password?: boolean; expanded?: number } = {}) {
  const removed: string[] = [];
  const copies: string[] = [];
  class Directory {
    uri: string;
    name: string;
    exists = false;
    constructor(...parts: (string | Directory)[]) {
      this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/');
      this.name = this.uri.split('/').pop() ?? '';
    }
    create() { this.exists = true; }
    delete() { this.exists = false; removed.push(this.uri); }
    list(): (Directory | File)[] {
      if (!this.uri.includes('/contents')) return [];
      const relative = this.uri.split('/contents')[1].replace(/^\//, '');
      const prefix = relative ? `${relative}/` : '';
      const names = [...new Set(Object.keys(files).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length).split('/')[0]))];
      return names.map((name) => Object.keys(files).some((path) => path.startsWith(`${prefix}${name}/`))
        ? new Directory(this, name) : new File(this, name));
    }
  }
  class File {
    uri: string;
    name: string;
    extension: string;
    size: number;
    exists = false;
    constructor(...parts: (string | Directory)[]) {
      this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/');
      this.name = this.uri.split('/').pop() ?? '';
      this.extension = this.name.includes('.') ? `.${this.name.split('.').pop()}` : '';
      this.size = 10;
    }
    async text() { return files[this.uri.split('/contents/')[1]] ?? ''; }
    async copy(destination: File) { copies.push(`${this.uri} -> ${destination.uri}`); destination.exists = true; }
    delete() {}
  }
  const unzip = jest.fn(async () => 'contents');
  jest.doMock('expo-file-system', () => ({ Directory, File, Paths: {
    cache: new Directory('file:///cache'), document: new Directory('file:///documents'), availableDiskSpace: 100000,
  } }));
  jest.doMock('react-native-zip-archive', () => ({
    isPasswordProtected: jest.fn(async () => options.password ?? false),
    getUncompressedSize: jest.fn(async () => options.expanded ?? 100), unzip,
  }));
  jest.doMock('expo-image-manipulator', () => ({
    ImageManipulator: { manipulate: jest.fn((uri: string) => ({
      resize: jest.fn(),
      renderAsync: jest.fn(async () => ({ saveAsync: jest.fn(async () => ({ uri })) })),
    })) },
    SaveFormat: { JPEG: 'jpeg' },
  }));
  jest.doMock('@/data/repository', () => ({
    getSetting: jest.fn(async () => '256'),
    invalidateCoverCacheFiles: jest.fn(async () => undefined),
  }));
  const { extractBookMetadata } = jest.requireActual<typeof import('../book-metadata')>('../book-metadata');
  return { extractBookMetadata, removed, copies, unzip };
}

afterEach(() => { jest.resetModules(); jest.restoreAllMocks(); });

test('reads ComicInfo and chooses the naturally first page as the cover', async () => {
  const { extractBookMetadata, copies, removed } = setup({
    'ComicInfo.xml': '<ComicInfo><Title>Series title</Title><Writer>Writer</Writer></ComicInfo>',
    'pages/10.png': '', 'pages/2.png': '',
  });
  await expect(extractBookMetadata(item)).resolves.toMatchObject({ title: 'Series title', author: 'Writer', pageCount: 2, coverUri: expect.stringContaining('/covers/') });
  expect(copies).toHaveLength(1);
  expect(copies[0]).toContain('/pages/2.png -> ');
  expect(removed).toHaveLength(1);
});

test('reads an EPUB package from a nested directory', async () => {
  const { extractBookMetadata, removed } = setup({
    'META-INF/container.xml': '<container><rootfile full-path="OPS/book.opf" /></container>',
    'OPS/book.opf': '<package><metadata><dc:title>Native book</dc:title><dc:creator>Ada</dc:creator></metadata></package>',
  });
  await expect(extractBookMetadata({ ...item, format: 'epub' })).resolves.toMatchObject({ title: 'Native book', author: 'Ada', coverUri: null });
  expect(removed).toHaveLength(1);
});

test('rejects invalid EPUBs and cleans up temporary files', async () => {
  const { extractBookMetadata, removed } = setup();
  await expect(extractBookMetadata({ ...item, format: 'epub' })).rejects.toThrow('no META-INF/container.xml');
  expect(removed).toHaveLength(1);
});

test.each([
  [{ password: true }, 'Password-protected'],
  [{ expanded: 90000 }, 'too much temporary storage'],
])('rejects unsafe archives before extraction', async (options, error) => {
  const { extractBookMetadata, removed, unzip } = setup({}, options);
  await expect(extractBookMetadata(item)).rejects.toThrow(error);
  expect(unzip).not.toHaveBeenCalled();
  expect(removed).toHaveLength(1);
});

test('does not open missing or PDF files for native metadata extraction', async () => {
  const { extractBookMetadata, unzip } = setup();
  await expect(extractBookMetadata(item, null)).resolves.toEqual({});
  await expect(extractBookMetadata({ ...item, format: 'pdf' })).resolves.toEqual({});
  expect(unzip).not.toHaveBeenCalled();
});
