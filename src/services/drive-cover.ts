import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { resolveEpubResource, parseEpubContainer, parseEpubPackage } from '@/utils/epub-metadata';
import { naturalCompare } from '@/utils/natural-sort';
import type { LibraryItem } from '@/domain/models';
import { getSetting, invalidateCoverCacheFiles } from '@/data/repository';
import { readDriveRange } from './drive-range';
import { getDriveAccessToken } from './drive-auth';
import { listZipEntries, readZipEntry } from './partial-zip';
import { withTimeoutSignal } from './with-timeout';

const IMAGE = /\.(?:avif|gif|jpe?g|png|webp)$/i;

export async function cacheDriveCover(item: LibraryItem): Promise<string | null> {
  if (item.sourceKind !== 'drive' || !item.providerKey) return null;
  let bytes: Uint8Array;
  let mime = 'image/jpeg';
  if (item.format === 'pdf') {
    if (!item.coverUri) return null;
    const token = await getDriveAccessToken();
    const result = await withTimeoutSignal(async (signal) => {
      const response = await fetch(item.coverUri!, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
      const imageBytes = new Uint8Array(await response.arrayBuffer());
      return { bytes: imageBytes, mime: contentType };
    });
    if (!result) return null;
    mime = result.mime;
    bytes = result.bytes;
    if (bytes.length > 16 * 1024 * 1024) return null;
  } else {
    if (!item.size || item.size < 22) return null;
    const read = (start: number, end: number) => readDriveRange(item.providerKey, start, end);
    const entries = await listZipEntries(item.size, read);
  let cover;
  if (item.format === 'cbz') {
    cover = entries.filter((entry) => IMAGE.test(entry.name)).sort((a, b) => naturalCompare(a.name, b.name))[0];
  } else if (item.format === 'epub') {
    const find = (name: string) => entries.find((entry) => entry.name.replace(/^\.\//, '') === name)
      ?? entries.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    const container = find('META-INF/container.xml');
    if (container) {
      const path = parseEpubContainer(new TextDecoder().decode(await readZipEntry(container, read)));
      const packageEntry = path ? find(path) : null;
      if (packageEntry) {
        const parsed = parseEpubPackage(new TextDecoder().decode(await readZipEntry(packageEntry, read)));
        const coverPath = parsed.coverHref ? resolveEpubResource(path!, parsed.coverHref) : null;
        cover = coverPath ? find(coverPath) : undefined;
        cover ??= entries.filter((entry) => IMAGE.test(entry.name)).sort((a, b) => naturalCompare(a.name, b.name))[0];
      }
    }
  }
    if (!cover || cover.uncompressedSize > 64 * 1024 * 1024) return null;
    bytes = await readZipEntry(cover, read);
    mime = /\.png$/i.test(cover.name) ? 'image/png' : /\.webp$/i.test(cover.name) ? 'image/webp' : 'image/jpeg';
  }
  const base64 = toBase64(bytes);
  const context = ImageManipulator.manipulate(`data:${mime};base64,${base64}`);
  context.resize({ width: 320, height: 480 });
  const resized = await context.renderAsync();
  const result = await resized.saveAsync({ format: SaveFormat.JPEG, compress: 0.78 });
  const cache = new Directory(Paths.document, 'covers');
  if (!cache.exists) cache.create({ intermediates: true });
  const hash = hashString(`${item.id}|${item.size}|${item.modifiedAt ?? ''}`);
  const destination = new File(cache, `drive-${hash}.jpg`);
  await new File(result.uri).copy(destination, { overwrite: true });
  await enforceCacheLimit(cache, destination.uri);
  if (!destination.exists) return null;
  return destination.uri;
}

async function enforceCacheLimit(cache: Directory, protectedUri: string) {
  const saved = Number(await getSetting('coverCacheLimitMb'));
  const limitMb = [64, 128, 256, 512].includes(saved) ? saved : 256;
  await trimCache(cache, protectedUri, limitMb);
}

export async function trimCoverCache(limitMb: number) {
  const cache = new Directory(Paths.document, 'covers');
  if (cache.exists) await trimCache(cache, null, limitMb);
}

async function trimCache(cache: Directory, protectedUri: string | null, limitMb: number) {
  const files = cache.list().filter((entry): entry is File => entry instanceof File);
  const records = await Promise.all(files.map(async (file) => ({ file, size: file.size, modified: file.modificationTime ?? 0 })));
  let total = records.reduce((sum, record) => sum + record.size, 0);
  const removed: string[] = [];
  for (const record of records.filter(({ file }) => file.uri !== protectedUri).sort((a, b) => a.modified - b.modified)) {
    if (total <= limitMb * 1024 * 1024) break;
    if (record.file.exists) {
      record.file.delete();
      removed.push(record.file.uri);
    }
    total -= record.size;
  }
  if (protectedUri && total > limitMb * 1024 * 1024) {
    const protectedFile = new File(protectedUri);
    if (protectedFile.exists) {
      protectedFile.delete();
      removed.push(protectedUri);
    }
  }
  await invalidateCoverCacheFiles(removed);
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}
