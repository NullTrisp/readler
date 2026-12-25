import type { LibraryItem } from '@/domain/models';
import { libraryItemsInFolder } from '@/utils/library-filter';
import { startDownload } from './downloads';

export interface FolderDownloadResult {
  downloaded: number;
  failed: number;
  skipped: number;
}

export async function downloadAllComicsInFolder(
  items: readonly LibraryItem[],
  sourceId: string,
  path: string,
  onProgress?: () => void,
): Promise<FolderDownloadResult> {
  const comics = libraryItemsInFolder(items, sourceId, path, 'cbz');
  const result: FolderDownloadResult = { downloaded: 0, failed: 0, skipped: 0 };

  for (const comic of comics) {
    if (comic.downloadStatus === 'ready' || comic.localUri) {
      result.skipped += 1;
      continue;
    }
    try {
      await startDownload(comic, onProgress);
      result.downloaded += 1;
    } catch {
      result.failed += 1;
    }
  }

  return result;
}
