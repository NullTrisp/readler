import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppState, type AppStateStatus } from 'react-native';

import { AppProvider, useApp } from '../app-provider';
import { connectDriveFolder, loadDriveCovers, scanDriveSource, signOutDrive } from '@/services/drive';
import { syncReadingState } from '@/services/sync';
import { getSetting, listLibrary, listSources, removeSource, setSetting, updateItemMetadata } from '@/data/repository';
import { disconnectLocalSource, importLocalFiles, linkAndroidFolder, scanLocalSource } from '@/services/local-source';
import { pauseDownload } from '@/services/downloads';
import { extractBookMetadata } from '@/services/book-metadata';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('@/data/database', () => ({ getDatabase: jest.fn().mockResolvedValue({}) }));
jest.mock('@/data/repository', () => ({
  getSetting: jest.fn(), listLibrary: jest.fn(), listSources: jest.fn(), removeSource: jest.fn(),
  setSetting: jest.fn(), updateItemMetadata: jest.fn(),
}));
jest.mock('@/services/drive', () => ({
  connectDriveFolder: jest.fn(), loadDriveCovers: jest.fn(), scanDriveSource: jest.fn(), signOutDrive: jest.fn(),
}));
jest.mock('@/services/downloads', () => ({ pauseDownload: jest.fn() }));
jest.mock('@/services/local-source', () => ({
  disconnectLocalSource: jest.fn(), importLocalFiles: jest.fn(), linkAndroidFolder: jest.fn(),
  materializeLocalItem: jest.fn(), scanLocalSource: jest.fn(),
}));
jest.mock('@/services/book-metadata', () => ({ extractBookMetadata: jest.fn() }));
jest.mock('@/services/sync', () => ({ syncReadingState: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

const mockReplace = jest.fn();
let app: ReturnType<typeof useApp>;
function Consumer() {
  const value = useApp();
  React.useEffect(() => { app = value; }, [value]);
  return null;
}

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (getSetting as jest.Mock).mockResolvedValue(null);
  (listLibrary as jest.Mock).mockResolvedValue([]);
  (listSources as jest.Mock).mockResolvedValue([]);
  (setSetting as jest.Mock).mockResolvedValue(undefined);
});

test('activates the connected Drive library even when the initial sync fails', async () => {
  const source = { id: 'drive', kind: 'drive', name: 'Books', rootRef: 'folder', accountId: 'account', createdAt: '2026-01-01', lastScanAt: null };
  (connectDriveFolder as jest.Mock).mockResolvedValue(source);
  (syncReadingState as jest.Mock).mockRejectedValue(new Error('offline'));
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { await app.connectDrive({ id: 'folder', name: 'Books' }, 'account'); });

  expect(app.mode).toBe('drive');
  expect(setSetting).toHaveBeenCalledWith('libraryMode', 'drive');
  expect(mockReplace).toHaveBeenCalledWith('/');
  expect(app.error).toBe('syncDeferred');
  await act(async () => renderer.unmount());
});

test('exposes cover progress while the first Drive folder scan is running', async () => {
  const source = { id: 'drive', kind: 'drive', name: 'Books', rootRef: 'folder', accountId: 'account', createdAt: '2026-01-01', lastScanAt: null };
  let finishScan!: () => void;
  (connectDriveFolder as jest.Mock).mockImplementation(async (_folder, _accountId, onProgress) => {
    onProgress({ completed: 0, total: 4 });
    await new Promise<void>((resolve) => { finishScan = resolve; });
    return source;
  });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });

  let connecting!: Promise<void>;
  await act(async () => { connecting = app.connectDrive({ id: 'folder', name: 'Books' }, 'account'); await Promise.resolve(); });

  expect(app.coverLoadProgress).toEqual({ completed: 0, total: 4 });
  await act(async () => { finishScan(); await connecting; });
  expect(app.coverLoadProgress).toBeNull();
  await act(async () => renderer.unmount());
});

test('activates local mode after a successful import and ignores a cancelled folder picker', async () => {
  (linkAndroidFolder as jest.Mock).mockResolvedValue(null);
  (importLocalFiles as jest.Mock).mockResolvedValue({ id: 'local', kind: 'web-import' });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { expect(await app.linkFolder()).toBe(false); });
  expect(app.mode).toBeNull();
  await act(async () => { expect(await app.importFiles()).toBe(true); });
  expect(app.mode).toBe('local');
  expect(setSetting).toHaveBeenCalledWith('onboardingComplete', 'true');
  expect(setSetting).toHaveBeenCalledWith('libraryMode', 'local');
  await act(async () => renderer.unmount());
});

