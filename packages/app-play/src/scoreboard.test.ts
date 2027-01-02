import { afterEach, describe, expect, test } from 'vite-plus/test';
import { computeChartFingerprint, computePlayFingerprint, drawRandomOutcomes } from '@be-music/chart-model';
import { parseBMS, resolveBMSControlFlowWithDraws } from '@be-music/chart-parser';
import {
  serializeReplay,
  type StagedCourseReplay,
  type BeMusicReplay,
  createReplayRules,
} from '@be-music/player-engine/replay';
import {
  courseStageChartFingerprint,
  describeCourseScoreboardResult,
  describeScoreboardResult,
  describeSkippedCourseSubmission,
  describeSkippedSubmission,
  describeUnsentCourse,
  describeUnsentPlay,
  fetchScoreboardRankingPage,
  fetchScoreboardRivalOrder,
  fetchScoreboardTopReplay,
  prepareCourseScoreboardSubmission,
  prepareScoreboardSubmission,
  submitCourseToScoreboard,
  submitToScoreboard,
  type CourseScoreboardSubmission,
  type ScoreboardSubmission,
} from './scoreboard.ts';
import { setPlayerLang } from './player-copy.ts';

const SOURCE = parseBMS(
  ['#BPM 150', '#00111:01010101', '#RANDOM 2', '#IF 1', '#00113:01', '#ENDIF', '#IF 2', '#00114:01', '#ENDIF'].join(
    '\n',
  ),
);
const CHART_PATH = 'song/chart.bms';

