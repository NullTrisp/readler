import { listZipEntries, readZipEntry } from '../partial-zip';

function makeZip(name: string, value: string) {
  const encoder = new TextEncoder();
  const filename = encoder.encode(name);
  const data = encoder.encode(value);
  const local = new Uint8Array(30 + filename.length + data.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 0, true); lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true); lv.setUint16(26, filename.length, true);
  local.set(filename, 30); local.set(data, 30 + filename.length);
  const central = new Uint8Array(46 + filename.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 0, true); cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true); cv.setUint16(28, filename.length, true);
  cv.setUint32(42, 0, true); central.set(filename, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true); ev.setUint32(16, local.length, true);
  const archive = new Uint8Array(local.length + central.length + end.length);
  archive.set(local); archive.set(central, local.length); archive.set(end, local.length + central.length);
  return archive;
}

function ranged(bytes: Uint8Array) {
  return async (start: number, end: number) => bytes.slice(start, end + 1);
}

it('lists entries from a ZIP directory read and reads an uncompressed entry by range', async () => {
  const zip = makeZip('001-cover.jpg', 'cover bytes');
  const entries = await listZipEntries(zip.length, ranged(zip));
  expect(entries).toEqual([expect.objectContaining({ name: '001-cover.jpg', method: 0, uncompressedSize: 11 })]);
  await expect(readZipEntry(entries[0], ranged(zip))).resolves.toEqual(new TextEncoder().encode('cover bytes'));
});

it('rejects missing ZIP directories, invalid local headers and unsupported compression', async () => {
  await expect(listZipEntries(30, ranged(new Uint8Array(30)))).rejects.toThrow('ZIP directory was not found');
  const zip = makeZip('cover.jpg', 'bytes');
  const entries = await listZipEntries(zip.length, ranged(zip));
  const broken = zip.slice(); broken[0] = 0;
  await expect(readZipEntry(entries[0], ranged(broken))).rejects.toThrow('ZIP entry header is invalid');
  await expect(readZipEntry({ ...entries[0], method: 99 }, ranged(zip))).rejects.toThrow('compression method is not supported');
});

it('rejects a range callback that returns an incomplete directory', async () => {
  const zip = makeZip('cover.jpg', 'bytes');
  await expect(listZipEntries(zip.length, async () => new Uint8Array())).rejects.toThrow('ZIP directory was not found');
});

