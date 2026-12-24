import type { ContentSourceRecord, LibraryItem } from '@/domain/models';
import { replaceSourceItems, saveSource } from '@/data/repository';
import { deleteBrowserFile, getBrowserFile, getBrowserValue, putBrowserFile, putBrowserValue } from '../web-storage';
import { disconnectLocalSource, importLocalFiles, linkAndroidFolder, materializeLocalItem, scanLocalSource } from '../local-source.web';
import { linkedFileUri } from '../web-directory';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'new-folder' }));
jest.mock('@/data/repository', () => ({ replaceSourceItems: jest.fn(), saveSource: jest.fn() }));
jest.mock('../web-storage', () => ({
  deleteBrowserFile: jest.fn(), getBrowserFile: jest.fn(), getBrowserValue: jest.fn(),
  putBrowserFile: jest.fn(), putBrowserValue: jest.fn(),
}));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

const source: ContentSourceRecord = {
  id: 'folder', kind: 'web-import', name: 'Books', rootRef: 'readler-directory:folder',
  accountId: null, createdAt: '2026-01-01', lastScanAt: null,
};
const file = { name: 'story.cbz', type: 'application/zip', size: 12, lastModified: 0 } as File;
const fileHandle = { kind: 'file' as const, name: file.name, getFile: jest.fn(async () => file) };
const directory = {
  kind: 'directory' as const, name: 'Books',
  values: async function* () { yield fileHandle; },
  getDirectoryHandle: jest.fn(), getFileHandle: jest.fn(async () => fileHandle),
  queryPermission: jest.fn(), requestPermission: jest.fn(),
};

beforeEach(() => {
  jest.clearAllMocks();
  const entries = new Map<string, string>();
  Object.defineProperty(global, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  } });
  directory.queryPermission.mockResolvedValue('granted');
  directory.requestPermission.mockResolvedValue('granted');
  (getBrowserValue as jest.Mock).mockResolvedValue(directory);
  (replaceSourceItems as jest.Mock).mockResolvedValue(undefined);
});

test('links and indexes a folder without copying its files', async () => {
  const previousWindow = global.window;
  Object.defineProperty(global, 'window', { configurable: true, value: { showDirectoryPicker: jest.fn().mockResolvedValue(directory) } });
  try {
    const result = await linkAndroidFolder();
    expect(result).toMatchObject({ id: 'web-folder-new-folder', name: 'Books', rootRef: 'readler-directory:web-folder-new-folder' });
    expect(putBrowserValue).toHaveBeenCalledWith('directory-handle:web-folder-new-folder', directory);
    expect(replaceSourceItems).toHaveBeenCalledWith(result, [expect.objectContaining({ name: 'story.cbz', format: 'cbz' })]);
  } finally { Object.defineProperty(global, 'window', { configurable: true, value: previousWindow }); }
});