/** A replay fingerprinted the way the recorder does it: source chart, its draws, and the chart path. */
function recordedReplay(play: Partial<BeMusicReplay['play']> = {}): BeMusicReplay {
  const randomDraws = [...drawRandomOutcomes(SOURCE, () => 0.9)];
  const played = resolveBMSControlFlowWithDraws(SOURCE, randomDraws);
  return {
    format: 'be-music-replay',
    version: '0.0.0',
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: {},
      notes: [],
      chartFingerprint: computeChartFingerprint(SOURCE, { chartPath: CHART_PATH }),
      playFingerprint: computePlayFingerprint(played, { chartPath: CHART_PATH }),
    },
    inputs: [],
    play: {
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('beatoraja'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      randomDraws,
      ...play,
      inputSources: play?.inputSources ?? [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
    },
  };
}

describe('prepareScoreboardSubmission', () => {
  test('rebuilds both documents so they hash to the fingerprints the replay carries', () => {
    const prepared = prepareScoreboardSubmission(recordedReplay(), SOURCE, CHART_PATH);
    expect(prepared.ok).toBe(true);
  });

  test('sends a play given up with ESC, which the server ranks as a failed play', () => {
    expect(
      prepareScoreboardSubmission(recordedReplay({ end: { reason: 'quit', timeUs: 1_000_000 } }), SOURCE, CHART_PATH)
        .ok,
    ).toBe(true);
  });

  test('skips auto plays and logs without fingerprints, and sends a play the Scoreboard will not rank', () => {
    expect(prepareScoreboardSubmission(recordedReplay({ mode: 'auto' }), SOURCE, CHART_PATH)).toEqual({
      ok: false,
      reason: 'auto-play',
    });
    // A play at another tempo is practice: sent all the same, and the Scoreboard stores it unranked.
    expect(prepareScoreboardSubmission(recordedReplay({ tempo: 0.8 }), SOURCE, CHART_PATH).ok).toBe(true);
    const withoutFingerprint = recordedReplay();
    delete withoutFingerprint.chart.playFingerprint;
    expect(prepareScoreboardSubmission(withoutFingerprint, SOURCE, CHART_PATH)).toEqual({
      ok: false,
      reason: 'missing-fingerprint',
    });
  });

  test('never sends documents that would not match (another lane-mode input here)', () => {
    expect(prepareScoreboardSubmission(recordedReplay(), SOURCE, 'song/chart.pms')).toEqual({
      ok: false,
      reason: 'fingerprint-mismatch',
    });
  });
});

describe('submitToScoreboard', () => {
  const prepared = prepareScoreboardSubmission(recordedReplay(), SOURCE, CHART_PATH);
  const submission = (prepared as { ok: true; submission: ScoreboardSubmission }).submission;
  const accepted = {
    scoreId: 's1',
    results: [
      {
        ruleset: 'beatoraja',
        exScore: 10,
        clearLamp: 4,
        missCount: 0,
        rank: 2,
        players: 5,
        improved: { exScore: true, lamp: false, missCount: true },
      },
    ],
  };

  function fakeFetch(responses: Array<(url: string, init?: RequestInit) => Response>) {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const next = responses.shift();
      if (next === undefined) throw new Error(`unexpected request ${url}`);
      return next(url, init);
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  test('resends with the chart document when the server asks for it', async () => {
    const { calls, fetchImpl } = fakeFetch([
      () => json({ user: { id: 'u' } }),
      () => json({ error: 'chart-document-required' }, 409),
      () => json(accepted, 201),
    ]);
    const result = await submitToScoreboard(submission, { fetch: fetchImpl, client: 'be-music-web/test' });
    expect(result).toEqual({ status: 'accepted', ...accepted });
    expect(calls.map((call) => call.url)).toEqual(['/api/auth/get-session', '/api/v0/scores', '/api/v0/scores']);
    const headers = calls[1]!.init!.headers as Record<string, string>;
    expect(headers['content-encoding']).toBe('gzip');
    expect(headers['be-music-client']).toBe('be-music-web/test');

    const bodies = await Promise.all(
      [calls[1]!, calls[2]!].map(async (call) => {
        const stream = (call.init!.body as Blob).stream().pipeThrough(new DecompressionStream('gzip'));
        return JSON.parse(await new Response(stream).text()) as Record<string, unknown>;
      }),
    );
    expect(bodies[0]).not.toHaveProperty('chartDocument');
    expect(bodies[1]).toHaveProperty('chartDocument');
  });

  test('requires explicit Accounts sign-in instead of creating another anonymous identity', async () => {
    const { calls, fetchImpl } = fakeFetch([() => json(null)]);
    expect(await submitToScoreboard(submission, { fetch: fetchImpl })).toEqual({
      status: 'failed',
      httpStatus: 401,
      error: 'sign-in-required',
    });
    expect(calls.map((call) => call.url)).toEqual(['/api/auth/get-session']);
  });

  test('renews a session that ended while the player stayed open, then sends the play', async () => {
    const ended = () => new Response('null', { headers: { 'be-music-sign-in': 'available' } });
    let renewals = 0;
    const { calls, fetchImpl } = fakeFetch([ended, () => json({ user: { id: 'u' } }), () => json(accepted, 201)]);
    const result = await submitToScoreboard(submission, {
      fetch: fetchImpl,
      renewSession: async () => void (renewals += 1),
    });
    expect(result).toMatchObject({ status: 'accepted' });
    expect(renewals).toBe(1);
    expect(calls.map((call) => call.url)).toEqual(['/api/auth/get-session', '/api/auth/get-session', '/api/v0/scores']);
  });

  test('renews and sends again when the session ends between the check and the post', async () => {
    let renewals = 0;
    const { calls, fetchImpl } = fakeFetch([
      () => json({ user: { id: 'u' } }),
      () => json({ error: 'sign-in-required' }, 401),
      () => new Response('null', { headers: { 'be-music-sign-in': 'available' } }),
      () => json({ user: { id: 'u' } }),
      () => json(accepted, 201),
    ]);
    const result = await submitToScoreboard(submission, {
      fetch: fetchImpl,
      renewSession: async () => void (renewals += 1),
    });
    expect(result).toMatchObject({ status: 'accepted' });
    expect(renewals).toBe(1);
    expect(calls.filter((call) => call.url === '/api/v0/scores')).toHaveLength(2);
  });

  test('does not try to renew when nobody is signed in to Accounts', async () => {
    let renewals = 0;
    const { fetchImpl } = fakeFetch([() => json(null)]);
    expect(
      await submitToScoreboard(submission, { fetch: fetchImpl, renewSession: async () => void (renewals += 1) }),
    ).toMatchObject({ status: 'failed', error: 'sign-in-required' });
    expect(renewals).toBe(0);
  });

  test('reuses an existing session and reports failures', async () => {
    const { calls, fetchImpl } = fakeFetch([
      () => json({ user: { id: 'u' } }),
      () => json({ error: 'play-already-submitted' }, 409),
    ]);
    expect(await submitToScoreboard(submission, { fetch: fetchImpl })).toEqual({
      status: 'failed',
      httpStatus: 409,
      error: 'play-already-submitted',
    });
    expect(calls.map((call) => call.url)).toEqual(['/api/auth/get-session', '/api/v0/scores']);
  });
});

describe('fetchScoreboardTopReplay', () => {
  function routes(table: Record<string, () => Response>) {
    const urls: string[] = [];
    const fetchImpl = (async (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      const route = Object.entries(table).find(([prefix]) => url.startsWith(prefix));
      return route === undefined ? new Response('', { status: 404 }) : route[1]();
    }) as typeof fetch;
    return { urls, fetchImpl };
  }

  test('reads the ranking’s first run, then its replay', async () => {
    const replay = recordedReplay();
    const { urls, fetchImpl } = routes({
      '/api/v0/charts/': () =>
        Response.json({
          entries: [{ exScoreId: 'score 1', handle: 'rival', displayName: 'Rival One' }],
          players: 1,
          offset: 0,
          limit: 1,
        }),
      '/api/v0/scores/': () => new Response(serializeReplay(replay)),
    });
    const fetched = await fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: fetchImpl });
    expect(fetched?.replay.chart.chartFingerprint).toBe(replay.chart.chartFingerprint);
    expect(fetched?.playerName).toBe('@rival');
    expect(urls).toEqual([
      '/api/v0/charts/bmfp0%3Achart/scoreboard?ruleset=lr2&limit=1',
      '/api/v0/scores/score%201/replay',
    ]);
  });

  test('names the run by its player’s display name when they have no handle', async () => {
    const { fetchImpl } = routes({
      '/api/v0/charts/': () => Response.json({ entries: [{ exScoreId: 's', handle: ' ', displayName: 'Rival One' }] }),
      '/api/v0/scores/': () => new Response(serializeReplay(recordedReplay())),
    });
    expect((await fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: fetchImpl }))?.playerName).toBe('Rival One');
    const nameless = routes({
      '/api/v0/charts/': () => Response.json({ entries: [{ exScoreId: 's' }] }),
      '/api/v0/scores/': () => new Response(serializeReplay(recordedReplay())),
    });
    const run = await fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: nameless.fetchImpl });
    expect(run?.replay).toBeDefined();
    expect(run).not.toHaveProperty('playerName');
  });

  test('asks for the rivals’ ranking for a rival ghost', async () => {
    const { urls, fetchImpl } = routes({ '/api/v0/charts/': () => new Response('', { status: 401 }) });
    await expect(
      fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: fetchImpl, rivals: true }),
    ).resolves.toBeUndefined();
    expect(urls).toEqual([
      '/api/v0/charts/bmfp0%3Achart/scoreboard?ruleset=lr2&limit=1&rivals=1',
      // Refused, it asks whether the session has only ended.
      '/api/auth/get-session',
    ]);
  });

  test('has none for an unranked chart or a replay that cannot be read', async () => {
    const empty = routes({ '/api/v0/charts/': () => Response.json({ entries: [] }) });
    await expect(fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: empty.fetchImpl })).resolves.toBeUndefined();
    const missing = routes({ '/api/v0/charts/': () => Response.json({ entries: [{ exScoreId: 's' }] }) });
    await expect(fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: missing.fetchImpl })).resolves.toBeUndefined();
    const down = routes({});
    await expect(fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: down.fetchImpl })).resolves.toBeUndefined();
  });

  test('says why there is no ghost', async () => {
    const reasons = async (table: Record<string, () => Response>, rivals = false) => {
      const messages: string[] = [];
      const { fetchImpl } = routes(table);
      await fetchScoreboardTopReplay('bmfp0:chart', 'lr2', { fetch: fetchImpl, rivals, log: (m) => messages.push(m) });
      return messages;
    };
    expect(await reasons({ '/api/v0/charts/': () => new Response('', { status: 401 }) }, true)).toEqual([
      'no rival ghost for bmfp0:chart (lr2): the rivals’ ranking needs a session (HTTP 401)',
    ]);
    expect(await reasons({ '/api/v0/charts/': () => Response.json({ entries: [] }) }, true)).toEqual([
      'no rival ghost for bmfp0:chart (lr2): the rivals’ ranking has no unassisted run',
    ]);
    expect(await reasons({ '/api/v0/charts/': () => Response.json({ entries: [{ exScoreId: 's' }] }) })).toEqual([
      'no Scoreboard ghost for bmfp0:chart (lr2): the replay of score s is private, hidden or gone (HTTP 404)',
    ]);
    expect(await reasons({ '/api/v0/charts/': () => new Response('', { status: 500 }) })).toEqual([
      'no Scoreboard ghost for bmfp0:chart (lr2): the ranking could not be read (HTTP 500)',
    ]);
  });
});

