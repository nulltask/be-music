import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import {
  expectSameAudioCalls,
  playConditional,
  readAudioCalls,
  writeOutBranches,
  type ConditionalRuleset,
} from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/**
 * The tempo of a `#CONDITIONAL` branch. `playConditional` judges the replay again, writes and reads it, and fails when
 * it gives other counts or another gauge than the play.
 */

const RULESETS: readonly ConditionalRuleset[] = ['lr2', 'beatoraja'];

describe.each(RULESETS)('a tempo change a branch places ahead of its block (%s)', (judgeRuleset) => {
  test('a STOP of the branch taken does not move the notes already passed', async () => {
    const lines = [
      '#STOP01 96',
      '#00156:00000001',
      '#CONDITIONAL 2.75',
      '#WHEN MISS>0',
      '#00209:0001',
      '#CONDITIONAL 3.75',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#00212:00000001',
      '#ENDCONDITIONAL',
    ];
    await playConditional({ lines, script: [], judgeRuleset });
  });

  test('nor does a BPM, however deep the block', async () => {
    const lines = [
      '#BPM02 180',
      '#CONDITIONAL 2.75',
      '#WHEN COMBO>2',
      '#CONDITIONAL 3.5',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#WHEN MAXCOMBO<4',
      '#00208:0002',
      '#DEFAULT',
      '#00252:00010001',
      '#ENDCONDITIONAL',
    ];
    await playConditional({ lines, script: [], judgeRuleset });
  });

  test('a press ahead of the block keeps its judgment', async () => {
    const lines = [
      '#BPM01 480',
      '#00112:01',
      '#00212:0001',
      '#00312:01',
      '#00412:01',
      '#CONDITIONAL 2.5',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#00313:01',
      '#CONDITIONAL 4',
      '#WHEN COMBO>=99',
      '#00408:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#ENDCONDITIONAL',
    ];
    const script = [1000, 2500, 3000, 4000].flatMap((at) => tap(at, '12', 40));
    const { counts } = await playConditional({ lines, script, judgeRuleset });
    expect(counts.pgreat).toBe(4);
  });

  test('one of #DEFAULT holds in every branch', async () => {
    // From measure 2 on a measure lasts half a second, whichever branch is taken at measure 3 (2.5 s).
    const branch = (condition: string) => [
      '#BPM01 480',
      '#00511:01',
      '#CONDITIONAL 3',
      `#WHEN ${condition}`,
      '#00312:01',
      '#DEFAULT',
      '#00208:01',
      '#00313:01',
      '#ENDCONDITIONAL',
    ];
    for (const [condition, lane] of [
      ['COMBO>=0', '12'],
      ['COMBO>=99', '13'],
    ] as const) {
      const script = [...tap(2500, lane, 40), ...tap(3500, '11', 40)];
      const { counts } = await playConditional({ lines: branch(condition), script, judgeRuleset });
      expect(counts).toMatchObject({ pgreat: 2, poor: 0 });
    }
  });
});

describe.each(RULESETS)('a long note hit just before a block that speeds the tempo up (%s)', (judgeRuleset) => {
  // The branch brings the tail to before the second its head was hit at.
  test('stays a long note in the replay', async () => {
    const lines = [
      '#PLAYER 1',
      '#BPM 150',
      '#RANK 3',
      '#TOTAL 200',
      '#LNTYPE 1',
      '#LNMODE 1',
      '#BPM01 600',
      '#00111:01',
      `#00252:00010001${'00'.repeat(28)}`,
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00414:01',
      '#CONDITIONAL 6',
      '#WHEN COMBO>=0',
      '#00608:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00712:01',
    ];
    const { replay } = await playConditional({
      lines,
      script: [...tap(1600, '11'), ...tap(3190, '12', 150)],
      judgeRuleset,
    });
    const long = replay.chart.notes.find((note) => note.type === 'long')!;
    expect(long.playedEndTimeUs).toBe(long.timeUs + 1);
  });

  test('is judged alike by the play and its replay', async () => {
    const lines = [
      '#PLAYER 1',
      '#BPM 100',
      '#RANK 3',
      '#TOTAL 200',
      '#LNTYPE 1',
      '#LNMODE 1',
      '#BPM01 400',
      '#00111:01',
      `#00252:0001000001${'00'.repeat(27)}`,
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00208:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00414:01',
      '#CONDITIONAL 6',
      '#WHEN COMBO>=0',
      '#00608:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00712:01',
    ];
    await playConditional({ lines, script: [...tap(2400, '11'), ...tap(4790, '12', 150)], judgeRuleset });
  });
});