test('keeps Drive and local sources isolated when switching modes and syncing', async () => {
  const drive = { id: 'drive', kind: 'drive', rootRef: 'root', lastScanAt: null };
  const local = { id: 'local', kind: 'web-import', rootRef: 'local', lastScanAt: null };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([drive, local]);
  (syncReadingState as jest.Mock).mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  expect(app.sources).toEqual([drive]);
  await act(async () => { expect(await app.importFiles()).toBe(false); await app.sync(); });
  expect(importLocalFiles).not.toHaveBeenCalled();
  expect(scanDriveSource).toHaveBeenCalledWith(drive, expect.any(Function));
  expect(syncReadingState).toHaveBeenCalledWith(drive);
  await act(async () => { await app.changeLibraryMode('local'); });
  expect(app.sources).toEqual([local]);
  await act(async () => { await app.sync(); await app.disconnectSource(drive as never); });
  expect(scanLocalSource).toHaveBeenCalledWith(local);
  expect(signOutDrive).not.toHaveBeenCalled();
  expect(removeSource).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  await act(async () => renderer.unmount());
});

test('loads Drive covers for the active source without running a full sync', async () => {
  const drive = { id: 'drive', kind: 'drive', rootRef: 'root', lastScanAt: '2026-01-01' };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([drive]);
  let finishLoad!: () => void;
  (loadDriveCovers as jest.Mock).mockImplementation(async (_source, onProgress) => {
    onProgress({ completed: 1, total: 3 });
    await new Promise<void>((resolve) => { finishLoad = resolve; });
  });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });

  let loading!: Promise<void>;
  await act(async () => { loading = app.loadDriveCovers(); await Promise.resolve(); });

  expect(loadDriveCovers).toHaveBeenCalledWith(drive, expect.any(Function));
  expect(app.coverLoadProgress).toEqual({ completed: 1, total: 3 });
  expect(scanDriveSource).not.toHaveBeenCalled();
  expect(syncReadingState).not.toHaveBeenCalled();
  await act(async () => { finishLoad(); await loading; });
  expect(app.coverLoadProgress).toBeNull();
  await act(async () => renderer.unmount());
});

test('shows cover progress while a manual Drive sync scans the source', async () => {
  const drive = { id: 'drive', kind: 'drive', rootRef: 'root', lastScanAt: null };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([drive]);
  let finishScan!: () => void;
  (scanDriveSource as jest.Mock).mockImplementationOnce(async (_source, onProgress) => {
    onProgress({ completed: 2, total: 5 });
    await new Promise<void>((resolve) => { finishScan = resolve; });
  });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });

  let syncing!: Promise<void>;
  await act(async () => { syncing = app.sync(); await Promise.resolve(); });
  expect(app.coverLoadProgress).toEqual({ completed: 2, total: 5 });
  await act(async () => { finishScan(); await syncing; });
  expect(app.coverLoadProgress).toBeNull();
  await act(async () => renderer.unmount());
});

test('discards library and source refreshes that finish after a mode switch', async () => {
  const drive = { id: 'drive', kind: 'drive' };
  const local = { id: 'local', kind: 'web-import' };
  const driveBook = { id: 'drive-book', sourceKind: 'drive', localUri: null };
  const localBook = { id: 'local-book', sourceKind: 'web-import', localUri: null };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([drive, local]);
  (listLibrary as jest.Mock).mockResolvedValue([driveBook, localBook]);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });

  let finishItems!: (items: typeof driveBook[]) => void;
  let finishSources!: (sources: typeof drive[]) => void;
  (listLibrary as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { finishItems = resolve; }));
  (listSources as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { finishSources = resolve; }));
  let refreshItems!: Promise<void>;
  let refreshSources!: Promise<void>;
  await act(async () => { refreshItems = app.refresh(); refreshSources = app.refreshSources(); });
  await act(async () => { await app.changeLibraryMode('local'); });
  expect(app.items).toEqual([localBook]);
  expect(app.sources).toEqual([local]);
  await act(async () => { finishItems([driveBook]); finishSources([drive]); await Promise.all([refreshItems, refreshSources]); });
  expect(app.items).toEqual([localBook]);
  expect(app.sources).toEqual([local]);
  await act(async () => renderer.unmount());
});

test('exposes an import error and clears loading state', async () => {
  (importLocalFiles as jest.Mock).mockRejectedValue(new Error('storage unavailable'));
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { await expect(app.importFiles()).rejects.toThrow('storage unavailable'); });
  expect(app.error).toBe('storage unavailable');
  expect(app.loading).toBe(false);
  await act(async () => { app.clearError(); });
  expect(app.error).toBeNull();
  await act(async () => renderer.unmount());
});

