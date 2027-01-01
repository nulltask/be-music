import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
} from './format.ts';
import { resolveReplayGaugeHistories } from './gauge-histories.ts';
import { resolveReplayJudgmentTimeline } from './judgment-timeline.ts';
import { simulateReplay } from './simulate.ts';

function makeReplay(
  notes: ReplayNote[],
  inputs: Array<ReplayInputEvent>,
  play: Partial<BeMusicReplay['play']> = {},
): BeMusicReplay {
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: { rank: { value: 2, unit: 'index' } },
      notes,
    },
    inputs: inputs,
    play: {
      inputSources: [],
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      ...play,
    },
  };
}

const tap = (timeUs: number): ReplayNote => ({ channel: '11', type: 'normal', timeUs });
const press = (timeUs: number): Array<ReplayInputEvent> => [
  { timeUs, action: 'down', channels: ['11'], source: 0 },
  { timeUs: timeUs + 50_000, action: 'up', channels: ['11'], source: 0 },
];

/** Ten notes a second apart: the first four hit on time, the rest missed. */
const NOTES = Array.from({ length: 10 }, (_, index) => tap((index + 1) * 1_000_000));
const INPUTS = [1, 2, 3, 4].flatMap((second) => press(second * 1_000_000));

describe('resolveReplayGaugeHistories', () => {
  test('runs each gauge of the ruleset’s line-up, gentlest first, from its own starting value', () => {
    const replay = makeReplay(NOTES, INPUTS, { rules: createReplayRules('beatoraja'), gauge: { p1: 'GROOVE' } });
    const histories = resolveReplayGaugeHistories(replay);
    expect(histories.map((history) => history.gauge)).toEqual([
      'ASSIST-EASY',
      'EASY',
      'NORMAL',
      'HARD',
      'EX-HARD',
      'HAZARD',
    ]);
    // The groove gauges start at 20 % and the survival ones full.
    expect(histories.map((history) => history.initial)).toEqual([20, 20, 20, 100, 100, 100]);
    // One sample per judgment, the same judgments under every gauge.
    for (const history of histories) {
      expect(history.samples).toHaveLength(10);
      expect(history.samples.map((sample) => sample.atUs)).toEqual(histories[0]!.samples.map((sample) => sample.atUs));
    }
    // HAZARD empties at the first miss and stays there; a groove gauge rises over the hits and falls over the misses.
    const hazard = histories.at(-1)!.samples.map((sample) => sample.gauge);
    expect(hazard.slice(0, 4).every((value) => value === 100)).toBe(true);
    expect(hazard.slice(4).every((value) => value === 0)).toBe(true);
    const normal = histories[2]!.samples.map((sample) => sample.gauge);
    expect(normal[3]!).toBeGreaterThan(20);
    expect(normal.at(-1)!).toBeLessThan(normal[3]!);
  });

  test('each history is the gauge of the replay simulated on that gauge alone', () => {
    const replay = makeReplay(NOTES, INPUTS, { gauge: { p1: 'HARD' }, gaugeAutoShift: 'BEST_CLEAR' as never });
    for (const history of resolveReplayGaugeHistories(replay, { ruleset: 'lr2' })) {
      const { events } = resolveReplayJudgmentTimeline(replay, {
        ruleset: 'lr2',
        gauge: history.gauge,
        gaugeAutoShift: 'NONE',
        endOnFailure: false,
      });
      expect(history.samples).toEqual(events.map((event) => ({ atUs: event.atUs, gauge: event.gauge })));
    }
    expect(resolveReplayGaugeHistories(replay, { ruleset: 'lr2' }).map((history) => history.gauge)).toEqual([
      'EASY',
      'GROOVE',
      'HARD',
      'DEATH',
    ]);
  });

  test.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)(
    'matches individual %s runs with mines, HCN ticks and a qualified gauge',
    (ruleset) => {
      const replay = makeReplay(
        [
          tap(500_000),
          { ...tap(1_000_000), type: 'mine', damage: 60 },
          { ...tap(2_000_000), type: 'long', lnMode: 3, endTimeUs: 3_000_000 },
          tap(4_000_000),
        ],
        [
          ...press(500_000),
          { timeUs: 995_000, action: 'down', channels: ['11'], source: 0 },
          { timeUs: 1_020_000, action: 'up', channels: ['11'], source: 0 },
          { timeUs: 2_000_000, action: 'down', channels: ['11'], source: 0 },
          { timeUs: 3_000_000, action: 'up', channels: ['11'], source: 0 },
          ...press(4_000_000),
        ],
        { gauge: { p1: 'beatoraja:HARD' }, endOnFailure: true },
      );
      const histories = resolveReplayGaugeHistories(replay, { ruleset });
      expect(histories.map((history) => history.gauge)).toEqual([
        'ASSIST-EASY',
        'EASY',
        'NORMAL',
        'HARD',
        'EX-HARD',
        'HAZARD',
      ]);
      for (const history of histories) {
        const { events } = resolveReplayJudgmentTimeline(replay, {
          ruleset,
          gauge: history.gauge,
          gaugeAutoShift: 'NONE',
          endOnFailure: false,
        });
        expect(history.samples).toEqual(events.map(({ atUs, gauge }) => ({ atUs, gauge })));
      }
    },
  );

  test('preserves course gauge carry and the initial marker for a two-player replay', () => {
    const replay = makeReplay(
      [...NOTES, ...NOTES.map((note) => ({ ...note, channel: '21' }))],
      [...INPUTS, ...INPUTS.map((input) => ({ ...input, channels: ['21'] }))],
      {
        battle: { mode: 'TWO-PLAYER', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
        course: { kind: 'grade', carryIn: { combo: 1, maxCombo: 2, gauge: 52, gauges: { GRADE: 37 } } },
      },
    );
    const histories = resolveReplayGaugeHistories(replay, { courseKind: 'grade' });
    expect(histories.map(({ gauge, initial }) => [gauge, initial])).toEqual([
      ['GRADE', 37],
      ['GRADE-HARD', 52],
      ['GRADE-DEATH', 52],
    ]);
    for (const history of histories) {
      const forced = { gauge: history.gauge, gaugeAutoShift: 'NONE' as const };
      const { events } = resolveReplayJudgmentTimeline(replay, {
        ...forced,
        ruleset: 'lr2',
        endOnFailure: false,
      });
      expect(history.samples).toEqual(events.map(({ atUs, gauge }) => ({ atUs, gauge })));
    }
  });

  test.each([
    ['a mine after the last note', { notes: [{ ...tap(11_000_000), type: 'mine', damage: 30 }] }],
    ['notes left behind an LR2 reversal', { reversalTimeUs: 4_500_000 }],
  ] as const)('ends at the gauge of the result past %s', (_, change) => {
    const { notes = [], ...facts } = change as { notes?: ReplayNote[]; reversalTimeUs?: number };
    const hold: ReplayInputEvent = { timeUs: 10_900_000, action: 'down', channels: ['11'], source: 0 };
    const replay = makeReplay([...NOTES, ...notes], [...INPUTS, hold]);
    Object.assign(replay.chart, facts);
    const histories = resolveReplayGaugeHistories(replay);
    for (const { gauge, samples, final } of histories) {
      const alone = { ruleset: 'lr2', gauge, gaugeAutoShift: 'NONE', endOnFailure: false } as const;
      expect(final, gauge).toBeCloseTo(simulateReplay(replay, alone).gauge.final, 9);
      if (facts.reversalTimeUs !== undefined) expect(final).toBe(0);
      expect(final).toBeLessThanOrEqual(samples.at(-1)!.gauge);
    }
    const groove = histories.find(({ gauge }) => gauge === 'GROOVE')!;
    expect(groove.final).toBeLessThan(groove.samples.at(-1)!.gauge);
  });

  test('leaves out the judgments after the play stopped', () => {
    const replay = makeReplay(NOTES, INPUTS, { rules: createReplayRules('beatoraja') });
    const stopped = resolveReplayGaugeHistories(replay, { untilUs: 5_500_000 });
    for (const history of stopped) {
      expect(history.samples.every((sample) => sample.atUs <= 5_500_000)).toBe(true);
      expect(history.final).toBe(history.samples.at(-1)!.gauge);
    }
    expect(stopped[0]!.samples.length).toBeLessThan(10);
    expect(stopped[0]!.samples.length).toBeGreaterThanOrEqual(4);
  });
});