test('requests read access again before scanning a linked folder', async () => {
  directory.queryPermission.mockResolvedValue('prompt');
  const items = await scanLocalSource(source);
  expect(directory.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
  expect(items).toEqual([expect.objectContaining({ name: 'story.cbz', localUri: linkedFileUri('folder', 'story.cbz') })]);
  expect(replaceSourceItems).toHaveBeenCalledWith(source, items);
});

test('reports missing folders and denied permissions without changing the index', async () => {
  (getBrowserValue as jest.Mock).mockResolvedValueOnce(undefined);
  await expect(scanLocalSource(source)).rejects.toThrow('linkedFolderUnavailable');
  directory.queryPermission.mockResolvedValue('prompt');
  directory.requestPermission.mockResolvedValue('denied');
  await expect(scanLocalSource(source)).rejects.toThrow('linkedFolderPermission');
  expect(replaceSourceItems).not.toHaveBeenCalled();
});

test('opens cached browser files offline and removes their cached URLs on disconnect', async () => {
  const create = jest.fn(() => 'blob:cached');
  const revoke = jest.fn();
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  URL.createObjectURL = create;
  URL.revokeObjectURL = revoke;
  const storedSource = { ...source, id: 'imports', rootRef: 'imports' };
  localStorage.setItem('readler:source:imports:files', JSON.stringify([{ providerKey: 'key-1', name: 'story.cbz', relativePath: 'story.cbz' }]));
  (getBrowserFile as jest.Mock).mockResolvedValue(file);
  try {
    const item = { localUri: 'idb://key-1' } as LibraryItem;
    await expect(materializeLocalItem(item)).resolves.toBe('blob:cached');
    await expect(materializeLocalItem(item)).resolves.toBe('blob:cached');
    expect(getBrowserFile).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    await disconnectLocalSource(storedSource);
    expect(revoke).toHaveBeenCalledWith('blob:cached');
    expect(deleteBrowserFile).toHaveBeenCalledWith('key-1');
    expect(localStorage.getItem('readler:source:imports:files')).toBeNull();
  } finally { URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke; }
});

test('reports an unavailable cached file and preserves direct file URLs', async () => {
  (getBrowserFile as jest.Mock).mockResolvedValue(undefined);
  await expect(materializeLocalItem({ localUri: 'idb://missing' } as LibraryItem)).rejects.toThrow('no longer has this file');
  await expect(materializeLocalItem({ localUri: null } as LibraryItem)).rejects.toThrow('no longer available');
  await expect(materializeLocalItem({ localUri: 'file:///book.cbz' } as LibraryItem)).resolves.toBe('file:///book.cbz');
});

test('imports supported files and indexes them for offline reading', async () => {
  const previousDocument = global.document;
  const input = { files: [file, { ...file, name: 'notes.txt' }], click() { this.onchange(); }, onchange: () => {} };
  Object.defineProperty(global, 'document', { configurable: true, value: { createElement: () => input } });
  try {
    const result = await importLocalFiles();
    expect(putBrowserFile).toHaveBeenCalledTimes(1);
    expect(putBrowserFile).toHaveBeenCalledWith('browser-file:new-folder', file);
    expect(saveSource).toHaveBeenCalledWith(expect.objectContaining({ id: 'web-imports' }));
    expect(replaceSourceItems).toHaveBeenCalledWith(result, [expect.objectContaining({
      name: 'story.cbz', format: 'cbz', localUri: 'idb://browser-file:new-folder',
    })]);
  } finally { Object.defineProperty(global, 'document', { configurable: true, value: previousDocument }); }
});

test('removes already copied files if a later import fails', async () => {
  const previousDocument = global.document;
  const secondFile = { ...file, name: 'other.pdf' };
  const input = { files: [file, secondFile], click() { this.onchange(); }, onchange: () => {} };
  Object.defineProperty(global, 'document', { configurable: true, value: { createElement: () => input } });
  (putBrowserFile as jest.Mock).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('storage full'));
  try {
    await expect(importLocalFiles()).rejects.toThrow('storage full');
    expect(deleteBrowserFile).toHaveBeenCalledWith('browser-file:new-folder');
    expect(saveSource).not.toHaveBeenCalled();
  } finally { Object.defineProperty(global, 'document', { configurable: true, value: previousDocument }); }
});

test('materializes a linked file and revokes its object URL when the folder is disconnected', async () => {
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:linked');
  URL.revokeObjectURL = jest.fn();
  const item = { localUri: linkedFileUri(source.id, file.name) } as LibraryItem;
  try {
    await expect(materializeLocalItem(item)).resolves.toBe('blob:linked');
    await expect(materializeLocalItem(item)).resolves.toBe('blob:linked');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    await disconnectLocalSource(source);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:linked');
    expect(deleteBrowserFile).toHaveBeenCalledWith('directory-handle:folder');
  } finally { URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke; }
});

test('opens the current contents when a linked file changes at the same path', async () => {
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  const updated = { ...file, size: 25, lastModified: 1000 } as File;
  fileHandle.getFile.mockResolvedValueOnce(file).mockResolvedValueOnce(updated);
  URL.createObjectURL = jest.fn().mockReturnValueOnce('blob:old').mockReturnValueOnce('blob:new');
  URL.revokeObjectURL = jest.fn();
  const item = { localUri: linkedFileUri(source.id, file.name) } as LibraryItem;
  try {
    await expect(materializeLocalItem(item)).resolves.toBe('blob:old');
    await expect(materializeLocalItem(item)).resolves.toBe('blob:new');
    expect(URL.createObjectURL).toHaveBeenLastCalledWith(updated);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await disconnectLocalSource(source);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:old');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:new');
  } finally { URL.createObjectURL = oldCreate; URL.revokeObjectURL = oldRevoke; }
});

test('leaves the library untouched when the directory picker is cancelled', async () => {
  const previousWindow = global.window;
  Object.defineProperty(global, 'window', { configurable: true, value: {
    showDirectoryPicker: jest.fn().mockRejectedValue(new DOMException('cancelled', 'AbortError')),
  } });
  try {
    await expect(linkAndroidFolder()).resolves.toBeNull();
    expect(putBrowserValue).not.toHaveBeenCalled();
    expect(replaceSourceItems).not.toHaveBeenCalled();
  } finally { Object.defineProperty(global, 'window', { configurable: true, value: previousWindow }); }
});

test('recovers from a corrupt stored file index', async () => {
  const storedSource = { ...source, id: 'imports', rootRef: 'imports' };
  localStorage.setItem('readler:source:imports:files', '{bad-json');
  await expect(scanLocalSource(storedSource)).resolves.toEqual([]);
  expect(replaceSourceItems).toHaveBeenCalledWith(storedSource, []);
});
