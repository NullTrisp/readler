import type { LibraryItem } from '@/domain/models';
import { libraryItemsInFolder } from '@/utils/library-filter';
import { removeDownload, startDownload } from './downloads';

export interface FolderDownloadResult {
  downloaded: number;
  failed: number;
  skipped: number;
}

export interface FolderRemovalResult {
  removed: number;
  failed: number;
}

export async function downloadAllBooksInFolder(
  items: readonly LibraryItem[],
  sourceId: string,
  path: string,
  onProgress?: () => void,
): Promise<FolderDownloadResult> {
  const books = libraryItemsInFolder(items, sourceId, path);
  const result: FolderDownloadResult = { downloaded: 0, failed: 0, skipped: 0 };

  for (const book of books) {
    if (book.downloadStatus === 'ready' || book.localUri) {
      result.skipped += 1;
      continue;
    }
    try {
      await startDownload(book, onProgress);
      result.downloaded += 1;
    } catch {
      result.failed += 1;
    }
  }

  return result;
}

export async function removeAllDownloadsInFolder(
  items: readonly LibraryItem[],
  sourceId: string,
  path: string,
  onProgress?: () => void,
): Promise<FolderRemovalResult> {
  const downloadedBooks = libraryItemsInFolder(items, sourceId, path)
    .filter((book) => book.downloadStatus === 'ready' || Boolean(book.localUri));
  const result: FolderRemovalResult = { removed: 0, failed: 0 };

  for (const book of downloadedBooks) {
    try {
      await removeDownload(book);
      result.removed += 1;
    } catch {
      result.failed += 1;
    }
    onProgress?.();
  }

  return result;
}
