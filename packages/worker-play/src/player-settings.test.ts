import { IssuerUnavailableError } from '@be-music/service-auth-client';
import { describe, expect, test, vi } from 'vite-plus/test';
import { handleLinkedGuests, handlePlayerSettings, type PlayerSettingsBucket } from './player-settings.ts';

interface Stored {
  bytes: Uint8Array;
  etag: string;
  contentEncoding?: string;
}

function bucket(): PlayerSettingsBucket & {
  values: Map<string, Stored>;
  seed(key: string, text: string): void;
} {
  const values = new Map<string, Stored>();
  let serial = 0;
  return {
    values,
    seed(key, text) {
      serial += 1;
      values.set(key, { bytes: new TextEncoder().encode(text), etag: `seed-${serial}` });
    },
    get: async (key) => {
      const stored = values.get(key);
      if (stored === undefined) return null;
      return {
        etag: stored.etag,
        httpMetadata: stored.contentEncoding === undefined ? undefined : { contentEncoding: stored.contentEncoding },
        arrayBuffer: async () => stored.bytes.slice().buffer,
      };
    },
    head: async (key) => values.get(key) ?? null,
    put: async (key, value, options) => {
      const current = values.get(key);
      if (options?.onlyIf.etagMatches !== undefined && current?.etag !== options.onlyIf.etagMatches) return null;
      if (options?.onlyIf.etagDoesNotMatch === '*' && current !== undefined) return null;
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
      serial += 1;
      const etag = `etag-${serial}`;
      values.set(key, { bytes, etag, contentEncoding: options?.httpMetadata?.contentEncoding });
      return { etag };
    },
    delete: async (key) => {
      values.delete(key);
    },
  };
}

async function storedJSON(stored: Stored): Promise<unknown> {
  const buffer = new ArrayBuffer(stored.bytes.byteLength);
  new Uint8Array(buffer).set(stored.bytes);
  const text =
    stored.contentEncoding === 'gzip'
      ? await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : new TextDecoder().decode(buffer);
  return JSON.parse(text);
}

const document = {
  version: 0,
  updatedAt: 20,
  settings: { gauge: 'HARD', loudnessNormalization: true },
};

function put(store: PlayerSettingsBucket, body: unknown = document, cookie?: string): Promise<Response> {
  return handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', {
      method: 'PUT',
      headers: {
        origin: 'https://play.be-music.app',
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
    store,
    undefined,
    20,
  );
}

describe('handlePlayerSettings', () => {
  test('sets a device cookie and returns the newer document', async () => {
    const store = bucket();
    const saved = await put(store);
    expect(saved.status).toBe(200);
    const cookie = saved.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('__Host-be-music.device=');
    expect(cookie).toContain('HttpOnly');
    const id = /__Host-be-music\.device=([a-f0-9]{32})/.exec(cookie)?.[1];
    const read = await handlePlayerSettings(
      new Request('https://play.be-music.app/api/player-settings', {
        headers: { cookie: `__Host-be-music.device=${id}` },
      }),
      store,
      undefined,
      30,
    );
    expect(await read.json()).toMatchObject({ settings: { gauge: 'HARD' } });
    const older = await put(
      store,
      { ...document, updatedAt: 10, settings: { gauge: 'EASY' } },
      `__Host-be-music.device=${id}`,
    );
    expect(await older.json()).toMatchObject({ updatedAt: 20, settings: { gauge: 'HARD' } });
  });

  test('keeps an account copy when a session is present', async () => {
    const store = bucket();
    await handlePlayerSettings(
      new Request('https://play.be-music.app/api/player-settings', {
        method: 'PUT',
        headers: { origin: 'https://play.be-music.app', 'content-type': 'application/json' },
        body: JSON.stringify(document),
      }),
      store,
      'account-1',
      20,
    );
    expect([...store.values.keys()].some((key) => key.includes('account/account-1'))).toBe(true);
  });

  test('refuses a put from another origin', async () => {
    const response = await handlePlayerSettings(
      new Request('https://play.be-music.app/api/player-settings', {
        method: 'PUT',
        headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
        body: JSON.stringify(document),
      }),
      bucket(),
      undefined,
    );
    expect(response.status).toBe(403);
  });
});

