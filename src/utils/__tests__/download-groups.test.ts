import type { LibraryItem } from '@/domain/models';
import { groupDownloads } from '../download-groups';

const item: LibraryItem = {
  series: null, seriesNumber: null, publisher: null, publishedAt: null, language: null, subjects: [], pageCount: null,
  metadataExtracted: false, coverExtractionVersion: 0,
  id: '1', sourceId: 'drive-a', sourceKind: 'drive', providerKey: 'file', format: 'epub',
  name: 'book.epub', title: 'Book', author: null, relativePath: 'Comics/Saga/book.epub',
  mimeType: null, size: null, modifiedAt: null, coverUri: null, localUri: null, available: true,
  downloadStatus: 'ready', downloadProgress: 1, status: 'reading', progress: 0.4, updatedAt: '',
};

describe('download groups', () => {
  it('groups by source and full parent path, including the root, and ignores non-downloads', () => {
    const groups = groupDownloads([
      item,
      { ...item, id: '2', relativePath: 'book.epub' },
      { ...item, id: '3', sourceId: 'drive-b' },
      { ...item, id: '4', sourceKind: 'web-import' },
      { ...item, id: '5', downloadStatus: 'none' },
      { ...item, id: '6', relativePath: 'Other/Saga/book.epub' },
    ], 'en');
    expect(groups.map(({ sourceId, path, items }) => [sourceId, path, items.map(({ id }) => id)])).toEqual([
      ['drive-a', '', ['2']], ['drive-a', 'Comics/Saga', ['1']],
      ['drive-b', 'Comics/Saga', ['3']], ['drive-a', 'Other/Saga', ['6']],
    ]);
  });

  it('sorts titles naturally and counts queued, downloading, and failed items', () => {
    const [group] = groupDownloads([
      { ...item, id: '1', title: 'Book 10', downloadStatus: 'error' },
      { ...item, id: '2', title: 'Book 2', downloadStatus: 'queued' },
      { ...item, id: '3', title: 'Book 1', downloadStatus: 'downloading' },
      { ...item, id: '4', title: 'Book 3', downloadStatus: 'paused' },
    ], 'en');
    expect(group.items.map(({ title }) => title)).toEqual(['Book 1', 'Book 2', 'Book 3', 'Book 10']);
    expect(group.active).toBe(2);
    expect(group.errors).toBe(1);
  });
});
