import { clearLampRank } from '@be-music/player-engine/ruleset';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { ChartSummary } from './chart-summaries.ts';
import type { Env } from './env.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const ask = (me: Player | undefined, chartFingerprints: string[], ruleset = 'lr2') =>
  fetchApp('/api/v0/charts/summaries', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: ORIGIN,
      ...(me === undefined ? {} : { cookie: me.cookie }),
    },
    body: JSON.stringify({ ruleset, chartFingerprints }),
  });

async function summaries(me: Player | undefined, chartFingerprints: string[], ruleset?: string) {
  const response = await ask(me, chartFingerprints, ruleset);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return ((await response.json()) as { charts: Record<string, ChartSummary> }).charts;
}

describe('POST /charts/summaries', () => {
  test('counts players, clears and full combos of unassisted records under the ruleset', async () => {
    const [a, b, c, d] = [await signIn(), await signIn(), await signIn(), await signIn()];
    const chart = await addChart('counted', 100);
    const unplayed = await addChart('unplayed', 100);
    await addPlay(a, chart, { ex: 190, lamp: 'PERFECT' });
    await addPlay(b, chart, { ex: 150, lamp: 'EASY' });
    await addPlay(c, chart, { ex: 150, lamp: 'FAILED' });
    await addPlay(d, chart, { ex: 199, lamp: 'MAX', assisted: true });
    await addPlay(d, chart, { ex: 199, lamp: 'MAX', hidden: true });
    expect(await summaries(undefined, [chart, unplayed, 'bmfp0:unknown'])).toEqual({
      [chart]: { players: 3, clearedPlayers: 2, fullComboPlayers: 1 },
    });
    expect(await summaries(undefined, [chart], 'beatoraja')).toEqual({});
  });

  test('gives my rank, ties sharing one, and my three best rivals', async () => {
    const [me, ...others] = [
      await signIn(),
      await signIn(),
      await signIn(),
      await signIn(),
      await signIn(),
      await signIn(),
    ];
    const chart = await addChart('ranked', 100);
    await addPlay(me!, chart, { ex: 120 });
    for (const [index, ex] of [150, 120, 100, 180, 199].entries()) {
      await addPlay(others[index]!, chart, { ex, lamp: 'HARD' });
      // The best of all is no rival.
      if (ex !== 199) await follow(me!, others[index]!);
    }
    const summary = (await summaries(me, [chart]))[chart]!;
    expect(summary).toMatchObject({ players: 6, myRank: 4 });
    expect(summary.rivals?.map(({ handle, exScore }) => [handle, exScore])).toEqual([
      [others[3]!.handle, 180],
      [others[0]!.handle, 150],
      [others[1]!.handle, 120],
    ]);
    expect(summary.rivals?.[0]).toMatchObject({ clearLamp: clearLampRank('HARD'), missCount: 5 });
    // Without a record there is no rank, and nobody's rivals are told to another.
    const theirs = (await summaries(await signIn(), [chart]))[chart]!;
    expect(theirs).toEqual({ players: 6, clearedPlayers: 5, fullComboPlayers: 0, rivals: [] });
  });

  test('tells of a provisional chart only to a player with a record on it, and of no one else', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const mine = await addChart('provisional-mine', 100, 'provisional');
    const theirs = await addChart('provisional-theirs', 100, 'provisional');
    await addPlay(me, mine, { ex: 100, lamp: 'EASY' });
    await addPlay(rival, mine, { ex: 150, lamp: 'MAX' });
    await addPlay(rival, theirs, { ex: 150 });
    expect(await summaries(me, [mine, theirs])).toEqual({
      [mine]: { players: 1, clearedPlayers: 1, fullComboPlayers: 0, myRank: 1, rivals: [] },
    });
    expect(await summaries(undefined, [mine, theirs])).toEqual({});
  });

  test('takes 200 charts, and refuses more or a ruleset it does not rank', async () => {
    const many = Array.from({ length: 200 }, (_, index) => `bmfp0:many-${index}`);
    expect(await summaries(undefined, many)).toEqual({});
    expect((await ask(undefined, [...many, 'bmfp0:one-more'])).status).toBe(400);
    expect((await ask(undefined, [], 'plugout')).status).toBe(400);
  });

  test('answers 429 past the limit', async () => {
    const limited = { ...env, LIST_LIMITER: { limit: async () => ({ success: false }) } } as Env;
    const response = await app.request(
      `${ORIGIN}/api/v0/charts/summaries`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN },
        body: JSON.stringify({ ruleset: 'lr2', chartFingerprints: [] }),
      },
      limited,
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
  });
});
