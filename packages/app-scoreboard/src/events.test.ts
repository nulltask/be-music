import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { courseBody, courseRun, stageChart, submitCourse } from './test-support/courses.ts';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { EVENT_LIMITS, eventPhase, normalizeEventInput, parseEventChartReference, rankEventRows } from './events.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;

describe('parseEventChartReference', () => {
  test('takes a fingerprint, or the last segment of a chart link', () => {
    expect(parseEventChartReference('  abc123  ')).toBe('abc123');
    expect(parseEventChartReference('https://scoreboard.example/charts/abc123?ruleset=lr2#ranking')).toBe('abc123');
    expect(parseEventChartReference('/charts/abc%3A123/')).toBe('abc:123');
    expect(parseEventChartReference('   ')).toBe('');
  });
});

describe('normalizeEventInput', () => {
  const input = {
    title: ' Weekly ',
    ruleset: 'lr2',
    startsAt: NOW,
    endsAt: NOW + HOUR,
    charts: ['a', '/charts/b', 'a', ''],
  };

  test('trims the text and keeps each chart once, in order', () => {
    expect(normalizeEventInput(input, NOW)).toEqual({
      ok: true,
      event: {
        title: 'Weekly',
        description: '',
        ruleset: 'lr2',
        startsAt: NOW,
        endsAt: NOW + HOUR,
        chartFingerprints: ['a', 'b'],
      },
    });
  });

  test('refuses what an event cannot be', () => {
    const error = (change: Partial<typeof input> & { description?: string }) => {
      const result = normalizeEventInput({ ...input, ...change }, NOW);
      return result.ok ? undefined : result.error;
    };
    expect(error({ title: '  ' })).toBe('invalid-event-title');
    expect(error({ title: 'x'.repeat(EVENT_LIMITS.titleLength + 1) })).toBe('invalid-event-title');
    expect(error({ description: 'x'.repeat(EVENT_LIMITS.descriptionLength + 1) })).toBe('invalid-event-description');
    expect(error({ ruleset: 'plugout' })).toBe('invalid-event-ruleset');
    expect(error({ endsAt: NOW })).toBe('invalid-event-period');
    expect(error({ startsAt: NOW - 2 * HOUR, endsAt: NOW - HOUR })).toBe('invalid-event-period');
    expect(error({ endsAt: NOW + EVENT_LIMITS.durationMs + 1 })).toBe('invalid-event-period');
    expect(error({ startsAt: Number.MAX_SAFE_INTEGER - HOUR, endsAt: Number.MAX_SAFE_INTEGER })).toBe(
      'invalid-event-period',
    );
    expect(error({ startsAt: Number.NaN })).toBe('invalid-event-period');
    expect(error({ charts: [] })).toBe('invalid-event-charts');
    expect(error({ charts: Array.from({ length: EVENT_LIMITS.charts + 1 }, (_, index) => `c${index}`) })).toBe(
      'invalid-event-charts',
    );
  });
});

describe('eventPhase', () => {
  test('is open from the start up to the end', () => {
    const period = { startsAt: 10, endsAt: 20 };
    expect([9, 10, 19, 20].map((now) => eventPhase(period, now))).toEqual(['upcoming', 'open', 'open', 'closed']);
  });
});

describe('rankEventRows', () => {
  test('orders by total, keeps the given order among equals and shares their rank', () => {
    const rows = [
      { name: 'a', totalEX: 5, rank: 0 },
      { name: 'b', totalEX: 9, rank: 0 },
      { name: 'c', totalEX: 5, rank: 0 },
      { name: 'd', totalEX: 0, rank: 0 },
    ];
    expect(rankEventRows(rows).map((row) => [row.name, row.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 2],
      ['d', 4],
    ]);
  });
});

