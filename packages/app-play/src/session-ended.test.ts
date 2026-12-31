// A page that stays open longer than its session (ten minutes), against a Worker that answers as Play's does: everything
// the page asks for its player goes on once the session is renewed, and nothing is written for whoever else is signed in
// by then.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { readScoreboardAccount } from './account.ts';
import { OptionSettingsSync } from './option-settings-sync.ts';
import { readStoredOptionSettings, type OptionSettingsDocument } from './option-settings.ts';
import { fetchScoreboardRankingPage, fetchScoreboardRivalOrder, fetchScoreboardTopReplay } from './scoreboard.ts';
import { registryOrigin } from './service-links.ts';
import { LibraryMembership } from './services/library-membership.ts';
import { setLibraryOwner } from './services/library-owner.ts';
import { fetchChartSummaries, fetchRivals } from './services/scoreboard-lists.ts';
import { fetchSubscriptions } from './services/registry-library.ts';

interface Worker {
  /** Whose session the page has. */
  session: string | undefined;
  /** Who is signed in to Accounts: whose session a renewal brings. */
  accounts: string | undefined;
  settings: Record<string, OptionSettingsDocument>;
  membership: Record<string, { revision: number; folders: string[]; excluded: string[] }>;
  renewals: number;
  /** The requests other than of the session, by path. */
  requests: string[];
}
let worker: Worker;

const refusal = (error: string, status: number) => Response.json({ error }, { status });
const FINGERPRINT = `bmfp0:${'1'.repeat(64)}`;

async function answer(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const { pathname } = new URL(String(input), 'http://localhost');
  const { session, accounts } = worker;
  if (pathname === '/api/auth/get-session') {
    const hint = session === undefined && accounts !== undefined ? { 'be-music-sign-in': 'available' } : undefined;
    return Response.json(session === undefined ? null : { user: { id: session } }, { headers: hint });
  }
  worker.requests.push(`${init.method ?? 'GET'} ${pathname}`);
  const owner = new Headers(init.headers).get('be-music-library-owner');
  const other = owner !== null && owner !== (session === undefined ? 'guest' : `account-${session}`);
  if (pathname === '/api/player-settings') {
    if (other) return refusal('session-changed', 409);
    const stored = worker.settings[session ?? 'device'];
    if (init.method !== 'PUT') return stored ? Response.json(stored) : new Response(null, { status: 204 });
    const base = new Headers(init.headers).get('be-music-settings-base');
    if (base !== null && stored && base !== String(stored.updatedAt)) return refusal('stale-settings', 409);
    return Response.json((worker.settings[session ?? 'device'] = JSON.parse(init.body as string)));
  }
  if (pathname === '/api/library-preferences') {
    if (other) return refusal('session-changed', 409);
    if (session === undefined) return refusal('sign-in-required', 401);
    const stored = worker.membership[session] ?? { revision: 0, folders: [], excluded: [] };
    if (init.method !== 'PUT') return Response.json(stored);
    const next = JSON.parse(init.body as string);
    if (next.revision !== stored.revision) return Response.json(stored, { status: 409 });
    return Response.json((worker.membership[session] = { ...next, revision: stored.revision + 1 }));
  }
  if (pathname.startsWith('/api/v0/library/') && other)
    return refusal('session-changed', session === undefined ? 401 : 409);
  if (pathname === '/api/v0/charts/summaries') {
    const signedIn = session === undefined ? {} : { myRank: 2, rivals: [] };
    return Response.json({ charts: { [FINGERPRINT]: { players: 5, clearedPlayers: 3, ...signedIn } } });
  }
  if (session === undefined) return refusal('sign-in-required', 401);
  if (pathname === '/api/v0/me') return Response.json({ handle: session });
  if (pathname === '/api/v0/me/rivals')
    return Response.json({ rivals: [{ handle: `rival-of-${session}`, displayName: '' }] });
  if (pathname === '/api/v0/library/subscriptions') return Response.json({ items: [] });
  if (pathname.endsWith('/scoreboard')) return Response.json({ entries: [{ exScore: 10 }], players: 1 });
  return new Response(null, { status: 404 });
}

