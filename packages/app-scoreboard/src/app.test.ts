import { createReplayRules } from '@be-music/player-engine/replay';
import { parseChart } from '@be-music/chart-parser';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  createChartFingerprintDocument,
  createPlayFingerprintDocument,
} from '@be-music/chart-model';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import {
  listChart,
  makeChart,
  makeRandomChart,
  makeReplay,
  ORIGIN,
  signInAnonymously,
  startTestBindings,
  submissionBody,
  type TestChart,
} from './test-support/support.ts';
import { createApp } from './app.ts';
import { eq } from 'drizzle-orm';
import { openDatabase } from './db/client.ts';
import { bestScore, score, scoreResult } from './db/schema.ts';
import { loadChartStats } from './pages/stats.ts';
import { loadChartFiles, loadPlayRanking } from './ranking-plays.ts';
import { RULESET_IDS } from './rulesets.ts';
import type { Env } from './env.ts';
import { clearLampAtRank, clearLampRank } from '@be-music/player-engine/ruleset';

// Tests never reach BMS Search: a submission's background chartset lookup finds nothing.
const noChartsets = async () => undefined;

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 9, 13);
const app = createApp({ now: () => (clock += 1000), chartsetLookup: noChartsets });

const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

const USER_AGENT = 'Mozilla/5.0 (Test)';

function submit(cookie: string | undefined, body: Uint8Array<ArrayBuffer>): Promise<Response> {
  return fetchApp('/api/v0/scores', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'be-music-client': 'be-music-web/0.5.0 (engine 0.8.0; build test)',
      'user-agent': USER_AGENT,
      ...(cookie !== undefined ? { cookie } : {}),
    },
    body,
  });
}

async function submitPlay(cookie: string, chart: TestChart, hits: number, withChartDocument = true, skip = 0) {
  const replay = makeReplay(chart, { noteCount: 10, hits, skip });
  return submit(
    cookie,
    submissionBody(replay, chart.playDocument, withChartDocument ? chart.chartDocument : undefined),
  );
}

async function userIdOf(cookie: string): Promise<string> {
  const session = await fetchApp('/api/auth/get-session', { headers: { cookie } });
  return ((await session.json()) as { user: { id: string } }).user.id;
}

/** `count` distinct charts, told apart by where their last two notes fall; `lane` keeps one set apart from another. */
function makeCharts(count: number, lane: string): TestChart[] {
  return Array.from({ length: count }, (_, index) =>
    makeChart(['#00111:0101010101010101', `#${String(index + 2).padStart(3, '0')}${lane}:0101`]),
  );
}

