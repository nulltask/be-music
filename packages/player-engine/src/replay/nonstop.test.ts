import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { stitchNonstopCourse, type NonstopStitchMap } from '../course/nonstop/compose.ts';
import { preparePlaybackChart, type PlayerOptions } from '../index.ts';
import { manualPlay } from '../test-support/virtual-player.ts';
import { arrangeChartLanes } from '../lane-arrangement.ts';
import { checkCourseReplayEligibility } from './course-eligibility.ts';
import { parseCourseReplay, serializeCourseReplay, simulateCourseReplay, createNonstopCourseReplay } from './course.ts';
import { parseReplay, serializeReplay, type BeMusicReplay, type ReplayInputEvent } from './format.ts';
import {
  resolveNonstopNoteStages,
  resolveNonstopReplayStages,
  splitNonstopReplay,
  type NonstopStageChartFacts,
  type ReplayNonstopStage,
  countNonstopStagesReached,
} from './nonstop.ts';
import { simulateReplay } from './simulate.ts';

const bms = (...lines: string[]) => parseChart(lines.join('\n'), 'bms');

/**
 * Two stages at 240 BPM (1 s a measure). Stage 1 ends on its measure-2 line (three notes); stage 2's four notes start a
 * quarter measure into its measure 2, so they follow stage 1's last note by 0.25 s once placed.
 */
const STAGES = [
  bms('#BPM 240', '#WAV01 a.wav', '#00111:0101', '#00212:01'),
  bms('#BPM 240', '#WAV01 b.wav', '#00211:00010001', '#00312:00010001'),
];

function stitch(charts = STAGES) {
  const result = stitchNonstopCourse(
    charts.map((chart) => ({ chart })),
    { connections: ['cut'], title: 'Nonstop' },
  );
  if (!result.ok) throw new Error(`stitch failed: ${result.reason}`);
  return result;
}

/** Presses every note of the stitched chart except those `miss` names (by time order). */
function presses(chart: ReturnType<typeof stitch>['chart'], miss: (index: number) => boolean): ReplayInputEvent[] {
  return pressesOf(resolveChart(chart).notes, miss);
}

function pressesOf(
  notes: readonly { seconds: number; channel: string }[],
  miss: (index: number) => boolean = () => false,
): ReplayInputEvent[] {
  const events: ReplayInputEvent[] = [];
  notes
    .map((note) => ({ timeUs: Math.round(note.seconds * 1_000_000), channel: note.channel }))
    .sort((left, right) => left.timeUs - right.timeUs)
    .forEach((note, index) => {
      if (miss(index)) return;
      events.push({ seq: events.length, timeUs: note.timeUs, action: 'down', channels: [note.channel], source: 0 });
      events.push({
        seq: events.length,
        timeUs: note.timeUs + 40_000,
        action: 'up',
        channels: [note.channel],
        source: 0,
      });
    });
  return events.sort((left, right) => left.timeUs - right.timeUs || left.seq - right.seq);
}

async function playStitched(
  miss: (index: number) => boolean = () => false,
  options: PlayerOptions = {},
  stitched = stitch(),
) {
  let replay: BeMusicReplay | undefined;
  await manualPlay(stitched.chart, {
    writeOutput: () => undefined,
    speed: 16,
    leadInMs: 0,
    audio: false,
    tui: false,
    replayInputs: presses(stitched.chart, miss),
    course: { kind: 'nonstop' },
    ...options,
    recordReplay: {},
    onReplayRecorded: (recorded) => {
      replay = recorded;
    },
  });
  return { stitched, replay: replay! };
}

/** The stages of a stitched play, each with its chart. */
const stagesOf = (
  map: NonstopStitchMap,
  charts: readonly NonstopStageChartFacts[] = [],
  draws?: Parameters<typeof resolveNonstopReplayStages>[1],
): ReplayNonstopStage[] =>
  resolveNonstopReplayStages(map, draws).map((placement, index) => ({ chart: charts[index] ?? {}, ...placement }));