beforeEach(() => {
  worker = { session: 'a', accounts: 'a', settings: {}, membership: {}, renewals: 0, requests: [] };
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('fetch', vi.fn(answer));
  // The hidden frame a renewal runs in: it loads once Accounts has answered.
  vi.stubGlobal('document', {
    createElement: () => {
      let loaded: () => void;
      return {
        addEventListener: (_: string, listener: () => void) => (loaded = listener),
        load: () => loaded(),
        remove() {},
      };
    },
    body: {
      append: (frame: { load(): void }) => {
        worker.renewals++;
        worker.session = worker.accounts;
        queueMicrotask(() => frame.load());
      },
    },
  });
  setLibraryOwner('account-a');
});
afterEach(() => {
  setLibraryOwner(undefined);
  vi.unstubAllGlobals();
});

/** What the page's session comes to: it ended, and Accounts has `accounts` signed in. */
function end(accounts: string | undefined): void {
  Object.assign(worker, { session: undefined, accounts, requests: [] });
}

describe('the settings', () => {
  const document = (hiSpeed: number): OptionSettingsDocument => ({ version: 0, updatedAt: 1, settings: { hiSpeed } });
  async function open() {
    const sync = new OptionSettingsSync();
    sync.open(document(1));
    sync.save(document(2));
    await sync.flush();
    expect(worker.settings.a?.settings.hiSpeed).toBe(2);
    return sync;
  }

  test('reach the account after the session ended', async () => {
    const sync = await open();
    end('a');
    sync.save(document(3));
    await sync.flush();
    expect(worker.settings.a?.settings.hiSpeed).toBe(3);
    expect(worker.renewals).toBe(1);
    // The refused write and the one after the renewal: nothing was taken for another device's change.
    expect(worker.requests).toEqual(['PUT /api/player-settings', 'PUT /api/player-settings']);
  });

  test('are merged with another device’s after the session ended', async () => {
    const sync = await open();
    end('a');
    worker.settings.a = { version: 0, updatedAt: 9e12, settings: { hiSpeed: 2, gauge: 'HARD' } };
    sync.save(document(3));
    await sync.flush();
    expect(worker.settings.a?.settings).toMatchObject({ hiSpeed: 3, gauge: 'HARD' });
  });

  test.each([['b'], [undefined]])('are written for no one else once %s is signed in', async (accounts) => {
    const sync = await open();
    end(accounts);
    sync.save(document(3));
    await sync.flush();
    await sync.retryPendingEdits();
    expect(Object.keys(worker.settings)).toEqual(['a']);
    expect(worker.settings.a?.settings.hiSpeed).toBe(2);
    // Each time one write, and no reading of a conflict there is not.
    expect(worker.requests).toEqual(['PUT /api/player-settings', 'PUT /api/player-settings']);
    // They go out once the player is back.
    expect(readStoredOptionSettings(localStorage)?.settings.hiSpeed).toBe(3);
    worker.session = 'a';
    await sync.retryPendingEdits();
    expect(worker.settings.a?.settings.hiSpeed).toBe(3);
  });

  test('are read again after the session ended', async () => {
    await open();
    end('a');
    worker.settings.a = { version: 0, updatedAt: 9e12, settings: { hiSpeed: 5 } };
    await new OptionSettingsSync().reconcile();
    expect(readStoredOptionSettings(localStorage)?.settings.hiSpeed).toBe(5);
  });
});

describe('the library choices', () => {
  const uuid = '12345678-1234-1234-1234-123456789abc';
  const row = `registry:${registryOrigin('localhost')}:${uuid}:${uuid}`;

  test('reach the account after the session ended', async () => {
    const membership = new LibraryMembership(vi.fn());
    end('a');
    membership.setExcluded(row, true);
    await membership.sync();
    expect(worker.membership.a?.excluded).toEqual([row]);
    expect(membership.pending).toBe(false);
    expect(worker.renewals).toBe(1);
  });

  test.each([['b'], [undefined]])('are written for no one else once %s is signed in', async (accounts) => {
    const membership = new LibraryMembership(vi.fn());
    end(accounts);
    membership.setExcluded(row, true);
    await membership.sync();
    expect(worker.membership).toEqual({});
    expect(membership.pending).toBe(true);
    expect(worker.requests.every((request) => request.startsWith('PUT'))).toBe(true);
    worker.session = 'a';
    await membership.sync();
    expect(worker.membership.a?.excluded).toEqual([row]);
  });
});

