import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ReaderScreen from '../reader';
import { getLibraryItem, getProgress, getSetting, listBookmarks, saveProgress, setSetting, toggleBookmark, updateItemMetadata } from '@/data/repository';
import { confirmAction } from '@/components/readler-ui';
import { router } from 'expo-router';
import { startDownload } from '@/services/downloads';
import { syncReadingState } from '@/services/sync';
import { materializeLocalItem } from '@/services/local-source';
import { useApp } from '@/state/app-provider';

const mockSeek = jest.fn();
const mockNext = jest.fn(() => true);
const mockPrevious = jest.fn(() => true);
const mockT = (key: string) => key;
const mockWithTiming = jest.fn((value: number, _config?: unknown) => value);
const mockSharedAssignments: number[] = [];
let mockReduceMotion = false;
jest.mock('expo-router', () => ({ router: { canGoBack: () => false, replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'one' }) }));
jest.mock('expo-status-bar', () => ({ StatusBar: 'status-bar' }));
jest.mock('expo-symbols', () => ({ SymbolView: 'symbol' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Alert: { alert: jest.fn() }, AppState: { addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  Pressable: 'pressable', View: 'view', StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'safe-area' }));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'animated-view' },
  Easing: { out: (value: unknown) => value, cubic: 'cubic' },
  useAnimatedStyle: (factory: () => unknown) => factory(),
  useReducedMotion: () => mockReduceMotion,
  useSharedValue: (initial: number) => {
    let value = initial;
    return {
      get: () => value,
      set: (next: number) => { value = next; mockSharedAssignments.push(next); },
    };
  },
  withTiming: (value: number, config: unknown) => mockWithTiming(value, config),
}));
jest.mock('@/components/readler-ui', () => ({ AppText: 'text', Loading: 'loading', confirmAction: jest.fn(), palette: { green300: 'green', green800: 'green' } }));
jest.mock('@/data/repository', () => ({ getLibraryItem: jest.fn(), getProgress: jest.fn(), getSetting: jest.fn(), listBookmarks: jest.fn(), saveProgress: jest.fn(), setSetting: jest.fn(), toggleBookmark: jest.fn(), updateItemMetadata: jest.fn() }));
jest.mock('@/services/local-source', () => ({ materializeLocalItem: jest.fn() }));
jest.mock('@/services/downloads', () => ({ startDownload: jest.fn() }));
jest.mock('@/services/sync', () => ({ syncReadingState: jest.fn() }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn() }));
jest.mock('@/readers/cbz-reader', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { CbzReader: React.forwardRef(function MockCbzReader(props: object, ref: React.ForwardedRef<unknown>) {
    React.useImperativeHandle(ref, () => ({ seek: mockSeek, next: mockNext, previous: mockPrevious }));
    return React.createElement('cbz-reader', props);
  }) };
});
jest.mock('@/readers/epub-reader', () => ({ EpubReader: 'epub-reader' }));
jest.mock('@/readers/pdf-reader', () => ({ PdfReader: 'pdf-reader' }));

const book = { id: 'one', title: 'Book', format: 'cbz', sourceKind: 'web-import', localUri: 'file://book' };
const locator = { kind: 'page', index: 3, total: 10 };
const refresh = jest.fn();
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  mockSharedAssignments.length = 0;
  mockReduceMotion = false;
  mockNext.mockReturnValue(true);
  mockPrevious.mockReturnValue(true);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (useApp as jest.Mock).mockReturnValue({ mode: 'local', ready: true, items: [book], sources: [], refresh });
  (getLibraryItem as jest.Mock).mockResolvedValue(book);
  (getProgress as jest.Mock).mockResolvedValue({ locator, percent: 0.3 });
  (getSetting as jest.Mock).mockResolvedValue('ltr');
  (listBookmarks as jest.Mock).mockResolvedValue([]);
  (materializeLocalItem as jest.Mock).mockResolvedValue('file://book');
  (saveProgress as jest.Mock).mockResolvedValue(undefined);
  (setSetting as jest.Mock).mockResolvedValue(undefined);
  refresh.mockResolvedValue(undefined);
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); jest.useRealTimers(); });
async function mount() { await act(async () => { renderer = create(<ReaderScreen />); }); }
function control(label: string) { return renderer.root.findAllByType('pressable' as unknown as React.ElementType).find((entry) => entry.props.accessibilityLabel === label)!; }

it('restores reading position and saves changes when leaving', async () => {
  await mount();
  const reader = renderer.root.findByType('cbz-reader' as unknown as React.ElementType);
  expect(reader.props.initialLocator).toEqual(locator);
  expect(control('positionSlider').props.accessibilityValue.now).toBe(30);
  const next = { kind: 'page', index: 4, total: 10 };
  await act(async () => { reader.props.onLocation(next, 0.4); });
  expect(control('positionSlider').props.accessibilityValue.now).toBe(40);
  await act(async () => renderer.unmount());
  expect(saveProgress).toHaveBeenCalledWith(book, next, 0.4);
});

it('bookmarks the visible position and changes reading direction', async () => {
  (toggleBookmark as jest.Mock).mockResolvedValue(true);
  await mount();
  await act(async () => { control('bookmark').props.onPress(); });
  expect(toggleBookmark).toHaveBeenCalledWith(book, locator);
  expect(control('unbookmark').props.accessibilityState.selected).toBe(true);
  await act(async () => { control('bookOptions').props.onPress(); });
  await act(async () => { control('ltr').props.onPress(); });
  expect(setSetting).toHaveBeenCalledWith('direction:one', 'rtl');
  expect(renderer.root.findByType('cbz-reader' as unknown as React.ElementType).props.rtl).toBe(true);
});

