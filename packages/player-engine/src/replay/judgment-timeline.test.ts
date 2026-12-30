import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  type BeMusicReplay,
  type ReplayInputEvent,
  type ReplayNote,
} from './format.ts';
import { resolveReplayJudgmentTimeline } from './judgment-timeline.ts';
import { simulateReplay } from './simulate.ts';

function makeReplay(notes: ReplayNote[], inputs: Array<ReplayInputEvent>, lnMode: 1 | 2 = 1): BeMusicReplay {
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode,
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
    },
  };
}

const tap = (timeUs: number, channel = '11'): ReplayNote => ({ channel, type: 'normal', timeUs });
const down = (timeUs: number, channel = '11'): ReplayInputEvent => ({
  timeUs,
  action: 'down',
  channels: [channel],
  source: 0,
});
const up = (timeUs: number, channel = '11'): ReplayInputEvent => ({
  timeUs,
  action: 'up',
  channels: [channel],
  source: 0,
});

describe('resolveReplayJudgmentTimeline', () => {
  test('lists each judgment with its lane, note, time and the running totals', () => {
    const replay = makeReplay(
      [tap(1_000_000), tap(2_000_000, '12'), tap(3_000_000)],
      [down(1_000_000), up(1_050_000), down(1_200_000, '12'), up(1_250_000, '12')],
    );
    const { events, result } = resolveReplayJudgmentTimeline(replay, { ruleset: 'lr2' });
    expect(events.map((event) => [event.judgment, event.channel, event.noteTimeUs, event.settlesNote])).toEqual([
      ['pgreat', '11', 1_000_000, true],
      ['empty-poor', '12', undefined, false],
      ['poor', '12', 2_000_000, true],
      ['poor', '11', 3_000_000, true],
    ]);
    expect(events[0]).toMatchObject({ atUs: 1_000_000, deltaUs: 0, combo: 1, maxCombo: 1, exScore: 2 });
    // A missed note is settled at its miss deadline, after its time.
    expect(events[2]!.atUs).toBeGreaterThan(2_000_000);
    expect(events.at(-1)).toMatchObject({ combo: 0, maxCombo: 1, exScore: 2 });
    for (let index = 1; index < events.length; index += 1)
      expect(events[index]!.atUs).toBeGreaterThanOrEqual(events[index - 1]!.atUs);
    expect(result).toEqual(simulateReplay(replay, { ruleset: 'lr2' }));
  });

  test('a charge note scores its head without settling the note, and its tail settles it', () => {
    const replay = makeReplay(
      [{ channel: '11', type: 'long', timeUs: 1_000_000, endTimeUs: 2_000_000, lnMode: 2 }],
      [down(1_000_000), up(2_000_000)],
      2,
    );
    const { events } = resolveReplayJudgmentTimeline(replay, { ruleset: 'beatoraja' });
    expect(events.map((event) => [event.judgment, event.settlesNote, event.atUs])).toEqual([
      ['pgreat', false, 1_000_000],
      ['pgreat', true, 2_000_000],
    ]);
    expect(events.every((event) => event.noteTimeUs === 1_000_000)).toBe(true);
  });

  test('a long note pressed after its tail is judged at the press, not before the judgments made by then', () => {
    const replay = makeReplay(
      [{ channel: '11', type: 'long', timeUs: 1_990_000, endTimeUs: 2_000_000, lnMode: 1 }, tap(2_000_000, '12')],
      [down(2_002_000, '12'), up(2_003_000, '12'), down(2_004_000), up(2_100_000)],
    );
    const { events } = resolveReplayJudgmentTimeline(replay, { ruleset: 'lr2' });
    expect(events.map((event) => [event.judgment, event.channel, event.atUs])).toEqual([
      ['pgreat', '12', 2_002_000],
      ['pgreat', '11', 2_004_000],
    ]);
  });

  test('the clock runs on past an LR2 reversal, where a press is judged at the mirrored time', () => {
    const replay = makeReplay(
      [tap(1_000_000), tap(1_900_000), tap(2_500_000)],
      [down(1_000_000), up(1_050_000), down(2_100_000), up(2_150_000)],
    );
    replay.chart.reversalTimeUs = 2_000_000;
    const { events, result } = resolveReplayJudgmentTimeline(replay, { ruleset: 'lr2' });
    // 0.1 s past the reversal is 1.9 s on the mirrored clock, the time of the second note.
    expect(events.map((event) => [event.judgment, event.noteTimeUs, event.deltaUs, event.atUs])).toEqual([
      ['pgreat', 1_000_000, 0, 1_000_000],
      ['pgreat', 1_900_000, 0, 2_100_000],
    ]);
    expect(result.gauge.cleared).toBe(false);
  });

  test('records the gauge in percent after each judgment', () => {
    const { events, result } = resolveReplayJudgmentTimeline(makeReplay([tap(1_000_000)], [down(1_000_000)]), {
      ruleset: 'lr2',
    });
    expect(events.at(-1)!.gauge).toBeCloseTo(result.gauge.final);
  });
});
