import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { courseBody, courseRun, stageChart, submitCourse, type CourseOutcome } from './test-support/courses.ts';
import {
  makeChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';

// Two plays of a chart (or runs of a course) sent at once: the first is still storing its replay while the second is
// stored from start to end.

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 9, 13);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit, bindings: Env = env): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, bindings));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});
afterAll(async () => {
  await dispose();
});

/** Bindings whose replay storage waits for `release`; `reached` resolves once a replay is being stored. */
function heldReplays(prefix: string) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let storing!: () => void;
  const reached = new Promise<void>((resolve) => (storing = resolve));
  const blobs = new Proxy(env.BLOBS, {
    get(target, property) {
      if (property === 'put') {
        return async (...args: Parameters<R2Bucket['put']>) => {
          if (args[0].startsWith(prefix)) {
            storing();
            await held;
          }
          return target.put(...args);
        };
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { bindings: { ...env, BLOBS: blobs }, reached, release };
}

const mine = async (cookie: string, kind: 'charts' | 'courses', fingerprint: string) =>
  (
    await fetchApp(`/api/v0/${kind}/${encodeURIComponent(fingerprint)}/scoreboard/me?ruleset=lr2`, {
      headers: { cookie },
    })
  ).json();

describe('two plays of one chart sent at once', () => {
  const submit = (cookie: string, chart: TestChart, hits: number, bindings: Env = env) =>
    fetchApp(
      '/api/v0/scores',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
        body: submissionBody(makeReplay(chart, { noteCount: 10, hits }), chart.playDocument, chart.chartDocument),
      },
      bindings,
    );
  const lr2Of = async (response: Response) => {
    const body = (await response.json()) as { results: Array<{ ruleset: string }> };
    return body.results.find((result) => result.ruleset === 'lr2');
  };

  test.each([
    { lane: '11', first: 3, second: 9, improved: false },
    { lane: '12', first: 9, second: 3, improved: true },
  ])('keep the better one and count both: $first hits, then $second', async ({ lane, first, second, improved }) => {
    const chart = makeChart(['#00111:01010101', '#00211:01010101', `#003${lane}:0101`]);
    const cookie = await signInAnonymously(fetchApp);
    const { bindings, reached, release } = heldReplays('replays/');
    const slow = submit(cookie, chart, first, bindings);
    await reached;
    const quick = await submit(cookie, chart, second);
    expect(quick.status).toBe(201);
    release();
    const last = await slow;
    expect(last.status).toBe(201);

    expect(await mine(cookie, 'charts', chart.chartFingerprint)).toMatchObject({ exScore: 18, playCount: 2 });
    // Each answer says what its own play changed in what was stored before it.
    expect(await lr2Of(quick)).toMatchObject({ improved: { exScore: true, lamp: true, missCount: true } });
    expect(await lr2Of(last)).toMatchObject({ rank: 1, improved: { exScore: improved, missCount: improved } });
  });
});

describe('the same submission sent twice at once', () => {
  const replayCount = async (prefix: string) => (await env.BLOBS.list({ prefix })).objects.length;

  test.each(['play', 'course run'])('answers both with the one stored %s', async (kind) => {
    const isPlay = kind === 'play';
    const charts = isPlay
      ? [makeChart(['#00111:01010101', '#00211:01010101', '#00318:0101'])]
      : [stageChart('16'), stageChart('18')];
    const body = isPlay
      ? submissionBody(
          makeReplay(charts[0]!, { noteCount: 10, hits: 5 }),
          charts[0]!.playDocument,
          charts[0]!.chartDocument,
        )
      : courseBody(courseRun(charts, [10, 8]), charts);
    const prefix = isPlay ? 'replays/' : 'course-replays/';
    const send = (cookie: string, bindings: Env = env) =>
      fetchApp(
        isPlay ? '/api/v0/scores' : '/api/v0/course-scores',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
          body,
        },
        bindings,
      );
    const cookie = await signInAnonymously(fetchApp);
    const other = await signInAnonymously(fetchApp);
    const stored = await replayCount(prefix);
    const own = heldReplays(prefix);
    const copied = heldReplays(prefix);
    const slow = send(cookie, own.bindings);
    const slowCopy = send(other, copied.bindings);
    await Promise.all([own.reached, copied.reached]);
    const quick = await send(cookie);
    expect(quick.status).toBe(201);
    own.release();
    copied.release();

    const { improved: _, ...lr2 } = ((await quick.json()) as { results: Array<Record<string, unknown>> }).results[0]!;
    const repeated = await slow;
    expect(repeated.status).toBe(200);
    expect(((await repeated.json()) as { results: unknown[] }).results[0]).toMatchObject(lr2);
    // From another account, it is a copied play.
    const refused = await slowCopy;
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: 'play-already-submitted' });
    expect(await replayCount(prefix)).toBe(stored + 1);
  });
});

