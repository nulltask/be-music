import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { LibraryMembership, withGuestMembership } from './library-membership.ts';
import { storageKey, setLibraryOwner } from './library-owner.ts';
import { registryOrigin } from '../service-links.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));

const uuid = '12345678-1234-1234-1234-123456789abc';
const row = 'registry:' + registryOrigin(globalThis.location?.hostname ?? 'localhost') + ':' + uuid + ':' + uuid;
const pack = { type: 'package', id: uuid } as const;
const empty = { folders: [], excluded: [], revision: 0 };
afterEach(() => {
  setLibraryOwner(undefined);
  vi.unstubAllGlobals();
});

describe('library preference synchronization', () => {
  function setup() {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value),
    });
    setLibraryOwner('account-alice');
    let data = empty as { folders: string[]; excluded: string[]; revision: number };
    const remote = vi.fn(async (_url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get('be-music-library-owner')).toBe('account-alice');
      if (init.method === 'PUT') {
        const body = JSON.parse(init.body as string);
        if (body.revision !== data.revision) return new Response(null, { status: 409 });
        data = { ...body, revision: data.revision + 1 };
      }
      return Response.json(data);
    });
    vi.stubGlobal('fetch', remote);
    return { remote, map, data: () => data };
  }
  test('restores choices on another device and rejects a stale resurrection', async () => {
    const { map, data } = setup();
    const first = new LibraryMembership(vi.fn());
    first.setExcluded(row, true);
    first.setFolderOnly(pack, true);
    await first.sync();
    expect(data().excluded).toEqual([row]);
    map.clear();
    const second = new LibraryMembership(vi.fn());
    await second.sync();
    expect(second.folderOnly(pack)).toBe(true);
    expect(second.isExcluded(row)).toBe(true);
    first.setExcluded(row, false);
    await first.sync();
    second.setFolderOnly(pack, false);
    await second.sync();
    expect(second.isExcluded(row)).toBe(false);
    expect(data().excluded).toEqual([]);
    expect(second.pending).toBe(false);
    expect(data().folders).toEqual([]);
    expect(second.folderOnly(pack)).toBe(false);
  });
  test('retries persisted edits and never uploads paths or other issuers', async () => {
    const { remote, data, map } = setup();
    const local = new LibraryMembership(vi.fn());
    remote.mockRejectedValueOnce(new Error('offline'));
    local.setExcluded(row, true);
    await Promise.resolve();
    expect(local.pending).toBe(true);
    expect(map.get(storageKey('be-music.library-membership'))).toContain('"dirty":true');
    const next = new LibraryMembership(vi.fn());
    next.setExcluded('local:path', true);
    next.setExcluded('registry:https://external.example:' + uuid + ':' + uuid, true);
    await next.sync();
    expect(data().excluded).toEqual([row]);
    expect(next.isExcluded('local:path')).toBe(true);
    expect(next.pending).toBe(false);
  });
  test('adds the choices of a merged guest to the account’s, whose own choice for a chart stays', async () => {
    const { map, data } = setup();
    const other = row.replace(/abc$/, 'abd');
    const own = new LibraryMembership(vi.fn());
    own.setExcluded('include:' + row, true);
    await own.sync();
    const key = storageKey('be-music.library-membership');
    const guest = { folders: ['package:' + uuid], excluded: [row, other], revision: 7 };
    const added = withGuestMembership(map.get(key)!, guest);
    map.set(key, added);
    const membership = new LibraryMembership(vi.fn());
    expect(membership.pending).toBe(true);
    await membership.sync();
    expect(membership.pending).toBe(false);
    expect(data()).toMatchObject({ folders: ['package:' + uuid], excluded: ['include:' + row, other] });
    // Nothing is left to add.
    expect(withGuestMembership(map.get(key)!, guest)).toBe(map.get(key));
    expect(withGuestMembership(added, 'unreadable')).toBe(added);
  });
  test('does not apply a delayed response after an account switch', async () => {
    const { remote } = setup();
    const before = new LibraryMembership(vi.fn());
    remote.mockImplementationOnce(async () => {
      setLibraryOwner('account-bob');
      return Response.json({ ...empty, revision: 1, excluded: [row] });
    });
    await before.sync();
    expect(before.isExcluded(row)).toBe(false);
    expect(new LibraryMembership(vi.fn()).isExcluded(row)).toBe(false);
  });

  test('sends an edit made during a write against its acknowledged revision', async () => {
    const { remote } = setup();
    const membership = new LibraryMembership(vi.fn());
    const writes: number[] = [];
    remote.mockImplementation(async (_url, init) => {
      if (init.method !== 'PUT') return Response.json({ ...empty, revision: 2 });
      const body = JSON.parse(init.body as string);
      writes.push(body.revision);
      if (body.revision === 0) membership.setExcluded(row, false);
      return Response.json({ ...body, revision: body.revision + 1 });
    });
    membership.setExcluded(row, true);
    await Promise.resolve();
    await membership.sync();
    expect(writes).toEqual([0, 1]);
    expect(membership.isExcluded(row)).toBe(false);
    expect(membership.pending).toBe(false);
  });

  test('keeps what two tabs of a guest choose, whichever chooses last', async () => {
    setup();
    setLibraryOwner('guest');
    const relist = vi.fn();
    const first = new LibraryMembership(relist);
    const second = new LibraryMembership(vi.fn());
    first.setFolderOnly(pack, true);
    second.setExcluded(row, true);
    expect(second.folderOnly(pack)).toBe(true);
    // Neither does a tab bring back what the other took out.
    second.setFolderOnly(pack, false);
    first.setExcluded('local:path', true);
    const later = new LibraryMembership(vi.fn());
    expect(later.folderOnly(pack)).toBe(false);
    expect(later.isExcluded(row)).toBe(true);
    expect(later.isExcluded('local:path')).toBe(true);
  });

  test('sends the choices of two tabs that write at the same time', async () => {
    const { data } = setup();
    const first = new LibraryMembership(vi.fn());
    const second = new LibraryMembership(vi.fn());
    first.setFolderOnly(pack, true);
    second.setExcluded(row, true);
    await Promise.all([first.sync(), second.sync()]);
    expect(data()).toMatchObject({ folders: ['package:' + uuid], excluded: [row] });
    for (const tab of [first, second, new LibraryMembership(vi.fn())]) {
      await tab.sync();
      expect(tab.folderOnly(pack)).toBe(true);
      expect(tab.isExcluded(row)).toBe(true);
      expect(tab.pending).toBe(false);
    }
  });

  test('takes over what another tab stored before it lists the library again', async () => {
    setup();
    const relist = vi.fn();
    const open = new LibraryMembership(relist);
    const other = new LibraryMembership(vi.fn());
    other.setFolderOnly(pack, true);
    await other.sync();
    expect(relist).not.toHaveBeenCalled();
    await open.sync();
    expect(open.folderOnly(pack)).toBe(true);
    expect(relist).toHaveBeenCalled();
  });

  test('leaves the choices as they are when the stored ones cannot be read', () => {
    const { map } = setup();
    setLibraryOwner('guest');
    const membership = new LibraryMembership(vi.fn());
    membership.setExcluded(row, true);
    map.set(storageKey('be-music.library-membership'), '{');
    membership.setFolderOnly(pack, true);
    const later = new LibraryMembership(vi.fn());
    expect(later.isExcluded(row)).toBe(true);
    expect(later.folderOnly(pack)).toBe(true);
  });

  test('keeps guest, unverified and local-only choices off the network', async () => {
    const { remote } = setup();
    for (const owner of ['guest', 'unverified', 'local-only']) {
      setLibraryOwner(owner);
      const membership = new LibraryMembership(vi.fn());
      membership.setExcluded(row, true);
      await membership.sync();
    }
    expect(remote).not.toHaveBeenCalled();
  });
});