/** A D1 binding that counts the statements it prepares: every one D1 runs, on its own or in a batch. */
function countingStatements(d1: D1Database): { d1: D1Database; statements: () => number } {
  let statements = 0;
  const counted = new Proxy(d1, {
    get(target, property) {
      if (property === 'prepare') {
        return (query: string) => {
          statements += 1;
          return target.prepare(query);
        };
      }
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { d1: counted, statements: () => statements };
}

test('a fault answers 500 and is logged, a failed query without its parameters', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const cause = new Error('D1_ERROR: network connection lost');
  const fail = () => Promise.reject(cause);
  const failing = { bind: () => failing, all: fail, first: fail, raw: fail, run: fail };
  const down = { ...env, DB: { prepare: () => failing } as unknown as D1Database };
  const response = await app.request(`${ORIGIN}/players/someone-private`, undefined, down);
  const logged = log.mock.calls.map(([error]) => error as Error);
  log.mockRestore();
  expect([response.status, await response.text()]).toEqual([500, 'Internal Server Error']);
  expect(logged).toEqual([expect.objectContaining({ cause })]);
  expect(logged[0]?.message).toMatch(/^Failed query: /);
  expect(logged[0]?.stack).not.toContain('someone-private');
});

describe('API versions', () => {
  test('answers an unknown version or path under /api with a JSON 404', async () => {
    for (const path of ['/api/v2/me', '/api/v0/nothing-here', '/api/scores']) {
      const response = await fetchApp(path);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not-found' });
    }
  });
});

describe('POST /api/v0/scores', () => {
  const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0101']);

  test('requires a session, anonymous or not', async () => {
    const response = await submitPlay(undefined as unknown as string, chart, 10);
    expect(response.status).toBe(401);
  });

  test('asks for the chart document the first time it sees a chart, then ranks the play under every ruleset', async () => {
    const cookie = await signInAnonymously(fetchApp);

    const withoutDocument = await submitPlay(cookie, chart, 10, false);
    expect(withoutDocument.status).toBe(409);
    expect(await withoutDocument.json()).toEqual({ error: 'chart-document-required' });

    const accepted = await submitPlay(cookie, chart, 10);
    expect(accepted.status).toBe(201);
    const body = (await accepted.json()) as {
      scoreId: string;
      chartFingerprint: string;
      results: Array<{ ruleset: string; rulesetRevision: string; exScore: number; clearLamp: number; rank: number }>;
    };
    expect(body.chartFingerprint).toBe(chart.chartFingerprint);
    expect(body.results.map((result) => result.ruleset)).toEqual(['lr2', 'beatoraja', 'dx']);
    for (const result of body.results) {
      expect(result.exScore).toBe(20); // ten PGREATs
      expect(result.rank).toBe(1);
      expect(result.rulesetRevision).toMatch(/\/0$/);
    }
    expect(body.results.find((result) => result.ruleset === 'beatoraja')?.clearLamp).toBe(clearLampRank('MAX'));
    expect(body.results.find((result) => result.ruleset === 'lr2')?.clearLamp).toBe(clearLampRank('FULL_COMBO'));

    // The replay and the chart document are stored in R2.
    const stored = await env.BLOBS.get(`replays/${body.scoreId}.bmplay.json.gz`);
    const replay = JSON.parse(gunzipSync(Buffer.from(await stored!.arrayBuffer())).toString('utf8'));
    expect(replay.chart.chartFingerprint).toBe(chart.chartFingerprint);
    const chartObject = await env.BLOBS.get(`charts/${chart.chartFingerprint}.json`);
    expect(chartObject?.httpMetadata?.contentEncoding).toBe('gzip');
    expect(JSON.parse(gunzipSync(Buffer.from(await chartObject!.arrayBuffer())).toString('utf8'))).toEqual(
      chart.chartDocument,
    );

    // The play's length is kept: to the last input, 50 ms after the tenth note at 7 s.
    const db = openDatabase(env.DB);
    const stored0 = await db.query.score.findFirst({ where: (row, { eq }) => eq(row.id, body.scoreId) });
    expect(stored0?.durationMs).toBe(7_050);

    // The browser that sent the play is kept, but the API does not tell it.
    expect(stored0?.userAgent).toBe(USER_AGENT);
    expect(await (await fetchApp(`/api/v0/scores/${body.scoreId}`)).text()).not.toContain(USER_AGENT);

    // Sending the same replay again returns the stored play instead of a second one.
    const again = await submitPlay(cookie, chart, 10);
    expect(again.status).toBe(200);
    expect(((await again.json()) as { scoreId: string }).scoreId).toBe(body.scoreId);
  });

  test('refuses the same play from a second account (a copied replay)', async () => {
    const original = await signInAnonymously(fetchApp);
    const copier = await signInAnonymously(fetchApp);
    expect((await submitPlay(original, chart, 5, true, 1)).status).toBe(201);
    const copied = makeReplay(chart, { noteCount: 10, hits: 5, skip: 1 });
    // Re-dating the log or claiming another recorder does not make it a different play.
    copied.createdAt = '2030-01-01T00:00:00.000Z';
    copied.recorder = { name: 'other-client', version: '9.9.9' };
    const response = await submit(copier, submissionBody(copied, chart.playDocument, chart.chartDocument));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'play-already-submitted' });
  });

  test('rejects a play document that does not hash to the play fingerprint', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const replay = makeReplay(chart, { noteCount: 10, hits: 3 });
    const tampered = { ...(chart.playDocument as object), bpm: '999' };
    const response = await submit(cookie, submissionBody(replay, tampered, chart.chartDocument));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'play-document-fingerprint-mismatch' });
  });

  test('rejects a replay whose chart is not the one its play document describes', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const send = async (edit: (replay: ReturnType<typeof makeReplay>) => void) => {
      const replay = makeReplay(chart, { noteCount: 10, hits: 3 });
      edit(replay);
      const response = await submit(cookie, submissionBody(replay, chart.playDocument, chart.chartDocument));
      return { status: response.status, body: (await response.json()) as { error: string; detail?: string } };
    };
    // A note moved onto a late press, so that the server would judge that press dead on.
    const moved = await send((replay) => {
      replay.chart.notes[9]!.timeUs += 150_000;
    });
    expect(moved).toMatchObject({ status: 422, body: { error: 'replay-chart-mismatch' } });
    expect(moved.body.detail).toMatch(/^notes: /);
    // The notes never pressed taken out, which would leave a full combo.
    const dropped = await send((replay) => {
      replay.chart.notes.length = 3;
    });
    expect(dropped).toMatchObject({ status: 422, body: { error: 'replay-chart-mismatch' } });
    // Wider judgment windows and a more generous gauge than the chart declares.
    const widened = await send((replay) => {
      replay.chart.judgeRank = { defExRank: 400 };
    });
    expect(widened).toMatchObject({ status: 422, body: { error: 'replay-chart-mismatch' } });
    expect(widened.body.detail).toMatch(/^judge-rank: /);
    const generous = await send((replay) => {
      replay.chart.total = { value: 9_999, unit: 'absolute' };
    });
    expect(generous).toMatchObject({ status: 422, body: { error: 'replay-chart-mismatch' } });
    expect(generous.body.detail).toMatch(/^total: /);
  });

  test('takes a play of a `#RANDOM` chart only when it is an outcome of the chart document', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const lines = ['#00115:0101', '#RANDOM 2', '#IF 1', '#00215:01010101', '#ELSE', '#00315:0101', '#ENDIF'];
    const first = makeRandomChart(lines, 2, 1);
    const second = makeRandomChart(lines, 2, 2);
    expect(first.playFingerprint).not.toBe(second.playFingerprint);
    const verificationOf = async (response: Response) => {
      expect(response.status).toBe(201);
      const { scoreId } = (await response.json()) as { scoreId: string };
      return ((await (await fetchApp(`/api/v0/scores/${scoreId}`)).json()) as { verification: string }).verification;
    };
    const send = (chart: TestChart, withChartDocument: boolean) => {
      const replay = makeReplay(chart, { noteCount: chart === first ? 6 : 4, hits: 2 });
      return submit(
        cookie,
        submissionBody(replay, chart.playDocument, withChartDocument ? chart.chartDocument : undefined),
      );
    };
    // The first outcome registers the chart; the second is composed from the chart document kept in R2.
    expect(await verificationOf(await send(first, true))).toBe('L5');
    expect(await verificationOf(await send(second, false))).toBe('L5');

    // Any other notes under the chart's fingerprint: the play document hashes to its play fingerprint, and the replay
    // holds exactly its notes, but the chart cannot resolve to it.
    const easy = makeChart(['#00115:01']);
    const forged: TestChart = { ...easy, chartFingerprint: first.chartFingerprint, chartDocument: first.chartDocument };
    const replay = makeReplay(forged, { noteCount: 1, hits: 1 });
    for (const chartDocument of [undefined, forged.chartDocument]) {
      const response = await submit(cookie, submissionBody(replay, forged.playDocument, chartDocument));
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: 'play-not-a-chart-outcome' });
    }
  });

  test('ranks a play given up with ESC as a failed play, the notes it never reached in its BP (#584)', async () => {
    const cookie = await signInAnonymously(fetchApp);
    // Three PGREATs, then ESC at 3.1 s: the seven notes from 3.5 s on were never reached.
    const given = makeReplay(chart, { noteCount: 10, hits: 3, play: { end: { reason: 'quit', timeUs: 3_100_000 } } });
    const response = await submit(cookie, submissionBody(given, chart.playDocument, chart.chartDocument));
    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      results: Array<{ ruleset: string; exScore: number; clearLamp: number; missCount: number }>;
    };
    for (const result of body.results) {
      expect(result).toMatchObject({ exScore: 6, clearLamp: clearLampRank('FAILED'), missCount: 7 });
    }
  });

  test('stores a play at another tempo, or a course stage, without ranking it (#788)', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const unrankedChart = makeChart(['#00114:01010101', '#00214:01010101', '#00314:01010101']);
    // A play at another tempo is practice, and a course stage ranks with its course: both are kept, neither ranks.
    const slowed = makeReplay(unrankedChart, { noteCount: 12, hits: 12, play: { tempo: 0.8 } });
    const slowedResponse = await submit(
      cookie,
      submissionBody(slowed, unrankedChart.playDocument, unrankedChart.chartDocument),
    );
    expect(slowedResponse.status).toBe(201);
    const slowedBody = (await slowedResponse.json()) as {
      unranked?: string;
      results: Array<{ exScore: number; rank: number; players: number; improved: Record<string, boolean> }>;
    };
    expect(slowedBody.unranked).toBe('tempo');
    for (const result of slowedBody.results) {
      expect(result).toMatchObject({
        exScore: 24,
        rank: 0,
        players: 0,
        improved: { exScore: false, lamp: false, missCount: false },
      });
    }
    // Sent again, it answers the stored play, still unranked.
    const again = await submit(cookie, submissionBody(slowed, unrankedChart.playDocument));
    expect(again.status).toBe(200);
    expect(((await again.json()) as { unranked?: string }).unranked).toBe('tempo');

    const stage = makeReplay(unrankedChart, { noteCount: 12, hits: 6, play: { course: { kind: 'grade' } } });
    const stageResponse = await submit(cookie, submissionBody(stage, unrankedChart.playDocument));
    expect(stageResponse.status).toBe(201);
    expect(((await stageResponse.json()) as { unranked?: string }).unranked).toBe('course-stage');

    // Neither moved a best nor shows on the board.
    const ranking = (await (
      await fetchApp(
        `/api/v0/charts/${encodeURIComponent(unrankedChart.chartFingerprint)}/scoreboard?ruleset=lr2&anonymous=1`,
      )
    ).json()) as { players: number; entries: unknown[] };
    expect(ranking).toMatchObject({ players: 0, entries: [] });
    const db = openDatabase(env.DB);
    const stored = await db.query.score.findMany({ where: eq(score.chartFingerprint, unrankedChart.chartFingerprint) });
    expect(new Set(stored.map((row) => row.unranked))).toEqual(new Set(['course-stage', 'tempo']));
    expect(
      await db.query.bestScore.findMany({ where: eq(bestScore.chartFingerprint, unrankedChart.chartFingerprint) }),
    ).toEqual([]);
  });

  test('rejects auto plays and malformed replays', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const auto = makeReplay(chart, {
      noteCount: 10,
      hits: 10,
      play: { mode: 'auto', rules: createReplayRules('lr2') },
    });
    const autoResponse = await submit(cookie, submissionBody(auto, chart.playDocument, chart.chartDocument));
    expect(autoResponse.status).toBe(422);
    expect(await autoResponse.json()).toEqual({ error: 'auto-play' });

    for (const battleMode of ['COUPLE', 'TWO-PLAYER'] as const) {
      const two = makeReplay(chart, {
        noteCount: 10,
        hits: 10,
        play: { battle: { mode: battleMode, sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } },
      });
      const response = await submit(cookie, submissionBody(two, chart.playDocument, chart.chartDocument));
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: 'two-player' });
    }

    const malformed = await submit(cookie, submissionBody({ format: 'nope' }, chart.playDocument));
    expect(malformed.status).toBe(422);
    expect(((await malformed.json()) as { error: string }).error).toBe('invalid-replay');
  });

  // #605: every input names a source in `play.inputSources`. Replays recorded before input sources are refused rather
  // than guessed, and a source carries a coarse device class and a normalised label only.
  test('rejects replays without a valid input-source table', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const replay = makeReplay(chart, { noteCount: 10, hits: 10 });
    const refusals = [
      // A log recorded before input sources: no table, and inputs that still carry tokens.
      {
        ...replay,
        play: { ...replay.play, inputSources: undefined },
        inputs: replay.inputs.map(({ source: _source, ...input }) => ({ ...input, tokens: ['z'] })),
      },
      // An input naming a source the table does not hold.
      { ...replay, inputs: replay.inputs.map((input) => ({ ...input, source: 7 })) },
      // A device string in a label.
      {
        ...replay,
        play: {
          ...replay.play,
          inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'USB Keyboard (Vendor: 04d9)' }],
        },
      },
      // A turntable source without its direction.
      {
        ...replay,
        play: { ...replay.play, inputSources: [{ id: 0, kind: 'turntable', device: 'controller', label: 'tt' }] },
      },
    ];
    for (const refused of refusals) {
      const response = await submit(cookie, submissionBody(refused, chart.playDocument, chart.chartDocument));
      expect(response.status).toBe(422);
      expect(((await response.json()) as { error: string }).error).toBe('invalid-replay');
    }
  });

  test('accepts a play on a turntable controller, and stores its input sources as submitted', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const inputSources = [
      { id: 0, kind: 'turntable', device: 'controller', label: 'tt', direction: 'up' },
      { id: 1, kind: 'button', device: 'controller', label: 'b1' },
    ] as const;
    const replay = makeReplay(chart, {
      noteCount: 10,
      hits: 10,
      play: {
        inputSources: [...inputSources],
        analogScratch: { algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 },
      },
    });
    // Its keys were pressed at other times than those of the other plays here, or it would be one of them.
    const played = {
      ...replay,
      inputs: replay.inputs.map((input) => ({ ...input, timeUs: input.timeUs + 1000, source: 1 })),
    };
    const response = await submit(cookie, submissionBody(played, chart.playDocument, chart.chartDocument));
    expect(response.status).toBe(201);
    const { scoreId } = (await response.json()) as { scoreId: string };
    const object = await env.BLOBS.get(`replays/${scoreId}.bmplay.json.gz`);
    const kept = JSON.parse(gunzipSync(Buffer.from(await object!.arrayBuffer())).toString('utf8')) as typeof played;
    expect(kept.play.inputSources).toEqual(inputSources);
    expect(kept.play.analogScratch).toEqual({ algorithm: 'be-music/1', thresholdTicks: 2, stopMs: 100 });
    expect(new Set(kept.inputs.map((input) => input.source))).toEqual(new Set([1]));
  });
});