test('does not replace client edit ordering with a faster server clock', async () => {
  const store = bucket();
  const cookie = `__Host-be-music.device=${'a'.repeat(32)}`;
  const request = (updatedAt: number, gauge: string) =>
    new Request('https://play.be-music.app/api/player-settings', {
      method: 'PUT',
      headers: { origin: 'https://play.be-music.app', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 0, updatedAt, settings: { gauge } }),
    });
  await handlePlayerSettings(request(20, 'HARD'), store, undefined, 10000);
  const response = await handlePlayerSettings(request(21, 'EASY'), store, undefined, 10001);
  expect(await response.json()).toMatchObject({ updatedAt: 21, settings: { gauge: 'EASY' } });
});

test('reading settings never writes an older snapshot back to the bucket', async () => {
  const store = bucket();
  const cookie = `__Host-be-music.device=${'a'.repeat(32)}`;
  const deviceKey = `player-settings/device/${'a'.repeat(32)}`;
  const accountKey = 'player-settings/account/user';
  store.seed(accountKey, JSON.stringify(document));
  const putSpy: string[] = [];
  const putOriginal = store.put;
  store.put = async (key, value, options) => {
    putSpy.push(key);
    return putOriginal(key, value, options);
  };
  await handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', { headers: { cookie } }),
    store,
    'user',
    30,
  );
  expect(putSpy).toEqual([]);
  expect(store.values.has(deviceKey)).toBe(false);
});

test('retries a concurrent write without overwriting its newer version', async () => {
  const store = bucket();
  const id = 'a'.repeat(32);
  const key = `player-settings/device/${id}`;
  store.seed(key, JSON.stringify(document));
  const originalPut = store.put;
  let race = true;
  store.put = async (path, value, options) => {
    if (race) {
      race = false;
      store.seed(path, JSON.stringify({ ...document, updatedAt: 100, settings: { gauge: 'EASY' } }));
    }
    return originalPut(path, value, options);
  };
  const response = await put(store, { ...document, updatedAt: 30 }, `__Host-be-music.device=${id}`);
  expect(await response.json()).toMatchObject({ updatedAt: 100, settings: { gauge: 'EASY' } });
  expect(await storedJSON(store.values.get(key)!)).toMatchObject({ updatedAt: 100 });
});

test('reads an object stored without compression', async () => {
  const store = bucket();
  const id = 'b'.repeat(32);
  const key = `player-settings/device/${id}`;
  store.seed(key, JSON.stringify({ version: 0, updatedAt: 40, settings: { gauge: 'EASY' } }));
  const read = await handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', {
      headers: { cookie: `__Host-be-music.device=${id}` },
    }),
    store,
    undefined,
  );
  expect(await read.json()).toMatchObject({ version: 0, updatedAt: 40, settings: { gauge: 'EASY' } });
  expect(store.values.get(key)?.contentEncoding).toBeUndefined();
});

test('treats a document stamped with an older version as absent', async () => {
  const store = bucket();
  expect((await put(store, { ...document, version: 1 })).status).toBe(400);
  const id = 'c'.repeat(32);
  const key = `player-settings/device/${id}`;
  store.seed(key, JSON.stringify({ version: 1, updatedAt: 40, settings: { gauge: 'EASY' } }));
  const read = await handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', {
      headers: { cookie: `__Host-be-music.device=${id}` },
    }),
    store,
    undefined,
  );
  expect(read.status).toBe(204);
  expect(store.values.get(key)?.contentEncoding).toBeUndefined();
});