it.each(['cbz', 'epub', 'pdf'] as const)('passes per-file reading direction to the %s reader', async (format) => {
  const formattedBook = { ...book, format };
  (getLibraryItem as jest.Mock).mockResolvedValue(formattedBook);
  await mount();
  await act(async () => { control('bookOptions').props.onPress(); });
  await act(async () => { control('ltr').props.onPress(); });
  expect(setSetting).toHaveBeenCalledWith('direction:one', 'rtl');
  const readerType = format === 'cbz' ? 'cbz-reader' : format === 'epub' ? 'epub-reader' : 'pdf-reader';
  expect(renderer.root.findByType(readerType as unknown as React.ElementType).props.rtl).toBe(true);
  await act(async () => { control('bookOptions').props.onPress(); });
  await act(async () => { control('rtl').props.onPress(); });
  expect(setSetting).toHaveBeenLastCalledWith('direction:one', 'ltr');
  expect(renderer.root.findByType(readerType as unknown as React.ElementType).props.rtl).toBe(false);
});

it('closes the book options menu when tapping outside it', async () => {
  await mount();
  await act(async () => { control('bookOptions').props.onPress(); });
  expect(control('bookOptions').props.accessibilityState.expanded).toBe(true);
  await act(async () => { control('closeBookOptions').props.onPress(); });
  expect(control('bookOptions').props.accessibilityState.expanded).toBe(false);
  expect(renderer.root.findAllByType('pressable' as unknown as React.ElementType).some((entry) => entry.props.accessibilityLabel === 'ltr')).toBe(false);
});

it('seeks with accessibility actions and moves pages', async () => {
  await mount();
  await act(async () => { control('positionSlider').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); });
  expect(mockSeek).toHaveBeenCalledWith(0.35);
  await act(async () => { control('next').props.onPress(); control('previous').props.onPress(); });
  expect(mockNext).toHaveBeenCalledTimes(1);
  expect(mockPrevious).toHaveBeenCalledTimes(1);
});

it('animates both page directions and reduces motion when requested', async () => {
  await mount();
  const reader = renderer.root.findByType('cbz-reader' as unknown as React.ElementType);
  const next = { kind: 'page', index: 4, total: 10 };
  await act(async () => { reader.props.onLocation(next, 0.4); });
  expect(mockWithTiming).toHaveBeenLastCalledWith(0, { duration: 180, easing: 'cubic' });
  expect(mockSharedAssignments.slice(-2)).toEqual([24, 0]);
  await act(async () => { reader.props.onLocation({ kind: 'page', index: 3, total: 10 }, 0.3); });
  expect(mockSharedAssignments.slice(-2)).toEqual([-24, 0]);

  await act(async () => renderer.unmount());
  mockReduceMotion = true;
  await mount();
  const reducedMotionReader = renderer.root.findByType('cbz-reader' as unknown as React.ElementType);
  await act(async () => { reducedMotionReader.props.onLocation({ kind: 'page', index: 4, total: 10 }, 0.4); });
  expect(mockWithTiming).toHaveBeenLastCalledWith(0, { duration: 0, easing: 'cubic' });
});

it('shows a recovery screen when the file is unavailable', async () => {
  (materializeLocalItem as jest.Mock).mockRejectedValue(new Error('File unavailable'));
  await mount();
  const alert = renderer.root.findAllByType('view').find((entry) => entry.props.accessibilityRole === 'alert');
  expect(alert).toBeDefined();
  expect(JSON.stringify(renderer.toJSON())).toContain('File unavailable');
  expect(control('back')).toBeDefined();
});

it('does not open a book from the inactive library', async () => {
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', ready: true, items: [book], sources: [], refresh });
  await mount();
  expect(JSON.stringify(renderer.toJSON())).toContain('inactiveLibraryItem');
  expect(materializeLocalItem).not.toHaveBeenCalled();
});

it('opens and downloads the next Drive book when the reader reaches its end', async () => {
  jest.useFakeTimers();
  const driveBook = { ...book, sourceKind: 'drive', sourceId: 'drive', relativePath: 'Book.cbz' };
  const nextBook = { ...driveBook, id: 'two', title: 'Book 2', relativePath: 'Book 2.cbz', localUri: null };
  const drive = { id: 'drive', kind: 'drive' };
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', ready: true, items: [driveBook, nextBook], sources: [drive], refresh });
  (getLibraryItem as jest.Mock).mockResolvedValue(driveBook);
  (startDownload as jest.Mock).mockResolvedValue(undefined);
  (syncReadingState as jest.Mock).mockResolvedValue(undefined);
  mockNext.mockReturnValue(false);
  await mount();
  await act(async () => { control('next').props.onPress(); await Promise.resolve(); });
  expect(confirmAction).not.toHaveBeenCalled();
  expect(saveProgress).toHaveBeenCalledWith(driveBook, locator, 0.3);
  expect(startDownload).toHaveBeenCalledWith(nextBook);
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/reader', params: { id: 'two' } });
});

it('updates extracted metadata and can hide and restore the reader controls', async () => {
  (updateItemMetadata as jest.Mock).mockResolvedValue(undefined);
  await mount();
  const reader = renderer.root.findByType('cbz-reader' as unknown as React.ElementType);
  await act(async () => { reader.props.onMetadata({ title: 'Updated' }); });
  expect(updateItemMetadata).toHaveBeenCalledWith('one', { title: 'Updated' });
  expect(refresh).toHaveBeenCalled();
  await act(async () => { reader.props.onToggleControls(); });
  expect(renderer.root.findAllByType('pressable' as unknown as React.ElementType)).toHaveLength(0);
  await act(async () => { reader.props.onToggleControls(); });
  expect(control('back')).toBeDefined();
});