describe('describeScoreboardResult', () => {
  const result = {
    ruleset: 'lr2' as const,
    exScore: 1234,
    clearLamp: 5,
    missCount: 3,
    rank: 4,
    players: 20,
    improved: { exScore: true, lamp: true, missCount: false },
  };

  test('summarizes the played ruleset with the bests it improved', () => {
    expect(describeScoreboardResult({ status: 'accepted', scoreId: 's', results: [result] }, 'lr2')).toBe(
      'Scoreboard lr2: #4 / 20 · EX 1234 · new best EX / lamp',
    );
    expect(describeScoreboardResult({ status: 'duplicate', scoreId: 's', results: [result] }, 'lr2')).toBe(
      'Scoreboard lr2: #4 / 20 · EX 1234 (already submitted)',
    );
    // A play the Scoreboard stores without ranking says so instead of a rank.
    expect(
      describeScoreboardResult({ status: 'accepted', scoreId: 's', results: [result], unranked: 'tempo' }, 'lr2'),
    ).toBe('Scoreboard: stored, not ranked (a play at another tempo is practice)');
    expect(describeScoreboardResult({ status: 'failed', httpStatus: 429, error: 'rate-limited' }, 'lr2')).toBe(
      'Scoreboard: not submitted (rate-limited)',
    );
  });
  test('names the rulesets that judged the play only in part or not at all (ADR 0019)', () => {
    const truncated = { ...result, ruleset: 'beatoraja' as const, rank: 0, players: 0, outcome: 'truncated' as const };
    expect(
      describeScoreboardResult(
        {
          status: 'accepted',
          scoreId: 's',
          results: [result, truncated],
          notSimulated: [{ ruleset: 'dx', reason: 'gauge' }],
        },
        'lr2',
      ),
    ).toBe(
      'Scoreboard lr2: #4 / 20 · EX 1234 · new best EX / lamp · judged only up to the failure under beatoraja · not simulated under dx',
    );
  });
});

