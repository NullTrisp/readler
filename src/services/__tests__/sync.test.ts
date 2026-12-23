import { getInstallationId, getSetting, listDriveBookmarks, listDriveProgress, setSetting, upsertRemoteBookmark, upsertRemoteProgress } from '@/data/repository';
import type { ContentSourceRecord } from '@/domain/models';
import { deleteAppDataFile, downloadDriveJson, listAppDataFiles, uploadDriveState } from '../drive';
import { deleteAllSynchronizedData, deleteLocalAndSynchronizedData, syncReadingState } from '../sync';

const mockDeleteDriveReadingState = jest.fn();

jest.mock('@/data/repository', () => ({
  deleteDriveReadingState: (...args: unknown[]) => mockDeleteDriveReadingState(...args),
  getInstallationId: jest.fn(),
  getSetting: jest.fn(),
  listDriveBookmarks: jest.fn(),
  listDriveProgress: jest.fn(),
  setSetting: jest.fn(),
  upsertRemoteBookmark: jest.fn(),
  upsertRemoteProgress: jest.fn(),
}));
jest.mock('../drive', () => ({
  deleteAppDataFile: jest.fn(),
  downloadDriveJson: jest.fn(),
  listAppDataFiles: jest.fn(),
  uploadDriveState: jest.fn(),
}));

beforeEach(() => jest.clearAllMocks());

test('deletes every synchronized snapshot and reports how many were removed', async () => {
  (listAppDataFiles as jest.Mock).mockResolvedValue({
    files: [{ id: 'one' }, { id: 'two' }],
  });

  await expect(deleteAllSynchronizedData()).resolves.toBe(2);
  expect(deleteAppDataFile).toHaveBeenCalledTimes(2);
  expect(deleteAppDataFile).toHaveBeenCalledWith('one');
  expect(deleteAppDataFile).toHaveBeenCalledWith('two');
});

test('deletes remote snapshots before clearing local Drive reading state', async () => {
  (listAppDataFiles as jest.Mock).mockResolvedValue({ files: [{ id: 'remote' }] });
  (deleteAppDataFile as jest.Mock).mockResolvedValue(undefined);
  mockDeleteDriveReadingState.mockResolvedValue(undefined);

  await expect(deleteLocalAndSynchronizedData()).resolves.toBe(1);

  expect(deleteAppDataFile).toHaveBeenCalledWith('remote');
  expect((deleteAppDataFile as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(mockDeleteDriveReadingState.mock.invocationCallOrder[0]);
});

const driveSource: ContentSourceRecord = {
  id: 'source', kind: 'drive', name: 'Books', rootRef: 'folder', accountId: 'account',
  createdAt: '2026-01-01', lastScanAt: null,
};

test('merges valid snapshots, skips damaged or unrelated ones, and uploads local state', async () => {
  (getInstallationId as jest.Mock).mockResolvedValue('device');
  (listAppDataFiles as jest.Mock).mockResolvedValue({ files: [
    { id: 'bad', name: 'state-bad.json' }, { id: 'other', name: 'state-other.json' },
    { id: 'good', name: 'state-device.json' },
  ] });
  (downloadDriveJson as jest.Mock)
    .mockRejectedValueOnce(new Error('damaged'))
    .mockResolvedValueOnce({ schemaVersion: 1, accountId: 'other', progress: [], bookmarks: [] })
    .mockResolvedValueOnce({ schemaVersion: 1, accountId: 'account', progress: [{ providerKey: 'book' }], bookmarks: [{ id: 'mark' }] });
  (listDriveProgress as jest.Mock).mockResolvedValue([{ providerKey: 'book' }]);
  (listDriveBookmarks as jest.Mock).mockResolvedValue([{ id: 'mark' }]);
  (getSetting as jest.Mock).mockResolvedValue(null);
  (uploadDriveState as jest.Mock).mockResolvedValue({ id: 'good' });

  await syncReadingState(driveSource);

  expect(upsertRemoteProgress).toHaveBeenCalledWith({ providerKey: 'book' });
  expect(upsertRemoteBookmark).toHaveBeenCalledWith({ id: 'mark' });
  expect(uploadDriveState).toHaveBeenCalledWith('state-device.json', expect.objectContaining({
    accountId: 'account', installationId: 'device', progress: [{ providerKey: 'book' }], bookmarks: [{ id: 'mark' }],
  }), 'good');
  expect(setSetting).toHaveBeenCalledWith('syncFile:account', 'good');
  expect(setSetting).toHaveBeenCalledWith('lastSync:account', expect.any(String));
});

test('does not sync local sources or Drive sources without an account', async () => {
  await syncReadingState({ ...driveSource, kind: 'android-folder' });
  await syncReadingState({ ...driveSource, accountId: null });
  expect(listAppDataFiles).not.toHaveBeenCalled();
});

test('shares concurrent sync and allows retry after a network failure', async () => {
  let reject!: (error: Error) => void;
  (getInstallationId as jest.Mock).mockResolvedValue('device');
  (listAppDataFiles as jest.Mock).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
  const first = syncReadingState(driveSource);
  const second = syncReadingState(driveSource);
  expect(first).toBe(second);
  await Promise.resolve();
  reject(new Error('offline'));
  await expect(first).rejects.toThrow('offline');
  (listAppDataFiles as jest.Mock).mockResolvedValue({ files: [] });
  (getSetting as jest.Mock).mockResolvedValue('previous-id');
  (listDriveProgress as jest.Mock).mockResolvedValue([]);
  (listDriveBookmarks as jest.Mock).mockResolvedValue([]);
  (uploadDriveState as jest.Mock).mockResolvedValue({ id: 'new-id' });
  await expect(syncReadingState(driveSource)).resolves.toBeUndefined();
  expect(uploadDriveState).toHaveBeenCalledWith('state-device.json', expect.any(Object), 'previous-id');
});

test('keeps local reading state if deleting a remote snapshot fails', async () => {
  (listAppDataFiles as jest.Mock).mockResolvedValue({ files: [{ id: 'remote' }] });
  (deleteAppDataFile as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await expect(deleteLocalAndSynchronizedData()).rejects.toThrow('offline');
  expect(mockDeleteDriveReadingState).not.toHaveBeenCalled();
});
