import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import LibraryScreen from '../index';
import { useApp } from '@/state/app-provider';
import { confirmAction } from '@/components/readler-ui';
import { getDownload } from '@/data/repository';
import { startDownload } from '@/services/downloads';
import { downloadAllBooksInFolder, removeAllDownloadsInFolder } from '@/services/download-folder';
import { router, useFocusEffect } from 'expo-router';

let mockPlatformOS = 'ios';
let mockHardwareBackPress: (() => boolean) | undefined;
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native', () => ({
  FlatList: 'flat-list', RefreshControl: 'refresh-control', StyleSheet: { create: (styles: unknown) => styles },
  Platform: { get OS() { return mockPlatformOS; }, select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  BackHandler: { addEventListener: (_event: string, handler: () => boolean) => { mockHardwareBackPress = handler; return { remove: jest.fn() }; } },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  useWindowDimensions: () => ({ width: 800, height: 900 }),
}));
jest.mock('@/components/library/library-cards', () => ({ BookCard: 'book-card' }));
jest.mock('@/components/library/filter-and-sort-modal', () => ({ FilterAndSortModal: 'filters' }));
jest.mock('@/components/library/library-header', () => ({ LibraryHeader: 'library-header', LibraryEmpty: 'library-empty' }));
jest.mock('@/components/readler-ui', () => ({ Screen: 'screen', Button: 'button', confirmAction: jest.fn(), useReadlerTheme: () => ({ primary: 'green' }) }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn(), canLinkFolder: true }));
jest.mock('@/services/downloads', () => ({ startDownload: jest.fn() }));
jest.mock('@/services/download-folder', () => ({ downloadAllBooksInFolder: jest.fn(), removeAllDownloadsInFolder: jest.fn() }));
jest.mock('@/data/repository', () => ({ getDownload: jest.fn() }));

const refresh = jest.fn();
const loadDriveCovers = jest.fn();
const sync = jest.fn();
const book = { id: 'one', sourceId: 'local', sourceKind: 'web-import', title: 'Book One', name: 'one.cbz', format: 'cbz', relativePath: 'one.cbz', status: 'unread', localUri: 'file://one', progress: 0, subjects: [] };
const source = { id: 'local', name: 'Local', kind: 'web-import' };
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatformOS = 'ios';
  mockHardwareBackPress = undefined;
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  refresh.mockResolvedValue(undefined);
  loadDriveCovers.mockResolvedValue(undefined);
  sync.mockResolvedValue(undefined);
  (useFocusEffect as jest.Mock).mockImplementation(() => undefined);
  (useApp as jest.Mock).mockReturnValue({ items: [book], sources: [source], loading: false, error: null, refresh, sync,
    loadDriveCovers,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'local', changeLibraryMode: jest.fn(), clearError: jest.fn() });
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });
async function mount() { await act(async () => { renderer = create(<LibraryScreen />); }); }

