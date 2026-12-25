import { inflateRaw } from 'pako';

export interface ZipEntryInfo { name: string; method: number; compressedSize: number; uncompressedSize: number; localOffset: number }
const decoder = new TextDecoder();

/** Parse a ZIP central directory tail. The caller supplies file size and ranged reads. */
export async function listZipEntries(fileSize: number, read: (start: number, end: number) => Promise<Uint8Array>): Promise<ZipEntryInfo[]> {
  const tailStart = Math.max(0, fileSize - 65_557);
  const tail = await read(tailStart, fileSize - 1);
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP directory was not found.');
  const count = view.getUint16(eocd + 10, true);
  const size = view.getUint32(eocd + 12, true);
  const offset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('ZIP64 archives are not supported for cover preview.');
  if (count > 20_000 || size > 16 * 1024 * 1024) throw new Error('ZIP directory is too large to preview safely.');
  const directory = await read(offset, offset + size - 1);
  const dv = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const entries: ZipEntryInfo[] = [];
  for (let p = 0; p + 46 <= directory.length && entries.length < count;) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP directory is invalid.');
    const nameLength = dv.getUint16(p + 28, true), extraLength = dv.getUint16(p + 30, true), commentLength = dv.getUint16(p + 32, true);
    const name = decoder.decode(directory.subarray(p + 46, p + 46 + nameLength));
    entries.push({ name, method: dv.getUint16(p + 10, true), compressedSize: dv.getUint32(p + 20, true), uncompressedSize: dv.getUint32(p + 24, true), localOffset: dv.getUint32(p + 42, true) });
    p += 46 + nameLength + extraLength + commentLength;
  }
  if (entries.length !== count) throw new Error('ZIP directory is incomplete.');
  return entries;
}

export async function readZipEntry(entry: ZipEntryInfo, read: (start: number, end: number) => Promise<Uint8Array>) {
  if (entry.uncompressedSize > 64 * 1024 * 1024 || entry.compressedSize > 64 * 1024 * 1024) throw new Error('ZIP entry is too large to preview safely.');
  const header = await read(entry.localOffset, entry.localOffset + 29);
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (view.getUint32(0, true) !== 0x04034b50) throw new Error('ZIP entry header is invalid.');
  const start = entry.localOffset + 30 + view.getUint16(26, true) + view.getUint16(28, true);
  const bytes = await read(start, start + entry.compressedSize - 1);
  if (entry.method === 0) return bytes;
  if (entry.method === 8) return inflateRaw(bytes);
  throw new Error('ZIP compression method is not supported for cover preview.');
}
