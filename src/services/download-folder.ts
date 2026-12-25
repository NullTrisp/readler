import type { LibraryItem } from '@/domain/models';
import { libraryItemsInFolder } from '@/utils/library-filter';
import { startDownload } from './downloads';

export interface FolderDownloadResult {
  downloaded: number;
  failed: number;
  skipped: number;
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
