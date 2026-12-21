import { expect, test } from 'vite-plus/test';
import { saveOfflineFolder, openOfflineFolder, offlineFolders, deleteOfflineFolder } from './offline-folder.ts';
async function write(folder: FileSystemDirectoryHandle, name: string, body: string) {
  const stream = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await stream.write(body);
  await stream.close();
}
async function fixture() {
  const parent = await navigator.storage.getDirectory();
  const source = await parent.getDirectoryHandle(crypto.randomUUID(), { create: true });
  const track = await source.getDirectoryHandle('Track', { create: true });
  await write(track, 'a.bms', '#TITLE Local');
  await write(track, 'kick.wav', 'audio');
  return { source, parent };
}
test('reads a complete offline copy without its source, rejects changed or missing bytes and deletes only the copy', async () => {
  const { source, parent } = await fixture();
  const signal = new AbortController().signal;
  const id = await saveOfflineFolder(source, signal, () => {});
  try {
    await parent.removeEntry(source.name, { recursive: true });
    expect(await offlineFolders()).toContainEqual({ id, name: source.name, count: 2, bytes: 17 });
    const files = await openOfflineFolder(id, signal, () => {});
    expect(files.map((file) => file.webkitRelativePath)).toEqual([
      source.name + '/Track/a.bms',
      source.name + '/Track/kick.wav',
    ]);
    expect(await files[1]!.text()).toBe('audio');
    const root = await parent.getDirectoryHandle('be-music-local-copies-v1');
    const copy = await root.getDirectoryHandle(id);
    await write(copy, '1', 'other');
    await expect(openOfflineFolder(id, signal, () => {})).rejects.toThrow('Offline copy changed');
    await copy.removeEntry('1');
    await expect(openOfflineFolder(id, signal, () => {})).rejects.toThrow();
    await copy.removeEntry('index.json');
    expect((await offlineFolders()).find((entry) => entry.id === id)?.incomplete).toBe(true);
  } finally {
    await deleteOfflineFolder(id);
  }
  expect((await offlineFolders()).some((entry) => entry.id === id)).toBe(false);
});
test('cancelling a local copy leaves neither an incomplete copy nor changes to the original folder', async () => {
  const { source, parent } = await fixture();
  const controller = new AbortController();
  try {
    await expect(
      saveOfflineFolder(source, controller.signal, (done) => {
        if (done === 1) controller.abort();
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect((await offlineFolders()).some((entry) => entry.name === source.name)).toBe(false);
    const file = await (await source.getDirectoryHandle('Track')).getFileHandle('a.bms');
    expect(await (await file.getFile()).text()).toBe('#TITLE Local');
  } finally {
    await parent.removeEntry(source.name, { recursive: true });
  }
});
