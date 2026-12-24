import type { LibraryItem } from '@/domain/models';

export interface DownloadGroup {
  key: string;
  sourceId: string;
  path: string;
  items: LibraryItem[];
  active: number;
  errors: number;
}

export function groupDownloads(items: LibraryItem[], locale: string): DownloadGroup[] {
  const groups = new Map<string, DownloadGroup>();
  for (const item of items) {
    if (item.sourceKind !== 'drive' || item.downloadStatus === 'none') continue;
    const path = item.relativePath.slice(0, Math.max(0, item.relativePath.lastIndexOf('/')));
    const key = JSON.stringify([item.sourceId, path]);
    const group = groups.get(key) ?? { key, sourceId: item.sourceId, path, items: [], active: 0, errors: 0 };
    group.items.push(item);
    if (item.downloadStatus === 'queued' || item.downloadStatus === 'downloading') group.active++;
    if (item.downloadStatus === 'error') group.errors++;
    groups.set(key, group);
  }
  const compare = (a: string, b: string) => a.localeCompare(b, locale, { sensitivity: 'base', numeric: true });
  return [...groups.values()].map((group) => ({ ...group, items: group.items.sort((a, b) => compare(a.title, b.title) || compare(a.id, b.id)) }))
    .sort((a, b) => compare(a.path, b.path) || compare(a.sourceId, b.sourceId));
}