test('reset retains no setting values and rejects delayed pre-reset saves', async () => {
  const store = bucket();
  const id = 'a'.repeat(32),
    cookie = `__Host-be-music.device=${id}`;
  await put(store, document, cookie);
  const reset = await handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', {
      method: 'DELETE',
      headers: { origin: 'https://play.be-music.app', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ ...document, updatedAt: 10, deleted: true }),
    }),
    store,
    'user',
    99999,
  );
  const deleted = await reset.json();
  expect(deleted).toEqual({ version: 0, updatedAt: 21, settings: {}, deleted: true });
  expect(await (await put(store, document, cookie)).json()).toEqual(deleted);
  for (const value of store.values.values()) {
    expect(value.contentEncoding).toBe('gzip');
    expect(value.bytes[0]).toBe(0x1f);
    expect(value.bytes[1]).toBe(0x8b);
    expect(await storedJSON(value)).toEqual(deleted);
  }
  const read = await handlePlayerSettings(
    new Request('https://play.be-music.app/api/player-settings', { headers: { cookie } }),
    store,
    'user',
  );
  expect(await read.json()).toEqual(deleted);
});

test('repeated reset retries keep the same empty revision barrier', async () => {
  const store = bucket();
  const cookie = `__Host-be-music.device=${'a'.repeat(32)}`;
  const request = () =>
    new Request('https://play.be-music.app/api/player-settings', {
      method: 'DELETE',
      headers: { origin: 'https://play.be-music.app', cookie },
      body: JSON.stringify({ version: 0, updatedAt: 30, settings: {}, deleted: true }),
    });
  const first = await (await handlePlayerSettings(request(), store, undefined)).json();
  expect(await (await handlePlayerSettings(request(), store, undefined)).json()).toEqual(first);
});

test('returns a conflict when conditional writes keep racing', async () => {
  const store = bucket();
  store.put = async () => null;
  expect((await put(store)).status).toBe(409);
});

/** Favourites as a Registry chart's row names them, which is most of what a player's document holds. */
const registryCharts = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const id = `12345678-1234-1234-1234-${String(index).padStart(12, '0')}`;
    return `registry:https://registry.be-music.app:${id}:${id}`;
  });

test('takes the document of a player with thousands of favourites', async () => {
  const settings = { favorites: { charts: registryCharts(5000), music: [] } };
  const response = await put(bucket(), { ...document, settings });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ settings });
});

test('limits UTF-8 request bytes rather than JavaScript character count', async () => {
  const text = (bytes: number) => ({ ...document, settings: { text: 'あ'.repeat(bytes / 3) } });
  expect((await put(bucket(), text(900 * 1024))).status).toBe(200);
  expect((await put(bucket(), text(1025 * 1024))).status).toBe(413);
});

test('keeps favourites separate on one device and rejects a stale session', async () => {
  const store = bucket();
  const cookie = `__Host-be-music.device=${'a'.repeat(32)}`;
  const request = (owner: string, subject?: string, chart?: string) =>
    handlePlayerSettings(
      new Request('https://play.be-music.app/api/player-settings', {
        headers: { cookie, origin: 'https://play.be-music.app', 'be-music-library-owner': owner },
        ...(chart
          ? {
              method: 'PUT',
              body: JSON.stringify({ ...document, settings: { favorites: { charts: [chart], music: [] } } }),
            }
          : {}),
      }),
      store,
      subject,
    );
  expect((await request('account-a', 'a', 'first')).status).toBe(200);
  expect((await request('guest')).status).toBe(204);
  expect((await request('account-b', 'b')).status).toBe(204);
  expect((await request('account-a', 'b', 'wrong')).status).toBe(409);
  expect((await request('account-a', 'a')).status).toBe(200);
  expect(await (await request('account-a', 'a')).json()).toMatchObject({
    settings: { favorites: { charts: ['first'] } },
  });
});