describe('the account', () => {
  test('is read after the session ended, as the same player', async () => {
    end('a');
    expect(await readScoreboardAccount()).toEqual({ account: { handle: 'a' }, reached: true, owner: 'account-a' });
  });

  test('is another player’s, or no one’s, once they are signed in', async () => {
    end('b');
    expect(await readScoreboardAccount()).toMatchObject({ reached: true, owner: 'account-b' });
    end(undefined);
    expect(await readScoreboardAccount()).toEqual({ account: undefined, reached: true, owner: 'guest' });
    // The browser logs no 401.
    expect(worker.requests).toEqual([]);
  });

  test('is unknown, not signed out, while the session cannot be renewed', async () => {
    end('a');
    vi.stubGlobal('document', undefined);
    expect(await readScoreboardAccount()).toEqual({ account: undefined, reached: false, silentSignIn: true });
  });

  test('of a page nobody was signed in to is left to a navigation', async () => {
    setLibraryOwner('guest');
    end('a');
    expect(await readScoreboardAccount()).toEqual({
      account: undefined,
      reached: true,
      owner: 'guest',
      silentSignIn: true,
    });
    expect(worker.renewals).toBe(0);
  });
});

describe('what the Scoreboard tells the player', () => {
  const summaries = () => fetchChartSummaries({ ruleset: 'lr2', chartFingerprints: [FINGERPRINT] });

  test('is asked again after the session ended', async () => {
    end('a');
    expect(await fetchRivals()).toEqual([{ handle: 'rival-of-a', displayName: '' }]);
    end('a');
    expect(await fetchScoreboardRivalOrder()).toEqual(['rival-of-a']);
    end('a');
    expect(await fetchScoreboardRankingPage('c', 'lr2', 0, 1, { rivals: true })).toMatchObject({ players: 1 });
    end('a');
    await fetchScoreboardTopReplay('c', 'lr2', { rivals: true });
    expect(worker.requests).toHaveLength(2);
    end('a');
    expect(await fetchSubscriptions()).toEqual({ ok: true, value: [] });
    expect(worker.renewals).toBe(5);
  });

  test('of charts names the player’s place after the session ended', async () => {
    end('a');
    expect((await summaries()).get(FINGERPRINT)).toMatchObject({ players: 5, myRank: 2 });
    expect(worker.renewals).toBe(1);
    end(undefined);
    expect((await summaries()).get(FINGERPRINT)).toEqual({ players: 5, clearedPlayers: 3, rivals: [] });
    setLibraryOwner('guest');
    end(undefined);
    await summaries();
    expect(worker.requests).toEqual(['POST /api/v0/charts/summaries']);
  });

  test('is not read as another player’s', async () => {
    end('b');
    await expect(fetchRivals()).rejects.toThrow();
    end('b');
    expect(await fetchScoreboardRivalOrder()).toBeUndefined();
    end('b');
    // What the library lists stays as it is.
    expect(await fetchSubscriptions()).toEqual({ ok: false, failure: 'unavailable' });
  });
});

test('requests that find the session ended together renew it once', async () => {
  const membership = new LibraryMembership(vi.fn());
  const sync = new OptionSettingsSync();
  sync.open({ version: 0, updatedAt: 1, settings: {} });
  end('a');
  sync.save({ version: 0, updatedAt: 1, settings: { hiSpeed: 3 } });
  membership.setExcluded('path', true);
  await Promise.all([sync.flush(), membership.sync(), fetchRivals()]);
  expect(worker.renewals).toBe(1);
});
