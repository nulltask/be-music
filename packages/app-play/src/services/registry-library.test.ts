import type { BMSLibraryCatalogV1, CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test } from 'vite-plus/test';
import {
  catalogURLOf,
  deleteSubscription,
  fetchSubscriptions,
  libraryAddPath,
  libraryReleases,
  parseLibraryAddURL,
  putSubscription,
  readCatalog,
} from './registry-library.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;

function entry(n: number): CatalogEntry {
  return {
    trackId: uuid(100 + n),
    distributionId: uuid(200 + n),
    releaseId: uuid(300 + n),
    manifestURL: `https://registry.example/v1/distributions/${uuid(200 + n)}/releases/1/manifest`,
    manifestDigest: 'a'.repeat(64),
    title: `Song ${n}`,
    artist: 'Ann',
    publisher: { id: uuid(1), kind: 'artist', name: 'Ann' },
  };
}

function page(entries: CatalogEntry[], revision: number, nextCursor?: string): BMSLibraryCatalogV1 {
  return {
    schemaVersion: '1.0.0',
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
    expect(parseLibraryAddURL(`https://play.example/library/add?type=compilation&id=${ID}`)).toEqual({
      type: 'compilation',
      id: ID,
    });
    expect(parseLibraryAddURL(`https://play.example/library/add?type=user&id=${ID}`)).toBeUndefined();
    expect(parseLibraryAddURL('https://play.example/library/add?type=artist&id=ann')).toBeUndefined();
    expect(parseLibraryAddURL(`https://play.example/?type=artist&id=${ID}`)).toBeUndefined();
    expect(libraryAddPath({ type: 'artist', id: ID })).toBe(`/library/add?type=artist&id=${ID}`);
    expect(catalogURLOf('https://registry.example/', { type: 'track', id: ID })).toBe(
      `https://registry.example/v1/catalogs/track/${ID}`,
    );
  });
});

describe('subscription calls', () => {
  test('say why they failed', async () => {
    const calls: string[] = [];
    const answer =
      (status: number, body: unknown = {}) =>
      async (url: string, init?: RequestInit) => {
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
      `PUT /api/v0/library/subscriptions/artist/${ID}`,
      `DELETE /api/v0/library/subscriptions/artist/${ID}`,
    ]);
  });
});

describe('readCatalog', () => {
  const url = `https://registry.example/v1/catalogs/artist/${uuid(1)}`;

  test('pages through one snapshot', async () => {
    const requested: string[] = [];
    const result = await readCatalog(url, async (requestURL) => {
      requested.push(requestURL);
      return requestURL === url ? json(page([entry(1)], 4, '4.200')) : json(page([entry(2)], 4));
    });
    expect(result.entries.map((item) => item.title)).toEqual(['Song 1', 'Song 2']);
    expect(requested).toEqual([url, `${url}?cursor=4.200`]);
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
    await expect(readCatalog(url, async () => json({ schemaVersion: '1.0.0' }))).rejects.toThrow();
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
