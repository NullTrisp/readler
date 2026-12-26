import type { ContentSourceRecord, LibraryItem } from '@/domain/models';
import { getDriveAccessToken } from '../drive-auth';
import { listLibrary, replaceSourceItems, updateItemMetadata } from '@/data/repository';
import { cacheDriveCover } from '../drive-cover';
import { deleteAppDataFile, loadDriveCovers, scanDriveSource, uploadDriveState } from '../drive';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'new-source' }));
jest.mock('../drive-auth', () => ({
  DRIVE_SCOPES: [], getDriveAccessToken: jest.fn(async () => 'token'), isGoogleConfigured: jest.fn(),
  restoreDriveSession: jest.fn(), signInToDrive: jest.fn(), signOutDrive: jest.fn(),
}));
jest.mock('@/data/repository', () => ({
  listLibrary: jest.fn(), replaceSourceItems: jest.fn(async () => undefined),
  saveSource: jest.fn(), updateItemMetadata: jest.fn(async () => undefined),
}));
jest.mock('../drive-cover', () => ({ cacheDriveCover: jest.fn() }));

const source: ContentSourceRecord = {
  id: 'source-1', kind: 'drive', name: 'Books', rootRef: 'root-folder', accountId: 'account-1',
  createdAt: '2026-01-01T00:00:00.000Z', lastScanAt: null,
};

const makeItem = (overrides: Partial<LibraryItem>): LibraryItem => ({
  id: 'item', sourceId: source.id, sourceKind: 'drive', providerKey: 'file-id', format: 'cbz',
  name: 'Book.cbz', title: 'Book', author: null, series: null, seriesNumber: null, publisher: null,
  publishedAt: null, language: null, subjects: [], pageCount: null, metadataExtracted: false,
  coverExtractionVersion: 0, relativePath: 'Book.cbz', mimeType: 'application/zip', size: 100,
  modifiedAt: '2026-01-01T00:00:00.000Z', coverUri: 'https://drive.example/thumb', localUri: null,
  available: true, downloadStatus: 'none', downloadProgress: 0, ...overrides,
  status: 'unread', progress: 0, updatedAt: '2026-01-01T00:00:00.000Z',
});

const originalFetch = globalThis.fetch;
beforeEach(() => jest.clearAllMocks());
afterEach(() => { globalThis.fetch = originalFetch; });

it('scans nested Drive folders and caches covers for supported formats', async () => {
  globalThis.fetch = jest.fn(async (input) => {
    const url = new URL(String(input));
    const parent = new URLSearchParams(url.search).get('q') ?? '';
    const files = parent.includes('root-folder')
      ? [
        { id: 'folder-1', name: 'Shelf', mimeType: 'application/vnd.google-apps.folder' },
        { id: 'cbz-1', name: 'Issue.cbz', mimeType: 'application/zip', size: '100', thumbnailLink: 'https://drive.example/cbz' },
        { id: 'pdf-1', name: 'Manual.pdf', mimeType: 'application/pdf', size: '200', thumbnailLink: 'https://drive.example/pdf' },
      ]
      : [{ id: 'epub-1', name: 'Novel.epub', mimeType: 'application/epub+zip', size: '300' }];
    return { ok: true, json: async () => ({ files }) } as Response;
  }) as typeof fetch;
  const books = [
    makeItem({ id: 'cbz-1', providerKey: 'cbz-1', coverUri: 'https://drive.example/cbz' }),
    makeItem({ id: 'epub-1', providerKey: 'epub-1', format: 'epub', relativePath: 'Shelf/Novel.epub', coverUri: null }),
    makeItem({ id: 'pdf-1', providerKey: 'pdf-1', format: 'pdf', coverUri: 'https://drive.example/pdf' }),
    makeItem({ id: 'cached', coverUri: 'file:///covers/cached.jpg' }),
    makeItem({ id: 'extracted', coverExtractionVersion: 1 }),
  ];
  (listLibrary as jest.Mock).mockResolvedValue(books);
  (cacheDriveCover as jest.Mock).mockImplementation(async (item: LibraryItem) => `file:///covers/${item.id}.jpg`);
  const progress = jest.fn();

  const scanned = await scanDriveSource(source, progress);

  expect(getDriveAccessToken).toHaveBeenCalledTimes(2);
  expect(scanned).toEqual(expect.arrayContaining([
    expect.objectContaining({ providerKey: 'cbz-1', relativePath: 'Issue.cbz' }),
    expect.objectContaining({ providerKey: 'epub-1', relativePath: 'Shelf/Novel.epub' }),
    expect.objectContaining({ providerKey: 'pdf-1', relativePath: 'Manual.pdf' }),
  ]));
  expect(cacheDriveCover).toHaveBeenCalledTimes(3);
  expect(updateItemMetadata).toHaveBeenCalledTimes(3);
  expect(progress).toHaveBeenNthCalledWith(1, { completed: 0, total: 3 });
  expect(progress).toHaveBeenNthCalledWith(4, { completed: 3, total: 3 });
  expect(replaceSourceItems).toHaveBeenCalledWith(source, expect.any(Array));
});

