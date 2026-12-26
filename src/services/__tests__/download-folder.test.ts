import type { LibraryItem } from '@/domain/models';
import { removeDownload, startDownload } from '../downloads';
import { downloadAllBooksInFolder, removeAllDownloadsInFolder } from '../download-folder';

jest.mock('../downloads', () => ({ removeDownload: jest.fn(), startDownload: jest.fn() }));

function item(overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    id: 'one', sourceId: 'drive-source', sourceKind: 'drive', providerKey: 'file-one', format: 'cbz',
    name: 'One.cbz', title: 'One', relativePath: 'Series/One.cbz', mimeType: null, size: null,
    modifiedAt: null, coverUri: null, metadataExtracted: false, coverExtractionVersion: 0, localUri: null,
    available: true, downloadStatus: 'none', downloadProgress: 0, status: 'unread', progress: 0,
    updatedAt: '2026-01-01T00:00:00.000Z', author: null, series: null, seriesNumber: null,
    publisher: null, publishedAt: null, language: null, subjects: [], pageCount: null,
    ...overrides,
  };
}

beforeEach(() => jest.clearAllMocks());

it('downloads all supported formats recursively within the chosen folder and skips ready items', async () => {
  const direct = item();
  const nested = item({ id: 'two', name: 'Two.cbz', title: 'Two', relativePath: 'Series/Arc/Two.cbz' });
  const ready = item({ id: 'ready', relativePath: 'Series/Ready.cbz', downloadStatus: 'ready' });
  const epub = item({ id: 'epub', format: 'epub', relativePath: 'Series/Book.epub' });
  const pdf = item({ id: 'pdf', format: 'pdf', relativePath: 'Series/Document.pdf' });
  const outside = item({ id: 'outside', relativePath: 'Other/Outside.cbz' });
  const otherSource = item({ id: 'other', sourceId: 'other-source', relativePath: 'Series/Other.cbz' });
  (startDownload as jest.Mock).mockResolvedValue(undefined);

  await expect(downloadAllBooksInFolder([direct, nested, ready, epub, pdf, outside, otherSource], 'drive-source', 'Series'))
    .resolves.toEqual({ downloaded: 4, failed: 0, skipped: 1 });
  expect(startDownload).toHaveBeenNthCalledWith(1, direct, undefined);
  expect(startDownload).toHaveBeenNthCalledWith(2, nested, undefined);
  expect(startDownload).toHaveBeenNthCalledWith(3, epub, undefined);
  expect(startDownload).toHaveBeenNthCalledWith(4, pdf, undefined);
});

it('continues after an individual download fails and reports the failure', async () => {
  const first = item();
  const second = item({ id: 'two', relativePath: 'Series/Two.cbz' });
  (startDownload as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);

  await expect(downloadAllBooksInFolder([first, second], 'drive-source', 'Series'))
    .resolves.toEqual({ downloaded: 1, failed: 1, skipped: 0 });
  expect(startDownload).toHaveBeenCalledTimes(2);
});

it('downloads all supported books when the selected location is the Drive source root', async () => {
  (startDownload as jest.Mock).mockResolvedValue(undefined);
  await expect(downloadAllBooksInFolder([
    item({ relativePath: 'One.cbz' }),
    item({ id: 'two', format: 'epub', relativePath: 'Comics/Two.epub' }),
    item({ id: 'three', format: 'pdf', relativePath: 'Document.pdf' }),
  ], 'drive-source', '')).resolves.toEqual({ downloaded: 3, failed: 0, skipped: 0 });
});

it('removes downloaded copies in the selected folder and keeps going after failures', async () => {
  const ready = item({ id: 'ready', downloadStatus: 'ready', localUri: 'file://ready.cbz' });
  const nested = item({ id: 'nested', format: 'pdf', relativePath: 'Series/Arc/Book.pdf', localUri: 'file://nested.pdf' });
  const notDownloaded = item({ id: 'not-downloaded', format: 'epub', relativePath: 'Series/Book.epub' });
  const outside = item({ id: 'outside', relativePath: 'Other/Book.cbz', downloadStatus: 'ready', localUri: 'file://outside.cbz' });
  (removeDownload as jest.Mock).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('file unavailable'));
  const onProgress = jest.fn();

  await expect(removeAllDownloadsInFolder([ready, nested, notDownloaded, outside], 'drive-source', 'Series', onProgress))
    .resolves.toEqual({ removed: 1, failed: 1 });
  expect(removeDownload).toHaveBeenNthCalledWith(1, ready);
  expect(removeDownload).toHaveBeenNthCalledWith(2, nested);
  expect(onProgress).toHaveBeenCalledTimes(2);
});
