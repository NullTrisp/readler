import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import DownloadsScreen from '../downloads';
import { router } from 'expo-router';
import { confirmAction } from '@/components/readler-ui';
import { cancelDownload, pauseDownload, removeDownload, resumeDownload, startDownload } from '@/services/downloads';
import { useApp } from '@/state/app-provider';

jest.mock('expo-router', () => ({ Redirect: 'redirect', router: { push: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  function FlatList({ data, renderItem, ...props }: { data: { id: string }[]; renderItem(arg: { item: unknown }): React.ReactNode }) {
    return React.createElement('flat-list', props, data.map((item) => React.createElement(React.Fragment, { key: item.id }, renderItem({ item }))));
  }
  return { FlatList, Pressable: 'pressable', View: 'view', StyleSheet: { create: (styles: unknown) => styles },
    Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
    TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) } };
});
jest.mock('@/components/readler-ui', () => ({ AppText: 'text', Button: 'button', Card: 'card', EmptyState: 'empty-state', Screen: 'screen', confirmAction: jest.fn(), useReadlerTheme: () => ({ surface: 'white', danger: 'red', surfaceVariant: 'gray', primary: 'green', outlineVariant: 'gray' }) }));
jest.mock('@/components/library/book-cover', () => ({ BookCover: 'book-cover' }));
jest.mock('@/services/downloads', () => ({ cancelDownload: jest.fn(), pauseDownload: jest.fn(), removeDownload: jest.fn(), resumeDownload: jest.fn(), startDownload: jest.fn() }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn() }));

const refresh = jest.fn();
const item = { id: 'one', title: 'Book', format: 'cbz', sourceKind: 'drive', sourceId: 'drive', relativePath: 'book.cbz', status: 'reading', progress: 0.4, downloadStatus: 'downloading', downloadProgress: 0.4, localUri: null };
let renderer: ReactTestRenderer;
const button = (label: string) => renderer.root.findAllByType('button').find((entry) => entry.props.children === label)!;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [item], refresh });
  refresh.mockResolvedValue(undefined);
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });
async function mount() { await act(async () => { renderer = create(<DownloadsScreen />); });
  const folder = renderer.root.findAllByType('pressable' as unknown as React.ElementType).find((entry) => entry.props.accessibilityState?.expanded === false);
  if (folder) await act(async () => { folder.props.onPress(); });
}

it('shows download progress and pauses active transfers', async () => {
  (pauseDownload as jest.Mock).mockResolvedValue(undefined);
  await mount();
  const progress = renderer.root.findAllByType('view').find((view) => view.props.accessibilityRole === 'progressbar');
  expect(progress!.props.accessibilityValue.now).toBe(40);
  await act(async () => { button('pause').props.onPress(); });
  expect(pauseDownload).toHaveBeenCalledWith('one');
  expect(refresh).toHaveBeenCalled();
});

it.each([['resume', resumeDownload], ['cancel', cancelDownload]] as const)('handles paused downloads with %s', async (action, service) => {
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [{ ...item, downloadStatus: 'paused' }], refresh });
  (service as jest.Mock).mockResolvedValue(undefined);
  await mount();
  await act(async () => { button(action).props.onPress(); });
  if (action === 'resume') expect(service).toHaveBeenCalledWith(expect.objectContaining({ id: 'one' }), expect.any(Function));
  else expect(service).toHaveBeenCalledWith('one');
  expect(refresh).toHaveBeenCalled();
});

it.each([['resume', resumeDownload, 'paused'], ['retry', startDownload, 'error']] as const)(
  'allows pausing an ongoing %s transfer', async (action, service, status) => {
    let finish!: () => void;
    (service as jest.Mock).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    (pauseDownload as jest.Mock).mockImplementation(async () => { finish(); });
    (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [{ ...item, downloadStatus: status }], refresh });
    await mount();
    await act(async () => { button(action).props.onPress(); });
    (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [item], refresh });
    await act(async () => { renderer.update(<DownloadsScreen />); });
    expect(button('pause').props.loading).toBeFalsy();
    expect(button('pause').props.disabled).toBeFalsy();
    await act(async () => { button('pause').props.onPress(); });
    expect(pauseDownload).toHaveBeenCalledWith('one');
  },
);

it('retries failed downloads and exposes action errors', async () => {
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [{ ...item, downloadStatus: 'error' }], refresh });
  (startDownload as jest.Mock).mockRejectedValue(new Error('offline'));
  await mount();
  await act(async () => { button('retry').props.onPress(); });
  expect(startDownload).toHaveBeenCalledWith(expect.objectContaining({ id: 'one' }), expect.any(Function));
  const list = renderer.root.findByType('flat-list' as unknown as React.ElementType);
  expect(list.props.ListHeaderComponent.props.accessibilityRole).toBe('alert');
  expect(refresh).toHaveBeenCalled();
});

it('opens an offline book and asks before removing its download', async () => {
  const ready = { ...item, downloadStatus: 'ready', localUri: 'file://book' };
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', items: [ready], refresh });
  (removeDownload as jest.Mock).mockResolvedValue(undefined);
  await mount();
  const open = renderer.root.findAllByType('pressable' as unknown as React.ElementType).find((entry) => entry.props.accessibilityHint === 'openBookHint')!;
  await act(async () => { open.props.onPress(); button('removeDownload').props.onPress(); });
  expect(router.push).toHaveBeenCalledWith({ pathname: '/reader', params: { id: 'one' } });
  expect(removeDownload).not.toHaveBeenCalled();
  await act(async () => { (confirmAction as jest.Mock).mock.calls[0][4](); });
  expect(removeDownload).toHaveBeenCalledWith(ready);
});

it('redirects local mode away from Drive downloads', async () => {
  (useApp as jest.Mock).mockReturnValue({ mode: 'local', items: [item], refresh });
  await mount();
  expect(renderer.root.findByType('redirect' as unknown as React.ElementType).props.href).toBe('/(tabs)');
});

it('starts folders collapsed and reveals cover and reading progress when expanded', async () => {
  await act(async () => { renderer = create(<DownloadsScreen />); });
  expect(renderer.root.findAllByType('book-cover' as unknown as React.ElementType)).toHaveLength(0);
  const folder = renderer.root.findByType('pressable' as unknown as React.ElementType);
  expect(folder.props.accessibilityState.expanded).toBe(false);
  await act(async () => { folder.props.onPress(); });
  expect(renderer.root.findAllByType('book-cover' as unknown as React.ElementType)).toHaveLength(1);
  expect(renderer.root.findAllByType('text' as unknown as React.ElementType).some((entry) => Array.isArray(entry.props.children) && entry.props.children.includes('progress'))).toBe(true);
});