describe('events', () => {
  let env: Env;
  let dispose: () => Promise<void>;
  let clock = NOW;
  let ids = 0;
  const app = createApp({ now: () => clock, newId: () => `id-${(ids += 1)}`, chartsetLookup: async () => undefined });
  const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
    Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
  const first = makeChart(['#00111:0101010101010101', '#00211:01010000']);
  const second = makeChart(['#00112:0101010101010101', '#00212:01010000']);
  let owner: string;
  let guest: string;
  let outsider: string;

  const call = (path: string, cookie: string | undefined, method = 'GET', body?: unknown) =>
    fetchApp(`/api/v0${path}`, {
      method,
      headers: {
        ...(cookie !== undefined ? { cookie } : {}),
        origin: ORIGIN,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  async function submit(cookie: string, chart: TestChart, hits: number) {
    const response = await fetchApp('/api/v0/scores', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-encoding': 'gzip',
        'be-music-client': 'be-music-web/0.5.0 (engine 0.8.0; build test)',
        cookie,
        origin: ORIGIN,
      },
      body: submissionBody(makeReplay(chart, { noteCount: 10, hits }), chart.playDocument, chart.chartDocument),
    });
    expect(response.status).toBe(201);
    const { scoreId } = (await response.json()) as { scoreId: string };
    return scoreId;
  }

  /** Moves a play to the instant the clock shows, as if it had been accepted then. */
  const acceptedAt = (scoreId: string, at: number) =>
    env.DB.prepare('update score set created_at = ? where id = ?').bind(at, scoreId).run();

  const handleOf = async (cookie: string) => ((await (await call('/me', cookie)).json()) as { handle: string }).handle;

  const eventBody = (change: Record<string, unknown> = {}) => ({
    title: 'Weekly',
    description: 'Two charts',
    ruleset: 'lr2',
    startsAt: NOW,
    endsAt: NOW + 24 * HOUR,
    charts: [first.chartFingerprint, `${ORIGIN}/charts/${second.chartFingerprint}`],
    ...change,
  });

  beforeAll(async () => {
    ({ env, dispose } = await startTestBindings());
    owner = await signInAnonymously(fetchApp);
    guest = await signInAnonymously(fetchApp);
    outsider = await signInAnonymously(fetchApp);
    // The owner has a way back in; the other two stay guests.
    await env.DB.prepare('update user set is_anonymous = 0 where id = (select user_id from profile where handle = ?)')
      .bind(await handleOf(owner))
      .run();
    // The charts exist once someone has played them; these plays are before the event.
    await acceptedAt(await submit(outsider, first, 1), NOW - HOUR);
    await acceptedAt(await submit(outsider, second, 1), NOW - HOUR);
  });

  afterAll(async () => {
    await dispose();
  });

  test('only an account that is not a guest creates an event, from charts the Scoreboard knows', async () => {
    expect((await call('/events', undefined, 'POST', eventBody())).status).toBe(401);
    const refused = await call('/events', guest, 'POST', eventBody());
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'account-required' });
    const stage = stageChart('14');
    const run = courseRun([stage], [10]);
    expect((await submitCourse(fetchApp, owner, courseBody(run, [stage]))).status).toBe(201);
    const courseOnly = await call('/events', owner, 'POST', eventBody({ charts: [stage.chartFingerprint] }));
    expect(courseOnly.status).toBe(400);
    expect(await courseOnly.json()).toEqual({ error: 'invalid-event-charts', detail: stage.chartFingerprint });
    const unknown = await call('/events', owner, 'POST', eventBody({ charts: ['no-such-chart'] }));
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: 'invalid-event-charts', detail: 'no-such-chart' });
    expect((await call('/events', owner, 'POST', eventBody({ title: '' }))).status).toBe(400);
  });

  test('ranks the players who joined by their best plays in the period', async () => {
    const created = await call('/events', owner, 'POST', eventBody());
    expect(created.status).toBe(201);
    const event = (await created.json()) as { id: string; isOwner: boolean; joined: boolean; maxEX: number };
    expect(event).toMatchObject({ isOwner: true, joined: true, title: 'Weekly', ruleset: 'lr2', entryCount: 1 });
    expect(event.maxEX).toBeGreaterThan(0);
    const path = `/events/${event.id}`;

    expect((await call(`${path}/entry`, undefined, 'PUT')).status).toBe(401);
    const joins = await Promise.all([call(`${path}/entry`, guest, 'PUT'), call(`${path}/entry`, guest, 'PUT')]);
    expect(joins.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 201]);
    expect((await call(`${path}/entry`, guest, 'PUT')).status).toBe(200);
    expect((await call('/events/nothing/entry', guest, 'PUT')).status).toBe(404);

    clock = NOW + HOUR;
    await acceptedAt(await submit(owner, first, 4), clock);
    const ownerBest = await submit(owner, first, 7);
    await acceptedAt(ownerBest, clock);
    // A higher score truncated under the event ruleset cannot replace a complete result.
    const truncated = await submit(owner, first, 8);
    await acceptedAt(truncated, clock);
    await env.DB.prepare("update score_result set outcome = 'truncated' where score_id = ? and ruleset = 'lr2'")
      .bind(truncated)
      .run();
    await acceptedAt(await submit(guest, first, 9), clock);
    await acceptedAt(await submit(guest, second, 9), NOW);
    // Not in the period, and not in the event.
    await acceptedAt(await submit(owner, second, 10), NOW + 24 * HOUR);
    await acceptedAt(await submit(outsider, first, 10), clock);

    const read = (await (await call(path, outsider)).json()) as {
      isOwner: boolean;
      joined: boolean;
      charts: Array<{ chartFingerprint: string }>;
      ranking: Array<{
        rank: number;
        handle: string;
        totalEX: number;
        charts: Array<{ exScore: number; scoreId: string } | null>;
      }>;
    };
    expect(read).toMatchObject({ isOwner: false, joined: false });
    expect(read.charts.map((chart) => chart.chartFingerprint)).toEqual([
      first.chartFingerprint,
      second.chartFingerprint,
    ]);
    expect(read.ranking.map((row) => [row.rank, row.handle])).toEqual([
      [1, await handleOf(guest)],
      [2, await handleOf(owner)],
    ]);
    const [guestRow, ownerRow] = read.ranking;
    expect(guestRow!.charts.every((cell) => cell !== null)).toBe(true);
    expect(guestRow!.totalEX).toBe(guestRow!.charts[0]!.exScore + guestRow!.charts[1]!.exScore);
    expect(ownerRow!.charts[0]!.scoreId).toBe(ownerBest);
    expect(ownerRow!.charts[1]).toBeNull();
    expect(ownerRow!.totalEX).toBe(ownerRow!.charts[0]!.exScore);

    const mine = (await (await call('/me/events', guest)).json()) as { events: Array<{ id: string }> };
    expect(mine.events.map((entry) => entry.id)).toEqual([event.id]);
    expect(((await (await call('/me/events', outsider)).json()) as { events: unknown[] }).events).toEqual([]);

    const signedIn = { headers: { cookie: guest } };
    const menu = await (await fetchApp('/', signedIn)).text();
    expect(menu).toContain('href="/rivals"');
    expect(menu).not.toContain('href="/events"');
    expect((await fetchApp('/events', signedIn)).status).toBe(404);
    expect((await fetchApp(path, signedIn)).status).toBe(404);

    const eventPage = (url: string, cookie?: string) =>
      app.request(ORIGIN + url, cookie ? { headers: { cookie } } : undefined, { ...env, SHOW_EVENTS: 'true' });
    const page = await eventPage(path, guest);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('Weekly');
    expect(html).toContain('href="/events"');
    expect(html).toContain('data-account-action="leave-event"');
    expect(html).toContain('name="robots" content="noindex"');
    expect(await (await eventPage(path, outsider)).text()).toContain('data-account-action="join-event"');
    expect((await eventPage('/events/nothing')).status).toBe(404);
    expect(await (await eventPage('/events', owner)).text()).toContain('data-event-form');
    expect(await (await eventPage('/events', guest)).text()).not.toContain('data-event-form');

    // Leaving takes the player out of the ranking; an ended event takes no new player.
    expect((await call(`${path}/entry`, guest, 'DELETE')).status).toBe(204);
    const after = (await (await call(path, guest)).json()) as { joined: boolean; ranking: unknown[] };
    expect(after.joined).toBe(false);
    expect(after.ranking).toHaveLength(1);
    clock = NOW + 24 * HOUR;
    const late = await call(`${path}/entry`, guest, 'PUT');
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ error: 'event-closed' });

    // Only the owner deletes it.
    expect((await call(path, guest, 'DELETE')).status).toBe(404);
    expect((await call(path, owner, 'DELETE')).status).toBe(204);
    expect((await call(path, owner)).status).toBe(404);
    clock = NOW;
  });

  test('only one player can take the last place', async () => {
    const created = await call('/events', owner, 'POST', eventBody());
    const { id } = (await created.json()) as { id: string };
    const path = `/events/${id}`;
    try {
      // The owner already occupies one place.
      const ids = JSON.stringify(Array.from({ length: EVENT_LIMITS.entries - 2 }, (_, i) => `entrant-${i}`));
      await env.DB.batch([
        env.DB.prepare(`insert into user (id,name,email)
          select value,value,value || '@example.com' from json_each(?)`).bind(ids),
        env.DB.prepare('insert into event_entry (event_id,user_id) select ?,value from json_each(?)').bind(id, ids),
      ]);
      const attempts = await Promise.all([guest, outsider].map((cookie) => call(`${path}/entry`, cookie, 'PUT')));
      expect(attempts.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
      expect(await attempts.find((r) => r.status === 409)!.json()).toEqual({ error: 'event-full' });
    } finally {
      await call(path, owner, 'DELETE');
    }
  });

  test('an owner has a limit of events', async () => {
    for (let index = 0; index < EVENT_LIMITS.owned - 1; index += 1) {
      expect((await call('/events', owner, 'POST', eventBody({ title: `Event ${index}` }))).status).toBe(201);
    }
    const final = await Promise.all([
      call('/events', owner, 'POST', eventBody()),
      call('/events', owner, 'POST', eventBody()),
    ]);
    expect(final.map((response) => response.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const over = await call('/events', owner, 'POST', eventBody());
    expect(over.status).toBe(409);
    expect(await over.json()).toEqual({ error: 'event-limit' });
  });
});