describe.each(RULESETS)('a long note that a branch leaves without length (%s)', (judgeRuleset) => {
  // The branch at measure 4 passes it in a fraction of a microsecond, and the note ends where it starts.
  const HEADER = [
    '#PLAYER 1',
    '#BPM 150',
    '#RANK 3',
    '#TOTAL 200',
    '#LNTYPE 1',
    '#LNMODE 1',
    '#BPM01 1e12',
    '#BPM02 300',
  ];
  const block = (measure: number, bpm: string) => [
    `#CONDITIONAL ${measure}`,
    '#WHEN COMBO>=0',
    `#00${measure}08:${bpm}`,
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];

  test.each([
    ['at the block', '#00452:0101', block(4, '01'), 6400],
    // The branch of measure 2 saves 0.8 s, so the head moves with the clock.
    ['behind the block', '#00452:00010001', [...block(2, '02'), ...block(4, '01')], 4800],
  ] as const)('is a tap in the replay as in the play, with its head %s', async (_, object, blocks, headMs) => {
    for (const lateMs of [0, 40, 90, 150]) {
      const { replay } = await playConditional({
        lines: [...HEADER, '#00111:01', object, '#00503:96', '#00614:01', ...blocks],
        script: [...tap(1600, '11'), ...tap(headMs + lateMs, '12', 30)],
        judgeRuleset,
      });
      const taps = replay.chart.notes.filter(({ timeUs, playedEndTimeUs }) => timeUs === playedEndTimeUs);
      expect(taps).toMatchObject([{ type: 'long', channel: '12', timeUs: headMs * 1000 }]);
    }
  });
});

describe('the tempo of a branch goes on behind the next block', () => {
  // The STOP takes the quarter second that the BPM saves up to measure 6, so both branches reach the second block at 6 s.
  const FIRST = ['#CONDITIONAL 3', '#WHEN COMBO>=0', '#00309:0001', '#00508:0002', '#DEFAULT', '#ENDCONDITIONAL'];
  const SHARED = ['#BPM01 120', '#BPM02 480', '#STOP01 48', '#00111:01', '#00611:0001', '#00701:0001', '#00711:01'];
  const second = (when: readonly string[], otherwise: readonly string[]) => [
    '#CONDITIONAL 6',
    '#WHEN COMBO>=0',
    '#00712:01',
    ...when,
    '#DEFAULT',
    ...otherwise,
    '#ENDCONDITIONAL',
  ];

  test.each([
    // A change at the block hides the BPM the play arrives with, whichever branch or shared line it is in.
    ['whose #DEFAULT sets a BPM there', second([], ['#00608:01'])],
    ['whose other branch sets a BPM there', second(['#00608:01'], [])],
    ['whose branches both set a BPM there', second(['#00608:02'], ['#00608:01'])],
    ['at a shared BPM change', [...second([], []), '#00608:01']],
    ['whose #DEFAULT stops there', second([], ['#00609:01', '#00608:01'])],
  ])('%s', async (_name, block) => {
    const lines = [...FIRST, ...block, ...SHARED];
    for (const picks of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ] as const) {
      const play = (chart: readonly string[]) =>
        playConditional({
          lines: chart,
          script: [],
          judgeRuleset: 'lr2',
          driver: 'auto',
          options: { conditionalSelections: [...picks] },
        });
      const played = await play(lines);
      const written = await play(writeOutBranches(lines, picks));
      expect(played.replay.chart.conditionalBlocks!.map(({ branch }) => branch)).toEqual(picks);
      expectSameAudioCalls(readAudioCalls(played.audio), readAudioCalls(written.audio));
    }
  });

  test('up to the next change in play', async () => {
    const { audio } = await playConditional({
      lines: [...FIRST, ...second([], ['#00608:01']), ...SHARED, '#00708:01', '#00811:01'],
      script: [],
      judgeRuleset: 'lr2',
      driver: 'auto',
    });
    // At BPM 480 from measure 5.5 on, and at BPM 120 from measure 7 on.
    const notes = readAudioCalls(audio, /^11:/).map(([atMs]) => atMs);
    for (const [index, atMs] of [1000, 6250, 6500, 8500].entries())
      expect(Math.abs(notes[index]! - atMs)).toBeLessThanOrEqual(17);
    expect(notes).toHaveLength(4);
  });
});