describe('a play the Scoreboard did not take', () => {
  afterEach(() => setPlayerLang('en'));

  test('says whether it is sent later', () => {
    expect(describeUnsentPlay(undefined, true)).toBe(
      'Scoreboard: not submitted yet (network error), kept to submit later',
    );
    expect(describeUnsentPlay('two-player', false)).toBe('Scoreboard: not submitted (two-player)');
    expect(describeUnsentCourse('rate-limited', true)).toBe(
      'Scoreboard: course not submitted yet (rate-limited), kept to submit later',
    );
    expect(describeUnsentCourse(undefined, false)).toBe('Scoreboard: course not submitted (network error)');
  });

  test.each(['en', 'ja'] as const)('tells a suspended player so, not the code of the answer (%s)', (lang) => {
    setPlayerLang(lang);
    const reason = lang === 'en' ? 'account is suspended' : 'アカウントの利用停止中';
    const lifted = lang === 'en' ? 'suspension is lifted' : '停止が解除されたら';
    for (const describe of [describeUnsentPlay, describeUnsentCourse]) {
      expect(describe('account-suspended', true)).toContain(reason);
      expect(describe('account-suspended', true)).toContain(lifted);
      expect(describe('account-suspended', false)).toContain(reason);
      expect(describe('account-suspended', false)).not.toContain(lifted);
      expect(describe('account-suspended', true) + describe('account-suspended', false)).not.toContain(
        'account-suspended',
      );
    }
  });
});

