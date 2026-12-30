import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { eq, count } from 'drizzle-orm';
import { startTestBindings } from './test-support/support.ts';
import { currentIdentity, syncIdentity, loadSession, oidcEnv } from './auth.ts';
import { openDatabase } from './db/client.ts';
import {
  bestScore,
  course,
  courseBestScore,
  courseScore,
  courseScoreResult,
  oidcIdentity,
  profile,
  score,
  scoreResult,
  user,
} from './db/schema.ts';
import type { Env } from './env.ts';
import { resolveFormerHandle } from './profiles.ts';
let env: Env;
let dispose: () => Promise<void>;
beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(async () => {
  await dispose();
});
describe('OIDC player identities', () => {
  test('requires complete explicit OIDC configuration', () => {
    expect(() => oidcEnv(env)).toThrow('Incomplete OIDC configuration');
    const values = {
      AUTH_ISSUER: 'https://accounts.example/api/auth',
      PUBLIC_ORIGIN: 'https://scoreboard.example',
      OIDC_CLIENT_ID: 'scoreboard',
      SESSION_SECRET: 'session-secret-with-at-least-32-characters',
      API_AUDIENCE: 'https://scoreboard.example',
    };
    expect(oidcEnv({ ...env, ...values })).toEqual(values);
  });
  test('uses issuer and subject, keeps the profile, and updates anonymous/passkey metadata', async () => {
    const identity = {
      issuer: 'https://accounts.example/api/auth',
      sub: 'same-subject',
      name: 'External Name',
      anonymous: true,
    };
    const id = await syncIdentity(env, identity);
    const db = openDatabase(env.DB);
    await db.update(profile).set({ displayName: 'Chosen Name' }).where(eq(profile.userId, id));
    expect(await syncIdentity(env, { ...identity, anonymous: false, passkeys: 2 })).toBe(id);
    expect((await db.query.profile.findFirst({ where: eq(profile.userId, id) }))?.displayName).toBe('Chosen Name');
    expect((await db.query.user.findFirst({ where: eq(user.id, id) }))?.isAnonymous).toBe(false);
    expect((await db.query.user.findFirst({ where: eq(user.id, id) }))?.passkeyCount).toBe(2);
    expect(await syncIdentity(env, { ...identity, issuer: 'https://other.example/api/auth' })).not.toBe(id);
  });
  test('concurrent first requests converge on one player and one profile', async () => {
    const identity = {
      issuer: 'https://accounts.example/api/auth',
      sub: 'concurrent-user',
      name: 'Player',
      anonymous: true,
    };
    const ids = await Promise.all(Array.from({ length: 4 }, () => syncIdentity(env, identity)));
    expect(new Set(ids).size).toBe(1);
    const rows = await openDatabase(env.DB).select({ n: count() }).from(profile).where(eq(profile.userId, ids[0]));
    expect(rows[0].n).toBe(1);
  });
  test('keeps a migrated local player ID', async () => {
    const db = openDatabase(env.DB);
    await db.insert(user).values({ id: 'legacy-player', name: 'Player', email: 'legacy@example.invalid' });
    await db
      .insert(oidcIdentity)
      .values({ issuer: 'https://accounts.example/api/auth', subject: 'legacy-player', userId: 'legacy-player' });
    expect(
      await syncIdentity(env, {
        issuer: 'https://accounts.example/api/auth',
        sub: 'legacy-player',
        name: 'New name',
        anonymous: false,
      }),
    ).toBe('legacy-player');
  });
  test('retargets linked guests idempotently and keeps their mapping as a tombstone', async () => {
    const db = openDatabase(env.DB);
    const issuer = 'https://accounts.example/api/auth';
    const guest = await syncIdentity(env, { issuer, sub: 'guest-to-link', name: 'Guest', anonymous: true });
    const identity = {
      issuer,
      sub: 'registered-target',
      name: 'Player',
      anonymous: false,
      linkedGuests: ['guest-to-link'],
    };
    const target = await syncIdentity(env, identity);
    expect(await syncIdentity(env, identity)).toBe(target);
    expect(await db.query.user.findFirst({ where: eq(user.id, guest) })).toBeUndefined();
    const mapping = await db.query.oidcIdentity.findFirst({ where: eq(oidcIdentity.subject, 'guest-to-link') });
    expect(mapping?.userId).toBe(target);
    expect((await db.select({ n: count() }).from(profile).where(eq(profile.userId, target)))[0].n).toBe(1);
  });
  test('finishes a merge that failed at any step on the next request', async () => {
    const db = openDatabase(env.DB);
    const issuer = 'https://accounts.example/api/auth';
    const chartFingerprint = 'bmfp0:guest-merge';
    const courseFingerprint = 'bmcourse0:guest-merge';
    await env.DB.prepare(
      `insert into chart (chart_fingerprint, title, note_count, play_fingerprints, document_key, status, created_at, updated_at)
       values (?, 'Chart', 10, '[]', 'k', 'listed', 0, 0)`,
    )
      .bind(chartFingerprint)
      .run();
    await db
      .insert(course)
      .values({ courseFingerprint, name: 'Course', kind: 'grade', constraints: [], stageChartFingerprints: [] });
    const run = {
      playedRuleset: 'lr2' as const,
      gauge: 'GROOVE',
      assisted: false,
      assistFlags: [],
      verification: 'L4',
      serverEngine: 'e',
      replayKey: 'r',
    };
    const figures = {
      ruleset: 'lr2' as const,
      rulesetRevision: 'lr2/0',
      exScore: 14,
      noteCount: 10,
      clearLamp: 1,
      missCount: 3,
      maxCombo: 7,
      gaugeType: 'GROOVE',
      gaugeFinal: 0,
      judges: {},
    };

    let failed = true;
    let steps = 0;
    for (let failAt = 1; failed; failAt += 1) {
      const id = `merge-${failAt}`;
      const guest = await syncIdentity(env, { issuer, sub: `${id}-guest`, name: 'Guest', anonymous: true });
      await db.insert(score).values({
        ...run,
        id,
        submissionId: id,
        userId: guest,
        chartFingerprint,
        playFingerprint: 'p',
      });
      await db.insert(scoreResult).values({ ...figures, scoreId: id });
      await db.insert(courseScore).values({
        ...run,
        id,
        submissionId: id,
        userId: guest,
        courseFingerprint,
        stagesPlayed: 1,
      });
      await db.insert(courseScoreResult).values({ ...figures, courseScoreId: id, stagesPlayed: 1 });
      const kept = { issuer, sub: `${id}-kept`, name: 'Player', anonymous: false, linkedGuests: [`${id}-guest`] };
      const target = await syncIdentity(env, { ...kept, linkedGuests: [] });

      // The database is lost at the `failAt`-th call; the last round reaches the end.
      let calls = 0;
      const lose = () => {
        calls += 1;
        if (calls === failAt) throw new Error('D1_ERROR: network connection lost');
      };
      const flaky = new Proxy(env.DB, {
        get(database, property) {
          if (property === 'prepare') return (query: string) => (lose(), database.prepare(query));
          if (property === 'batch')
            return (list: D1PreparedStatement[]) => Promise.resolve().then(() => (lose(), database.batch(list)));
          const value: unknown = Reflect.get(database, property);
          return typeof value === 'function' ? value.bind(database) : value;
        },
      });
      failed = await syncIdentity({ ...env, DB: flaky }, kept).then(
        () => false,
        () => true,
      );
      if (failed) steps += 1;
      expect(await syncIdentity(env, kept)).toBe(target);

      const bests = { bestEx: 14, bestExScoreId: id, playCount: 1 };
      expect(await db.select().from(bestScore).where(eq(bestScore.userId, target))).toMatchObject([bests]);
      expect(await db.select().from(courseBestScore).where(eq(courseBestScore.userId, target))).toMatchObject([bests]);
      expect(await db.query.user.findFirst({ where: eq(user.id, guest) })).toBeUndefined();
    }
    expect(steps).toBeGreaterThan(10);
    // One round per database call of a merge, which takes over the usual limit on a busy machine.
  }, 120_000);
  test('gives a handle to the account Accounts gave it to, whoever held it here', async () => {
    const issuer = 'https://accounts.example/api/auth';
    const profiles: Record<string, { handle: string; displayName: string }> = {
      holder: { handle: 'first_handle', displayName: 'Holder' },
    };
    const settings = {
      ...env,
      AUTH_ISSUER: issuer,
      ACCOUNTS: {
        fetch: async (request: Request) => {
          const found = profiles[decodeURIComponent(new URL(request.url).pathname.split('/').at(-1)!)];
          if (found === undefined) return new Response(null, { status: 404 });
          return Response.json({ ...found, avatarURL: `https://accounts.example/profiles/${found.handle}/avatar?v=g` });
        },
      },
    } as unknown as Env;
    const sync = (sub: string) => syncIdentity(settings, { issuer, sub, name: sub, anonymous: false });
    const db = openDatabase(env.DB);
    const profileOf = (userId: string) => db.query.profile.findFirst({ where: eq(profile.userId, userId) });

    const holder = await sync('holder');
    profiles.holder!.handle = 'second_handle';
    expect(await sync('holder')).toBe(holder);
    expect(await resolveFormerHandle(db, 'first_handle')).toBe('second_handle');
    // Accounts merged the holder into another account, which freed both the handle and the former one.
    delete profiles.holder;
    profiles.newcomer = { handle: 'second_handle', displayName: 'Newcomer' };
    profiles.other = { handle: 'first_handle', displayName: 'Other' };
    const newcomer = await sync('newcomer');
    const other = await sync('other');
    expect(await profileOf(newcomer)).toMatchObject({ handle: 'second_handle', displayName: 'Newcomer' });
    expect(await profileOf(other)).toMatchObject({ handle: 'first_handle', displayName: 'Other' });
    expect(await resolveFormerHandle(db, 'first_handle')).toBeUndefined();
    expect(await profileOf(holder)).toMatchObject({
      handle: expect.stringMatching(/^[a-z]+_[a-z]+_\d{4}$/),
      displayName: 'Holder',
      avatarKey: null,
    });
    // A holder who is still an account elsewhere takes the handle Accounts names on their next request.
    profiles.holder = { handle: 'third_handle', displayName: 'Holder' };
    expect(await sync('holder')).toBe(holder);
    expect(await profileOf(holder)).toMatchObject({ handle: 'third_handle' });
    expect(await profileOf(newcomer)).toMatchObject({ handle: 'second_handle' });
  });
  test('reads a guest token as the account it has become, and refuses one of a merged guest', async () => {
    const issuer = 'https://accounts.example/api/auth';
    const guest = { issuer, sub: 'guest-to-keep', name: 'Guest', anonymous: true };
    expect(await currentIdentity(env, guest)).toEqual(guest);
    const id = await syncIdentity(env, guest);
    expect(await currentIdentity(env, guest)).toEqual(guest);
    await syncIdentity(env, { ...guest, anonymous: false, passkeys: 1 });
    const current = await currentIdentity(env, guest);
    expect(current).toEqual({ ...guest, anonymous: false, passkeys: 1 });
    // The older token must not turn the account back into a guest.
    expect(await syncIdentity(env, current!)).toBe(id);
    const row = await openDatabase(env.DB).query.user.findFirst({ where: eq(user.id, id) });
    expect(row).toMatchObject({ isAnonymous: false, passkeyCount: 1 });

    const merged = { issuer, sub: 'guest-to-merge', name: 'Guest', anonymous: true };
    await syncIdentity(env, merged);
    await syncIdentity(env, { ...guest, anonymous: false, linkedGuests: ['guest-to-merge'] });
    expect(await currentIdentity(env, merged)).toBeNull();
  });
  test('does not accept legacy shared cookies on a public host without OIDC configured', async () => {
    expect(
      (
        await loadSession(
          env,
          new Request('https://scoreboard.example/api/v0/me', {
            headers: { cookie: 'better-auth.session_token=forged' },
          }),
        )
      ).session,
    ).toBeNull();
  });
});