describe('a PRACTICE range behind a block that changes the tempo', () => {
  // Eight notes from 4 s to 6 s of the default clock. The branch changes the tempo from 1 s on.
  const play = (
    bpm: number,
    script: ScriptStep[] = [],
    { loop = false, block = 1, options }: { loop?: boolean; block?: number; options?: Partial<PlayerOptions> } = {},
  ) => {
    const source = [
      '#BPM 240',
      `#BPM01 ${bpm}`,
      '#WAV01 a.wav',
      `#CONDITIONAL ${block}`,
      '#WHEN COMBO>=0',
      `#00${block}08:01`,
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00411:01010101',
      '#00511:01010101',
      '#00711:01',
    ].join('\n');
    const { chart, conditionalChart } = resolvePlayChart(parseBMS(source), { conditionalBranches: true });
    return observePlay({
      driver: 'manual',
      chart,
      options: {
        conditionalChart,
        judgeRuleset: 'beatoraja',
        practice: { startMs: 4000, endMs: 6000, gauge: 'NORMAL', startGauge: 20, loop },
        ...options,
      },
      script,
    });
  };
  /** The chart second of each time the play went to its start: the bar before the range, two measures after the block. */
  const starts = (frames: { generations?: readonly string[] }) =>
    (frames.generations ?? []).map((line) => Number(/ seconds=([\d.]+)/.exec(line)![1]));

  test.each([120, 240, 480, 960])('starts at its place in the score at BPM %d', async (bpm) => {
    const { summary, frames } = await play(bpm);
    expect(summary?.poor).toBe(8);
    expect(starts(frames)).toEqual([1 + 2 * (240 / bpm)]);
  });

  test('loops from there too, with its notes where they sound', async () => {
    // At BPM 480 the play starts at 2 s, and the range lasts from 2.5 s to 3.5 s.
    const stop = command(2700, { kind: 'interrupt', reason: 'escape' });
    const { summary, frames } = await play(480, [...tap(500, '11', 40), stop], { loop: true });
    const [first, second, ...later] = starts(frames);
    expect(first).toBe(2);
    expect(second).toBeCloseTo(2, 1);
    expect(later).toEqual([]);
    expect(summary?.perfect).toBe(0);
    const once = await play(480, tap(500, '11', 40));
    expect(once.summary).toMatchObject({ perfect: 1, poor: 7 });
  });

  test('stays where it is for a block in the range, and for a start given in seconds', async () => {
    expect(starts((await play(480, [], { block: 5 })).frames)).toEqual([3]);
    expect(starts((await play(480, [], { options: { startAtSeconds: 1.75 } })).frames)).toEqual([1.75]);
  });
});

test('a long note the play left behind with its #DEFAULT branch keeps its own tail in the replay', async () => {
  // The default branch holds the measure length and the long note. The play takes the other one, which ends both notes'
  // clock before the place the note is charted at.
  const lines = [
    '#TOTAL 300',
    '#LNTYPE 1',
    '#CONDITIONAL 2',
    '#WHEN POOR==0',
    '#DEFAULT',
    '#00352:0000000102020000',
    '#00202:1.5',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 4.25',
    '#WHEN POOR==0',
    '#00512:01000100',
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  for (const judgeRuleset of RULESETS) {
    // `playConditional` writes the replay and reads it back.
    const { replay } = await playConditional({ lines, script: [], judgeRuleset });
    const long = replay.chart.notes.find((note) => note.type === 'long')!;
    expect(long.endTimeUs).toBeGreaterThan(long.timeUs);
    expect(long.playedEndTimeUs).toBeUndefined();
  }
});