it('loads missing Drive covers when the library screen receives focus', async () => {
  const driveSource = { id: 'drive', name: 'Drive', kind: 'drive' };
  const driveBook = { ...book, id: 'drive-book', sourceId: 'drive', sourceKind: 'drive', localUri: null };
  (useApp as jest.Mock).mockReturnValue({ items: [driveBook], sources: [driveSource], loading: false, error: null, refresh, sync,
    loadDriveCovers, importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  await mount();
  await act(async () => { (useFocusEffect as jest.Mock).mock.calls.at(-1)?.[0](); });

  expect(loadDriveCovers).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
});

it('filters and searches books and restores results when search is cleared', async () => {
  await mount();
  const header = () => renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;
  const list = () => renderer.root.findByType('flat-list' as unknown as React.ElementType);
  expect(list().props.numColumns).toBe(3);
  await act(async () => { header().props.onQueryChange('missing'); });
  expect(list().props.data).toEqual([]);
  expect(list().props.ListEmptyComponent.props.title).toBe('noResultsTitle');
  await act(async () => { header().props.onQueryChange('Book One'); });
  expect(list().props.data).toEqual([book]);
  expect(list().props.ListHeaderComponent.props.searching).toBe(true);
  await act(async () => { header().props.onFormatChange('pdf'); });
  expect(list().props.data).toEqual([]);
  await act(async () => { header().props.onFormatChange('all'); });
  expect(list().props.data).toEqual([book]);
});

it('opens an available local book immediately', async () => {
  await mount();
  const list = renderer.root.findByType('flat-list' as unknown as React.ElementType);
  const card = list.props.renderItem({ item: book });
  await act(async () => { await card.props.onPress(book); });
  expect(router.push).toHaveBeenCalledWith({ pathname: '/reader', params: { id: 'one' } });
  expect(startDownload).not.toHaveBeenCalled();
});

it('downloads a Drive book before opening it', async () => {
  const driveBook = { ...book, id: 'drive-book', sourceId: 'drive', sourceKind: 'drive', localUri: null };
  (useApp as jest.Mock).mockReturnValue({ items: [driveBook], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (startDownload as jest.Mock).mockResolvedValue(undefined);
  (getDownload as jest.Mock).mockResolvedValue({ status: 'ready', localUri: 'file://download' });
  await mount();
  const card = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.renderItem({ item: driveBook });
  await act(async () => { await card.props.onPress(driveBook); });
  expect(startDownload).toHaveBeenCalledWith(driveBook, expect.any(Function));
  expect(getDownload).toHaveBeenCalledWith('drive-book');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/reader', params: { id: 'drive-book' } });
});

it('offers a folder-wide comic download in Drive mode and reports its result', async () => {
  const driveBook = { ...book, sourceId: 'drive', sourceKind: 'drive', relativePath: 'Shelf/one.cbz', localUri: null };
  const driveSource = { id: 'drive', name: 'Drive', kind: 'drive' };
  (useApp as jest.Mock).mockReturnValue({ items: [driveBook], sources: [driveSource], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (downloadAllBooksInFolder as jest.Mock).mockResolvedValue({ downloaded: 1, failed: 0, skipped: 0 });
  await mount();
  const list = renderer.root.findByType('flat-list' as unknown as React.ElementType);
  const action = list.props.ListHeaderComponent.props.folderAction;
  expect(action.disabled).toBe(false);
  await act(async () => { await action.onPress(); });
  expect(downloadAllBooksInFolder).toHaveBeenCalledWith([driveBook], 'drive', '', expect.any(Function));
  expect(list.props.ListHeaderComponent.props.downloadNotice).toEqual({
    message: 'folderDownloadComplete', loading: false, error: false,
  });
});

it('shows the library notification while a folder download is running', async () => {
  let finishDownload!: (result: { downloaded: number; failed: number; skipped: number }) => void;
  (useApp as jest.Mock).mockReturnValue({ items: [book], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (downloadAllBooksInFolder as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { finishDownload = resolve; }));
  await mount();
  let header = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;

  await act(async () => { header.props.folderAction.onPress(); });
  header = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;
  expect(header.props.downloadNotice).toEqual({ message: 'downloadFolderWorking', loading: true });

  await act(async () => {
    finishDownload({ downloaded: 1, failed: 0, skipped: 0 });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  header = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;
  expect(header.props.downloadNotice).toEqual({ message: 'folderDownloadComplete', loading: false, error: false });
});

it('allows the folder download option when the current Drive folder has a PDF', async () => {
  const drivePdf = { ...book, id: 'drive-pdf', sourceId: 'drive', sourceKind: 'drive', format: 'pdf', relativePath: 'Shelf/one.pdf', localUri: null };
  (useApp as jest.Mock).mockReturnValue({ items: [drivePdf], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  await mount();
  const list = renderer.root.findByType('flat-list' as unknown as React.ElementType);
  expect(list.props.ListHeaderComponent.props.folderAction.disabled).toBe(false);
});

it('disables the folder download option when the current Drive folder has no supported books', async () => {
  (useApp as jest.Mock).mockReturnValue({ items: [], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  await mount();
  const list = renderer.root.findByType('flat-list' as unknown as React.ElementType);
  expect(list.props.ListHeaderComponent.props.folderAction.disabled).toBe(true);
});

it('confirms and removes offline copies from the current Drive folder', async () => {
  const readyBook = { ...book, sourceId: 'drive', sourceKind: 'drive', downloadStatus: 'ready', localUri: 'file://download' };
  (useApp as jest.Mock).mockReturnValue({ items: [readyBook], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (confirmAction as jest.Mock).mockImplementation((_title, _body, _cancel, _remove, action) => action());
  (removeAllDownloadsInFolder as jest.Mock).mockResolvedValue({ removed: 1, failed: 0 });
  await mount();
  const header = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;

  expect(header.props.removeFolderAction.disabled).toBe(false);
  await act(async () => { header.props.removeFolderAction.onPress(); });

  expect(confirmAction).toHaveBeenCalledWith(
    'removeFolderDownloadsTitle', 'removeFolderDownloadsHint', 'cancel', 'removeDownload', expect.any(Function), true,
  );
  expect(removeAllDownloadsInFolder).toHaveBeenCalledWith([readyBook], 'drive', '', expect.any(Function));
  const updatedHeader = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;
  expect(updatedHeader.props.downloadNotice).toEqual({ message: 'folderDownloadsRemoved', loading: false, error: false });
});

it('shows a failure without opening a Drive book when its download fails', async () => {
  const driveBook = { ...book, sourceId: 'drive', sourceKind: 'drive', localUri: null };
  (useApp as jest.Mock).mockReturnValue({ items: [driveBook], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (startDownload as jest.Mock).mockRejectedValue(new Error('offline'));
  await mount();
  const card = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.renderItem({ item: driveBook });
  await act(async () => { await card.props.onPress(driveBook); });
  expect(router.push).not.toHaveBeenCalled();
  expect(renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent.props.downloadNotice).toEqual({ message: 'downloadFailed', loading: false, error: true });
});

it('keeps folder navigation while changing filters and returns to root on reset', async () => {
  const nested = { ...book, relativePath: 'Shelf/one.cbz', series: 'Saga', language: 'es' };
  (useApp as jest.Mock).mockReturnValue({ items: [nested], sources: [source], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'local', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  await mount();
  const list = () => renderer.root.findByType('flat-list' as unknown as React.ElementType);
  const header = () => list().props.ListHeaderComponent;
  expect(header().props.visibleFolders).toHaveLength(1);
  await act(async () => { header().props.onNavigate({ sourceId: 'local', path: 'Shelf' }); });
  expect(list().props.data).toEqual([nested]);
  const filters = () => renderer.root.findByType('filters' as unknown as React.ElementType);
  await act(async () => { filters().props.onStatusChange('finished'); });
  expect(list().props.ListEmptyComponent.props.body).toBe('noFilterResultsBody');
  expect(header().props.location.path).toBe('Shelf');
  await act(async () => { filters().props.onReset(); });
  expect(list().props.data).toEqual([nested]);
  await act(async () => { header().props.onFormatChange('all'); });
  expect(header().props.location.path).toBe('');
});

it('uses Android back to move up one library folder', async () => {
  mockPlatformOS = 'android';
  const nested = { ...book, relativePath: 'Shelf/Volume/one.cbz', series: 'Saga', language: 'es' };
  (useApp as jest.Mock).mockReturnValue({ items: [nested], sources: [source], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'local', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  await mount();

  await act(async () => { (useFocusEffect as jest.Mock).mock.calls[0][0](); });
  const header = () => renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent;
  await act(async () => { header().props.onNavigate({ sourceId: 'local', path: 'Shelf/Volume' }); });
  await act(async () => { (useFocusEffect as jest.Mock).mock.calls.at(-2)?.[0](); });
  let handled = false;
  await act(async () => { handled = mockHardwareBackPress?.() ?? false; });
  expect(handled).toBe(true);
  expect(header().props.location).toEqual({ sourceId: 'local', path: 'Shelf' });
  await act(async () => { (useFocusEffect as jest.Mock).mock.calls.at(-2)?.[0](); });
  await act(async () => { handled = mockHardwareBackPress?.() ?? false; });
  expect(handled).toBe(true);
  expect(header().props.location).toEqual({ sourceId: null, path: '' });
});

it('lets Android back continue when the library is at its root', async () => {
  mockPlatformOS = 'android';
  await mount();
  await act(async () => { (useFocusEffect as jest.Mock).mock.calls[0][0](); });

  let handled = true;
  await act(async () => { handled = mockHardwareBackPress?.() ?? true; });
  expect(handled).toBe(false);
});

it('does not open a Drive book when its download completes without a ready file', async () => {
  const driveBook = { ...book, sourceId: 'drive', sourceKind: 'drive', localUri: null };
  (useApp as jest.Mock).mockReturnValue({ items: [driveBook], sources: [{ id: 'drive', name: 'Drive', kind: 'drive' }], loading: false, error: null, refresh, sync,
    importFiles: jest.fn(), linkFolder: jest.fn(), mode: 'drive', changeLibraryMode: jest.fn(), clearError: jest.fn() });
  (startDownload as jest.Mock).mockResolvedValue(undefined);
  (getDownload as jest.Mock).mockResolvedValue({ status: 'paused', localUri: null });
  await mount();
  const card = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.renderItem({ item: driveBook });
  await act(async () => { await card.props.onPress(driveBook); });
  expect(router.push).not.toHaveBeenCalled();
  expect(renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListHeaderComponent.props.downloadNotice).toBeNull();
});

it.each([['drive', 'emptyDriveLibraryHint'], ['local', 'emptyLocalLibraryHint'], [null, 'emptyLibraryHint']] as const)(
  'shows the correct empty library hint for %s mode', async (mode, hint) => {
    (useApp as jest.Mock).mockReturnValue({ items: [], sources: [], loading: false, error: null, refresh, sync,
      importFiles: jest.fn(), linkFolder: jest.fn(), mode, changeLibraryMode: jest.fn(), clearError: jest.fn() });
    await mount();
    const empty = renderer.root.findByType('flat-list' as unknown as React.ElementType).props.ListEmptyComponent;
    expect(empty.props.body).toBe(hint);
  },
);