describe("the path of the chart on the player's disk", () => {
  const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:0102']);
  /** A replay as older players sent it, with the path. */
  const withPath = (hits: number) => {
    const replay = makeReplay(chart, { noteCount: 10, hits });
    return { ...replay, play: { ...replay.play, native: { chartPath: 'Real Name/songs/a.bms' } } };
  };

  test('is not taken with a play', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const response = await submit(cookie, submissionBody(withPath(9), chart.playDocument, chart.chartDocument));
    expect(response.status).toBe(422);
    const refusal = (await response.json()) as { error: string };
    expect(refusal.error).toBe('invalid-replay');
    expect(JSON.stringify(refusal)).not.toContain('Real Name');
  });

  test('is left out of a replay that was stored with it', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const response = await submitPlay(cookie, chart, 8);
    const { scoreId } = (await response.json()) as { scoreId: string };
    const stored = withPath(8);
    await env.BLOBS.put(`replays/${scoreId}.bmplay.json.gz`, gzipSync(JSON.stringify(stored)), {
      httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' },
    });
    const served = await fetchApp(`/api/v0/scores/${scoreId}/replay`, { headers: { cookie } });
    expect(served.status).toBe(200);
    expect(JSON.parse(gunzipSync(new Uint8Array(await served.arrayBuffer())).toString('utf8'))).toEqual({
      ...stored,
      play: { ...stored.play, native: {} },
    });
  });
});

