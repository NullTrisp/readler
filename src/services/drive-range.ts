import { getDriveAccessToken } from './drive-auth';
import { withTimeoutSignal } from './with-timeout';

/** Read an inclusive range without silently accepting a complete Drive download. */
export async function readDriveRange(fileId: string, start: number, end: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
    throw new Error('Invalid byte range.');
  }
  const token = await getDriveAccessToken();
  return withTimeoutSignal(async (signal) => {
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}`, Range: `bytes=${start}-${end}` },
      signal,
    });
    if (response.status !== 206) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Google Drive did not return the requested byte range.');
    }
    const contentRange = response.headers.get('content-range');
    const match = contentRange?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
    if (!match || Number(match[1]) !== start || Number(match[2]) !== end) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Google Drive returned an unexpected byte range.');
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== end - start + 1) throw new Error('Google Drive returned an incomplete byte range.');
    return bytes;
  });
}
