import { expect, test } from 'vite-plus/test';
import { createIndexedDBFolderSnapshotStore, type FolderSnapshot, type SnapshotFolder } from './folder-snapshots.ts';

const NAME = 'be-music-folder-snapshots-test';

test('reads back a snapshot, and one of another version as none, leaving the folder to be walked', async () => {
  const root = await navigator.storage.getDirectory();
  const folder = (await root.getDirectoryHandle(NAME, { create: true })) as unknown as SnapshotFolder;
  const store = createIndexedDBFolderSnapshotStore()!;
  const snapshot: FolderSnapshot = { version: 0, text: 'Pack/\na.bms', fileCount: 1, charts: [] };
  try {
    expect(await store.read(folder)).toBeUndefined();
    await store.write(folder, snapshot);
    expect(await store.read(folder)).toEqual(snapshot);
    for (const other of [{ ...snapshot, version: 1 }, { ...snapshot, version: undefined }, { version: 0 }]) {
      await store.write(folder, other as unknown as FolderSnapshot);
      expect(await store.read(folder)).toBeUndefined();
    }
  } finally {
    await store.prune([]);
    await root.removeEntry(NAME, { recursive: true });
  }
});