test('refreshes the local public projection from Accounts', async () => {
  const issuer = 'https://accounts.example/api/auth';
  const settings = {
    ...env,
    AUTH_ISSUER: issuer,
    ACCOUNTS: {
      fetch: async () =>
        Response.json({
          handle: 'central_profile',
          displayName: 'Central Name',
          avatarURL: 'https://accounts.example/profiles/central_profile/avatar?v=g',
        }),
    },
  };
  const id = await syncIdentity(settings, { issuer, sub: 'central-profile', name: 'Ignored', anonymous: true });
  const row = await openDatabase(env.DB).query.profile.findFirst({ where: eq(profile.userId, id) });
  expect(row?.displayName).toBe('Central Name');
  expect(row?.handle).toBe('central_profile');
  expect(row?.avatarKey).toBe('https://accounts.example/profiles/central_profile/avatar?v=g');
  const bad = {
    ...settings,
    ACCOUNTS: {
      fetch: async () =>
        Response.json({ handle: 'central_profile', displayName: 'Forged', avatarURL: 'https://evil.example/avatar' }),
    },
  };
  await expect(syncIdentity(bad, { issuer, sub: 'central-profile', name: 'Ignored', anonymous: true })).rejects.toThrow(
    'Invalid Accounts avatar',
  );
});

test('pulls profiles over HTTPS when no Accounts binding is configured', async () => {
  const issuer = 'https://accounts.example/api/auth';
  const fetchProfile = vi.fn(async (request: Request) => {
    expect(request.url).toBe('https://accounts.example/api/profiles/https-profile');
    expect(request.headers.get('authorization')).toBeNull();
    return Response.json({
      handle: 'https_profile',
      displayName: 'HTTPS Profile',
      avatarURL: 'https://accounts.example/profiles/https_profile/avatar?v=g',
    });
  });
  vi.stubGlobal('fetch', fetchProfile);
  try {
    const id = await syncIdentity(
      { ...env, AUTH_ISSUER: issuer },
      {
        issuer,
        sub: 'https-profile',
        name: 'Old name',
        anonymous: false,
      },
    );
    const row = await openDatabase(env.DB).query.profile.findFirst({ where: eq(profile.userId, id) });
    expect(row?.displayName).toBe('HTTPS Profile');
    expect(fetchProfile).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