describe('describeSkippedSubmission', () => {
  test('names why a play was not sent', () => {
    expect(describeSkippedSubmission('auto-play')).toBe('Scoreboard: not submitted (an auto play is not sent)');
    expect(describeSkippedSubmission('two-player')).toMatch(/two-player/);
    expect(describeSkippedSubmission('missing-fingerprint')).toMatch(/no chart fingerprint/);
    expect(describeSkippedSubmission('fingerprint-mismatch')).toMatch(/does not match/);
  });
});

describe('course submissions', () => {
  const OTHER = parseBMS(['#BPM 150', '#00112:01010101'].join('\n'));
  const stageCharts = [
    { chart: SOURCE, chartPath: CHART_PATH },
    { chart: OTHER, chartPath: 'song/other.bms' },
  ];

  function courseLog(play: Partial<BeMusicReplay['play']> = {}, withUnreachedFingerprint = true): StagedCourseReplay {
    const unreachedFingerprint = courseStageChartFingerprint(stageCharts[1]!);
    return {
      format: 'be-music-course-replay',
      version: '0.0.0',
      course: { name: 'Dan', kind: 'grade', constraints: [], trophies: [] },
      stages: [
        { played: true, replay: recordedReplay({ course: { kind: 'grade' }, ...play }) },
        {
          played: false,
          facts: {
            sourceFormat: 'bms',
            laneMode: '7 KEY SP',
            lnMode: 1,
            judgeRank: {},
            notes: { normal: 4, long: { 1: 0, 2: 0, 3: 0, 4: 0 } },
          },
          ...(withUnreachedFingerprint && unreachedFingerprint !== undefined
            ? { chartFingerprint: unreachedFingerprint }
            : {}),
        },
      ],
    };
  }

  test('courseStageChartFingerprint fingerprints a stage chart as the recorder would', () => {
    expect(courseStageChartFingerprint(stageCharts[0]!)).toBe(recordedReplay().chart.chartFingerprint);
  });

  test('prepareCourseScoreboardSubmission rebuilds each played stage’s documents and sends each unreached chart', () => {
    const prepared = prepareCourseScoreboardSubmission(courseLog(), stageCharts);
    expect(prepared.ok).toBe(true);
    const { submission } = prepared as { ok: true; submission: CourseScoreboardSubmission };
    expect(submission.stages).toHaveLength(1);
    // The server counts the unreached stage's notes from its chart.
    expect(submission.stageCharts).toEqual([{ stage: 1, chart: OTHER }]);
    expect(prepareCourseScoreboardSubmission(courseLog(), [stageCharts[0]!, stageCharts[0]!])).toEqual({
      ok: false,
      reason: 'fingerprint-mismatch',
    });
    expect(prepareCourseScoreboardSubmission(courseLog({ mode: 'auto' }), stageCharts)).toEqual({
      ok: false,
      reason: 'auto-play',
    });
    expect(prepareCourseScoreboardSubmission(courseLog({}, false), stageCharts)).toEqual({
      ok: false,
      reason: 'missing-fingerprint',
    });
    expect(prepareCourseScoreboardSubmission(courseLog(), [{ chart: SOURCE, chartPath: 'song/chart.pms' }])).toEqual({
      ok: false,
      reason: 'fingerprint-mismatch',
    });
    // A made or random course is unranked (`release: false`): sent all the same, and the Scoreboard stores it.
    const unranked = courseLog();
    unranked.course.release = false;
    expect(prepareCourseScoreboardSubmission(unranked, stageCharts).ok).toBe(true);
  });

  test.each([
    ['songs/FP/song.bms', { pedal: true }],
    ['songs/song.pms', { pms: true }],
    ['songs/FP/song.pms', { pms: true }],
    ['songs/song.bms', {}],
  ])('tells the server what the path of an unreached chart says about its lanes, not the path: %s', (path, flags) => {
    const chart = parseBMS(['#BPM 150', '#00111:0101', '#00117:0101'].join('\n'));
    const unreached = { chart, chartPath: path };
    const log = courseLog();
    const entry = log.stages[1]!;
    if (!entry.played) entry.chartFingerprint = courseStageChartFingerprint(unreached)!;
    const prepared = prepareCourseScoreboardSubmission(log, [stageCharts[0]!, unreached]);
    expect(prepared).toMatchObject({ ok: true, submission: { stageCharts: [{ stage: 1, chart, ...flags }] } });
    expect(JSON.stringify((prepared as { submission: unknown }).submission)).not.toContain(path);
  });

  test('submitCourseToScoreboard resends with every stage’s chart document when asked', async () => {
    const prepared = prepareCourseScoreboardSubmission(courseLog(), stageCharts) as {
      ok: true;
      submission: CourseScoreboardSubmission;
    };
    const accepted = {
      courseScoreId: 'c1',
      results: [
        {
          ruleset: 'beatoraja',
          exScore: 8,
          clearLamp: 1,
          missCount: 4,
          stagesPlayed: 1,
          trophy: null,
          rank: 3,
          players: 7,
          improved: { exScore: true, lamp: false, missCount: false },
        },
      ],
    };
    const responses = [
      () => new Response(JSON.stringify({ user: { id: 'u' } })),
      () => new Response(JSON.stringify({ error: 'chart-document-required' }), { status: 409 }),
      () => new Response(JSON.stringify(accepted), { status: 201 }),
    ];
    const bodies: unknown[] = [];
    const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
      if (String(input) === '/api/v0/course-scores') {
        const stream = (init!.body as Blob).stream().pipeThrough(new DecompressionStream('gzip'));
        bodies.push(JSON.parse(await new Response(stream).text()));
      }
      return responses.shift()!();
    }) as typeof fetch;
    const result = await submitCourseToScoreboard(prepared.submission, { fetch: fetchImpl });
    expect(result).toEqual({ status: 'accepted', ...accepted });
    expect(bodies).toMatchObject([
      { stages: [{}], stageCharts: [{ stage: 1 }] },
      { stages: [{ chartDocument: {} }], stageCharts: [{ stage: 1 }] },
    ]);
    expect((bodies[0] as { stages: object[] }).stages[0]).not.toHaveProperty('chartDocument');
    expect(describeCourseScoreboardResult(result, 'beatoraja')).toBe(
      'Scoreboard course beatoraja: #3 / 7 · EX 8 · new best EX',
    );
    expect(describeCourseScoreboardResult({ ...result, unranked: 'unreleased' } as typeof result, 'lr2')).toBe(
      'Scoreboard: stored, not ranked (a made course is ranked only once flagged for IR, and a random course never is)',
    );
    expect(describeCourseScoreboardResult({ status: 'failed', httpStatus: 422, error: 'aborted' }, 'lr2')).toBe(
      'Scoreboard: course not submitted (aborted)',
    );
  });

  test('describeSkippedCourseSubmission names why a run was not sent', () => {
    expect(describeSkippedCourseSubmission('auto-play')).toMatch(/auto play is not sent/);
    expect(describeSkippedCourseSubmission('two-player')).toMatch(/no single-player ranking/);
    expect(describeSkippedCourseSubmission('not-a-course-run')).toMatch(/one run/);
    expect(describeSkippedCourseSubmission('missing-fingerprint')).toMatch(/no fingerprint/);
    expect(describeSkippedCourseSubmission('fingerprint-mismatch')).toMatch(/does not match/);
  });
});

