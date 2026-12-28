import type { BMSLibraryCatalogV0, CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import {
  catalogURLOf,
  deleteSubscription,
  fetchRegistryCourse,
  fetchRegistryPage,
  fetchRegistryTable,
  fetchLibraryReasons,
  fetchSubscriptions,
  otherLibraryReasons,
  libraryAddPath,
  libraryReleases,
  parseLibraryAddURL,
  putSubscription,
  readCatalog,
  previewCatalogUpdates,
  readLibraryCatalogs,
  registryCourseDefinition,
  registryCourseOf,
  subscriptionsToList,
  type LibrarySubscription,
} from './registry-library.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;

function entry(n: number): CatalogEntry {
  return {
    trackId: uuid(100 + n),
    distributionId: uuid(200 + n),
    releaseId: uuid(300 + n),
    manifestURL: `https://registry.example/v0/distributions/${uuid(200 + n)}/releases/1/manifest`,
    manifestDigest: 'a'.repeat(64),
    title: `Song ${n}`,
    artist: 'Ann',
    publisher: { id: uuid(1), kind: 'artist', name: 'Ann' },
  };
}

function page(entries: CatalogEntry[], revision: number, nextCursor?: string): BMSLibraryCatalogV0 {
  return {
    schemaVersion: '0.0.0',
    issuer: 'https://registry.example',
    target: { type: 'artist', id: uuid(1), name: 'Ann' },
    revision,
    updatedAt: '2026-12-07T00:00:00.000Z',
    entries,
    ...(nextCursor === undefined ? {} : { nextCursor }),
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('parseLibraryAddURL', () => {
  test('reads an add link and nothing else', () => {
    expect(parseLibraryAddURL(`https://play.example/library/add?type=package&id=${ID}`)).toEqual({
      type: 'package',
      id: ID,
    });
    // A Package's add link from before it was renamed from Compilation.
    expect(parseLibraryAddURL(`https://play.example/library/add?type=compilation&id=${ID}`)).toEqual({
      type: 'package',
      id: ID,
    });
    expect(parseLibraryAddURL(`https://play.example/library/add?type=course&id=${ID}`)).toEqual({
      type: 'course',
      id: ID,
    });
    expect(parseLibraryAddURL(`https://play.example/library/add?type=table&id=${ID}`)).toEqual({
      type: 'table',
      id: ID,
    });
    expect(parseLibraryAddURL(`https://play.example/library/add?type=user&id=${ID}`)).toBeUndefined();
    expect(parseLibraryAddURL('https://play.example/library/add?type=artist&id=ann')).toBeUndefined();
    expect(parseLibraryAddURL(`https://play.example/?type=artist&id=${ID}`)).toBeUndefined();
    expect(libraryAddPath({ type: 'artist', id: ID })).toBe(`/library/add?type=artist&id=${ID}`);
    expect(catalogURLOf('https://registry.example/', { type: 'track', id: ID })).toBe(
      `https://registry.example/v0/catalogs/track/${ID}`,
    );
  });
});

test.each(['', '..', '../other', '%2f', 'id?x', 'id#x', 'id\\other'])(
  'rejects an unsafe target %j before sending a request',
  async (id) => {
    const target = { type: 'track', id } as const;
    let calls = 0;
    const send = async () => {
      calls++;
      return new Response();
    };
    expect(() => catalogURLOf('https://registry.example', target)).toThrow('Invalid catalog target');
    expect((await putSubscription(target, send)).ok).toBe(false);
    expect((await deleteSubscription(target, send)).ok).toBe(false);
    expect(calls).toBe(0);
  },
);

describe('library reasons', () => {
  test('ask the player origin why a target is in the library, keeping well-formed reasons', async () => {
    const urls: string[] = [];
    const reasons = [
      { kind: 'chart', id: ID, name: 'Song' },
      { kind: 'package', id: 'p', name: 'Pack' },
      { kind: 'user', id: 'u', name: 'Nope' },
      { kind: 'artist', id: 'a' },
    ];
    const answer = await fetchLibraryReasons({ type: 'chart', id: ID }, async (url: string) => {
      urls.push(url);
      return json({ reasons });
    });
    expect(answer).toEqual({ ok: true, value: reasons.slice(0, 2) });
    expect(urls.map((url) => url.replace('http://localhost', ''))).toEqual([
      `/api/v0/library/contains?type=chart&id=${ID}`,
    ]);
    expect(await fetchLibraryReasons({ type: 'chart', id: ID }, async () => json({}, 401))).toEqual({
      ok: false,
      failure: 'sign-in-required',
    });
  });

  test("leave out the target's own subscription for what keeps it in the library", () => {
    const own = { kind: 'chart', id: ID, name: 'Song' } as const;
    const pack = { kind: 'package', id: ID, name: 'Pack' } as const;
    expect(otherLibraryReasons([own, pack], { type: 'chart', id: ID })).toEqual([pack]);
  });
});

describe('subscription calls', () => {
  test('waits for an earlier add before removing the same target without blocking another target', async () => {
    const calls: string[] = [];
    let finish!: () => void;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const send = async (url: string, init?: RequestInit) => {
      if (init?.method === 'GET') return json({ revision: 12 });
      expect(new Headers(init?.headers).get('be-music-subscription-revision')).toBe('12');
      calls.push(init!.method!);
      if (init?.method === 'PUT') await held;
      return json({});
    };
    const target = { type: 'artist', id: ID } as const;
    const add = putSubscription(target, send);
    const remove = deleteSubscription(target, send);
    await deleteSubscription({ ...target, type: 'package' }, send);
    expect(calls).toEqual(['PUT', 'DELETE']);
    finish();
    await Promise.all([add, remove]);
    expect(calls).toEqual(['PUT', 'DELETE', 'DELETE']);
  });

  test('never retries a conflict with a fresh revision', async () => {
    const calls: string[] = [];
    const result = await putSubscription({ type: 'artist', id: ID }, async (_url, init) => {
      calls.push(init!.method!);
      return init?.method === 'GET' ? json({ revision: 4 }) : json({}, 409);
    });
    expect(result.ok).toBe(false);
    expect(calls).toEqual(['GET', 'PUT']);
  });

  test('say why they failed', async () => {
    const calls: string[] = [];
    const answer =
      (status: number, body: unknown = {}) =>
      async (url: string, init?: RequestInit) => {
        if (init?.method === 'GET' && url.endsWith('/' + ID)) return json({ revision: 0 });
        calls.push(`${init?.method} ${url}`);
        return json(body, status);
      };
    expect(await fetchSubscriptions(answer(200, { items: [{ type: 'artist', id: ID }] }))).toMatchObject({
      ok: true,
      value: [{ id: ID }],
    });
    expect(await putSubscription({ type: 'artist', id: ID }, answer(401))).toEqual({
      ok: false,
      failure: 'sign-in-required',
    });
    expect(await putSubscription({ type: 'artist', id: ID }, answer(403))).toEqual({
      ok: false,
      failure: 'account-required',
    });
    expect(await deleteSubscription({ type: 'artist', id: ID }, answer(404))).toEqual({
      ok: false,
      failure: 'not-found',
    });
    expect(
      await fetchSubscriptions(async () => {
        throw new TypeError('offline');
      }),
    ).toEqual({ ok: false, failure: 'unavailable' });
    expect(calls.map((call) => call.replace('http://localhost', ''))).toEqual([
      'GET /api/v0/library/subscriptions',
      `PUT /api/v0/library/subscriptions/artist/${ID}`,
      // Refused, it asks whether the session can be renewed before it says to sign in.
      'undefined /api/auth/get-session',
      `PUT /api/v0/library/subscriptions/artist/${ID}`,
      `DELETE /api/v0/library/subscriptions/artist/${ID}`,
    ]);
  });

  test('call again once when the session had ended and is renewed, and not when the player signed out', async () => {
    const run = async (signedIn: boolean) => {
      const paths: string[] = [];
      const answer = await fetchSubscriptions(async (url) => {
        const { pathname } = new URL(url, 'http://localhost');
        paths.push(pathname);
        if (pathname === '/api/auth/get-session') return json(signedIn ? { user: { id: ID } } : null);
        return paths.length === 1 ? json({}, 401) : json({ items: [] });
      });
      return { answer, paths };
    };
    const list = '/api/v0/library/subscriptions';
    const session = '/api/auth/get-session';
    expect(await run(true)).toEqual({ answer: { ok: true, value: [] }, paths: [list, session, list] });
    expect(await run(false)).toEqual({
      answer: { ok: false, failure: 'sign-in-required' },
      paths: [list, session],
    });
  });

  test('keep what the library lists until the player has signed out', async () => {
    const listed = [{ type: 'artist', id: ID }] as unknown as LibrarySubscription[];
    const refused = (session: () => Response) => async (url: string) =>
      new URL(url, 'http://localhost').pathname === '/api/auth/get-session' ? session() : json({}, 401);
    const ended = () => new Response('null', { headers: { 'be-music-sign-in': 'available' } });
    expect(await subscriptionsToList(listed, async () => json({ items: [] }))).toEqual([]);
    expect(await subscriptionsToList(listed, async () => json({}, 503))).toBe(listed);
    expect(await subscriptionsToList(listed, async () => json({}, 403))).toEqual([]);
    expect(
      await subscriptionsToList(
        listed,
        refused(() => json(null)),
      ),
    ).toEqual([]);
    // Still signed in to Accounts, but the renewal brought no session (this test has no document to run it in).
    expect(await subscriptionsToList(listed, refused(ended))).toBe(listed);
  });
});

describe('readCatalog', () => {
  const url = `https://registry.example/v0/catalogs/artist/${uuid(1)}`;

  test('pages through one snapshot', async () => {
    const requested: string[] = [];
    const result = await readCatalog(url, async (requestURL) => {
      requested.push(requestURL);
      return requestURL === url ? json(page([entry(1)], 4, '4.200')) : json(page([entry(2)], 4));
    });
    expect(result.entries.map((item) => item.title)).toEqual(['Song 1', 'Song 2']);
    expect(requested).toEqual([url, `${url}?cursor=4.200`]);
  });

  test('uses the cached complete snapshot when the first page returns 304', async () => {
    const etag = '"snapshot"';
    const initial = await readCatalog(
      url,
      async () =>
        new Response(JSON.stringify(page([entry(1)], 5)), {
          headers: { etag },
        }),
    );
    const result = await readCatalog(
      url,
      async (requestURL, init) => {
        expect(requestURL).toBe(url);
        expect(new Headers(init?.headers).get('if-none-match')).toBe(etag);
        return new Response(null, { status: 304 });
      },
      undefined,
      initial,
    );
    expect(result).toBe(initial);
  });

  test('starts again once when the snapshot changes midway, then gives up', async () => {
    let calls = 0;
    const result = await readCatalog(url, async (requestURL) => {
      calls += 1;
      if (calls === 2) return json({ code: 'catalog-changed' }, 409);
      return requestURL === url ? json(page([entry(1)], 5, '5.200')) : json(page([entry(2)], 5));
    });
    expect(result.entries).toHaveLength(2);
    expect(calls).toBe(4);
    await expect(
      readCatalog(url, async (requestURL) => (requestURL === url ? json(page([entry(1)], 5, '5.200')) : json({}, 409))),
    ).rejects.toThrow('changed');
    await expect(readCatalog(url, async () => json({ schemaVersion: '0.0.0' }))).rejects.toThrow();
  });
});

describe('libraryReleases', () => {
  test('lists each release once with every subscription that reaches it', () => {
    const releases = libraryReleases([
      { name: 'Ann', entries: [entry(1), entry(2)] },
      { name: 'Pack', entries: [entry(2), entry(3)] },
    ]);
    expect(releases.map((release) => [release.entry.title, release.via])).toEqual([
      ['Song 1', ['Ann']],
      ['Song 2', ['Ann', 'Pack']],
      ['Song 3', ['Pack']],
    ]);
  });
});

describe('Registry Courses and tables', () => {
  const course = {
    id: ID,
    name: 'Dan 1',
    currentRevision: {
      revision: 1,
      courseFingerprint: 'f'.repeat(64),
      definition: {
        name: 'Dan 1',
        kind: 'grade',
        keyMode: 7,
        constraints: ['grade_mirror', 7],
        trophies: [{ name: 'gold', missRate: 1, scoreRate: 90 }, { name: 'broken' }],
        stages: [
          { md5: 'a'.repeat(32), sha256: 'b'.repeat(64), title: 'One', artist: 'Ann' },
          { md5: 'c'.repeat(32), chartFingerprint: 'x' },
        ],
      },
    },
  };

  test('reads a published Course with its revision and fingerprint', () => {
    expect(registryCourseOf(course)).toMatchObject({
      courseId: ID,
      revision: 1,
      courseFingerprint: 'f'.repeat(64),
      name: 'Dan 1',
      definition: course.currentRevision.definition,
      course: { name: 'Dan 1', kind: 'grade' },
    });
    // A Course without a published revision is not one the player can keep.
    expect(registryCourseOf({ ...course, currentRevision: { ...course.currentRevision, revision: undefined } })).toBe(
      undefined,
    );
    expect(registryCourseOf({ ...course, id: undefined })).toBeUndefined();
  });

  test('reads a published Course as a course definition', () => {
    expect(registryCourseDefinition(course)).toEqual({
      name: 'Dan 1',
      kind: 'grade',
      keyMode: 7,
      stages: [{ md5: 'a'.repeat(32), sha256: 'b'.repeat(64), title: 'One', artist: 'Ann' }, { md5: 'c'.repeat(32) }],
      constraints: ['grade_mirror'],
      trophies: [{ name: 'gold', missRate: 1, scoreRate: 90 }],
      release: true,
      source: { format: 'beatoraja-json' },
    });
    expect(registryCourseDefinition({ id: ID })).toBeUndefined();
    expect(
      registryCourseDefinition({ currentRevision: { definition: { kind: 'grade', stages: [] } } }),
    ).toBeUndefined();
    expect(
      registryCourseDefinition({
        currentRevision: { definition: { kind: 'nonstop', stages: [{ md5: 'a'.repeat(32) }] } },
      }),
    ).toMatchObject({ kind: 'nonstop', connections: [] });
  });

  test('fetch a Course and a table without credentials, saying why they failed', async () => {
    const calls: string[] = [];
    const answer =
      (status: number, body: unknown = {}) =>
      async (url: string, init?: RequestInit) => {
        calls.push(`${init?.credentials} ${url}`);
        return json(body, status);
      };
    expect(await fetchRegistryCourse('https://registry.example', ID, answer(200, course))).toMatchObject({
      ok: true,
      value: { courseId: ID, revision: 1, course: { name: 'Dan 1' } },
    });
    expect(await fetchRegistryCourse('https://registry.example', ID, answer(200, { id: ID }))).toEqual({
      ok: false,
      failure: 'not-found',
    });
    expect(await fetchRegistryCourse('https://registry.example', ID, answer(401))).toEqual({
      ok: false,
      failure: 'not-found',
    });
    expect(
      await fetchRegistryTable(
        'https://registry.example',
        ID,
        answer(200, { name: 'Insane', symbol: '★', tableURL: 'https://registry.example/tables/insane/' }),
      ),
    ).toEqual({ ok: true, value: { name: '★ Insane', tableURL: 'https://registry.example/tables/insane/' } });
    expect(await fetchRegistryTable('https://registry.example', ID, answer(200, { name: 'Draft' }))).toEqual({
      ok: false,
      failure: 'not-found',
    });
    expect(
      await fetchRegistryTable('https://registry.example', ID, async () => {
        throw new TypeError('offline');
      }),
    ).toEqual({ ok: false, failure: 'unavailable' });
    expect(calls).toEqual([
      `omit https://registry.example/v0/courses/${ID}`,
      `omit https://registry.example/v0/courses/${ID}`,
      `omit https://registry.example/v0/courses/${ID}`,
      `omit https://registry.example/v0/tables/${ID}`,
      `omit https://registry.example/v0/tables/${ID}`,
    ]);
  });

  test('ask what a page is about, and refuse an answer that names nothing to add', async () => {
    const calls: string[] = [];
    const page = (path: string, body: unknown, status = 200) =>
      fetchRegistryPage('https://registry.example', path, async (url, init) => {
        calls.push(`${init?.credentials} ${url}`);
        return json(body, status);
      });
    expect(await page('/artists/%E9%9F%B3', { type: 'artist', id: ID, name: '音' })).toEqual({
      ok: true,
      value: { type: 'artist', id: ID },
    });
    expect(calls).toEqual(['omit https://registry.example/v0/pages/resolve?path=%2Fartists%2F%25E9%259F%25B3']);
    const notFound = { ok: false, failure: 'not-found' };
    expect(await page('/artists/ann', {}, 404)).toEqual(notFound);
    expect(await page('/artists/ann', { type: 'release', id: ID })).toEqual(notFound);
    expect(await page('/artists/ann', { type: 'artist', id: 'ann' })).toEqual(notFound);
    expect(await page('/artists/ann', null)).toEqual(notFound);
    expect(await page('/artists/ann', {}, 503)).toEqual({ ok: false, failure: 'unavailable' });
  });
});

describe('readLibraryCatalogs', () => {
  const subscribed = `https://registry.example/v0/catalogs/artist/${uuid(1)}`;
  const external = 'https://other.example/catalog.json';
  const subscription = {
    type: 'artist' as const,
    id: uuid(1),
    name: 'Ann (added)',
    catalogURL: subscribed,
    subscribedAt: '',
  };

  test('previews changed and failed catalogs without changing the current listing', async () => {
    const original = await readCatalog(subscribed, async () => json(page([entry(1)], 1)));
    const read = new Map([
      [subscribed, original],
      [external, original],
    ]);
    const input = {
      subscriptions: [subscription],
      externalURLs: [external],
      read,
      signal: new AbortController().signal,
      fetch: async () => json(page([entry(2)], 1)),
      externalFetch: async () => json({}, 500),
    };
    expect(await previewCatalogUpdates(input)).toEqual({ changed: 1, total: 2, failed: 1 });
    expect(read.get(subscribed)).toBe(original);
    expect(read.get(external)).toBe(original);
    expect(
      await previewCatalogUpdates({
        ...input,
        fetch: async () => json(page([entry(1)], 1)),
        externalFetch: async () => json({}, 410),
      }),
    ).toEqual({ changed: 1, total: 2, failed: 0 });
    expect(read.size).toBe(2);
    await expect(previewCatalogUpdates({ ...input, signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  test("reads the subscriptions' catalogs, then the external ones, and learns each creator's name", async () => {
    const contextNames = new Map<string, string>();
    const catalogs = await readLibraryCatalogs({
      subscriptions: [subscription],
      externalURLs: [external],
      read: new Map(),
      contextNames,
      signal: new AbortController().signal,
      warn: () => undefined,
      fetch: async () => json(page([entry(1)], 1)),
      externalFetch: async () => json(page([entry(2)], 1)),
    });
    expect(catalogs.map((item) => item.subscribedAt)).toEqual([subscription.subscribedAt, undefined]);
    expect(catalogs.map((item) => item.externalURL)).toEqual([undefined, external]);
    expect(catalogs.map(({ name, entries }) => [name, entries[0]?.title])).toEqual([
      ['Ann (added)', 'Song 1'],
      ['Ann', 'Song 2'],
    ]);
    expect([...contextNames]).toEqual([[`creator:${uuid(1)}`, 'Ann (added)']]);
  });

  test('reads several at once and gives them in the order listed, whichever answers first', async () => {
    const answers: Array<() => void> = [];
    const ids = [1, 2, 3];
    const catalogs = readLibraryCatalogs({
      subscriptions: ids.map((id) => ({
        ...subscription,
        id: uuid(id),
        name: `Artist ${id}`,
        catalogURL: `https://registry.example/v0/catalogs/artist/${uuid(id)}`,
      })),
      externalURLs: [external],
      read: new Map(),
      contextNames: new Map(),
      signal: new AbortController().signal,
      warn: () => undefined,
      fetch: async (url) => {
        await new Promise<void>((resolve) => answers.push(resolve));
        const id = ids.find((value) => String(url).endsWith(uuid(value)))!;
        return json({ ...page([entry(id)], 1), target: { type: 'artist', id: uuid(id), name: `Artist ${id}` } });
      },
      externalFetch: async () => json(page([entry(4)], 1)),
    });
    expect(answers).toHaveLength(3);
    for (const answer of answers.reverse()) {
      answer();
      await new Promise((resolve) => setTimeout(resolve));
    }
    expect((await catalogs).map(({ entries }) => entries[0]?.title)).toEqual(['Song 1', 'Song 2', 'Song 3', 'Song 4']);
  });

  test('keeps what a catalog listed when it cannot be read, and drops one that is gone', async () => {
    const read = new Map();
    const options = {
      subscriptions: [subscription],
      externalURLs: [],
      read,
      contextNames: new Map<string, string>(),
      signal: new AbortController().signal,
      warn: () => undefined,
      externalFetch: async () => json({}, 500),
    };
    await readLibraryCatalogs({ ...options, fetch: async () => json(page([entry(1)], 1)) });
    const kept = await readLibraryCatalogs({ ...options, fetch: async () => json({}, 500) });
    expect(kept.map(({ entries }) => entries.length)).toEqual([1]);
    for (const status of [404, 409, 410, 500]) {
      const incomplete = await readLibraryCatalogs({
        ...options,
        fetch: async (url) => (String(url).includes('cursor=') ? json({}, status) : json(page([entry(2)], 2, '2.200'))),
      });
      expect(incomplete[0]?.entries.map(({ releaseId }) => releaseId)).toEqual([entry(1).releaseId]);
    }
    const wrongTarget = await readLibraryCatalogs({
      ...options,
      fetch: async () => json({ ...page([entry(2)], 2), target: { type: 'artist', id: uuid(2), name: 'Other' } }),
    });
    expect(wrongTarget[0]?.entries[0]?.releaseId).toBe(entry(1).releaseId);
    let calls = 0;
    const restart = await readLibraryCatalogs({
      ...options,
      fetch: async () => {
        calls += 1;
        return calls === 1 ? json(page([entry(2)], 2, 'next')) : json({}, calls === 2 ? 409 : 404);
      },
    });
    expect(restart[0]?.entries[0]?.releaseId).toBe(entry(1).releaseId);
    const gone = await readLibraryCatalogs({ ...options, fetch: async () => json({}, 404) });
    expect(gone).toEqual([]);
    expect(read.size).toBe(0);
  });
});