describe('account library preferences', () => {
  const origin = 'https://play.be-music.app';
  const folder = 'package:12345678-1234-1234-1234-123456789abc';
  const base = { revision: 0, folders: [], excluded: [] };
  function request(subject: string, document?: unknown, source = origin) {
    return new Request(origin + '/api/library-preferences', {
      headers: { origin: source, 'be-music-library-owner': 'account-' + subject },
      ...(document ? { method: 'PUT', body: JSON.stringify(document) } : {}),
    });
  }

  test('requires the matching account and same-origin writes', async () => {
    const store = bucket();
    expect((await handlePlayerSettings(request('a'), store, undefined)).status).toBe(409);
    expect((await handlePlayerSettings(request('a'), store, 'b')).status).toBe(409);
    expect((await handlePlayerSettings(request('a', base, 'https://other.example'), store, 'a')).status).toBe(403);
    expect((await handlePlayerSettings(request('a', { ...base, excluded: ['local:path'] }), store, 'a')).status).toBe(
      400,
    );
    expect(store.values.size).toBe(0);
  });

  test('takes thousands of hidden charts, and refuses more than a document may hold', async () => {
    const store = bucket();
    const hide = (count: number) =>
      handlePlayerSettings(request('a', { ...base, excluded: registryCharts(count) }), store, 'a');
    expect((await hide(12_000)).status).toBe(413);
    const response = await hide(5000);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...base, revision: 1, excluded: registryCharts(5000) });
  });

  test('pauses account sync independently of legacy settings and restores the same revision', async () => {
    const store = bucket();
    const snapshot = { ...base, folders: [folder] };
    const call = (doc?: unknown) => handlePlayerSettings(request('a', doc), store, 'a', 1000, false);
    expect((await handlePlayerSettings(request('a', snapshot), store, 'a')).status).toBe(200);
    expect((await call()).status).toBe(503);
    expect((await call({ ...base, revision: 1 })).status).toBe(503);
    const options = new Request(origin + '/api/player-settings', {
      method: 'PUT',
      headers: { origin, 'be-music-library-owner': 'account-a' },
      body: JSON.stringify({ version: 0, updatedAt: 1000, settings: { gauge: 'HARD' } }),
    });
    expect((await handlePlayerSettings(options, store, 'a', 1000, false)).status).toBe(200);
    expect(await (await handlePlayerSettings(request('a'), store, 'a')).json()).toEqual({ ...snapshot, revision: 1 });
  });

  test('isolates accounts and preserves a removal against concurrent and stale writes', async () => {
    const store = bucket();
    const call = (body?: unknown) => handlePlayerSettings(request('a', body), store, 'a');
    expect(await (await call()).json()).toEqual(base);
    const add = { ...base, folders: [folder, folder] };
    const replies = await Promise.all([call(add), call(add)]);
    expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await (await call()).json()).toEqual({ ...base, revision: 1, folders: [folder] });
    expect(await (await handlePlayerSettings(request('b'), store, 'b')).json()).toEqual(base);
    expect((await call({ ...base, revision: 1 })).status).toBe(200);
    expect((await call(add)).status).toBe(409);
    expect(await (await call()).json()).toEqual({ ...base, revision: 2 });
  });
});

test('rejects a stale signed-in settings base even with a later client timestamp', async () => {
  const store = bucket();
  const save = (base: number, updatedAt: number) =>
    handlePlayerSettings(
      new Request('https://play.be-music.app/api/player-settings', {
        method: 'PUT',
        headers: {
          origin: 'https://play.be-music.app',
          'be-music-library-owner': 'account-a',
          'be-music-settings-base': String(base),
        },
        body: JSON.stringify({ ...document, updatedAt }),
      }),
      store,
      'a',
    );
  expect((await save(-1, 10)).status).toBe(200);
  expect((await save(10, 20)).status).toBe(200);
  expect((await save(10, 100)).status).toBe(409);
  expect((await save(20, 21)).status).toBe(200);
});

