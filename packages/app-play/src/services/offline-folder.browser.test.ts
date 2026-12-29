import { render, nothing } from 'lit';
import { playerLang, setPlayerLang } from '../player-copy.ts';
import { OfflineFolders } from '../ui/offline-folders.ts';
import { expect, test, vi } from 'vite-plus/test';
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
    const root = await parent.getDirectoryHandle('be-music-local-copies-v0');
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
test('lists a copy of another version as incomplete, without reading or deleting it by itself', async () => {
  const { source, parent } = await fixture();
  await parent.removeEntry(source.name, { recursive: true });
  const old = await parent.getDirectoryHandle('be-music-local-copies-v1', { create: true });
  try {
    await write(await old.getDirectoryHandle('copy', { create: true }), 'index.json', '{}');
    const id = 'be-music-local-copies-v1/copy';
    expect(await offlineFolders()).toContainEqual({ id, name: 'copy', count: 0, bytes: 0, incomplete: true });
    await old.getDirectoryHandle('copy');
    await expect(deleteOfflineFolder('elsewhere/copy')).rejects.toThrow('Not a copy');
    await deleteOfflineFolder(id);
    expect((await offlineFolders()).some((entry) => entry.id === id)).toBe(false);
  } finally {
    await parent.removeEntry('be-music-local-copies-v1', { recursive: true });
  }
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

test('recovers after quota exhaustion while publishing the index without damaging an earlier copy', async () => {
  const { source, parent } = await fixture();
  const signal = new AbortController().signal;
  const save = () => saveOfflineFolder(source, signal, () => {});
  const original = await save();
  let retry: string | undefined;
  const root = await parent.getDirectoryHandle('be-music-local-copies-v0');
  const ids = async () => {
    const names = [];
    for await (const item of (root as unknown as { values(): AsyncIterable<FileSystemHandle> }).values())
      names.push(item.name);
    return names.sort();
  };
  const before = await ids();
  const prototype = FileSystemFileHandle.prototype;
  const create = prototype.createWritable;
  const spy = vi.spyOn(prototype, 'createWritable').mockImplementation(function (this: FileSystemFileHandle, options) {
    if (this.name === 'index.json') return Promise.reject(new DOMException('Out of space', 'QuotaExceededError'));
    return create.call(this, options);
  });
  try {
    await expect(save()).rejects.toMatchObject({ name: 'QuotaExceededError' });
    spy.mockRestore();
    expect(await ids()).toEqual(before);
    expect(await openOfflineFolder(original, signal, () => {})).toHaveLength(2);
    retry = await save();
    expect(await openOfflineFolder(retry, signal, () => {})).toHaveLength(2);
  } finally {
    spy.mockRestore();
    if (retry) await deleteOfflineFolder(retry);
    await deleteOfflineFolder(original);
    await parent.removeEntry(source.name, { recursive: true });
  }
});

test.each(['directory', 'file', 'delete'])('refreshes stale offline rows after eviction (%s)', async (scenario) => {
  const { source, parent } = await fixture();
  const id = await saveOfflineFolder(source, new AbortController().signal, () => {});
  const host = document.createElement('div');
  const open = vi.fn(async () => {});
  const manager = new OfflineFolders(() => render(manager.view(), host), open);
  const lang = playerLang();
  try {
    setPlayerLang('en');
    render(manager.view(), host);
    const click = (container: Element, text: string) =>
      [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text)!.click();
    click(host, 'List copies');
    const row = () => [...host.querySelectorAll('li')].find((item) => item.textContent?.includes(source.name));
    await vi.waitFor(() => expect(row()).toBeDefined());
    if (scenario === 'file') {
      const root = await parent.getDirectoryHandle('be-music-local-copies-v0');
      await (await root.getDirectoryHandle(id)).removeEntry('1');
    } else await deleteOfflineFolder(id);
    if (scenario === 'delete') {
      click(row()!, 'Delete copy');
      click(host, 'Delete copy');
    } else click(row()!, 'Verify and open');
    await vi.waitFor(() => expect(host.querySelector('[role=status]')?.textContent).toContain('missing'));
    expect(open).not.toHaveBeenCalled();
    if (scenario === 'file') {
      expect(row()?.textContent).toContain('Incomplete copy');
      expect(row()?.textContent).not.toContain('Verify and open');
      expect(row()?.textContent).toContain('Delete copy');
    } else expect(row()).toBeUndefined();
  } finally {
    render(nothing, host);
    setPlayerLang(lang);
    await deleteOfflineFolder(id).catch(() => undefined);
    await parent.removeEntry(source.name, { recursive: true });
  }
});