describe('rankings', () => {
  const chart = makeChart(['#00111:01010101', '#00211:01010101', '#00311:01', '#00411:01']);

  test('rank players by best EX score, ties sharing a rank, anonymous players only on request', async () => {
    const players = [
      await signInAnonymously(fetchApp),
      await signInAnonymously(fetchApp),
      await signInAnonymously(fetchApp),
    ];
    expect((await submitPlay(players[0]!, chart, 10)).status).toBe(201);
    expect((await submitPlay(players[1]!, chart, 6)).status).toBe(201);
    expect((await submitPlay(players[2]!, chart, 6, true, 4)).status).toBe(201);
    // A worse play does not lower a personal best.
    expect((await submitPlay(players[0]!, chart, 2)).status).toBe(201);
    await listChart(env, chart.chartFingerprint);

    const query = `/api/v0/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard?ruleset=lr2`;
    const publicOnly = (await (await fetchApp(query)).json()) as { players: number; entries: unknown[] };
    expect(publicOnly).toMatchObject({ players: 0, entries: [] });

    const everyone = (await (await fetchApp(`${query}&anonymous=1`)).json()) as {
      players: number;
      entries: Array<{ rank: number; exScore: number; playCount: number; anonymous: boolean; handle: string }>;
    };
    expect(everyone.players).toBe(3);
    expect(everyone.entries.map((entry) => [entry.rank, entry.exScore])).toEqual([
      [1, 20],
      [2, 12],
      [2, 12],
    ]);
    expect(everyone.entries[0]).toMatchObject({ playCount: 2, anonymous: true });
    expect(everyone.entries[0]!.handle).toMatch(/^[a-z]+_[a-z]+_\d{4}$/);

    // The second page starts inside the tie and keeps its rank.
    const secondPage = (await (await fetchApp(`${query}&anonymous=1&offset=2&limit=1`)).json()) as {
      entries: Array<{ rank: number }>;
    };
    expect(secondPage.entries.map((entry) => entry.rank)).toEqual([2]);

    const me = await fetchApp(
      `/api/v0/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard/me?ruleset=lr2`,
      {
        headers: { cookie: players[1]! },
      },
    );
    expect(await me.json()).toMatchObject({ rank: 2, players: 3, exScore: 12, playCount: 1 });
  });

  test('tells of a chart not listed yet only to the players of it, each of their own plays', async () => {
    const lonely = makeChart(['#00111:0101', '#00213:0101', '#00311:01', '#00413:01010101', '#00511:01']);
    const [first, second, stranger] = [
      await signInAnonymously(fetchApp),
      await signInAnonymously(fetchApp),
      await signInAnonymously(fetchApp),
    ];
    const ranksOf = async (response: Response) =>
      ((await response.json()) as { results: Array<{ rank: number; players: number }> }).results.map(
        ({ rank, players }) => [rank, players],
      );
    await submitPlay(first, lonely, 10);
    // The answer to a submission does not tell the player that somebody was there before them.
    const answers = await ranksOf(await submitPlay(second, lonely, 6));
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.every(([rank, players]) => rank === 1 && players === 1)).toBe(true);

    const path = `/api/v0/charts/${encodeURIComponent(lonely.chartFingerprint)}/scoreboard`;
    const read = async (cookie?: string) =>
      (await (
        await fetchApp(`${path}?ruleset=lr2&anonymous=1`, cookie === undefined ? undefined : { headers: { cookie } })
      ).json()) as { players: number; entries: Array<{ rank: number; exScore: number }> };
    expect(await read()).toMatchObject({ players: 0, entries: [] });
    expect(await read(stranger)).toMatchObject({ players: 0, entries: [] });
    const own = await read(second);
    expect(own.players).toBe(1);
    expect(own.entries.map((entry) => [entry.rank, entry.exScore])).toEqual([[1, 12]]);
    const me = await fetchApp(`${path}/me?ruleset=lr2`, { headers: { cookie: second } });
    expect(await me.json()).toMatchObject({ rank: 1, players: 1, exScore: 12 });

    // The plays themselves, the files they came from and the page's figures keep to the same rule.
    const db = openDatabase(env.DB);
    const filter = {
      chartFingerprint: lonely.chartFingerprint,
      ruleset: 'lr2' as const,
      assisted: false,
      includeAnonymous: true,
      playedHereOnly: false,
    };
    const figures = async (viewerId: string | undefined) => {
      const [plays, stats] = await Promise.all([
        loadPlayRanking(db, { ...filter, viewerId }, { everyPlay: true }, { offset: 0, limit: 10 }),
        loadChartStats(db, { ...filter, viewerId }),
      ]);
      return [plays.players, plays.plays, stats.players, stats.plays, stats.lamps.total];
    };
    expect(await figures(undefined)).toEqual([0, 0, 0, 0, 0]);
    expect(await figures(await userIdOf(second))).toEqual([1, 1, 1, 1, 1]);

    await listChart(env, lonely.chartFingerprint);
    expect((await read()).players).toBe(2);
    expect(await figures(undefined)).toEqual([2, 2, 2, 2, 2]);
  });

  test('ranks every play, or the plays of one chart file, from the plays themselves', async () => {
    const fileChart = makeChart(['#00111:01010101', '#00211:01010101', '#00611:01', '#00711:01']);
    const [first, second] = [await signInAnonymously(fetchApp), await signInAnonymously(fetchApp)];
    const fileA = 'a'.repeat(64);
    const fileB = 'b'.repeat(64);
    const play = (cookie: string, hits: number, sha256: string) =>
      submit(
        cookie,
        submissionBody(
          makeReplay(fileChart, { noteCount: 10, hits, chart: { sha256, md5: sha256.slice(0, 32) } }),
          fileChart.playDocument,
          fileChart.chartDocument,
        ),
      );
    expect((await play(first, 10, fileA)).status).toBe(201);
    expect((await play(first, 8, fileB)).status).toBe(201);
    expect((await play(second, 9, fileA)).status).toBe(201);

    const db = openDatabase(env.DB);
    await listChart(env, fileChart.chartFingerprint);
    const filter = {
      chartFingerprint: fileChart.chartFingerprint,
      ruleset: 'lr2' as const,
      assisted: false,
      includeAnonymous: true,
      playedHereOnly: false,
      viewerId: undefined,
    };
    const page = { offset: 0, limit: 10 };

    // Every play on its own row: the first player twice.
    const every = await loadPlayRanking(db, filter, { everyPlay: true }, page);
    expect(every.entries.map((entry) => [entry.rank, entry.exScore])).toEqual([
      [1, 20],
      [2, 18],
      [3, 16],
    ]);
    expect(every).toMatchObject({ players: 2, plays: 3 });
    expect(every.entries[0]!.playCount).toBe(2);

    // One file: each player's best play of it.
    const onlyB = await loadPlayRanking(db, filter, { everyPlay: false, fileSha256: fileB }, page);
    expect(onlyB.entries.map((entry) => entry.exScore)).toEqual([16]);
    expect(onlyB).toMatchObject({ players: 1, plays: 1 });

    expect(await loadChartFiles(db, filter)).toEqual([
      { sha256: fileA, md5: fileA.slice(0, 32), plays: 2, players: 2 },
      { sha256: fileB, md5: fileB.slice(0, 32), plays: 1, players: 1 },
    ]);
  });

  test('ranks assisted plays apart from unassisted ones', async () => {
    const assistedChart = makeChart(['#00111:0101', '#00211:0101', '#00311:0101', '#00411:0101', '#00511:0101']);
    const cookie = await signInAnonymously(fetchApp);
    const replay = makeReplay(assistedChart, {
      noteCount: 10,
      hits: 10,
      play: { autoScratch: { p1: true, p2: true } },
    });
    const response = await submit(
      cookie,
      submissionBody(replay, assistedChart.playDocument, assistedChart.chartDocument),
    );
    expect(response.status).toBe(201);
    await listChart(env, assistedChart.chartFingerprint);
    const base = `/api/v0/charts/${encodeURIComponent(assistedChart.chartFingerprint)}/scoreboard?ruleset=lr2&anonymous=1`;
    expect(((await (await fetchApp(base)).json()) as { players: number }).players).toBe(0);
    expect(((await (await fetchApp(`${base}&assisted=1`)).json()) as { players: number }).players).toBe(1);
  });

  test("lamps an assisted play by each ruleset's own rule, and stores a no-save play unranked", async () => {
    const assistedChart = makeChart(['#00111:0101', '#00211:0101', '#00311:0101', '#00411:0101', '#00611:0101']);
    const cookie = await signInAnonymously(fetchApp);
    // beatoraja's H-RANDOM: LIGHT_ASSIST, whatever the ruleset the play is lamped under.
    const replay = makeReplay(assistedChart, { noteCount: 10, hits: 10, play: { randomLane: { p1: 'H-RANDOM' } } });
    const response = await submit(
      cookie,
      submissionBody(replay, assistedChart.playDocument, assistedChart.chartDocument),
    );
    expect(response.status).toBe(201);
    const { results } = (await response.json()) as { results: Array<{ ruleset: string; clearLamp: number }> };
    const lampOf = (ruleset: string) =>
      clearLampAtRank(results.find((result) => result.ruleset === ruleset)!.clearLamp);
    expect(lampOf('lr2')).toBe('EASY');
    expect(lampOf('beatoraja')).toBe('LIGHT_ASSIST_EASY');
    expect(lampOf('dx')).toBe('ASSIST_EASY');

    // That-Which-Must-Not-Be-Named's BATTLE saves no score data: the play is stored, not ranked.
    const battle = makeReplay(assistedChart, {
      noteCount: 10,
      hits: 9,
      play: {
        battle: { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        rules: createReplayRules('dx'),
      },
    });
    const stored = await submit(
      cookie,
      submissionBody(battle, assistedChart.playDocument, assistedChart.chartDocument),
    );
    expect(stored.status).toBe(201);
    expect(await stored.json()).toMatchObject({ unranked: 'no-save' });
  });
});

