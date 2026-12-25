import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { LibraryEmpty, LibraryHeader } from '../library-header';

jest.mock('expo-symbols', () => ({ SymbolView: 'symbol' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/library/library-cards', () => ({ FolderCard: 'folder-card' }));
jest.mock('@/components/readler-ui', () => ({ AppText: 'text', useReadlerTheme: () => ({ surface: 'white', surfaceVariant: 'gray', primary: 'green', onPrimary: 'white', primaryContainer: 'green', onPrimaryContainer: 'black', onSurface: 'black', onSurfaceVariant: 'gray', outline: 'black', outlineVariant: 'gray', danger: 'red' }) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Pressable: 'pressable', View: 'view', ScrollView: 'scroll', TextInput: 'input',
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));
const pressable = 'pressable' as unknown as React.ElementType;
const folderCard = 'folder-card' as unknown as React.ElementType;
let renderer: ReactTestRenderer;
const handlers = { onQueryChange: jest.fn(), onFormatChange: jest.fn(), onOpenFilters: jest.fn(), onRetry: jest.fn(), onClearError: jest.fn(), onDismissDownloadNotice: jest.fn(), onNavigate: jest.fn() };
const props = { query: 'book', format: 'cbz' as const, advancedFilterCount: 2, error: 'Offline', mode: 'drive' as const,
  coverLoadProgress: null,
  downloadNotice: { message: 'Downloading', loading: true }, location: { sourceId: null, path: '' }, breadcrumbParts: [],
  searching: true, visibleBookCount: 1, visibleFolders: [{ key: 'folder', name: 'Comics', sourceId: 'drive', path: 'Comics', itemCount: 2 }],
  sources: [{ id: 'drive', name: 'Drive', kind: 'drive' as const, rootRef: null, accountId: null, createdAt: '', lastScanAt: null }], folderWidth: 200, ...handlers };

beforeEach(() => { jest.clearAllMocks(); (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

it('provides search, format cycling, error recovery, and folder navigation', async () => {
  await act(async () => { renderer = create(<LibraryHeader {...props} />); });
  const controls = renderer.root.findAllByType(pressable);
  const byLabel = (label: string) => controls.find((entry) => entry.props.accessibilityLabel === label)!;
  await act(async () => {
    byLabel('clearSearch').props.onPress();
    byLabel('CBZ').props.onPress();
    byLabel('activeFilters').props.onPress();
    renderer.root.findByType(folderCard).props.onPress();
  });
  expect(handlers.onQueryChange).toHaveBeenCalledWith('');
  expect(handlers.onFormatChange).toHaveBeenCalledWith('epub');
  expect(handlers.onOpenFilters).toHaveBeenCalledTimes(1);
  expect(handlers.onNavigate).toHaveBeenCalledWith({ sourceId: 'drive', path: 'Comics' });
  expect(renderer.root.findByType(folderCard).props.sourceName).toBe('Drive');
  const alerts = renderer.root.findAllByType('view').filter((view) => view.props.accessibilityRole === 'alert');
  expect(alerts).toHaveLength(2);
});

it('shows accessible cover loading progress', async () => {
  await act(async () => { renderer = create(<LibraryHeader {...props} error={null} downloadNotice={null}
    coverLoadProgress={{ completed: 2, total: 5 }} />); });

  const progress = renderer.root.findAllByType('view').find((view) => view.props.accessibilityRole === 'progressbar');
  expect(progress?.props.accessibilityValue).toEqual({ min: 0, max: 5, now: 2 });
  expect(progress?.props.accessibilityLabel).toBe('loadingCovers');
});

it('shows only the current Drive folder action under Options and disables it when unavailable', async () => {
  const onDownload = jest.fn();
  await act(async () => { renderer = create(<LibraryHeader {...props} folderAction={{ disabled: true, loading: false, onPress: onDownload }} />); });
  const options = renderer.root.findAllByType(pressable).find((entry) => entry.props.accessibilityLabel === 'options')!;
  await act(async () => { options.props.onPress(); });
  const download = renderer.root.findAllByType(pressable).find((entry) => entry.props.accessibilityLabel === 'downloadAllBooks')!;
  expect(download.props.disabled).toBe(true);
  expect(JSON.stringify(renderer.toJSON())).toContain('downloadAllBooks');
  expect(onDownload).not.toHaveBeenCalled();
});

it('shows the offline copy removal action under Options and runs it when enabled', async () => {
  const onRemove = jest.fn();
  await act(async () => { renderer = create(<LibraryHeader {...props} removeFolderAction={{ disabled: false, loading: false, onPress: onRemove }} />); });
  const options = renderer.root.findAllByType(pressable).find((entry) => entry.props.accessibilityLabel === 'options')!;
  await act(async () => { options.props.onPress(); });
  const remove = renderer.root.findAllByType(pressable).find((entry) => entry.props.accessibilityLabel === 'removeFolderDownloads')!;
  expect(remove.props.disabled).toBe(false);
  await act(async () => { remove.props.onPress(); });
  expect(onRemove).toHaveBeenCalledTimes(1);
});

it('navigates breadcrumbs and shows a meaningful empty state', async () => {
  const actions = React.createElement('action');
  await act(async () => { renderer = create(<LibraryHeader {...props} query="" error={null} downloadNotice={null} searching={false}
    location={{ sourceId: 'drive', path: 'Comics/Series' }} breadcrumbParts={[{ name: 'Comics', path: 'Comics' }, { name: 'Series', path: 'Comics/Series' }]} />); });
  const crumbs = renderer.root.findAllByType(pressable).filter((entry) => entry.props.accessibilityLabel === 'openFolderNamed');
  expect(crumbs).toHaveLength(2);
  await act(async () => { crumbs[0].props.onPress(); crumbs[1].props.onPress(); });
  expect(handlers.onNavigate).toHaveBeenNthCalledWith(1, { sourceId: null, path: '' });
  expect(handlers.onNavigate).toHaveBeenNthCalledWith(2, { sourceId: 'drive', path: 'Comics' });
  await act(async () => { renderer.update(<LibraryEmpty icon={{ ios: 'book', android: 'book', web: 'book' }} title="No books" body="Add books" actions={actions} />); });
  expect(JSON.stringify(renderer.toJSON())).toContain('No books');
  expect(renderer.root.findByType('action' as unknown as React.ElementType)).toBeDefined();
});
