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

// One player's two plays of a chart (or runs of a course) sent at once: the first is still storing its replay while the
// second is stored from start to end.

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