describe('rulesets the Scoreboard does not rank', () => {
  test('a play under plugout is accepted, and scored and ranked under the ranked rulesets only', async () => {
    const chart = makeChart(['#00111:0101', '#00211:0101', '#00311:0101', '#00411:0101', '#00711:0101']);
    const cookie = await signInAnonymously(fetchApp);
    const replay = makeReplay(chart, { noteCount: 10, hits: 10, play: { rules: createReplayRules('plugout') } });
    const body = submissionBody(replay, chart.playDocument, chart.chartDocument);
    const accepted = await submit(cookie, body);
    expect(accepted.status).toBe(201);
    const outcome = (await accepted.json()) as { scoreId: string; results: Array<{ ruleset: string; rank: number }> };
    expect(outcome.results.map(({ ruleset, rank }) => [ruleset, rank])).toEqual([
      ['lr2', 1],
      ['beatoraja', 1],
      ['dx', 1],
    ]);

    // A plugout result from when the Scoreboard ranked it stays stored, and nothing answers it.
    const db = openDatabase(env.DB);
    const [lr2] = await db.select().from(scoreResult).where(eq(scoreResult.scoreId, outcome.scoreId)).limit(1);
    await db.insert(scoreResult).values({ ...lr2!, ruleset: 'plugout', exScore: 99_999 });
    const detail = await (await fetchApp(`/api/v0/scores/${outcome.scoreId}`)).json();
    expect(detail).toMatchObject({
      playedRuleset: 'plugout',
      results: [{ ruleset: 'lr2' }, { ruleset: 'beatoraja' }, { ruleset: 'dx' }],
    });
    const again = (await (await submit(cookie, body)).json()) as { results: Array<{ ruleset: string }> };
    expect(again.results.map(({ ruleset }) => ruleset)).toEqual(['lr2', 'beatoraja', 'dx']);
    const page = await (await fetchApp(`/scores/${outcome.scoreId}`)).text();
    expect(page).toContain('plugout rules'); // what it was played under
    expect(page).toContain('EX 20 (LR2 rules)');
    expect(page).not.toContain('99999');

    const ranking = await fetchApp(
      `/api/v0/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard?ruleset=plugout`,
    );
    expect(ranking.status).toBe(400);
  });
});