describe('NONSTOP replays', () => {
  test('cuts each stage out of the stitched play with its own notes, inputs and carried state', async () => {
    const { stitched, replay } = await playStitched((index) => index === 1);
    const noteStages = resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes);
    expect(noteStages.filter((stage) => stage === 0)).toHaveLength(3);
    expect(noteStages.filter((stage) => stage === 1)).toHaveLength(4);
    const stages = stagesOf(stitched.map, [
      { title: 'A', md5: 'a'.repeat(32) },
      { title: 'B', md5: 'b'.repeat(32) },
    ]);
    const [first, second] = splitNonstopReplay({ replay, stages, noteStages }, { ruleset: 'lr2' });
    expect(first!.chart).toMatchObject({ title: 'A', noteCount: 3 });
    expect(second!.chart).toMatchObject({ title: 'B', noteCount: 4 });
    // Stage 2's notes are timed from its own zero: its first note is a quarter into its measure 2 (2.25 s).
    expect(second!.chart.notes[0]!.timeUs).toBe(2_250_000);
    expect(first!.inputs).toHaveLength(4);
    expect(second!.inputs).toHaveLength(8);
    // The play ran on one gauge, whose values come from all seven notes.
    const gaugeNotes = { all: { normal: 7, long: { 1: 0, 2: 0, 3: 0, 4: 0 } } };
    expect(first!.play.course).toEqual({ kind: 'nonstop', rate: 1, gaugeNotes });
    // Stage 2 starts from where the stitched play stood at its window.
    const before = simulateReplay(
      {
        ...replay,
        inputs: replay.inputs.filter((input) => input.timeUs < stages[1]!.windowStartUs),
        play: { ...replay.play, end: { reason: 'quit', timeUs: stages[1]!.windowStartUs } },
      },
      { ruleset: 'lr2' },
    );
    expect(second!.play.course?.carryIn).toEqual({
      gauge: before.gauge.final,
      combo: before.course?.combo ?? 0,
      maxCombo: before.course?.maxCombo ?? before.maxCombo,
    });
    // A cut-out stage replays on its own.
    expect(simulateReplay(second!, { ruleset: 'lr2' }).judge.pgreat).toBe(4);
  });

  describe('two notes at one time at a seam', () => {
    // Stage A ends on key 4 on its measure-2 line; stage B starts on key 2, which the stitch puts on that same line.
    const seam = () =>
      stitch([
        bms('#BPM 240', '#WAV01 a.wav', '#00111:01', '#00214:01'),
        bms('#BPM 240', '#WAV01 b.wav', '#00112:01', '#00213:01'),
      ]);

    test.each(['OFF', 'MIRROR'])('go to their own stages with the lane option %s', async (random1P) => {
      const stitched = seam();
      const preparedChart = preparePlaybackChart(resolveChart(stitched.chart, { playVariant: '7' }));
      arrangeChartLanes(preparedChart, { selection: { random1P }, random: () => 0 });
      const { replay } = await playStitched(
        undefined,
        { preparedChart, replayInputs: pressesOf(preparedChart.notes) },
        stitched,
      );
      const { notes } = replay.chart;
      expect(notes[1]!.timeUs).toBe(notes[2]!.timeUs);
      const noteStages = resolveNonstopNoteStages(stitched.chart, stitched.map, notes);
      const [first, second] = splitNonstopReplay(
        { replay, stages: stagesOf(stitched.map), noteStages },
        { ruleset: 'lr2' },
      );
      const chartLanes = (log: BeMusicReplay) => log.chart.notes.map((note) => note.sourceChannel ?? note.channel);
      expect(chartLanes(first!)).toEqual(['11', '14']);
      expect(chartLanes(second!)).toEqual(['12', '13']);
      // Each stage gets the inputs of its own notes.
      expect(simulateReplay(first!, { ruleset: 'lr2' }).judge.pgreat).toBe(2);
      expect(simulateReplay(second!, { ruleset: 'lr2' }).judge.pgreat).toBe(2);
    });
  });

  test('gives a judged FREE ZONE to the stage whose window it is in', async () => {
    const zoned = bms('#BPM 240', '#WAV01 b.wav', '#00111:01', '#002SG:01010000', '#00311:01');
    const { stitched, replay } = await playStitched(undefined, {}, stitch([STAGES[0]!, zoned]));
    const noteStages = resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes);
    const zone = replay.chart.notes.find((note) => note.zone === true)!;
    expect(zone.type).toBe('freezone');
    expect(noteStages[zone.id]).toBe(1);
  });

  test('hands a cut-out stage every gauge of the auto-shift ladder', async () => {
    const { stitched, replay } = await playStitched((index) => index === 1, { gaugeAutoShift: 'BEST_CLEAR' });
    const noteStages = resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes);
    const stages = stagesOf(stitched.map);
    const [, second] = splitNonstopReplay({ replay, stages, noteStages }, { ruleset: 'lr2' });
    const { gauges } = second!.play.course!.carryIn!;
    expect(Object.keys(gauges!)).toEqual(['COURSE-EASY', 'COURSE', 'COURSE-HARD', 'COURSE-DEATH']);
    // The missed note cost each gauge its own damage, and no gauge took another's value.
    expect(new Set(Object.values(gauges!)).size).toBeGreaterThan(1);
  });

  test('leaves the time a run opened before its chart with the first stage', async () => {
    const cut = ({ stitched, replay }: Awaited<ReturnType<typeof playStitched>>) =>
      splitNonstopReplay(
        {
          replay,
          stages: stagesOf(stitched.map),
          noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes),
        },
        { ruleset: 'lr2' },
      );
    const plain = await playStitched();
    const led = await playStitched(undefined, { openingMeasureSeconds: 1 });
    expect(led.replay.play.openingMeasureUs).toBe(1_000_000);
    const logs = cut(led);
    expect(logs.map((log) => log.play.openingMeasureUs)).toEqual([1_000_000, undefined]);
    // The stages are cut where they are without it.
    const facts = (log: BeMusicReplay) => ({ notes: log.chart.notes, inputs: log.inputs, course: log.play.course });
    expect(logs.map(facts)).toEqual(cut(plain).map(facts));
  });

  test('times both ends of a long note a branch moved from its own stage', async () => {
    const { stitched, replay } = await playStitched();
    const last = replay.chart.notes.at(-1)!;
    Object.assign(last, { type: 'long', endTimeUs: last.timeUs + 500_000, playedEndTimeUs: last.timeUs + 250_000 });
    const [firstStage, secondStage] = stagesOf(stitched.map);
    const [, second] = splitNonstopReplay(
      {
        replay,
        stages: [firstStage!, { ...secondStage!, offsetUs: 1_000_000 }],
        noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes),
      },
      { ruleset: 'lr2' },
    );
    expect(second!.chart.notes.at(-1)).toMatchObject({
      timeUs: last.timeUs - 1_000_000,
      endTimeUs: last.timeUs - 500_000,
      playedEndTimeUs: last.timeUs - 750_000,
    });
  });

  test('keeps input routing stable when notes are out of order or tied', async () => {
    const { replay } = await playStitched();
    replay.chart.notes = [
      { id: 0, timeUs: 200_000, channel: '11', type: 'normal' },
      { id: 1, timeUs: 100_000, channel: '11', type: 'normal' },
      { id: 2, timeUs: 200_000, channel: '11', type: 'normal' },
      { id: 3, timeUs: 150_000, channel: '12', type: 'normal' },
      { id: 4, timeUs: 150_000, channel: '11', type: 'mine', damage: 1 },
    ];
    replay.chart.noteCount = 4;
    replay.inputs = [
      { seq: 0, timeUs: 150_000, action: 'down', channels: ['11'], source: 0 },
      { seq: 1, timeUs: 160_000, action: 'up', channels: ['11'], source: 0 },
      { seq: 2, timeUs: 175_000, action: 'down', channels: ['12', '11'], source: 0 },
      { seq: 3, timeUs: 200_000, action: 'down', channels: ['11'], source: 0 },
    ];
    const [first, second] = splitNonstopReplay(
      {
        replay,
        stages: [
          { chart: {}, offsetUs: 0, windowStartUs: 0, windowEndUs: 170_000, rate: 1 },
          { chart: {}, offsetUs: 0, windowStartUs: 170_000, rate: 1 },
        ],
        noteStages: [1, 0, 0, 0, 0],
      },
      { ruleset: 'lr2' },
    );
    expect(first!.inputs.map((input) => input.timeUs)).toEqual([175_000]);
    expect(second!.inputs.map((input) => input.timeUs)).toEqual([150_000, 160_000, 200_000]);
  });

  test.each(['lr2', 'beatoraja'] as const)(
    'judges a later stage with its own #RANK under %s, and replays and cuts it out with it',
    async (ruleset) => {
      // Stage 2 is VERY HARD (PGREAT ±8 ms, beatoraja ±5 ms); stage 1 has no #RANK (NORMAL, ±18 ms, beatoraja ±15 ms). Every
      // note is hit 12 ms late.
      const stitched = stitchNonstopCourse(
        [
          { chart: STAGES[0]! },
          { chart: bms('#RANK 0', '#BPM 240', '#WAV01 b.wav', '#00211:00010001', '#00312:00010001') },
        ],
        { connections: ['cut'] },
      );
      if (!stitched.ok) throw new Error('stitch failed');
      const inputs = presses(stitched.chart, () => false).map((input) => ({ ...input, timeUs: input.timeUs + 12_000 }));
      let replay: BeMusicReplay | undefined;
      const summary = await manualPlay(stitched.chart, {
        writeOutput: () => undefined,
        speed: 16,
        leadInMs: 0,
        audio: false,
        tui: false,
        replayInputs: inputs,
        course: { kind: 'nonstop' },
        judgeRuleset: ruleset,
        stageRanks: stitched.map.stageRanks,
        recordReplay: {},
        onReplayRecorded: (recorded) => {
          replay = recorded;
        },
      });
      expect(summary).toMatchObject({ perfect: 3, great: 4 });
      expect(replay!.chart.judgeRank.stageRanks).toEqual([
        { timeUs: Math.round(stitched.map.stageRanks[0]!.seconds * 1_000_000), rank: 0, table: 'chart' },
      ]);
      expect(simulateReplay(replay!, { ruleset }).judge).toMatchObject({ pgreat: 3, great: 4 });
      const [, second] = splitNonstopReplay(
        {
          replay: replay!,
          stages: stagesOf(stitched.map),
          noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay!.chart.notes),
        },
        { ruleset },
      );
      expect(simulateReplay(second!, { ruleset }).judge).toMatchObject({ pgreat: 0, great: 4 });
    },
  );

  test('judges a stage that reverses as the play did', async () => {
    // Stage 2 turns back at the third quarter of its measure 3: its last note is out of reach of the mirrored clock.
    const stitched = stitch([
      STAGES[0]!,
      bms('#BPM 240', '#WAV01 b.wav', '#BPM01 -240', '#00211:00010001', '#00308:0001', '#00312:01000001'),
    ]);
    const { replay } = await playStitched(undefined, {}, stitched);
    expect(replay.chart.reversalTimeUs).toBeDefined();
    const logs = splitNonstopReplay(
      {
        replay,
        stages: stagesOf(stitched.map),
        noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes),
      },
      { ruleset: 'lr2' },
    );
    const run = simulateReplay(replay, { ruleset: 'lr2' });
    const [first, second] = logs.map((log) => simulateReplay(log, { ruleset: 'lr2' }));
    expect(run.judge).toMatchObject({ pgreat: 6, emptyPoor: 1 });
    expect(first!.judge).toMatchObject({ pgreat: 3, emptyPoor: 0 });
    expect(second!.judge).toMatchObject({ pgreat: 3, emptyPoor: 1 });
    // The notes past the reversal are left behind, which fails the stage as it failed the play.
    expect([run.gauge.final, second!.gauge.final]).toEqual([0, 0]);
  });

  test('cuts stages that read back and judge as the play did with the player’s HELLJUDGE and GOOD2BAD', async () => {
    const stitched = stitch();
    // 14 ms late is a PGREAT on the NORMAL windows, and a GREAT on HELLJUDGE's. The last note is a GOOD, which GOOD2BAD
    // takes off the gauge.
    const last = Math.max(...resolveChart(stitched.chart).notes.map((note) => Math.round(note.seconds * 1_000_000)));
    const late = presses(stitched.chart, () => false).map((input) => ({
      ...input,
      timeUs: input.timeUs + (input.timeUs >= last ? 25_000 : 14_000),
    }));
    const { replay } = await playStitched(
      undefined,
      { playerChartPlayOptions: { judge: 'GOOD2BAD', hellJudge: true }, replayInputs: late },
      stitched,
    );
    const logs = splitNonstopReplay(
      {
        replay,
        stages: stagesOf(stitched.map),
        noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes),
      },
      { ruleset: 'lr2' },
    ).map((log) => parseReplay(serializeReplay(log)));
    const run = simulateReplay(replay, { ruleset: 'lr2' });
    const [first, second] = logs.map((log) => simulateReplay(log, { ruleset: 'lr2' }));
    expect(run.judge).toMatchObject({ pgreat: 0, great: 6, good: 1 });
    expect(first!.judge).toMatchObject({ pgreat: 0, great: 3, good: 0 });
    expect(second!.judge).toMatchObject({ pgreat: 0, great: 3, good: 1 });
    expect(second!.gauge.final).toBeCloseTo(run.gauge.final, 6);
  });

  test('takes the course result from the stitched play and round-trips through the file format', async () => {
    const { stitched, replay } = await playStitched();
    const noteStages = resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes);
    // The first stage was resolved with a `#RANDOM` draw; the second had no control flow.
    const stages = stagesOf(
      stitched.map,
      [{ chartFingerprint: 'bmfp0:a' }, { chartFingerprint: 'bmfp0:b' }],
      [[{ command: 'RANDOM', range: 2, value: 1 }], []],
    );
    expect(stages.map((stage) => stage.randomDraws)).toEqual([[{ command: 'RANDOM', range: 2, value: 1 }], undefined]);
    const log = createNonstopCourseReplay({
      course: { name: 'Nonstop', kind: 'nonstop', constraints: [], trophies: [] },
      nonstop: { connections: ['cut'], placement: 'intended', stitch: 0, replay, stages, noteStages },
    });
    const run = simulateReplay(replay, { ruleset: 'lr2' });
    const course = simulateCourseReplay(log, { ruleset: 'lr2' });
    // The stages come out of the one play recorded, so a change to it reaches them as well.
    const silent = { ...log, nonstop: { ...log.nonstop, replay: { ...replay, inputs: [] } } };
    expect(simulateCourseReplay(silent, { ruleset: 'lr2' })).toMatchObject({
      exScore: 0,
      stages: [{ exScore: 0 }, { exScore: 0 }],
    });
    expect(course).toMatchObject({
      judge: run.judge,
      exScore: run.exScore,
      noteCount: 7,
      maxCombo: run.maxCombo,
      stagesPlayed: 2,
      missCount: 0,
    });
    expect(course.stages).toHaveLength(2);
    expect(log.results?.native).toMatchObject({ noteCount: 7, stagesPlayed: 2 });
    const parsed = parseCourseReplay(serializeCourseReplay(log));
    expect(parsed.nonstop).toEqual(log.nonstop);
    expect(() =>
      parseCourseReplay({ ...JSON.parse(serializeCourseReplay(log)), nonstop: { ...log.nonstop, noteStages: [0] } }),
    ).toThrow(/noteStages/);
    // A run stitched by another version of the rules, or by one it does not name, is not read.
    const json = JSON.parse(serializeCourseReplay(log));
    expect(json.nonstop.stitch).toBe(0);
    for (const stitch of [1, 9, undefined])
      expect(() => parseCourseReplay({ ...json, nonstop: { ...json.nonstop, stitch } })).toThrow(/nonstop\.stitch/);
    // Ranked on its stitched play, keyed by the stage charts the cut-out stages name.
    expect(checkCourseReplayEligibility(log)).toMatchObject({
      eligible: true,
      stages: [],
      nonstop: { playFingerprint: replay.chart.playFingerprint },
    });
    // A NONSTOP run played at another tempo is practice: stored, not ranked, on its stitched play.
    const slowed = { ...log.nonstop!.replay, play: { ...log.nonstop!.replay.play, tempo: 0.9 } };
    expect(checkCourseReplayEligibility({ ...log, nonstop: { ...log.nonstop!, replay: slowed } })).toMatchObject({
      eligible: true,
      unranked: 'tempo',
    });
    expect(() =>
      parseCourseReplay({
        ...JSON.parse(serializeCourseReplay(log)),
        nonstop: {
          ...log.nonstop,
          stages: [{ ...stages[0], randomDraws: [{ command: 'RANDOM', range: 2, value: 3 }] }, stages[1]],
        },
      }),
    ).toThrow(/nonstop\.stages\[0\]\.randomDraws\[0\]\.value/);
  });
});

