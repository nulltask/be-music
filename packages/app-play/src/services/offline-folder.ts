import { DeferredDroppedFile, type BrowserDroppedFile } from '@be-music/player-browser/collection';
import { createSHA256 } from '@be-music/shared-utils/hash';
import { listFolder, openFolderListing, type FolderDirectoryLike } from './folder-listing.ts';

interface SavedFile {
  path: string;
  size: number;
  digest: string;
}
interface Index {
  name: string;
  files: SavedFile[];
}
export interface OfflineFolder {
  id: string;
  name: string;
  count: number;
  bytes: number;
  incomplete?: true;
}

/** What the name of the copies' directory starts with, before the version of their layout. */
const ROOT_PREFIX = 'be-music-local-copies-v';
const ROOT = `${ROOT_PREFIX}0`;
const INDEX = 'index.json';

async function directory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
}

/** The directories inside `parent`. */
async function directoryNames(parent: FileSystemDirectoryHandle): Promise<string[]> {
  const names: string[] = [];
  for await (const item of (parent as unknown as FolderDirectoryLike).values())
    if (item.kind === 'directory') names.push(item.name);
  return names;
}

async function readIndex(folder: FileSystemDirectoryHandle): Promise<Index> {
  const value: Index = JSON.parse(await (await (await folder.getFileHandle(INDEX)).getFile()).text());
  if (
    !value?.name ||
    typeof value.name !== 'string' ||
    !Array.isArray(value.files) ||
    !value.files.length ||
    value.files.some(
      (file) =>
        !file.path.startsWith(value.name + '/') ||
        file.path.split('/').some((part) => !part || part === '.' || part === '..' || part.includes('\\')) ||
        !Number.isSafeInteger(file.size) ||
        file.size < 0 ||
        typeof file.digest !== 'string' ||
        !/^[0-9a-f]{64}$/.test(file.digest),
    )
  )
    throw new Error('Invalid folder index');
  return value;
}

async function digest(file: File, signal: AbortSignal) {
  const hash = createSHA256();
  const block = 1024 * 1024;
  for (let start = 0; start < file.size; start += block) {
    signal.throwIfAborted();
    hash.update(new Uint8Array(await file.slice(start, start + block).arrayBuffer()));
  }
  return hash.digestHex();
}

/** Only a folder explicitly picked on the device enters this store. Remote downloads never pass through it. */
export async function saveOfflineFolder(
  source: FileSystemDirectoryHandle,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
): Promise<string> {
  const root = source as unknown as FolderDirectoryLike;
  const listing = await listFolder(root, undefined, signal, true);
  if (!listing.charts.length) throw new Error('No charts');
  const files = openFolderListing(root, listing.text);
  const parent = await directory();
  const id = crypto.randomUUID();
  const target = await parent.getDirectoryHandle(id, { create: true });
  const index: Index = { name: source.name, files: [] };
  try {
    progress(0, files.length);
    for (const entry of files) {
      signal.throwIfAborted();
      const file = entry instanceof DeferredDroppedFile ? await entry.getFile() : entry;
      const handle = await target.getFileHandle(String(index.files.length), { create: true });
      const hash = await digest(file, signal);
      await file.stream().pipeTo(await handle.createWritable(), { signal });
      const saved = await handle.getFile();
      if (saved.size !== file.size || (await digest(saved, signal)) !== hash) throw new Error('Incomplete file');
      index.files.push({ path: entry.webkitRelativePath, size: file.size, digest: hash });
      progress(index.files.length, files.length);
    }
    signal.throwIfAborted();
    // Publish only after reading back each file. The numbered slots cannot escape this copy's directory.
    const out = await (await target.getFileHandle(INDEX, { create: true })).createWritable();
    await out.write(JSON.stringify(index));
    await out.close();
    signal.throwIfAborted();
    return id;
  } catch (error) {
    await parent.removeEntry(id, { recursive: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * The copies on this device. Those kept under another version of the layout are listed as incomplete, under
 * `<directory>/<copy>`: they are not read, and only the player deletes them.
 */
export async function offlineFolders(): Promise<OfflineFolder[]> {
  const parent = await directory();
  const list: OfflineFolder[] = [];
  for (const id of await directoryNames(parent)) {
    try {
      const { name, files } = await readIndex(await parent.getDirectoryHandle(id));
      list.push({ id, name, count: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) });
    } catch {
      list.push({ id, name: id, count: 0, bytes: 0, incomplete: true });
    }
  }
  const origin = await navigator.storage.getDirectory();
  for (const root of await directoryNames(origin)) {
    if (!root.startsWith(ROOT_PREFIX) || root === ROOT) continue;
    for (const name of await directoryNames(await origin.getDirectoryHandle(root)))
      list.push({ id: `${root}/${name}`, name, count: 0, bytes: 0, incomplete: true });
  }
  return list;
}

export async function openOfflineFolder(
  id: string,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
): Promise<BrowserDroppedFile[]> {
  const folder = await (await directory()).getDirectoryHandle(id);
  const { files } = await readIndex(folder);
  const result: BrowserDroppedFile[] = [];
  progress(0, files.length);
  for (const [i, entry] of files.entries()) {
    signal.throwIfAborted();
    const file = await (await folder.getFileHandle(String(i))).getFile();
    if (file.size !== entry.size || (await digest(file, signal)) !== entry.digest)
      throw new Error('Offline copy changed');
    const name = entry.path.slice(entry.path.lastIndexOf('/') + 1);
    const copy = new File([file], name, { lastModified: file.lastModified });
    result.push(new DeferredDroppedFile({ name, file: (resolve) => resolve(copy) }, entry.path));
    progress(i + 1, files.length);
  }
  signal.throwIfAborted();
  return result;
}

export async function deleteOfflineFolder(id: string): Promise<void> {
  const [root, name] = id.split('/');
  if (name === undefined) return (await directory()).removeEntry(id, { recursive: true });
  // One listed from another version's directory. An id naming any other directory is not a copy's.
  if (!root!.startsWith(ROOT_PREFIX)) throw new Error('Not a copy');
  const parent = await (await navigator.storage.getDirectory()).getDirectoryHandle(root!);
  await parent.removeEntry(name, { recursive: true });
}