describe('GET /api/v0/scores/:id', () => {
  test('returns the play and its public replay', async () => {
    const chart = makeChart(['#00111:0101', '#00211:0101', '#00311:0101', '#00411:0101', '#00511:01', '#00611:01']);
    const cookie = await signInAnonymously(fetchApp);
    const accepted = (await (await submitPlay(cookie, chart, 7)).json()) as { scoreId: string };

    const detail = (await (await fetchApp(`/api/v0/scores/${accepted.scoreId}`)).json()) as {
      chartFingerprint: string;
      playedRuleset: string;
      verification: string;
      results: unknown[];
    };
    expect(detail).toMatchObject({
      chartFingerprint: chart.chartFingerprint,
      playedRuleset: 'lr2',
      verification: 'L5',
    });
    expect(detail.results).toHaveLength(3);
    // The final gauge is stored per ruleset, as a percentage.
    for (const result of detail.results as Array<{ gaugeFinal: number | null }>) {
      expect(typeof result.gaugeFinal).toBe('number');
      expect(result.gaugeFinal).toBeGreaterThanOrEqual(0);
      expect(result.gaugeFinal).toBeLessThanOrEqual(100);
    }

    const replay = await fetchApp(`/api/v0/scores/${accepted.scoreId}/replay`);
    expect(replay.status).toBe(200);
    expect(replay.headers.get('content-encoding')).toBe('gzip');

    expect((await fetchApp('/api/v0/scores/missing')).status).toBe(404);
  });
});

