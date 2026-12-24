import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LibraryItem } from '@/domain/models';
import { BookCard, FolderCard } from '../library-cards';
import { FilterAndSortModal } from '../filter-and-sort-modal';
import { uniqueMetadata } from '../library-screen';

jest.mock('expo-symbols', () => ({ SymbolView: 'symbol' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/library/book-cover', () => ({ BookCover: 'book-cover' }));
jest.mock('@/components/readler-ui', () => ({ AppText: 'text', Button: 'button', useReadlerTheme: () => ({
  surface: 'white', surfaceVariant: 'gray', primary: 'green', primaryContainer: 'green', onPrimaryContainer: 'black', onSurface: 'black', onSurfaceVariant: 'gray', outline: 'black', outlineVariant: 'gray',
}) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', Pressable: 'pressable', View: 'view', Modal: 'modal', ScrollView: 'scroll',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, absoluteFill: {} },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
  useWindowDimensions: () => ({ width: 900, height: 800 }),
}));
const pressable = 'pressable' as unknown as React.ElementType;
let renderer: ReactTestRenderer;
beforeEach(() => { (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

it('exposes folder names and book counts with an open action', async () => {
  const open = jest.fn();
  await act(async () => { renderer = create(<FolderCard width={200} name="Comics" sourceName="Drive" count={3} onPress={open} />); });
  const card = renderer.root.findByType(pressable);
  expect(card.props.accessibilityLabel).toBe('Comics, Drive, folderBookCount');
  await act(async () => { card.props.onPress(); });
  expect(open).toHaveBeenCalledTimes(1);
});

it('exposes progress, reading status, and opening state on book cards', async () => {
  const open = jest.fn().mockResolvedValue(undefined);
  const item = { id: 'one', title: 'Book', format: 'cbz', relativePath: 'Shelf/book.cbz', progress: 0.6, status: 'reading', author: 'Writer' } as LibraryItem;
  await act(async () => { renderer = create(<BookCard item={item} width={160} showPath opening disabled={false} onPress={open} />); });
  const card = renderer.root.findByType(pressable);
  expect(card.props.accessibilityLabel).toContain('Book, Writer, CBZ');
  expect(card.props.accessibilityValue.now).toBe(60);
  expect(card.props.accessibilityState).toEqual({ busy: true, disabled: false });
  await act(async () => { card.props.onPress(); });
  expect(open).toHaveBeenCalledWith(item);
});

it('lets readers change sort, status, series, and language filters', async () => {
  const onSortChange = jest.fn(); const onStatusChange = jest.fn(); const onSeriesChange = jest.fn(); const onLanguageChange = jest.fn();
  const onReset = jest.fn(); const onClose = jest.fn();
  await act(async () => { renderer = create(<FilterAndSortModal visible status="unread" series="all" language="all" sort="title"
    seriesOptions={['Saga']} languageOptions={['es']} onStatusChange={onStatusChange} onSeriesChange={onSeriesChange}
    onLanguageChange={onLanguageChange} onSortChange={onSortChange} onReset={onReset} onClose={onClose} />); });
  const chips = renderer.root.findAllByType(pressable);
  const chip = (label: string) => chips.find((element) => element.findAllByType('text').some((text) => text.props.children === label))!;
  expect(chip('unread').props.accessibilityState.selected).toBe(true);
  await act(async () => { chip('sortAuthor').props.onPress(); chip('finished').props.onPress(); chip('Saga').props.onPress(); chip('ES').props.onPress(); });
  expect(onSortChange).toHaveBeenCalledWith('author');
  expect(onStatusChange).toHaveBeenCalledWith('finished');
  expect(onSeriesChange).toHaveBeenCalledWith('Saga');
  expect(onLanguageChange).toHaveBeenCalledWith('es');
  renderer.root.findAllByType('button').find((button) => button.props.children === 'resetFilters')!.props.onPress();
  renderer.root.findAllByType('button').find((button) => button.props.children === 'done')!.props.onPress();
  expect(onReset).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('deduplicates and sorts available metadata values', () => {
  expect(uniqueMetadata([' Z ', null, 'A', '', 'A'])).toEqual(['A', 'Z']);
});

it('refreshes memoized book cards when visible reading or download state changes', () => {
  const item = { id: 'one', updatedAt: '2026', localUri: null, downloadStatus: 'none', downloadProgress: 0,
    status: 'unread', progress: 0 } as LibraryItem;
  const props = { item, width: 160, sourceName: 'Library', showPath: false, opening: false, disabled: false, onPress: jest.fn() };
  const compare = (BookCard as unknown as { compare: (previous: typeof props, next: typeof props) => boolean }).compare;
  expect(compare(props, { ...props, item: { ...item } })).toBe(true);
  for (const change of [
    { id: 'two' }, { updatedAt: '2027' }, { localUri: 'file://book' }, { downloadStatus: 'ready' },
    { downloadProgress: 0.5 }, { status: 'reading' }, { progress: 0.5 },
  ]) expect(compare(props, { ...props, item: { ...item, ...change } as LibraryItem })).toBe(false);
  for (const change of [
    { width: 200 }, { sourceName: 'Drive' }, { showPath: true }, { opening: true },
    { disabled: true }, { onPress: jest.fn() },
  ]) expect(compare(props, { ...props, ...change })).toBe(false);
});