test('pauses active Drive downloads when switching to the local library', async () => {
  const items = [{ id: 'active', sourceKind: 'drive', downloadStatus: 'downloading', localUri: null },
    { id: 'paused', sourceKind: 'drive', downloadStatus: 'paused', localUri: null }];
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listLibrary as jest.Mock).mockResolvedValue(items);
  (pauseDownload as jest.Mock).mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { await app.changeLibraryMode('local'); });
  expect(pauseDownload).toHaveBeenCalledTimes(1);
  expect(pauseDownload).toHaveBeenCalledWith('active');
  expect(app.mode).toBe('local');
  await act(async () => renderer.unmount());
});

test('disconnects only a source in the active local library', async () => {
  const local = { id: 'local', kind: 'web-import', rootRef: 'root' };
  (getSetting as jest.Mock).mockResolvedValue('local');
  (listSources as jest.Mock).mockResolvedValue([local]);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { await app.disconnectSource(local as never); });
  expect(disconnectLocalSource).toHaveBeenCalledWith(local);
  expect(removeSource).toHaveBeenCalledWith('local');
  expect(signOutDrive).not.toHaveBeenCalled();
  await act(async () => renderer.unmount());
});

test('replaces an existing Drive source before connecting another folder', async () => {
  const old = { id: 'old', kind: 'drive', rootRef: 'old' };
  const next = { id: 'new', kind: 'drive', rootRef: 'new' };
  (listSources as jest.Mock).mockResolvedValue([old]);
  (connectDriveFolder as jest.Mock).mockResolvedValue(next);
  (syncReadingState as jest.Mock).mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => { await app.connectDrive({ id: 'new', name: 'Books' }, 'account'); });
  expect(removeSource).toHaveBeenCalledWith('old');
  expect(connectDriveFolder).toHaveBeenCalledWith({ id: 'new', name: 'Books' }, 'account', expect.any(Function));
  expect(syncReadingState).toHaveBeenCalledWith(next);
  await act(async () => renderer.unmount());
});

test('enriches metadata with the original file fingerprint', async () => {
  const local = { id: 'book', sourceKind: 'web-import', providerKey: 'key', localUri: 'file://book',
    size: 12, modifiedAt: '2026-01-01', metadataExtracted: false, coverExtractionVersion: 0 };
  (getSetting as jest.Mock).mockResolvedValue('local');
  (listLibrary as jest.Mock).mockResolvedValueOnce([local]).mockResolvedValue([]);
  (extractBookMetadata as jest.Mock).mockResolvedValue({ title: 'Extracted' });
  (updateItemMetadata as jest.Mock).mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  expect(extractBookMetadata).toHaveBeenCalledWith(local, 'file://book');
  expect(updateItemMetadata).toHaveBeenCalledWith('book', { title: 'Extracted', metadataExtracted: true, coverExtractionVersion: 1 },
    { providerKey: 'key', size: 12, modifiedAt: '2026-01-01' });
  await act(async () => renderer.unmount());
});

test('resumes pending Drive cover loading when the app returns to the foreground', async () => {
  const source = {
    id: 'drive', kind: 'drive', name: 'Books', rootRef: 'folder', accountId: 'account',
    createdAt: '2026-01-01', lastScanAt: new Date().toISOString(),
  };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([source]);
  let onStateChange: ((state: AppStateStatus) => void) | undefined;
  const subscription = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onStateChange = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() };
  });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => {
    onStateChange?.('active');
    await new Promise<void>((resolve) => setImmediate(resolve));
  });

  expect(loadDriveCovers).toHaveBeenCalledTimes(1);
  expect(scanDriveSource).not.toHaveBeenCalled();
  subscription.mockRestore();
  await act(async () => renderer.unmount());
});

test('shows cover progress during a stale Drive rescan on foreground return', async () => {
  const source = {
    id: 'drive', kind: 'drive', name: 'Books', rootRef: 'folder', accountId: 'account',
    createdAt: '2026-01-01', lastScanAt: '2020-01-01T00:00:00.000Z',
  };
  (getSetting as jest.Mock).mockResolvedValue('drive');
  (listSources as jest.Mock).mockResolvedValue([source]);
  let onStateChange: ((state: AppStateStatus) => void) | undefined;
  const subscription = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onStateChange = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() };
  });
  let finishScan!: () => void;
  (scanDriveSource as jest.Mock).mockImplementationOnce(async (_drive, onProgress) => {
    onProgress({ completed: 1, total: 4 });
    await new Promise<void>((resolve) => { finishScan = resolve; });
  });
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<AppProvider><Consumer /></AppProvider>); });
  await act(async () => {
    onStateChange?.('active');
    await new Promise<void>((resolve) => setImmediate(resolve));
  });

  expect(scanDriveSource).toHaveBeenCalledWith(source, expect.any(Function));
  expect(app.coverLoadProgress).toEqual({ completed: 1, total: 4 });
  await act(async () => {
    finishScan();
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
  expect(app.coverLoadProgress).toBeNull();
  subscription.mockRestore();
  await act(async () => renderer.unmount());
});
