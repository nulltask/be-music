import { gzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { parseChart, parseBMS } from '@be-music/chart-parser';
import { manualPlay } from '@be-music/player-engine';
import {
  applyUndefinedLongNoteMode,
  buildNonstopCourseReplay,
  NONSTOP_STITCH_VERSION,
  normalizeCourseConstraints,
  prepareNonstopCourse,
} from '@be-music/player-engine/course';
import type { NonstopCourseReplay, BeMusicReplay, ReplayInputEvent } from '@be-music/player-engine/replay';
import { ORIGIN, signInAnonymously, startTestBindings } from './test-support/support.ts';
import { createApp } from './app.ts';
import { openDatabase } from './db/client.ts';
import { course, courseScore } from './db/schema.ts';
import type { Env } from './env.ts';
import { clearLampRank } from '@be-music/player-engine/ruleset';

let env: Env;
let dispose: () => Promise<void>;
let clock = Date.UTC(2026, 9, 15);
let ids = 0;
const app = createApp({
  now: () => (clock += 1000),
  newId: () => `nonstop-run-${(ids += 1)}`,
  chartsetLookup: async () => undefined,
});

const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

const COURSE = { name: 'Test Nonstop', kind: 'nonstop' as const, constraints: ['gauge_lr2'], trophies: [] };

/**
 * Two stages at 240 BPM (1 s a measure). The first rolls a `#RANDOM` for its last note's lane; the second ends on a long
 * note.
 */
const SOURCES = [
  parseBMS(
    [
      '#PLAYER 1',
      '#BPM 240',
      '#WAV01 a.wav',
      '#00111:0101',
      '#RANDOM 2',
      '#IF 1',
      '#00212:01',
      '#ENDIF',
      '#IF 2',
      '#00213:01',
      '#ENDIF',
    ].join('\n'),
  ),
  parseBMS(['#PLAYER 1', '#BPM 240', '#WAV01 b.wav', '#LNOBJ ZZ', '#00211:00010001', '#00312:01ZZ'].join('\n')),
];
const OTHER_SOURCE = parseBMS(['#PLAYER 1', '#BPM 240', '#WAV01 c.wav', '#00211:01010101'].join('\n'));

/** Presses every note of `chart` dead on, up to `untilUs`. */
function presses(chart: Parameters<typeof resolveChart>[0], untilUs = Number.POSITIVE_INFINITY): ReplayInputEvent[] {
  const events: ReplayInputEvent[] = [];
  for (const note of resolveChart(chart).notes) {
    const timeUs = Math.round(note.seconds * 1_000_000);
    if (timeUs >= untilUs) continue;
    const upUs = note.endSeconds !== undefined ? Math.round(note.endSeconds * 1_000_000) : timeUs + 40_000;
    events.push({ timeUs, action: 'down', channels: [note.channel], source: 0 });
    events.push({ timeUs: upUs, action: 'up', channels: [note.channel], source: 0 });
  }
  return events.sort((left, right) => left.timeUs - right.timeUs);
}

/**
 * A NONSTOP run of {@link SOURCES} as the web client records it, on the shared NONSTOP pipeline: each stage resolved
 * (`#RANDOM` drawn) with the course's long-note constraint applied, stitched, played as one chart, and cut into its
 * stages. `untilUs` gives up (ESC) there. `played` is what the player makes of the stitched chart (LN MODE).
 */
async function nonstopRun(
  untilUs?: number,
  sources: readonly BeMusicJSON[] = SOURCES,
  chartPath?: string,
  {
    longNote = [],
    played = (chart) => chart,
  }: { longNote?: string[]; played?: (chart: BeMusicJSON) => BeMusicJSON } = {},
): Promise<NonstopCourseReplay> {
  const constraints = normalizeCourseConstraints([...COURSE.constraints, ...longNote]);
  const prepared = prepareNonstopCourse(
    sources.map((chart) => ({ chart, ...(chartPath !== undefined ? { chartPath } : {}) })),
    { constraints, connections: ['cut'], placement: 'intended', title: COURSE.name, random: () => 0 },
  );
  if (!prepared.ok) throw new Error(`stitch failed: ${prepared.reason}`);
  const stitched = prepared.course;
  let recorded: BeMusicReplay | undefined;
  await manualPlay(played(stitched.chart), {
    writeOutput: () => undefined,
    speed: 16,
    leadInMs: 0,
    audio: false,
    tui: false,
    replayInputs: presses(stitched.chart, untilUs),
    course: { kind: 'nonstop', gaugeSet: 'lr2' },
    stageRanks: stitched.map.stageRanks,
    recordReplay: { sourceChart: stitched.chart },
    onReplayRecorded: (replay) => {
      recorded = replay;
    },
  });
  const replay = recorded!;
  if (untilUs !== undefined) {
    replay.play.end = { reason: 'quit', timeUs: untilUs };
  }
  return buildNonstopCourseReplay({ ...COURSE, constraints, release: true }, stitched, replay);
}

function submit(
  cookie: string,
  log: NonstopCourseReplay,
  charts: readonly unknown[] = SOURCES,
  flags: { pedal?: boolean } = {},
): Promise<Response> {
  return fetchApp('/api/v0/course-scores', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', cookie },
    body: Uint8Array.from(
      gzipSync(
        JSON.stringify({
          courseReplay: log,
          stages: [],
          stageCharts: charts.map((chart, stage) => ({ stage, chart, ...flags })),
        }),
      ),
    ),
  });
}

