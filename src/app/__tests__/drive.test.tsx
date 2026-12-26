import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import DriveScreen from '../drive';
import { isGoogleConfigured, listDriveFolders, restoreDriveSession, signInToDrive } from '@/services/drive';
import { useApp } from '@/state/app-provider';

jest.mock('expo-symbols', () => ({ SymbolView: 'symbol' }));
jest.mock('expo-router', () => ({ Redirect: 'redirect' }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native', () => ({
  ActivityIndicator: 'activity', FlatList: 'flat-list', Pressable: 'pressable', View: 'view',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  Platform: { OS: 'ios', select: (values: Record<string, unknown>) => values.ios ?? values.native ?? values.default },
  TurboModuleRegistry: { get: () => null, getEnforcing: () => ({}) },
}));
jest.mock('@/components/readler-ui', () => ({
  AppText: 'text', Button: 'button', Card: 'card', EmptyState: 'empty-state', Screen: 'screen',
  useReadlerTheme: () => ({ primary: 'green', surface: 'white', danger: 'red', primaryContainer: 'green', onPrimary: 'white', onPrimaryContainer: 'black', surfaceVariant: 'gray', onSurfaceVariant: 'black' }),
}));
jest.mock('@/services/drive', () => ({ isGoogleConfigured: jest.fn(), listDriveFolders: jest.fn(), restoreDriveSession: jest.fn(), signInToDrive: jest.fn() }));
jest.mock('@/state/app-provider', () => ({ useApp: jest.fn() }));

const connectDrive = jest.fn();
const user = { user: { id: 'account', name: 'Reader', email: 'reader@example.com' } };
const folder = { id: 'folder', name: 'Comics' };
let renderer: ReactTestRenderer;
const listType = 'flat-list' as unknown as React.ElementType;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (useApp as jest.Mock).mockReturnValue({ connectDrive, loading: false, mode: 'drive', ready: true });
  (isGoogleConfigured as jest.Mock).mockReturnValue(true);
  (restoreDriveSession as jest.Mock).mockResolvedValue(user);
  (listDriveFolders as jest.Mock).mockResolvedValue([folder]);
  connectDrive.mockResolvedValue(undefined);
});
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });
async function mount() { await act(async () => { renderer = create(<DriveScreen />); }); }

it('restores a session and connects the folder the user chooses', async () => {
  await mount();
  expect(listDriveFolders).toHaveBeenCalledWith('root');
  const entry = renderer.root.findByType(listType).props.renderItem({ item: folder });
  await act(async () => { entry.props.onPress(); });
  expect(listDriveFolders).toHaveBeenCalledWith('folder');
  const choose = renderer.root.findAllByType('button').find((button) => button.props.children === 'chooseFolder');
  expect(choose).toBeDefined();
  await act(async () => { choose!.props.onPress(); });
  expect(connectDrive).toHaveBeenCalledWith(folder, 'account');
});

it('returns to the parent folder without changing the selected account', async () => {
  await mount();
  const entry = renderer.root.findByType(listType).props.renderItem({ item: folder });
  await act(async () => { entry.props.onPress(); });
  const back = renderer.root.findAllByType('pressable' as unknown as React.ElementType).find((entry) => entry.props.accessibilityLabel === 'goToParentFolder');
  await act(async () => { back!.props.onPress(); });
  expect(listDriveFolders).toHaveBeenLastCalledWith('root');
  expect(connectDrive).not.toHaveBeenCalled();
});

it('shows sign-in failures without connecting a folder', async () => {
  (restoreDriveSession as jest.Mock).mockResolvedValue(null);
  (signInToDrive as jest.Mock).mockRejectedValue(new Error('Sign-in failed'));
  await mount();
  const empty = renderer.root.findByType('empty-state' as unknown as React.ElementType);
  const action = empty.props.action;
  const button = action.props.children[1];
  await act(async () => { button.props.onPress(); });
  expect(renderer.root.findByType('empty-state' as unknown as React.ElementType).props.action.props.children[0].props.children[1].props.children).toBe('Sign-in failed');
  expect(connectDrive).not.toHaveBeenCalled();
});

it('blocks folder browsing while local mode is active', async () => {
  (useApp as jest.Mock).mockReturnValue({ connectDrive, loading: false, mode: 'local', ready: true });
  await mount();
  expect(renderer.root.findByType('redirect' as unknown as React.ElementType).props.href).toBe('/(tabs)/settings');
});

it('keeps the previous folder when navigation fails', async () => {
  (listDriveFolders as jest.Mock).mockResolvedValueOnce([folder]).mockRejectedValueOnce(new Error('Network unavailable'));
  await mount();
  const entry = renderer.root.findByType(listType).props.renderItem({ item: folder });
  await act(async () => { entry.props.onPress(); });
  expect(renderer.root.findByType(listType).props.data).toEqual([folder]);
  expect(renderer.root.findAllByType('view').some((view) => view.props.accessibilityRole === 'alert')).toBe(true);
  expect(renderer.root.findAllByType('button').some((entry) => entry.props.children === 'chooseFolder')).toBe(false);
  expect(connectDrive).not.toHaveBeenCalled();
});

it('reports connection failures and retains the selected folder for retry', async () => {
  connectDrive.mockRejectedValueOnce(new Error('Could not connect'));
  await mount();
  const entry = renderer.root.findByType(listType).props.renderItem({ item: folder });
  await act(async () => { entry.props.onPress(); });
  const choose = renderer.root.findAllByType('button').find((entry) => entry.props.children === 'chooseFolder')!;
  await act(async () => { choose.props.onPress(); });
  expect(connectDrive).toHaveBeenCalledWith(folder, 'account');
  expect(renderer.root.findAllByType('view').some((view) => view.props.accessibilityRole === 'alert')).toBe(true);
  expect(renderer.root.findAllByType('button').some((entry) => entry.props.children === 'chooseFolder')).toBe(true);
});

it('shows cover progress during the first Drive folder scan', async () => {
  (useApp as jest.Mock).mockReturnValue({
    connectDrive, loading: true, coverLoadProgress: { completed: 2, total: 6 }, mode: 'drive', ready: true,
  });
  await mount();

  const progress = renderer.root.findAllByType('view' as unknown as React.ElementType)
    .find((entry) => entry.props.accessibilityRole === 'progressbar');
  expect(progress?.props.accessibilityLabel).toBe('loadingCovers');
  expect(progress?.props.accessibilityValue).toEqual({ min: 0, max: 6, now: 2 });
});

it('shows configuration guidance without starting authentication', async () => {
  (isGoogleConfigured as jest.Mock).mockReturnValue(false);
  await mount();
  const empty = renderer.root.findByType('empty-state' as unknown as React.ElementType);
  expect(empty.props.body).toBe('googleNotConfigured');
  expect(restoreDriveSession).not.toHaveBeenCalled();
});

it('allows a cancelled sign-in without opening or selecting a folder', async () => {
  (restoreDriveSession as jest.Mock).mockResolvedValue(null);
  (signInToDrive as jest.Mock).mockResolvedValue(null);
  await mount();
  const empty = renderer.root.findByType('empty-state' as unknown as React.ElementType);
  await act(async () => { empty.props.action.props.children[1].props.onPress(); });
  expect(signInToDrive).toHaveBeenCalledTimes(1);
  expect(listDriveFolders).not.toHaveBeenCalled();
  expect(connectDrive).not.toHaveBeenCalled();
});
