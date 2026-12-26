describe('cover cache limit', () => {
  beforeEach(() => { jest.resetModules(); jest.clearAllMocks(); });

  it('removes oldest covers until stored size is under the selected limit', async () => {
    class MockFile {
      exists = true;
      delete = jest.fn(() => { this.exists = false; });
      constructor(public uri: string, public size: number, public modificationTime: number) {}
    }
    const mockEntries = [
      new MockFile('old.jpg', 100 * 1024 * 1024, 1),
      new MockFile('middle.jpg', 60 * 1024 * 1024, 2),
      new MockFile('new.jpg', 40 * 1024 * 1024, 3),
    ];
    jest.doMock('expo-file-system', () => ({
      Directory: class { exists = true; constructor() {} list() { return mockEntries; } },
      File: MockFile,
      Paths: { document: {} },
    }));
    jest.doMock('../drive-auth', () => ({ getDriveAccessToken: jest.fn() }));
    jest.doMock('../drive-range', () => ({ readDriveRange: jest.fn() }));
    jest.doMock('../partial-zip', () => ({ listZipEntries: jest.fn(), readZipEntry: jest.fn() }));
    const invalidateCoverCacheFiles = jest.fn(async () => undefined);
    jest.doMock('@/data/repository', () => ({ getSetting: jest.fn(async () => '256'), invalidateCoverCacheFiles }));
    jest.doMock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
    const { trimCoverCache } = require('../drive-cover') as typeof import('../drive-cover');
    await trimCoverCache(128);
    expect(mockEntries[0].delete).toHaveBeenCalledTimes(1);
    expect(mockEntries[1].delete).not.toHaveBeenCalled();
    expect(mockEntries[2].delete).not.toHaveBeenCalled();
    expect(invalidateCoverCacheFiles).toHaveBeenCalledWith(['old.jpg']);
  });

  it('does nothing when the cover directory does not exist', async () => {
    jest.doMock('expo-file-system', () => ({
      Directory: class { exists = false; constructor() {} list() { throw new Error('must not list'); } },
      File: class {},
      Paths: { document: {} },
    }));
    jest.doMock('../drive-auth', () => ({ getDriveAccessToken: jest.fn() }));
    jest.doMock('../drive-range', () => ({ readDriveRange: jest.fn() }));
    jest.doMock('../partial-zip', () => ({ listZipEntries: jest.fn(), readZipEntry: jest.fn() }));
    jest.doMock('@/data/repository', () => ({ getSetting: jest.fn(async () => '256'), invalidateCoverCacheFiles: jest.fn() }));
    jest.doMock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
    const { trimCoverCache } = require('../drive-cover') as typeof import('../drive-cover');
    await expect(trimCoverCache(64)).resolves.toBeUndefined();
  });
});