describe('a play resubmitted after a better one', () => {
  test('ranks its player among the others only', async () => {
    const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00319:0101']);
    const cookie = await signInAnonymously(fetchApp);
    const submit = async (hits: number) => {
      const response = await fetchApp('/api/v0/scores', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
        body: submissionBody(makeReplay(chart, { noteCount: 10, hits }), chart.playDocument, chart.chartDocument),
      });
      return (await response.json()) as { results: unknown[] };
    };
    await submit(3);
    await submit(9);
    expect((await submit(3)).results[0]).toMatchObject({ ruleset: 'lr2', exScore: 6, rank: 1, players: 1 });

    const charts = [stageChart('13'), stageChart('16')];
    const low = courseBody(courseRun(charts, [5, 5]), charts);
    await submitCourse(fetchApp, cookie, low);
    await submitCourse(fetchApp, cookie, courseBody(courseRun(charts, [9, 9]), charts));
    const again = (await (await submitCourse(fetchApp, cookie, low)).json()) as CourseOutcome;
    expect(again.results[0]).toMatchObject({ ruleset: 'lr2', rank: 1, players: 1 });
  });
});

describe('two runs of one course sent at once', () => {
  const trophies = [
    { name: 'silvermedal', missRate: 20, scoreRate: 80 },
    { name: 'goldmedal', missRate: 0, scoreRate: 100 },
  ];
  const submit = (cookie: string, charts: readonly TestChart[], hits: number[], bindings: Env = env) =>
    submitCourse(
      (path, init) => fetchApp(path, init, bindings),
      cookie,
      courseBody(courseRun(charts, hits, { course: { trophies } }), charts),
    );

  test.each([
    { lane: '13', first: [10, 8], second: [10, 10], gold: 'second' as const },
    { lane: '14', first: [10, 10], second: [10, 8], gold: 'first' as const },
  ])('keep the better bests and trophy and count both: the $gold is better', async ({ lane, first, second, gold }) => {
    const charts = [stageChart(lane), stageChart('15')];
    const cookie = await signInAnonymously(fetchApp);
    const { bindings, reached, release } = heldReplays('course-replays/');
    const slow = submit(cookie, charts, first, bindings);
    await reached;
    const quick = await submit(cookie, charts, second);
    expect(quick.status).toBe(201);
    release();
    const last = await slow;
    expect(last.status).toBe(201);

    const outcomes = { first: (await last.json()) as CourseOutcome, second: (await quick.json()) as CourseOutcome };
    const best = outcomes[gold];
    expect(await mine(cookie, 'courses', best.courseFingerprint)).toMatchObject({
      exScore: 40,
      exScoreId: best.courseScoreId,
      playCount: 2,
      trophy: 'goldmedal',
      trophyScoreId: best.courseScoreId,
    });
    expect(outcomes.first.results.find((result) => result.ruleset === 'lr2')).toMatchObject({
      rank: 1,
      improved: { exScore: gold === 'first', trophy: gold === 'first' },
    });
  });
});
