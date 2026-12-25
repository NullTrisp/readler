import { getDriveAccessToken } from '../drive-auth';
import { readDriveRange } from '../drive-range';

jest.mock('../drive-auth', () => ({ getDriveAccessToken: jest.fn(async () => 'access-token') }));

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; jest.clearAllMocks(); });

it('requests authenticated inclusive byte ranges and validates Drive’s response', async () => {
  const fetch = jest.fn().mockResolvedValue({
    status: 206,
    headers: new Headers({ 'content-range': 'bytes 4-6/100' }),
    arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer,
  });
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
  await expect(readDriveRange('file id', 4, 6)).resolves.toEqual(Uint8Array.from([1, 2, 3]));
  expect(fetch).toHaveBeenCalledWith(
    'https://www.googleapis.com/drive/v3/files/file%20id?alt=media',
    { headers: { Authorization: 'Bearer access-token', Range: 'bytes=4-6' } },
  );
  expect(getDriveAccessToken).toHaveBeenCalledTimes(1);
});

it.each([
  [200, 'bytes 4-6/100', [1, 2, 3], 'did not return the requested byte range'],
  [206, 'bytes 5-7/100', [1, 2, 3], 'unexpected byte range'],
  [206, 'bytes 4-6/100', [1, 2], 'incomplete byte range'],
] as const)('rejects invalid Drive range response status=%s', async (status, range, body, message) => {
  globalThis.fetch = jest.fn().mockResolvedValue({
    status,
    headers: new Headers({ 'content-range': range }),
    body: { cancel: jest.fn(async () => undefined) },
    arrayBuffer: async () => Uint8Array.from(body).buffer,
  }) as unknown as typeof globalThis.fetch;
  await expect(readDriveRange('id', 4, 6)).rejects.toThrow(message);
});

it('rejects invalid requested ranges before making a request', async () => {
  const fetch = jest.fn();
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
  await expect(readDriveRange('id', 4, 3)).rejects.toThrow('Invalid byte range');
  expect(fetch).not.toHaveBeenCalled();
});
