import { clearLampAtRank } from '@be-music/player-engine/ruleset';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import { loadRecentCourseRuns } from './courses/runs.ts';
import { openDatabase } from './db/client.ts';
import type { Env } from './env.ts';
import { loadChartsetCharts, loadRecentScores } from './pages/data.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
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

const { signIn, addChart, addPlay } = playFixtures(() => env, fetchApp);

const recentOf = ({ handle }: Player, limit: number) =>
  loadRecentScores(openDatabase(env.DB), {
    limit,
    ruleset: 'lr2',
    includeAnonymous: true,
    handle,
  });

const page = async (path: string, viewer?: Player) =>
  (await (await fetchApp(`${path}?lang=en`, viewer ? { headers: { cookie: viewer.cookie } } : {})).text()).replace(
    /<!--.*?-->/gs,
    '',
  );

describe('recent plays', () => {
  test('fill the page with the plays before those that take no place in a list', async () => {
    const me = await signIn();
    const chart = await addChart('recent-page', 100);
    const oldest = await addPlay(me, chart, { ex: 10, at: 1 });
    const older = await addPlay(me, chart, { ex: 20, at: 2 });
    await addPlay(me, chart, { ex: 30, at: 3, outcome: 'truncated' });
    await addPlay(me, chart, { ex: 40, at: 4, unranked: 'tempo' });
    await addPlay(me, chart, { ex: 50, at: 5, outcome: 'from-another-version' });

    expect((await recentOf(me, 2)).map(({ scoreId }) => scoreId)).toEqual([older, oldest]);
  });

  test('compare a play with the earlier ones that could have been a best', async () => {
    const me = await signIn();
    const chart = await addChart('recent-previous', 100);
    await addPlay(me, chart, { ex: 90, at: 1, outcome: 'truncated' });
    await addPlay(me, chart, { ex: 50, at: 2 });
    await addPlay(me, chart, { ex: 60, at: 3 });

    const [newest, first] = await recentOf(me, 5);
    expect(newest!.previous?.exScore).toBe(50);
    expect(first).toMatchObject({ exScore: 50 });
    expect(first!.previous).toBeUndefined();
  });

  test('take the best earlier lamp by the lamps’ order, not by the rank a lamp is stored by', async () => {
    const me = await signIn();
    const chart = await addChart('recent-previous-lamp', 100);
    const lamps = ['LIGHT_ASSIST_EASY', 'ASSIST_EASY', 'EASY', 'FAILED'] as const;
    for (const [index, lamp] of lamps.entries()) await addPlay(me, chart, { ex: 10, lamp, at: index + 1 });

    const newestFirst = await recentOf(me, 5);
    expect(newestFirst.map(({ previous }) => previous && clearLampAtRank(previous.clearLamp))).toEqual([
      'EASY',
      'LIGHT_ASSIST_EASY',
      'LIGHT_ASSIST_EASY',
      undefined,
    ]);
  });

  test('count the viewer in the place of their own play while guests are left out', async () => {
    const [me, guest, named] = [await signIn(), await signIn(), await signIn()];
    await env.DB.prepare('update user set is_anonymous = 0 where id = ?').bind(named.userId).run();
    const chart = await addChart('recent-place', 100);
    const mine = await addPlay(me, chart, { ex: 50, at: 1 });
    await addPlay(guest, chart, { ex: 90, at: 2 });
    await addPlay(named, chart, { ex: 70, at: 3 });
    const plays = await loadRecentScores(openDatabase(env.DB), {
      limit: 5,
      ruleset: 'lr2',
      includeAnonymous: false,
      ownerUserId: me.userId,
      handle: me.handle,
    });
    expect(plays).toMatchObject([{ scoreId: mine, rank: 2, players: 2 }]);
  });

  test('fill the page of course runs the same way', async () => {
    const me = await signIn();
    const charts = [stageChart('11'), stageChart('12')];
    const ids: string[] = [];
    for (const [index, hits] of [6, 7, 8, 9].entries()) {
      const response = await submitCourse(fetchApp, me.cookie, courseBody(courseRun(charts, [hits, 7]), charts));
      expect(response.status).toBe(201);
      const { courseScoreId } = (await response.json()) as CourseOutcome;
      ids.push(courseScoreId);
      await env.DB.prepare('update course_score set created_at = ? where id = ?').bind(index, courseScoreId).run();
      if (index < 2) continue;
      await env.DB.prepare("update course_score_result set outcome = 'truncated' where course_score_id = ?")
        .bind(courseScoreId)
        .run();
    }

    const runs = await loadRecentCourseRuns(openDatabase(env.DB), {
      limit: 2,
      ruleset: 'lr2',
      includeAnonymous: true,
      handle: me.handle,
    });
    expect(runs.map(({ id }) => id)).toEqual([ids[1], ids[0]]);
  });
});

describe('a chart not listed yet', () => {
  test('shows the counts of its files only from the viewer’s own plays', async () => {
    const [me, other, stranger] = [await signIn(), await signIn(), await signIn()];
    const chart = await addChart('secret-files', 100, 'provisional');
    const files = { mine: 'aa'.repeat(32), theirs: 'bb'.repeat(32) };
    await addPlay(me, chart, { ex: 10, fileSha256: files.mine });
    await addPlay(other, chart, { ex: 20, fileSha256: files.mine });
    await addPlay(other, chart, { ex: 20, fileSha256: files.theirs });

    const path = `/charts/${encodeURIComponent(chart)}`;
    for (const viewer of [undefined, stranger]) {
      const html = await page(path, viewer);
      expect(html).toContain('Not listed yet');
      expect(html).not.toMatch(/\d+ plays? by \d+ players?/);
      expect(html).not.toContain(files.theirs);
    }
    const own = await page(path, me);
    expect(own.match(/\d+ plays? by \d+ players?/g)).toEqual(['1 play by 1 player']);
    expect(own).not.toContain(files.theirs);

    await env.DB.prepare("update chart set status = 'listed' where chart_fingerprint = ?").bind(chart).run();
    expect((await page(path)).match(/\d+ plays? by \d+ players?/g)).toEqual([
      '2 plays by 2 players',
      '1 play by 1 player',
    ]);
  });

  test('has no player count on its chartset, and a hidden play counts on none', async () => {
    const [me, other] = [await signIn(), await signIn()];
    const listed = await addChart('set-listed', 100);
    const secret = await addChart('set-secret', 200, 'provisional');
    await addPlay(me, listed, { ex: 10 });
    await addPlay(other, listed, { ex: 10, hidden: true });
    await addPlay(me, secret, { ex: 10 });
    await env.DB.prepare("insert into chartset (id, title, created_at, updated_at) values ('set', 'Work', 0, 0)").run();
    await env.DB.prepare("update chart set chartset_id = 'set' where chart_fingerprint in (?, ?)")
      .bind(listed, secret)
      .run();

    expect(await loadChartsetCharts(openDatabase(env.DB), 'set')).toMatchObject([
      { chartFingerprint: listed, players: 1 },
      { chartFingerprint: secret, players: null },
    ]);
    const html = await page('/chartsets/set');
    expect(html).toContain('set-secret');
    expect(html.match(/<div class="font-semibold">\s*\d+\s*<\/div>/g)).toHaveLength(1);
  });
});