interface Outcome {
  courseScoreId: string;
  courseFingerprint: string;
  results: Array<{
    ruleset: string;
    exScore: number;
    noteCount: number;
    missCount: number;
    clearLamp: number;
    stagesPlayed: number;
  }>;
}

describe('POST /api/v0/course-scores with a NONSTOP run', () => {
  test('stitches the stage charts again and ranks the stitched play', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun();
    expect(log.nonstop.stages[0]!.randomDraws).toEqual([{ command: 'RANDOM', range: 2, value: 1 }]);
    const response = await submit(cookie, log);
    expect(response.status).toBe(201);
    const body = (await response.json()) as Outcome;
    const lr2 = body.results.find((result) => result.ruleset === 'lr2')!;
    // Three notes, then two notes and a long note.
    expect(lr2).toMatchObject({ noteCount: 6, exScore: 12, stagesPlayed: 2 });
    expect(lr2.clearLamp).toBeGreaterThanOrEqual(clearLampRank('FULL_COMBO'));

    const db = openDatabase(env.DB);
    const stored = await db.query.course.findFirst({ where: eq(course.courseFingerprint, body.courseFingerprint) });
    expect(stored).toMatchObject({ kind: 'nonstop', constraints: ['gauge_lr2'] });
    const run = await db.query.courseScore.findFirst({ where: eq(courseScore.id, body.courseScoreId) });
    expect(run).toMatchObject({ stagesPlayed: 2, verification: 'L5' });

    const again = await submit(cookie, log);
    expect(again.status).toBe(200);
  });

  test('ranks a stitched play given up with ESC as a failed run', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const response = await submit(cookie, await nonstopRun(1_500_000));
    expect(response.status).toBe(201);
    const lr2 = ((await response.json()) as Outcome).results.find((result) => result.ruleset === 'lr2')!;
    // Given up after the first note: the five notes it never played count, and the second stage was never reached.
    expect(lr2).toMatchObject({ clearLamp: clearLampRank('FAILED'), noteCount: 6, missCount: 5, stagesPlayed: 1 });
  });

  test('refuses stage charts or a stage map that do not rebuild the stitched play', async () => {
    const cookie = await signInAnonymously(fetchApp);
    // Given up late in the second stage, so it is no run another test submitted.
    const log = await nonstopRun(3_200_000);
    const missing = await submit(cookie, log, SOURCES.slice(0, 1));
    expect(await missing.json()).toEqual({ error: 'stage-chart-required', detail: 'stage 2' });
    const other = await submit(cookie, log, [SOURCES[0], OTHER_SOURCE]);
    expect(await other.json()).toEqual({ error: 'stage-chart-fingerprint-mismatch', detail: 'stage 2' });

    // The other branch of stage 1's `#RANDOM` is another chart than the one played.
    const redrawn = structuredClone(log);
    redrawn.nonstop.stages[0]!.randomDraws = [{ command: 'RANDOM', range: 2, value: 2 }];
    expect(await (await submit(cookie, redrawn)).json()).toEqual({ error: 'nonstop-chart-mismatch' });
    // So are the stages placed apart by another connection.
    const blank = structuredClone(log);
    blank.nonstop.connections = ['blank2'];
    expect(await (await submit(cookie, blank)).json()).toEqual({ error: 'nonstop-chart-mismatch' });

    // A run stitched by another version of the rules, or by one it does not name, is not read.
    for (const stitch of [1, 9, undefined]) {
      const other = structuredClone(log) as unknown as { nonstop: { stitch?: number } };
      other.nonstop.stitch = stitch;
      const refused = await submit(cookie, other as unknown as NonstopCourseReplay);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ error: 'invalid-replay' });
    }

    const reassigned = structuredClone(log);
    reassigned.nonstop.noteStages = reassigned.nonstop.noteStages.map(() => 0);
    expect(await (await submit(cookie, reassigned)).json()).toEqual({ error: 'nonstop-stage-mismatch' });
  });

  test('takes the stage list that gives two notes at one time at the seam to their own stages', async () => {
    // Stage A ends on key 4 on its measure-2 line; stage B starts on key 2 on that same line.
    const seam = [
      parseBMS(['#PLAYER 1', '#BPM 240', '#WAV01 a.wav', '#00111:01', '#00214:01'].join('\n')),
      parseBMS(['#PLAYER 1', '#BPM 240', '#WAV01 b.wav', '#00112:01', '#00213:01'].join('\n')),
    ];
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun(undefined, seam);
    expect(log.nonstop).toMatchObject({ stitch: NONSTOP_STITCH_VERSION, noteStages: [0, 1, 0, 1] });
    // Matching the notes by time alone would swap the two.
    const swapped = structuredClone(log);
    swapped.nonstop!.noteStages = [0, 0, 1, 1];
    expect(await (await submit(cookie, swapped, seam)).json()).toEqual({ error: 'nonstop-stage-mismatch' });
    const response = await submit(cookie, log, seam);
    expect(response.status, await response.clone().text()).toBe(201);
  });
});

