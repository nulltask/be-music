import { listCourseReplayStageCharts } from '../../replay/course-playback.ts';
import { computeChartFingerprint, computePlayFingerprint, resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { parseBMS, parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, type ScriptStep } from '../../core/characterization/harness.ts';
import { resolveChartRulesetFacts } from '../../core/play-chart.ts';
import { manualPlay } from '../../index.ts';
import type { BeMusicReplay, ReplayInputEvent } from '../../replay/format.ts';
import {
  extractCourseStage,
  parseCourseReplay,
  serializeCourseReplay,
  simulateCourseReplay,
  listCourseStageReplays,
} from '../../replay/course.ts';
import { simulateReplay } from '../../replay/simulate.ts';
import { parseBeatorajaCourseData } from '../beatoraja.ts';
import {
  buildNonstopCourseReplay,
  prepareNonstopCourse,
  resolveNonstopRun,
  type NonstopCourseStage,
  type PreparedNonstopCourse,
} from './pipeline.ts';

const bms = (...lines: string[]) => parseChart(lines.join('\n'), 'bms');

/**
 * Two stages at 240 BPM (1 s a measure). The first rolls a `#RANDOM` for its last note's lane; the second ends on a long
 * note.
 */
const STAGES: NonstopCourseStage[] = [
  {
    chart: bms(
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
    ),
    chartPath: 'a/a.bms',
    facts: { title: 'A', sha256: 'a'.repeat(64), md5: 'a'.repeat(32) },
  },
  {
    chart: bms('#BPM 240', '#WAV01 b.wav', '#LNOBJ ZZ', '#00211:00010001', '#00312:01ZZ'),
    chartPath: 'b/b.bms',
    facts: { title: 'B', subtitle: '[ANOTHER]', md5: 'b'.repeat(32) },
  },
];

const DEFINITION = {
  ...parseBeatorajaCourseData({ name: 'Nonstop', hash: [{ md5: 'a'.repeat(32) }] })!,
  kind: 'nonstop' as const,
};

function prepare(options: Partial<Parameters<typeof prepareNonstopCourse>[1]> = {}): PreparedNonstopCourse {
  const prepared = prepareNonstopCourse(STAGES, {
    constraints: ['hcn'],
    connections: ['cut'],
    random: () => 0,
    ...options,
  });
  if (!prepared.ok) throw new Error(`prepare failed: ${prepared.reason}`);
  return prepared.course;
}

/** Presses every note of `chart` dead on, up to `untilUs`. */
function presses(chart: BeMusicJSON, untilUs = Number.POSITIVE_INFINITY): ReplayInputEvent[] {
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

async function play(course: PreparedNonstopCourse, untilUs?: number): Promise<BeMusicReplay> {
  let recorded: BeMusicReplay | undefined;
  await manualPlay(course.chart, {
    writeOutput: () => undefined,
    speed: 16,
    leadInMs: 0,
    audio: false,
    tui: false,
    replayInputs: presses(course.chart, untilUs),
    course: { kind: 'nonstop' },
    recordReplay: {},
    onReplayRecorded: (replay) => {
      recorded = replay;
    },
  });
  if (untilUs !== undefined) {
    recorded!.play.end = { reason: 'quit', timeUs: untilUs };
  }
  return recorded!;
}

describe('prepareNonstopCourse', () => {
  test('resolves each stage with its draws, applies the long-note constraint and stitches the stages', () => {
    let seen: readonly BeMusicJSON[] = [];
    const course = prepare({
      title: 'Nonstop',
      assetPath: (stageCharts) => {
        seen = stageCharts;
        return (stage, _kind, path) => `s${stage}/${path}`;
      },
    });
    expect(course).toMatchObject({ connections: ['cut'], placement: 'intended' });
    expect(course.stageDraws).toEqual([[{ command: 'RANDOM', range: 2, value: 1 }], []]);
    // The stage charts as played: control flow resolved and HCN applied.
    expect(course.stageCharts.map((chart) => chart.sourceFormat === 'bms' && chart.metadata.lnMode)).toEqual([3, 3]);
    expect(course.stageCharts[0]!.bms.controlFlow).toEqual([]);
    expect(seen).toEqual(course.stageCharts);
    expect(Object.values(course.chart.resources.wav).sort()).toEqual(['s0/a.wav', 's1/b.wav']);
    expect(course.chart.metadata.title).toBe('Nonstop');
    expect(course.map.stages).toHaveLength(2);
  });

  test('rebuilds the same chart from the recorded draws', () => {
    const drawn = prepare({ random: () => 0.99 });
    expect(drawn.stageDraws[0]).toEqual([{ command: 'RANDOM', range: 2, value: 2 }]);
    const rebuilt = prepareNonstopCourse(
      STAGES.map((stage, index) => ({ chart: stage.chart, randomDraws: drawn.stageDraws[index]! })),
      { constraints: ['hcn'], connections: ['cut'] },
    );
    if (!rebuilt.ok) throw new Error(rebuilt.reason);
    const fingerprint = (chart: BeMusicJSON) => computePlayFingerprint(chart, { chartPath: undefined });
    expect(fingerprint(rebuilt.course.chart)).toBe(fingerprint(drawn.chart));
    expect(fingerprint(rebuilt.course.chart)).not.toBe(fingerprint(prepare().chart));
  });

  test('refuses what it cannot stitch, naming the stage', () => {
    expect(
      prepareNonstopCourse([STAGES[0]!, { chart: createEmptyJSON('bmson') }], {
        constraints: [],
        connections: [],
        placement: 'lr2',
      }),
    ).toEqual({
      ok: false,
      reason: 'bmson',
      stage: 1,
    });
    expect(prepareNonstopCourse([], { constraints: [], connections: [] })).toEqual({ ok: false, reason: 'no-stage' });
    const broken = { chart: { sourceFormat: 'bms' } as unknown as BeMusicJSON };
    expect(prepareNonstopCourse([STAGES[0]!, broken], { constraints: [], connections: [] })).toEqual({
      ok: false,
      reason: 'stage-chart',
      stage: 1,
    });
  });
});

describe('a course of more objects than a call takes arguments', () => {
  /** `count` objects of `channel`, 1,000 a measure, switching between two definitions. */
  const long = (channel: string, count: number) =>
    bms(
      '#BPM 160',
      ...['01', '02'].flatMap((key) => [
        `#WAV${key} ${key}.wav`,
        `#BMP${key} ${key}.png`,
        `#BPM${key} 1${key}`,
        `#SCROLL${key} ${key}`,
        `#SPEED${key} ${key}`,
      ]),
      '#00011:01',
      ...Array.from(
        { length: count / 1000 },
        (_, measure) => `#${String(measure + 1).padStart(3, '0')}${channel}:${'0102'.repeat(500)}`,
      ),
    );

  test.each([
    ['background sounds', '01'],
    ['BPM changes', '08'],
    ['scroll changes', 'SC'],
    ['speed changes', 'SP'],
    ['volume changes', '97'],
  ])(
    'is stitched: %s',
    (_name, channel) => {
      const stage = { chart: long(channel, 130_000), chartPath: 'a/a.bms' };
      const prepared = prepareNonstopCourse([stage, stage], {
        constraints: [],
        connections: ['fade'],
        placement: 'intended',
      });
      expect(prepared.ok).toBe(true);
    },
    // Coverage on CI takes several times as long over this many objects as a plain local run.
    30_000,
  );
});

describe('buildNonstopCourseReplay', () => {
  test('records the stitched play once, with its stages named by their charts', async () => {
    const course = prepare();
    const replay = await play(course);
    const log = buildNonstopCourseReplay(DEFINITION, course, replay, {
      createdAt: '2026-10-16T00:00:00.000Z',
      recorder: { name: 'test' },
    });
    expect(log).toMatchObject({
      createdAt: '2026-10-16T00:00:00.000Z',
      recorder: { name: 'test' },
      course: { name: 'Nonstop', kind: 'nonstop', constraints: [] },
    });
    expect(log.nonstop).toMatchObject({ connections: ['cut'], placement: 'intended', stitch: 0 });
    expect(log.nonstop.stages[0]!.randomDraws).toEqual([{ command: 'RANDOM', range: 2, value: 1 }]);
    expect(log).not.toHaveProperty('stages');
    // Each stage names its chart as loaded, which keys the course on the Scoreboard; a stage cut out is named by it.
    const first = {
      title: 'A',
      sha256: 'a'.repeat(64),
      chartFingerprint: computeChartFingerprint(STAGES[0]!.chart, { chartPath: 'a/a.bms' }),
    };
    const second = { title: 'B', subtitle: '[ANOTHER]' };
    expect(log.nonstop.stages.map((stage) => stage.chart)).toMatchObject([first, second]);
    expect(listCourseStageReplays(log).map((stage) => stage.chart)).toMatchObject([first, second]);
    // The second stage's charge note counts twice.
    expect(log.results?.native).toMatchObject({ noteCount: 7, stagesPlayed: 2 });
    expect(simulateCourseReplay(log, { ruleset: 'lr2' })).toMatchObject({ noteCount: 7, missCount: 0 });
  });

  test('fails a run LR2 leaves at 2 %, also in the result the play recorded', async () => {
    const course = prepare();
    const replay = await play(course);
    const { native } = replay.results!;
    // LR2 clears a course at exactly 2 % by a full combo alone.
    const below = {
      ...replay,
      results: { native: { ...native!, maxCombo: 1, gauge: { ...native!.gauge, final: 2, cleared: true } } },
    };
    const trophies = [{ name: 'gold', missRate: 100, scoreRate: 0 }];
    const { results } = buildNonstopCourseReplay({ ...DEFINITION, trophies }, course, below);
    expect(results?.native).toMatchObject({ lamp: 'FAILED', gauge: { final: 2, cleared: false } });
    expect(results?.native).not.toHaveProperty('trophy');
  });

  test('marks the replay of a BMD stage as one of a BMD chart', async () => {
    const bmd = parseBMS('#BPM 240\n#WAV01 P0 N60 V100 G48\n#00211:01', { bmd: true });
    const prepared = prepareNonstopCourse([STAGES[0]!, { chart: bmd, chartPath: 'b/b.bmd' }], {
      constraints: [],
      connections: ['cut'],
      random: () => 0,
    });
    if (!prepared.ok) throw new Error(prepared.reason);
    const log = buildNonstopCourseReplay(DEFINITION, prepared.course, await play(prepared.course));
    expect(listCourseStageReplays(log).map((stage) => stage.chart.bmd)).toEqual([undefined, true]);
  });

  test('lists a stage the run never reached with its hashes and chart fingerprint', async () => {
    const course = prepare();
    const log = buildNonstopCourseReplay(DEFINITION, course, await play(course, 1_500_000));
    expect(listCourseStageReplays(log)).toHaveLength(1);
    expect(listCourseReplayStageCharts(log)[1]).toEqual({
      index: 1,
      played: false,
      title: 'B',
      md5: 'b'.repeat(32),
      chartFingerprint: computeChartFingerprint(STAGES[1]!.chart, { chartPath: 'b/b.bms' }),
    });
    expect(simulateCourseReplay(log, { ruleset: 'lr2' })).toMatchObject({ lamp: 'FAILED', stagesPlayed: 1 });
  });

  test('counts a pedal chart’s channel 17 in an unreached stage as the stitched chart does', async () => {
    const stage: NonstopCourseStage = {
      chart: bms('#BPM 240', '#WAV01 b.wav', '#00211:01', '#00317:01010101'),
      chartPath: 'FP/b.bms',
    };
    const prepared = prepareNonstopCourse([STAGES[0]!, stage], {
      constraints: [],
      connections: ['cut'],
      random: () => 0,
    });
    if (!prepared.ok) throw new Error(prepared.reason);
    const { course } = prepared;
    const total = resolveChartRulesetFacts(course.chart).notes.normal;
    const log = buildNonstopCourseReplay(DEFINITION, course, await play(course, 1_500_000));
    expect(simulateCourseReplay(log, { ruleset: 'lr2' })).toMatchObject({ noteCount: total, stagesPlayed: 1 });
  });
});

describe('resolveNonstopRun', () => {
  test('gives the run a rebuild from the stage charts and the recorded draws must match', async () => {
    const course = prepare();
    const replay = await play(course);
    const log = buildNonstopCourseReplay(DEFINITION, course, replay);
    const rebuilt = prepareNonstopCourse(
      STAGES.map((stage, index) => ({
        chart: stage.chart,
        randomDraws: log.nonstop.stages[index]!.randomDraws ?? [],
      })),
      { constraints: ['hcn'], connections: log.nonstop.connections, placement: log.nonstop.placement },
    );
    if (!rebuilt.ok) throw new Error(rebuilt.reason);
    // The charts alone name each stage by its fingerprint; its title and file hashes are the host's.
    const stages = log.nonstop.stages.map(({ chart: { chartFingerprint }, ...placement }) => ({
      chart: { chartFingerprint },
      ...placement,
    }));
    expect(resolveNonstopRun(rebuilt.course, replay)).toEqual({ ...log.nonstop, stages });
  });
});

describe('the gauge of a stage cut out of a NONSTOP play', () => {
  /** 96 taps at 16 a second between two silent seconds, so nothing sits at the seam. */
  const stage = bms(
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    '#WAV01 a.wav',
    ...Array.from({ length: 6 }, (_measure, index) =>
      ['11', '12', '13', '14'].map((lane, position) => {
        const row = Array.from({ length: 16 }, (_slot, at) => (at % 4 === position ? '01' : '00')).join('');
        return `#00${index + 1}${lane}:${row}`;
      }),
    ).flat(),
    '#00801:01',
  );

  /** Every note hit but the third, and the gauge the play itself had at the end of its first stage. */
  async function playMissingOne(ruleset: 'lr2' | 'plugout') {
    const course = prepareNonstopCourse([{ chart: stage }, { chart: stage }], {
      constraints: [],
      connections: ['blank1'],
    });
    if (!course.ok) throw new Error(course.reason);
    const { chart } = course.course;
    const script = resolveChart(chart)
      .notes.filter((_note, index) => index !== 2)
      .flatMap((note): ScriptStep[] => [
        { atMs: note.seconds * 1000 + 1, down: [note.channel] },
        { atMs: note.seconds * 1000 + 30, up: [note.channel] },
      ])
      .sort((left, right) => left.atMs - right.atMs);
    const { replay } = await observePlay({
      driver: 'manual',
      chart,
      options: { judgeRuleset: ruleset, gauge: ruleset === 'lr2' ? 'HARD' : 'GROOVE', course: { kind: 'nonstop' } },
      script,
      audio: false,
    });
    const log = buildNonstopCourseReplay(DEFINITION, course.course, replay!);
    const run = log.nonstop!;
    const stageEndUs = run.stages[0]!.windowEndUs!;
    const atStageEnd = simulateReplay(
      {
        ...run.replay,
        inputs: run.replay.inputs.filter((input) => input.timeUs < stageEndUs),
        play: { ...run.replay.play, end: { reason: 'quit', timeUs: stageEndUs } },
      },
      { ruleset },
    );
    expect(atStageEnd.judge).toMatchObject({ pgreat: 95, poor: 1 });
    return { log, atStageEnd };
  }

  // Both scale damage by the chart's note count: 96 notes in the stage, 192 in the play.
  test.each(['lr2', 'plugout'] as const)('is the play’s under %s', async (ruleset) => {
    const { log, atStageEnd } = await playMissingOne(ruleset);
    const stageLog = extractCourseStage(log, 0)!;
    expect(stageLog.play.course?.gaugeNotes).toEqual({ all: { normal: 192, long: { 1: 0, 2: 0, 3: 0, 4: 0 } } });
    const alone = simulateReplay(stageLog, { ruleset });
    expect(alone.judge).toEqual(atStageEnd.judge);
    expect(alone.gauge.final).toBeCloseTo(atStageEnd.gauge.final, 6);
    // The stage still counts its own notes.
    expect(alone.noteCount).toBe(96);
    const parsed = parseCourseReplay(serializeCourseReplay(log));
    expect(extractCourseStage(parsed, 0)).toEqual(stageLog);
    expect(simulateCourseReplay(parsed, { ruleset }).stages[0]!.gauge.final).toBe(alone.gauge.final);
  });
});

test('a chart no player could finish is refused, not stitched without end', () => {
  const options = { constraints: [], connections: ['cut'], placement: 'intended' } as const;
  const edits: Array<(chart: BeMusicJSON) => void> = [
    (chart) => (chart.metadata.bpm = 0),
    (chart) => (chart.measures = [{ index: 0, length: 1e308 }]),
    (chart) => (chart.measures = [{ index: 0, length: 1e9 }]),
  ];
  for (const edit of edits) {
    const chart = bms('#BPM 240', '#WAV01 a.wav', '#00111:0101');
    edit(chart);
    expect(() => prepareNonstopCourse([{ chart }, { chart }], options)).toThrow('too long to stitch');
  }
});