describe('countNonstopStagesReached', () => {
  const run = (end: BeMusicReplay['play']['end'], noteTimesUs: number[], inputTimesUs: number[] = []) => ({
    replay: {
      chart: { notes: noteTimesUs.map((timeUs) => ({ timeUs })) },
      inputs: inputTimesUs.map((timeUs) => ({ timeUs })),
      play: { end },
    } as unknown as BeMusicReplay,
    stages: [0, 1_000_000, 2_000_000].map((windowStartUs) => ({ chart: {}, offsetUs: 0, windowStartUs, rate: 1 })),
  });

  test.each([
    ['its last note', run({ reason: 'complete' }, [500_000, 2_500_000]), 3],
    ['its last input, past the notes', run({ reason: 'complete' }, [500_000], [1_200_000]), 2],
    ['the quit, notes left over or not', run({ reason: 'quit', timeUs: 999_999 }, [500_000, 2_500_000]), 1],
    ['the quit at a seam', run({ reason: 'quit', timeUs: 1_000_000 }, [500_000, 2_500_000]), 2],
  ])('counts the stages up to %s', (_name, nonstop, reached) => {
    expect(countNonstopStagesReached(nonstop)).toBe(reached);
  });
});

test('split NONSTOP replay preserves each stage display program on its local clock', async () => {
  const { stitched, replay } = await playStitched();
  const stages = stagesOf(stitched.map);
  const second = stages[1]!;
  replay.chart.chartOptions = {
    version: 0,
    initial: { hiSpeed: 0.77 },
    cues: [
      { timeUs: second.windowStartUs, state: { hiSpeed: 100 } },
      { timeUs: second.windowStartUs + 100000, state: { hiSpeed: 0.25 } },
    ],
  };
  const stageLogs = splitNonstopReplay(
    { replay, stages, noteStages: resolveNonstopNoteStages(stitched.chart, stitched.map, replay.chart.notes) },
    { ruleset: 'lr2' },
  );
  const program = stageLogs[1]!.chart.chartOptions!;
  expect(program).toBeDefined();
  expect(program.cues).toContainEqual({ timeUs: second.windowStartUs - second.offsetUs, state: { hiSpeed: 100 } });
  expect(program.cues).toContainEqual({
    timeUs: second.windowStartUs + 100000 - second.offsetUs,
    state: { hiSpeed: 0.25 },
  });
});