/** What an edited replay of a NONSTOP run claims, each of which would raise its result, and why it is refused. */
const EDITS: Array<[string, string, (replay: BeMusicReplay, run: NonstopCourseReplay['nonstop']) => void]> = [
  [
    'a note left out',
    'replay-chart-mismatch',
    (replay, run) => {
      replay.chart.notes.pop();
      run.noteStages.pop();
    },
  ],
  ['a note moved onto a press', 'replay-chart-mismatch', ({ chart }) => (chart.notes[1]!.timeUs += 60_000)],
  ['a note moved a little', 'replay-chart-mismatch', ({ chart }) => (chart.notes[1]!.timeUs += 20)],
  ['a note left out of the note count', 'replay-chart-mismatch', ({ chart }) => (chart.notes[1]!.zoneInner = true)],
  ['a wider judge rank', 'replay-chart-mismatch', ({ chart }) => (chart.judgeRank.rank = { value: 4, unit: 'index' })],
  [
    'a wider judge rank of a later stage',
    'replay-chart-mismatch',
    ({ chart }) => (chart.judgeRank.stageRanks![0]!.rank = 4),
  ],
  ['no judge rank of a later stage', 'replay-chart-mismatch', ({ chart }) => delete chart.judgeRank.stageRanks],
  [
    'the judge rank of a later stage at another time',
    'replay-chart-mismatch',
    ({ chart }) => (chart.judgeRank.stageRanks![0]!.timeUs += 1_000_000),
  ],
  ['a larger TOTAL', 'replay-chart-mismatch', ({ chart }) => (chart.total = { value: 9999, unit: 'absolute' })],
  ['another source format', 'replay-chart-mismatch', ({ chart }) => (chart.sourceFormat = 'bmson')],
  [
    'a combo and a gauge carried in',
    'course-carry-in-mismatch',
    ({ play }) => (play.course!.carryIn = { gauge: 100, combo: 500, maxCombo: 500 }),
  ],
  [
    'the note counts of another gauge',
    'course-carry-in-mismatch',
    ({ play }) => (play.course!.gaugeNotes = { all: { normal: 1, long: { 1: 0, 2: 0, 3: 0, 4: 0 } } }),
  ],
];