describe('mergeAccount', () => {
  test('moves plays to the linked account and rebuilds its personal bests', async () => {
    const { mergeAccount } = await import('./merge-account.ts');
    const chart = makeChart(['#00112:01010101', '#00212:01010101', '#00312:0101']);
    const anonymous = await signInAnonymously(fetchApp);
    const linked = await signInAnonymously(fetchApp);
    await submitPlay(anonymous, chart, 9);
    await submitPlay(linked, chart, 4);

    const db = openDatabase(env.DB);
    await mergeAccount(db, await userIdOf(anonymous), await userIdOf(linked));

    const me = await fetchApp(
      `/api/v0/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard/me?ruleset=lr2`,
      {
        headers: { cookie: linked },
      },
    );
    expect(await me.json()).toMatchObject({ exScore: 18, playCount: 2 });
  });

  test('moves a player with many charts, played under two rulesets', async () => {
    const { mergeAccount } = await import('./merge-account.ts');
    const charts = makeCharts(30, '14');
    const anonymous = await signInAnonymously(fetchApp);
    const linked = await signInAnonymously(fetchApp);
    for (const chart of charts) {
      for (const [judgeRuleset, hits] of [
        ['lr2', 6],
        ['beatoraja', 8],
      ] as const) {
        const replay = makeReplay(chart, { noteCount: 10, hits, play: { rules: createReplayRules(judgeRuleset) } });
        const response = await submit(anonymous, submissionBody(replay, chart.playDocument, chart.chartDocument));
        expect(response.status).toBe(201);
      }
    }

    const db = openDatabase(env.DB);
    const linkedId = await userIdOf(linked);
    const anonymousId = await userIdOf(anonymous);
    await mergeAccount(db, anonymousId, linkedId);
    // Every play is ranked under all three rulesets.
    const rows = await db.select().from(bestScore).where(eq(bestScore.userId, linkedId));
    expect(rows).toHaveLength(charts.length * RULESET_IDS.length);
    for (const row of rows) {
      expect(row).toMatchObject({
        bestEx: 16,
        playCount: 2,
        playedHere: row.ruleset === 'lr2' || row.ruleset === 'beatoraja',
      });
    }
    // The guest holds no play now, so it leaves the rankings before its account goes.
    expect(await db.select().from(bestScore).where(eq(bestScore.userId, anonymousId))).toEqual([]);
  });

  test('the linked account counts towards listing the charts it takes over', async () => {
    const { mergeAccount } = await import('./merge-account.ts');
    const { claimAccount } = await import('./accounts.ts');
    const db = openDatabase(env.DB);
    const [shared, onlyAnonymous] = makeCharts(2, '17') as [TestChart, TestChart];
    const bob = await signInAnonymously(fetchApp);
    // The account the anonymous player links stands in for a Discord or Google one: not anonymous.
    const linked = await signInAnonymously(fetchApp);
    await claimAccount(db, await userIdOf(bob));
    await claimAccount(db, await userIdOf(linked));
    const anonymous = await signInAnonymously(fetchApp);
    expect((await submitPlay(bob, shared, 5)).status).toBe(201);
    expect((await submitPlay(anonymous, shared, 7)).status).toBe(201);
    expect((await submitPlay(anonymous, onlyAnonymous, 7)).status).toBe(201);
    const status = async (chart: TestChart) =>
      (
        await db.query.chart.findFirst({
          where: (row, { eq }) => eq(row.chartFingerprint, chart.chartFingerprint),
          columns: { status: true },
        })
      )?.status;
    expect(await status(shared)).toBe('provisional');

    await mergeAccount(db, await userIdOf(anonymous), await userIdOf(linked));
    // Bob and the linked account have both played the shared chart now; the other one still has a single player.
    expect(await status(shared)).toBe('listed');
    expect(await status(onlyAnonymous)).toBe('provisional');
  });
});

describe('accounts', () => {
  test('GET /api/v0/me shows the account, and a claimed account leaves the anonymous filter', async () => {
    const { claimAccount } = await import('./accounts.ts');
    expect((await fetchApp('/api/v0/me')).status).toBe(401);

    const cookie = await signInAnonymously(fetchApp);
    const before = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as {
      handle: string;
      displayName: string;
      anonymous: boolean;
      passkeys: number;
    };
    expect(before).toMatchObject({ displayName: 'Anonymous', anonymous: true, passkeys: 0 });

    const chart = makeChart(['#00113:01010101', '#00213:01010101', '#00313:0101']);
    expect((await submitPlay(cookie, chart, 8)).status).toBe(201);
    await listChart(env, chart.chartFingerprint);
    const ranking = `/api/v0/charts/${encodeURIComponent(chart.chartFingerprint)}/scoreboard?ruleset=lr2`;
    expect(((await (await fetchApp(ranking)).json()) as { players: number }).players).toBe(0);

    // What registering a passkey does to the account (the WebAuthn ceremony itself needs a browser).
    const session = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
      user: { id: string };
    };
    await claimAccount(openDatabase(env.DB), session.user.id);

    const after = await (await fetchApp('/api/v0/me', { headers: { cookie } })).json();
    expect(after).toEqual({ ...before, displayName: 'Player', anonymous: false });
    const listed = (await (await fetchApp(ranking)).json()) as { players: number; entries: Array<{ handle: string }> };
    expect(listed.players).toBe(1);
    expect(listed.entries[0]!.handle).toBe(before.handle);
  });

  test('claiming an account lists every chart it played that now has two players with accounts, in one batch', async () => {
    const { claimAccount } = await import('./accounts.ts');
    const db = openDatabase(env.DB);
    const shared = makeCharts(30, '15');
    const [solo, withAnonymous] = makeCharts(2, '16') as [TestChart, TestChart];
    const bob = await signInAnonymously(fetchApp);
    await claimAccount(db, await userIdOf(bob));
    const alice = await signInAnonymously(fetchApp);
    const carol = await signInAnonymously(fetchApp);
    for (const chart of shared) {
      expect((await submitPlay(bob, chart, 5)).status).toBe(201);
      expect((await submitPlay(alice, chart, 7)).status).toBe(201);
    }
    expect((await submitPlay(alice, solo, 7)).status).toBe(201);
    expect((await submitPlay(alice, withAnonymous, 7)).status).toBe(201);
    expect((await submitPlay(carol, withAnonymous, 3)).status).toBe(201);

    const statuses = async () => {
      const rows = await db.query.chart.findMany({
        where: (row, { inArray }) =>
          inArray(
            row.chartFingerprint,
            [...shared, solo, withAnonymous].map((chart) => chart.chartFingerprint),
          ),
        columns: { chartFingerprint: true, status: true },
      });
      return new Map(rows.map((row) => [row.chartFingerprint, row.status]));
    };
    // Alice is still anonymous: Bob alone has an account on each chart.
    expect(new Set((await statuses()).values())).toEqual(new Set(['provisional']));

    const counted = countingStatements(env.DB);
    await claimAccount(openDatabase(counted.d1), await userIdOf(alice));
    // The same five statements however many charts Alice played.
    expect(counted.statements()).toBe(5);
    const after = await statuses();
    for (const chart of shared) expect(after.get(chart.chartFingerprint)).toBe('listed');
    // Alice alone, and Alice with Carol (still anonymous), are one player with an account each.
    expect(after.get(solo.chartFingerprint)).toBe('provisional');
    expect(after.get(withAnonymous.chartFingerprint)).toBe('provisional');
  });
});

