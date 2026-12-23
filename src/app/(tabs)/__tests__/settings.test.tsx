import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import SettingsScreen from '../settings';
import { useApp } from '@/state/app-provider';
import { signInToDrive, signOutDrive } from '@/services/drive';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn(), canLinkFolder: false }));
jest.mock('@/services/drive', () => ({ signInToDrive: jest.fn(), signOutDrive: jest.fn() }));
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