describe('fetchScoreboardRivalOrder', () => {
  test('reads the rivals’ handles in the player’s order, and none signed out', async () => {
    const urls: string[] = [];
    const ok = (async (input: string) => {
      urls.push(input);
      return Response.json({ rivals: [{ handle: 'bob' }, { handle: 'alice' }], limit: 100, allowRivals: true });
    }) as typeof fetch;
    expect(await fetchScoreboardRivalOrder({ fetch: ok })).toEqual(['bob', 'alice']);
    expect(urls).toEqual(['/api/v0/me/rivals']);
    const signedOut = (async () => Response.json({ error: 'sign-in-required' }, { status: 401 })) as typeof fetch;
    expect(await fetchScoreboardRivalOrder({ fetch: signedOut })).toBeUndefined();
    const offline = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    expect(await fetchScoreboardRivalOrder({ fetch: offline })).toBeUndefined();
  });
});

describe('fetchScoreboardRankingPage', () => {
  test('names each entry’s player when the ranking gives every handle', async () => {
    const fetchImpl = (async () =>
      Response.json({
        entries: [
          { exScore: 1900, handle: 'alice' },
          { exScore: 1800, handle: 'bob' },
        ],
        players: 2,
      })) as typeof fetch;
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 2, { fetch: fetchImpl, rivals: true })).toEqual({
      exScores: [1900, 1800],
      handles: ['alice', 'bob'],
      players: 2,
    });
  });

  test('reads a stretch of the ranking’s EX scores and its player count', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: string) => {
      urls.push(input);
      return Response.json({ entries: [{ exScore: 1900 }, { exScore: 1800 }], players: 42, offset: 100, limit: 2 });
    }) as typeof fetch;
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'beatoraja', 100, 2, { fetch: fetchImpl })).toEqual({
      exScores: [1900, 1800],
      players: 42,
    });
    expect(urls).toEqual(['/api/v0/charts/bmfp0%3Achart/scoreboard?ruleset=beatoraja&offset=100&limit=2']);
  });

  test('reads the ranking of the player’s rivals when asked, and has none signed out', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: string) => {
      urls.push(input);
      return urls.length === 1
        ? Response.json({ entries: [{ exScore: 1700 }], players: 1, offset: 0, limit: 100 })
        : Response.json({ error: 'sign-in-required' }, { status: 401 });
    }) as typeof fetch;
    const options = { fetch: fetchImpl, rivals: true };
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, options)).toEqual({
      exScores: [1700],
      players: 1,
    });
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, options)).toBeUndefined();
    expect(urls[0]).toBe('/api/v0/charts/bmfp0%3Achart/scoreboard?ruleset=lr2&offset=0&limit=100&rivals=1');
  });

  test('has none when the ranking cannot be read', async () => {
    const failing = (async () => new Response('', { status: 500 })) as typeof fetch;
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, { fetch: failing })).toBeUndefined();
    const malformed = (async () => Response.json({ entries: [{}], players: 1 })) as typeof fetch;
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, { fetch: malformed })).toBeUndefined();
    const offline = (async () => {
      throw new TypeError('offline');
    }) as typeof fetch;
    expect(await fetchScoreboardRankingPage('bmfp0:chart', 'lr2', 0, 100, { fetch: offline })).toBeUndefined();
  });
});

