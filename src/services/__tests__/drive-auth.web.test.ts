import { getDriveAccessToken, isOAuthBridgeResponse, restoreDriveSession, signInToDrive, signOutDrive } from '../drive-auth.web';

jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

class MockChannel {
  static latest: MockChannel;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  close = jest.fn();
  constructor(public name: string) { MockChannel.latest = this; }
  receive(data: unknown) { this.onmessage?.({ data }); }
}

const originalChannel = globalThis.BroadcastChannel;
const originalFetch = globalThis.fetch;
const originalClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const originalCrypto = globalThis.crypto;

beforeEach(() => {
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = 'client';
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { randomUUID: () => 'nonce' } });
  globalThis.BroadcastChannel = MockChannel as unknown as typeof BroadcastChannel;
  Object.defineProperty(window, 'location', { configurable: true, value: { origin: 'https://readler.example' } });
  window.open = jest.fn().mockReturnValue({});
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ sub: 'account', email: 'reader@example.com', name: 'Reader' }) });
});

afterEach(async () => {
  await signOutDrive(false);
  globalThis.BroadcastChannel = originalChannel;
  globalThis.fetch = originalFetch;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: originalCrypto });
  if (originalClientId === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = originalClientId;
  jest.restoreAllMocks();
});

test('accepts only the matching Google OAuth bridge response', () => {
  expect(isOAuthBridgeResponse({ type: 'readler-google-oauth', nonce: 'right', access_token: 'token', expires_in: 3600 }, 'right')).toBe(true);
  expect(isOAuthBridgeResponse({ type: 'readler-google-oauth', nonce: 'wrong', access_token: 'token' }, 'right')).toBe(false);
  expect(isOAuthBridgeResponse({ type: 'readler-google-oauth', nonce: 'right' }, 'right')).toBe(false);
});

test('requires an explicit sign-in instead of opening a popup from background access', async () => {
  await expect(getDriveAccessToken()).rejects.toThrow('driveReconnectRequired');
  expect(window.open).not.toHaveBeenCalled();
});

test('reconnects explicitly, uses the token, and requires reconnect after expiry', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  const signIn = signInToDrive();
  expect(window.open).toHaveBeenCalledTimes(1);
  expect(MockChannel.latest.name).toBe('readler-google-oauth:nonce');
  MockChannel.latest.receive({ type: 'readler-google-oauth', nonce: 'wrong', access_token: 'bad' });
  MockChannel.latest.receive({ type: 'readler-google-oauth', nonce: 'nonce', access_token: 'token', expires_in: 120 });
  await expect(signIn).resolves.toEqual({ user: { id: 'account', email: 'reader@example.com', name: 'Reader', photo: undefined } });
  await expect(restoreDriveSession()).resolves.toEqual(expect.objectContaining({ user: expect.objectContaining({ id: 'account' }) }));
  await expect(getDriveAccessToken()).resolves.toBe('token');
  expect(MockChannel.latest.close).toHaveBeenCalled();
  now.mockReturnValue(62_000);
  await expect(getDriveAccessToken()).rejects.toThrow('driveReconnectRequired');
  await expect(restoreDriveSession()).resolves.toBeNull();
  expect(window.open).toHaveBeenCalledTimes(1);
});

test('reports a blocked explicit sign-in popup and releases the channel', async () => {
  (window.open as jest.Mock).mockReturnValue(null);
  await expect(signInToDrive()).rejects.toThrow('popup was blocked');
  expect(MockChannel.latest.close).toHaveBeenCalled();
});