describe('a NONSTOP run edited after the play', () => {
  const sources = [
    parseBMS(['#PLAYER 1', '#BPM 240', '#RANK 0', '#WAV01 a.wav', '#00111:01010101'].join('\n')),
    parseBMS(['#PLAYER 1', '#BPM 240', '#RANK 1', '#WAV01 b.wav', '#00211:01010101'].join('\n')),
  ];

  test.each(EDITS)('refuses %s as %s', async (_name, error, edit) => {
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun(undefined, sources);
    expect(log.nonstop.replay.chart.judgeRank.stageRanks).toHaveLength(1);
    edit(log.nonstop.replay, log.nonstop);
    const response = await submit(cookie, log, sources);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error });
  });
});

describe('the long notes of a NONSTOP run', () => {
  /** A stage of two long notes at `bpm`: no two courses here are the same play. */
  const stage = (bpm: number, ...lines: string[]) =>
    parseBMS(['#PLAYER 1', `#BPM ${bpm}`, '#WAV01 a.wav', '#LNTYPE 1', ...lines, '#00151:0000010001000101'].join('\n'));
  const names = (bpm: number, mode: number) => [stage(bpm, `#LNMODE ${mode}`), stage(bpm, `#LNMODE ${mode}`)];
  const open = (bpm: number) => [stage(bpm), stage(bpm)];

  test.each<[string, BeMusicJSON[], string[], 1 | 2 | 3, number]>([
    ['stages that name LN', names(200, 1), [], 2, 4],
    ['a course that asks for LN', open(201), ['ln'], 2, 4],
    ['stages that name none, under LN MODE LN', open(202), [], 1, 4],
    ['stages that name none, under LN MODE CN', open(203), [], 2, 8],
    ['stages that name none, under LN MODE HCN', open(204), [], 3, 8],
    ['stages that name LN and none, under LN MODE CN', [stage(205, '#LNMODE 1'), stage(205)], [], 2, 6],
    ['stages that name CN and none, under LN MODE HCN', [stage(206, '#LNMODE 2'), stage(206)], [], 3, 8],
  ])('ranks %s', async (_name, sources, longNote, mode, noteCount) => {
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun(undefined, sources, undefined, {
      longNote,
      played: (chart) => applyUndefinedLongNoteMode(chart, mode),
    });
    const response = await submit(cookie, log, sources);
    expect(response.status, await response.clone().text()).toBe(201);
    const body = (await response.json()) as Outcome;
    expect(body.results.find((result) => result.ruleset === 'lr2')).toMatchObject({
      noteCount,
      exScore: noteCount * 2,
    });
  });

  // What the player recorded while LN MODE changed every long note of a course stitched as BMS.
  test.each<[string, BeMusicJSON[], string[]]>([
    ['stages that name LN', names(207, 1), []],
    ['a course that asks for LN', open(208), ['ln']],
    [
      'stages that name LN, one with a negative BPM',
      [stage(209, '#LNMODE 1', '#BPM01 -150', '#00408:01'), stage(209, '#LNMODE 1')],
      [],
    ],
  ])('refuses CNs of %s', async (_name, sources, longNote) => {
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun(undefined, sources, undefined, {
      longNote,
      played: (chart) => ({ ...chart, metadata: { ...chart.metadata, lnMode: 2 } }),
    });
    expect(log.nonstop.replay.chart.notes.map((note) => note.lnMode)).toEqual([2, 2, 2, 2]);
    const response = await submit(cookie, log, sources);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: 'replay-chart-mismatch' });
  });
});

