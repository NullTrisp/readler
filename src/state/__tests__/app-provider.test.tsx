import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AppProvider, useApp } from '../app-provider';
import { connectDriveFolder } from '@/services/drive';
import { syncReadingState } from '@/services/sync';
import { getSetting, listLibrary, listSources, setSetting } from '@/data/repository';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock('@/data/database', () => ({ getDatabase: jest.fn().mockResolvedValue({}) }));
jest.mock('@/data/repository', () => ({
  getSetting: jest.fn(), listLibrary: jest.fn(), listSources: jest.fn(), removeSource: jest.fn(),
  setSetting: jest.fn(), updateItemMetadata: jest.fn(),
}));
jest.mock('@/services/drive', () => ({
  connectDriveFolder: jest.fn(), scanDriveSource: jest.fn(), signOutDrive: jest.fn(),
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
