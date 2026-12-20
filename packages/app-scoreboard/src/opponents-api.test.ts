import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import type { Opponent } from './opponents.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

const read = (me: Player | undefined, chart: string) =>
  fetchApp(`/api/v0/charts/${encodeURIComponent(chart)}/opponents?ruleset=lr2`, {
    headers: me === undefined ? {} : { cookie: me.cookie },
  });

async function opponents(me: Player, chart: string): Promise<Opponent[]> {
  const response = await read(me, chart);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return ((await response.json()) as { opponents: Opponent[] }).opponents;
}

/** Who can be raced, as [handle, rival, above]. */
const raced = async (me: Player, chart: string) =>
  (await opponents(me, chart)).map(({ handle, rival, above }) => [handle, rival, above]);

describe('GET /charts/:chartFingerprint/opponents', () => {
  test('lists my rivals and the player on the place above, the best first', async () => {
    const [me, rival, above, top] = [await signIn(), await signIn(), await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('opponents', 1000);
    await addPlay(me, chart, { ex: 1000 });
    await addPlay(rival, chart, { ex: 900, lamp: 'HARD' });
    const play = await addPlay(above, chart, { ex: 1100, lamp: 'NORMAL' });
    await addPlay(top, chart, { ex: 1200 });

    expect(await raced(me, chart)).toEqual([
      [above.handle, false, true],
      [rival.handle, true, false],
    ]);
    expect((await opponents(me, chart))[0]).toMatchObject({ exScore: 1100, scoreId: play, anonymous: true });
    // The same player can be both.
    await follow(me, above);
    expect((await raced(me, chart))[0]).toEqual([above.handle, true, true]);
  });

  test('names nobody above a player without a record, and no one to the leader', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('no-record', 1000);
    await addPlay(rival, chart, { ex: 900 });
    expect(await raced(me, chart)).toEqual([[rival.handle, true, false]]);
    expect(await raced(rival, chart)).toEqual([]);
  });

  test('lists only bests whose replay is public', async () => {
    const [me, rival, above] = [await signIn(), await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('private-replays', 1000);
    await addPlay(me, chart, { ex: 1000 });
    await addPlay(rival, chart, { ex: 900, replay: 'private' });
    await addPlay(above, chart, { ex: 1100, replay: 'private' });
    expect(await raced(me, chart)).toEqual([]);
    // Of the players who share the place, one with a public replay stands for it.
    const shared = await signIn();
    await addPlay(shared, chart, { ex: 1100, at: 2 });
    expect(await raced(me, chart)).toEqual([[shared.handle, false, true]]);
  });

  test('leaves out hidden, unranked and assisted plays, and those under another ruleset', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('not-counted', 1000);
    await addPlay(me, chart, { ex: 1000 });
    await addPlay(rival, chart, { ex: 1100, hidden: true });
    await addPlay(rival, chart, { ex: 1100, unranked: 'tempo' });
    await addPlay(rival, chart, { ex: 1100, assisted: true });
    await addPlay(rival, chart, { ex: 1100, ruleset: 'beatoraja' });
    expect(await raced(me, chart)).toEqual([]);
  });

  test('tells of a provisional chart only to a player with a record on it, and no place', async () => {
    const [me, rival, stranger] = [await signIn(), await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('secret-opponents', 1000, 'provisional');
    await addPlay(rival, chart, { ex: 900 });
    await addPlay(stranger, chart, { ex: 1100 });
    expect(await raced(me, chart)).toEqual([]);
    await addPlay(me, chart, { ex: 1000 });
    expect(await raced(me, chart)).toEqual([[rival.handle, true, false]]);
  });

  test('refuses a request without a session and answers an unknown chart with nobody', async () => {
    expect((await read(undefined, 'bmfp0:opponents')).status).toBe(401);
    expect(await raced(await signIn(), 'bmfp0:nowhere')).toEqual([]);
  });
});
