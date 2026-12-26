import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import SettingsScreen from '../settings';
import { useApp } from '@/state/app-provider';
import { signInToDrive, signOutDrive } from '@/services/drive';
import { confirmAction } from '@/components/readler-ui';
import { deleteAllSynchronizedData, deleteLocalAndSynchronizedData } from '@/services/sync';
import { router } from 'expo-router';
import { getSetting, setSetting } from '@/data/repository';
import { trimCoverCache } from '@/services/drive-cover';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn(), canLinkFolder: false }));
jest.mock('@/services/drive', () => ({ signInToDrive: jest.fn(), signOutDrive: jest.fn() }));
jest.mock('@/data/repository', () => ({ getSetting: jest.fn(async () => '256'), setSetting: jest.fn(async () => undefined) }));
jest.mock('@/services/drive-cover', () => ({ trimCoverCache: jest.fn(async () => undefined) }));
jest.mock('@/services/sync', () => ({ deleteAllSynchronizedData: jest.fn(), deleteLocalAndSynchronizedData: jest.fn() }));
jest.mock('@/components/readler-ui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const component = (type: string) => function MockComponent({ children, ...props }: { children?: React.ReactNode }) {
    return React.createElement(type, props, children);
  };
  return {
    AppText: component('text'), Button: component('button'), Card: component('card'), Screen: component('screen'),
    confirmAction: jest.fn(), useReadlerTheme: () => ({ outlineVariant: 'gray', danger: 'red' }),
  };
});

const sync = jest.fn();
let renderer: ReactTestRenderer;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (useApp as jest.Mock).mockReturnValue({
    mode: 'drive', sources: [{ id: 'source', kind: 'drive', accountId: 'expected', name: 'Books', lastScanAt: null }],
    importFiles: jest.fn(), linkFolder: jest.fn(), changeLibraryMode: jest.fn(), disconnectSource: jest.fn(),
    sync, refresh: jest.fn(), loading: false,
  });
  sync.mockResolvedValue(undefined);
});

afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

async function reconnect() {
  await act(async () => { renderer = create(<SettingsScreen />); });
  const button = renderer.root.findAllByType('button').find((entry) => entry.props.children === 'driveReconnect');
  if (!button) throw new Error('Reconnect button not found');
  await act(async () => { await button.props.onPress(); });
}

test('reconnects the linked account and synchronizes its library', async () => {
  (signInToDrive as jest.Mock).mockResolvedValue({ user: { id: 'expected' } });
  await reconnect();
  expect(sync).toHaveBeenCalledTimes(1);
  expect(signOutDrive).not.toHaveBeenCalled();
  expect(JSON.stringify(renderer.toJSON())).toContain('driveReconnected');
});

test('rejects a different account without synchronizing', async () => {
  (signInToDrive as jest.Mock).mockResolvedValue({ user: { id: 'other' } });
  await reconnect();
  expect(signOutDrive).toHaveBeenCalledWith(false);
  expect(sync).not.toHaveBeenCalled();
  expect(JSON.stringify(renderer.toJSON())).toContain('driveWrongAccount');
});

test('allows cancelled sign-in without changing the library', async () => {
  (signInToDrive as jest.Mock).mockResolvedValue(null);
  await reconnect();
  expect(sync).not.toHaveBeenCalled();
  expect(signOutDrive).not.toHaveBeenCalled();
});

test('requires confirmation before switching libraries or removing a source', async () => {
  const changeLibraryMode = jest.fn();
  const disconnectSource = jest.fn();
  const source = { id: 'source', kind: 'drive', accountId: 'expected', name: 'Books', lastScanAt: null };
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', sources: [source], changeLibraryMode, disconnectSource, sync, refresh: jest.fn(), loading: false });
  await act(async () => { renderer = create(<SettingsScreen />); });
  const button = (label: string) => renderer.root.findAllByType('button').find((entry) => entry.props.children === label)!;
  await act(async () => { button('switchToLocal').props.onPress(); button('remove').props.onPress(); });
  expect(changeLibraryMode).not.toHaveBeenCalled();
  expect(disconnectSource).not.toHaveBeenCalled();
  await act(async () => { (confirmAction as jest.Mock).mock.calls[0][4](); (confirmAction as jest.Mock).mock.calls[1][4](); });
  expect(changeLibraryMode).toHaveBeenCalledWith('local');
  expect(disconnectSource).toHaveBeenCalledWith(source);
});

test('deletes synchronized data only after confirmation and reports the result', async () => {
  (deleteAllSynchronizedData as jest.Mock).mockResolvedValue(2);
  await act(async () => { renderer = create(<SettingsScreen />); });
  const button = renderer.root.findAllByType('button').find((entry) => entry.props.children === 'deleteSync')!;
  await act(async () => { button.props.onPress(); });
  expect(deleteAllSynchronizedData).not.toHaveBeenCalled();
  await act(async () => { (confirmAction as jest.Mock).mock.calls[0][4](); });
  expect(deleteAllSynchronizedData).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(renderer.toJSON())).toContain('syncDataDeleted');
});

test('refreshes after confirmed deletion of local and synchronized reading data', async () => {
  const refresh = jest.fn().mockResolvedValue(undefined);
  (useApp as jest.Mock).mockReturnValue({ mode: 'drive', sources: [{ id: 'source', kind: 'drive', accountId: 'expected', name: 'Books', lastScanAt: null }],
    changeLibraryMode: jest.fn(), disconnectSource: jest.fn(), sync, refresh, loading: false });
  (deleteLocalAndSynchronizedData as jest.Mock).mockResolvedValue(1);
  await act(async () => { renderer = create(<SettingsScreen />); });
  const button = renderer.root.findAllByType('button').find((entry) => entry.props.children === 'deleteAllReadingData')!;
  await act(async () => { button.props.onPress(); (confirmAction as jest.Mock).mock.calls[0][4](); });
  expect(deleteLocalAndSynchronizedData).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(renderer.toJSON())).toContain('allReadingDataDeleted');
});

test('loads the saved cover cache limit and trims the cache when the limit changes', async () => {
  (getSetting as jest.Mock).mockResolvedValue('128');
  await act(async () => { renderer = create(<SettingsScreen />); });
  const cacheButtons = renderer.root.findAllByType('button').filter((entry) => entry.props.children === 'coverCacheOption');
  expect(cacheButtons.map((entry) => entry.props.secondary)).toEqual([true, false, true, true]);
  await act(async () => { cacheButtons[0].props.onPress(); await Promise.resolve(); });
  expect(setSetting).toHaveBeenCalledWith('coverCacheLimitMb', '64');
  expect(trimCoverCache).toHaveBeenCalledWith(64);
});

test('returns to Drive sign-in after signing out', async () => {
  (signOutDrive as jest.Mock).mockResolvedValue(true);
  await act(async () => { renderer = create(<SettingsScreen />); });
  const button = renderer.root.findAllByType('button').find((entry) => entry.props.children === 'signOut')!;
  await act(async () => { button.props.onPress(); });
  expect(signOutDrive).toHaveBeenCalledWith(false);
  expect(router.push).toHaveBeenCalledWith('/drive');
});