describe('describeScoreboardResult board', () => {
  const result = {
    ruleset: 'lr2' as const,
    rank: 3,
    players: 10,
    exScore: 1500,
    improved: { exScore: false, lamp: false, missCount: false },
  };

  test('names the board a ranked play is on, and not for a stored or a failed one', () => {
    const accepted = { status: 'accepted' as const, scoreId: 's', results: [result] as never };
    const plain = describeScoreboardResult(accepted, 'lr2');
    expect(describeScoreboardResult(accepted, 'lr2', 'main')).toBe(`${plain} · main board`);
    expect(describeScoreboardResult(accepted, 'lr2', 'assisted')).toBe(`${plain} · assisted board`);
    expect(describeScoreboardResult(accepted, 'lr2', 'unranked')).toBe(plain);
    const stored = { ...accepted, unranked: 'no-save' as const };
    expect(describeScoreboardResult(stored, 'lr2', 'assisted')).toBe(
      'Scoreboard: stored, not ranked (an option that saves no record was on)',
    );
    expect(describeScoreboardResult({ status: 'failed', httpStatus: 500, error: 'x' }, 'lr2', 'main')).toBe(
      'Scoreboard: not submitted (x)',
    );
  });
});

test('Scoreboard preparation keeps pedal and FREE ZONE scores separate for the same bytes', () => {
  const source = parseBMS('#BPM 120\n#00111:01\n#00217:01');
  const path = 'FP/song.bmc';
  const replay = recordedReplay({ randomDraws: [] });
  replay.chart.laneMode = 'FOOTPEDAL';
  replay.chart.chartFingerprint = computeChartFingerprint(source, { chartPath: path });
  replay.chart.playFingerprint = computePlayFingerprint(source, { chartPath: path });
  expect(prepareScoreboardSubmission(replay, source, path).ok).toBe(true);
  expect(prepareScoreboardSubmission(replay, source, 'normal/song.bmc')).toEqual({
    ok: false,
    reason: 'fingerprint-mismatch',
  });
});