test('stores an affected bmson zero-total play without moving ordinary rankings or bests', async () => {
  const json = parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 'zero TOTAL ranking', mode_hint: 'beat-7k', init_bpm: 120, resolution: 240, total: 0 },
      sound_channels: [
        {
          name: 'key.wav',
          notes: [
            { x: 1, y: 480 },
            { x: 1, y: 720 },
          ],
        },
      ],
    }),
    'bmson',
  );
  const chart: TestChart = {
    text: '',
    json,
    chartFingerprint: computeChartFingerprint(json, { chartPath: undefined }),
    playFingerprint: computePlayFingerprint(json, { chartPath: undefined }),
    chartDocument: createChartFingerprintDocument(json, { chartPath: undefined }),
    playDocument: createPlayFingerprintDocument(json, { chartPath: undefined }),
  };
  const replay = makeReplay(chart, {
    noteCount: 2,
    hits: 2,
    chart: { sourceFormat: 'bmson', total: { value: 0, unit: 'percent' } },
    play: { bmsonTotalMode: 'spec', gauge: { p1: 'GROOVE' } },
  });
  const cookie = await signInAnonymously(fetchApp);
  const response = await submit(cookie, submissionBody(replay, chart.playDocument, chart.chartDocument));
  expect(response.status).toBe(201);
  const body = (await response.json()) as {
    unranked?: string;
    results: Array<{ exScore: number; rank: number; players: number; improved: Record<string, boolean> }>;
  };
  expect(body.unranked).toBe('bmson-total');
  for (const result of body.results)
    expect(result).toMatchObject({
      exScore: 4,
      rank: 0,
      players: 0,
      improved: { exScore: false, lamp: false, missCount: false },
    });
  const db = openDatabase(env.DB);
  expect(await db.query.bestScore.findMany({ where: eq(bestScore.chartFingerprint, chart.chartFingerprint) })).toEqual(
    [],
  );
  const stored = await db.query.score.findMany({ where: eq(score.chartFingerprint, chart.chartFingerprint) });
  expect(stored).toHaveLength(1);
  expect(stored[0]?.unranked).toBe('bmson-total');
});

test('records a shifted input sequence across accounts without changing ranks or exposing the match', async () => {
  const chart = makeChart(['#00111:01010101010101010101']);
  const first = await signInAnonymously(fetchApp);
  const second = await signInAnonymously(fetchApp);
  const db = openDatabase(env.DB);
  async function play(cookie: string, shift: number, variation = 0) {
    const replay = makeReplay(chart, { noteCount: 10, hits: 10 });
    for (const input of replay.inputs) input.timeUs += shift;
    replay.inputs[5]!.timeUs += variation;
    const response = await submit(cookie, submissionBody(replay, chart.playDocument, chart.chartDocument));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { scoreId: string; results: unknown[] };
    expect(JSON.stringify(body)).not.toMatch(/inputSignature|matchingScoreId/);
    const row = await db.query.score.findFirst({ where: eq(score.id, body.scoreId) });
    return { ...body, row: row! };
  }
  const original = await play(first, 0);
  expect(original.row.inputSignature).toMatch(/^[0-9a-f]{64}$/);
  expect(original.row.matchingScoreId).toBeNull();
  const repeat = await play(first, 10);
  expect(repeat.row.matchingScoreId).toBeNull();
  // Listed, the chart tells the second player of the first.
  await listChart(env, chart.chartFingerprint);
  const shifted = await play(second, 1);
  expect([original.scoreId, repeat.scoreId]).toContain(shifted.row.matchingScoreId);
  expect(shifted.row).toMatchObject({ verification: 'L5', unranked: null, assisted: false });
  expect(shifted.results).toHaveLength(3);
  for (const result of shifted.results) expect(result).toMatchObject({ rank: 1, players: 2, exScore: 20 });
  const independent = await play(second, 5, 3456);
  expect(independent.row.matchingScoreId).toBeNull();
  await db.delete(score).where(eq(score.id, shifted.row.matchingScoreId!));
  expect((await db.query.score.findFirst({ where: eq(score.id, shifted.scoreId) }))?.matchingScoreId).toBeNull();
});