describe('the copies of a guest merged into the account', () => {
  const origin = 'https://play.be-music.app';
  const membership = { revision: 3, folders: [], excluded: ['track:https://registry.example:1'] };
  const own = 'player-settings/account/';
  const call = (
    store: PlayerSettingsBucket,
    {
      method = 'GET',
      guest = 'g',
      subject,
      owner = 'account-a',
      linked = async () => ['g'],
      from = origin,
      sync = true,
    }: Partial<Record<'method' | 'guest' | 'subject' | 'owner' | 'from', string>> & {
      linked?: () => Promise<readonly string[] | undefined>;
      sync?: boolean;
    } = { subject: 'a' },
  ) =>
    handleLinkedGuests(
      new Request(`${origin}/api/linked-guests${guest && `/${guest}`}`, {
        method,
        headers: { origin: from, 'be-music-library-owner': owner },
      }),
      store,
      subject,
      linked,
      sync,
    );
  const seeded = () => {
    const store = bucket();
    for (const id of ['g', 'other']) {
      store.seed(`${own}${id}/library`, JSON.stringify(document));
      store.seed(`${own}${id}/membership`, JSON.stringify(membership));
    }
    store.seed(`${own}a/library`, JSON.stringify({ ...document, updatedAt: 1 }));
    return store;
  };

  test('are read, and deleted without touching the account', async () => {
    const store = seeded();
    store.seed(`${own}g`, JSON.stringify(document));
    const read = await call(store);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ settings: document, membership });
    expect((await call(store, { subject: 'a', method: 'DELETE' })).status).toBe(204);
    expect([...store.values.keys()].filter((key) => key.startsWith(`${own}g`))).toEqual([]);
    expect(store.values.has(`${own}a/library`)).toBe(true);
    expect((await call(store)).status).toBe(204);
    expect((await call(store, { subject: 'a', method: 'DELETE' })).status).toBe(204);
  });

  test('are found by the names Accounts gives, for the account of the page alone', async () => {
    const store = seeded();
    const guests = ['g', 'other', 'moved', 'earlier', 'choices'];
    store.seed(`${own}earlier`, JSON.stringify(document));
    store.seed(`${own}choices/membership`, JSON.stringify(membership));
    const names = async () =>
      (await call(store, { subject: 'a', guest: '', linked: async () => guests })).json() as Promise<unknown>;
    expect(await names()).toEqual({ guests, copies: ['g', 'other', 'earlier', 'choices'] });
    for (const guest of ['earlier', 'choices'])
      await call(store, { subject: 'a', method: 'DELETE', guest, linked: async () => guests });
    expect(await names()).toEqual({ guests, copies: ['g', 'other'] });
    const asked = vi.fn(async () => ['g']);
    const status = async (options: Parameters<typeof call>[1]) =>
      (await call(store, { guest: '', linked: asked, ...options })).status;
    expect(await status({ subject: undefined })).toBe(401);
    expect(await status({ subject: 'a', owner: 'account-b' })).toBe(409);
    expect(asked).not.toHaveBeenCalled();
    expect(await status({ subject: 'a', method: 'DELETE' })).toBe(405);
    expect(store.values.size).toBe(5);
  });

  test('come from the earlier place where the guest never saved again', async () => {
    const store = bucket();
    store.seed(`${own}g`, JSON.stringify(document));
    expect(await (await call(store)).json()).toEqual({ settings: document, membership: null });
  });

  test.each([
    ['a guest Accounts does not name', { linked: async () => [] }, 403],
    ['a session Accounts no longer takes', { linked: async () => undefined }, 401],
    [
      'a session Accounts cannot be asked about',
      { linked: () => Promise.reject(new IssuerUnavailableError('down')) },
      503,
    ],
    ['another guest', { guest: 'other' }, 403],
    ['a path under a guest', { guest: 'g/library' }, 403],
    ['the account itself', { guest: 'a', linked: async () => ['a'] }, 403],
    ['a page of another account', { owner: 'account-b' }, 409],
    ['no session', { subject: undefined }, 401],
    ['a pause of the sync', { sync: false }, 503],
  ])('stay closed to %s', async (_what, options, status) => {
    const store = seeded();
    for (const method of ['GET', 'DELETE'])
      expect((await call(store, { subject: 'a', ...options, method })).status).toBe(status);
    expect(store.values.size).toBe(5);
  });

  test('are not deleted by another site, nor written', async () => {
    const store = seeded();
    expect((await call(store, { subject: 'a', method: 'DELETE', from: 'https://attacker.example' })).status).toBe(403);
    expect((await call(store, { subject: 'a', method: 'PUT' })).status).toBe(405);
    expect(store.values.size).toBe(5);
  });

  test('stay where a newer version stored them', async () => {
    const store = seeded();
    store.seed(`${own}g/library`, JSON.stringify({ ...document, version: 9 }));
    expect((await call(store)).status).toBe(503);
  });
});