it('rejects a missing Drive root and tolerates optional cover failures', async () => {
  await expect(scanDriveSource({ ...source, rootRef: null })).rejects.toThrow('No Google Drive folder');
  globalThis.fetch = jest.fn(async () => ({
    ok: true, json: async () => ({ files: [{ id: 'cbz-1', name: 'Issue.cbz', mimeType: 'application/zip', size: '100' }] }),
  })) as unknown as typeof fetch;
  (listLibrary as jest.Mock).mockResolvedValue([makeItem({ id: 'cbz-1', providerKey: 'cbz-1' })]);
  (cacheDriveCover as jest.Mock).mockRejectedValue(new Error('thumbnail unavailable'));

  await expect(scanDriveSource(source)).resolves.toHaveLength(1);
  expect(updateItemMetadata).not.toHaveBeenCalled();
});

it('loads pending covers from indexed Drive rows without listing Drive folders', async () => {
  const pending = makeItem({ id: 'pending', providerKey: 'pending', coverUri: null });
  (listLibrary as jest.Mock).mockResolvedValue([pending]);
  (cacheDriveCover as jest.Mock).mockResolvedValue('file:///covers/pending.jpg');
  const progress = jest.fn();

  await loadDriveCovers(source, progress);

  expect(globalThis.fetch).toBe(originalFetch);
  expect(cacheDriveCover).toHaveBeenCalledWith(pending);
  expect(progress).toHaveBeenNthCalledWith(1, { completed: 0, total: 1 });
  expect(progress).toHaveBeenNthCalledWith(2, { completed: 1, total: 1 });
  expect(updateItemMetadata).toHaveBeenCalledWith('pending', { coverUri: 'file:///covers/pending.jpg' }, {
    providerKey: 'pending', size: 100, modifiedAt: '2026-01-01T00:00:00.000Z',
  });
});

it('recreates a sync snapshot when its cached Drive file ID is stale', async () => {
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({ ok: false, status: 404 })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: 'fresh-id' }) });
  globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

  await expect(uploadDriveState('state-installation.json', {
    schemaVersion: 1,
    accountId: 'account',
    installationId: 'installation',
    generatedAt: '2026-08-04T19:24:50.438Z',
    progress: [],
    bookmarks: [],
  }, 'stale-id')).resolves.toEqual({ id: 'fresh-id' });

  expect(fetchMock).toHaveBeenNthCalledWith(1, expect.stringContaining('/stale-id?uploadType=multipart'), expect.objectContaining({ method: 'PATCH' }));
  expect(fetchMock).toHaveBeenNthCalledWith(2, expect.not.stringContaining('/stale-id'), expect.objectContaining({
    method: 'POST',
    body: expect.stringContaining('"parents":["appDataFolder"]'),
  }));
});

it('deletes a synchronized snapshot with shared-drive support enabled', async () => {
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 204 });
  globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;

  await deleteAppDataFile('snapshot-id');
  expect(fetchMock).toHaveBeenCalledWith(
    'https://www.googleapis.com/drive/v3/files/snapshot-id?supportsAllDrives=true',
    expect.objectContaining({ method: 'DELETE' }),
  );
});