test('rebuilds and verifies a NONSTOP course whose long notes have end sounds', async () => {
  const stage = (bpm: number) =>
    parseBMS(
      [
        '#PLAYER 1',
        `#BPM ${bpm}`,
        '#WAV01 a.wav',
        '#WAV02 b.wav',
        '#CNOBJ YY',
        '#00202:0.7123',
        '#00111:02',
        '#00212:0100YY00',
        '#00212:00000200',
      ].join('\n'),
    );
  const sources = [stage(210), stage(211)];
  const cookie = await signInAnonymously(fetchApp);
  const response = await submit(cookie, await nonstopRun(undefined, sources), sources);
  expect(response.status, await response.clone().text()).toBe(201);
  const body = (await response.json()) as Outcome;
  // In each stage a tap, and a CN whose head and end are judged.
  expect(body.results.find((result) => result.ruleset === 'lr2')).toMatchObject({ noteCount: 6, exScore: 12 });
  const stored = await openDatabase(env.DB).query.courseScore.findFirst({
    where: eq(courseScore.id, body.courseScoreId),
  });
  expect(stored?.verification).toBe('L5');
});

test('rebuilds and verifies a NONSTOP course containing bmson and BMS stages', async () => {
  const bmson = parseChart(
    JSON.stringify({
      version: '1.0.0',
      info: { init_bpm: 240, resolution: 240, judge_rank: 125, mode_hint: 'beat-7k' },
      sound_channels: [
        {
          name: 'slice.wav',
          notes: [
            { x: 1, y: 240 },
            { x: 2, y: 480, c: true, l: 240, t: 2 },
            { x: 3, y: 960 },
          ],
        },
      ],
    }),
    'bmson',
  );
  for (const sources of [
    [SOURCES[0]!, bmson],
    [bmson, SOURCES[0]!],
  ]) {
    const cookie = await signInAnonymously(fetchApp);
    const log = await nonstopRun(undefined, sources);
    expect(log.nonstop.replay.chart.sourceFormat).toBe('bmson');
    expect(
      log.nonstop.replay.chart.judgeRank.stageRanks!.some((change) => change.table === 'bmson' && change.rank === 125),
    ).toBe(true);
    const response = await submit(cookie, log, sources);
    expect(response.status, await response.clone().text()).toBe(201);
    const body = (await response.json()) as Outcome;
    // The bmson chart's CN keeps its tail judgment under LR2 (ADR 0063): six notes, seven judgments.
    expect(body.results.find((result) => result.ruleset === 'lr2')).toMatchObject({
      noteCount: 7,
      exScore: 14,
      stagesPlayed: 2,
    });
    const db = openDatabase(env.DB);
    const stored = await db.query.courseScore.findFirst({ where: eq(courseScore.id, body.courseScoreId) });
    expect(stored?.verification).toBe('L5');
  }
});

test('rebuilds a NONSTOP course of charts whose folder marks channel 17 as a foot pedal', async () => {
  const sources = ['12', '13'].map((lane) =>
    parseBMS(['#PLAYER 1', '#BPM 240', '#WAV01 a.wav', `#002${lane}:0101`, '#00317:01'].join('\n')),
  );
  const log = await nonstopRun(undefined, sources, 'songs/FP/song.bms');
  const cookie = await signInAnonymously(fetchApp);
  const unmarked = await submit(cookie, log, sources);
  expect(await unmarked.json()).toEqual({ error: 'stage-chart-fingerprint-mismatch', detail: 'stage 1' });
  const response = await submit(cookie, log, sources, { pedal: true });
  expect(response.status, await response.clone().text()).toBe(201);
});

test('matches NONSTOP runs by their continuous input sequence', async () => {
  const sources = [OTHER_SOURCE, OTHER_SOURCE];
  const log = await nonstopRun(undefined, sources);
  const post = async () => {
    const cookie = await signInAnonymously(fetchApp);
    const response = await submit(cookie, log, sources);
    expect(response.status).toBe(201);
    return ((await response.json()) as Outcome).courseScoreId;
  };
  const original = await post();
  for (const input of log.nonstop.replay.inputs) input.timeUs++;
  const shifted = await post();
  const db = openDatabase(env.DB);
  const row = await db.query.courseScore.findFirst({ where: eq(courseScore.id, shifted) });
  expect(row?.matchingScoreId).toBe(original);
});
