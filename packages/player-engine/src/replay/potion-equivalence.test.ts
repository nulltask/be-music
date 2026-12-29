import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

function event(measure: number, channel: string, value = '01'): BeMusicEvent {
  return { measure, channel, position: [0, 1], value };
}

/** BPM 240: measure `n` starts at `n` s. A tap on 11 at 1 s, then `extra`, then a tap on 11 at 6 s. */
function chart(extra: BeMusicEvent[]): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.metadata.total = { value: 4, unit: 'absolute' };
  json.events = [event(1, '11'), ...extra, event(6, '11')];
  return json;
}

function input(seq: number, timeUs: number, action: 'down' | 'up', channel: string): ReplayInputEvent {
  return { seq, timeUs, action, channels: [channel], source: 0 };
}

const TAPS = [input(0, 1_000_000, 'down', '11'), input(1, 1_100_000, 'up', '11'), input(4, 6_000_000, 'down', '11')];
/** As {@link TAPS}, holding lane 12 from 2.5 s to 3.5 s: through whatever sits on it at 3 s. */
const HELD_THROUGH = [...TAPS, input(2, 2_500_000, 'down', '12'), input(3, 3_500_000, 'up', '12')].sort(
  (left, right) => left.timeUs - right.timeUs,
);
/** As {@link TAPS}, pressing lane 12 just ahead of 3 s and letting go before it. */
const PRESSED_AHEAD = [...TAPS, input(2, 2_990_000, 'down', '12'), input(3, 2_995_000, 'up', '12')].sort(
  (left, right) => left.timeUs - right.timeUs,
);

async function play(
  extra: BeMusicEvent[],
  inputs: ReplayInputEvent[],
  ruleset: 'beatoraja' | 'lr2',
  options: Parameters<typeof runRecordedPlay>[3] = {},
) {
  const run = await runRecordedPlay(chart(extra), inputs, ruleset, { gauge: 'GROOVE', ...options });
  const replay = parseReplay(serializeReplay(run.replay));
  const simulated = simulateReplay(replay, { ruleset });
  expect(simulated.judge).toEqual(replay.results!.native!.judge);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  return { replay, judge: simulated.judge, gauge: simulated.gauge.final };
}

describe.each(['beatoraja', 'lr2'] as const)('KaleidBeat potion notes under %s rules', (ruleset) => {
  test('held through, a potion refills the gauge by its recovery and changes no judgment', async () => {
    const without = await play([], HELD_THROUGH, ruleset);
    const taken = await play([event(3, 'F2', '0A')], HELD_THROUGH, ruleset);
    expect(taken.gauge).toBeCloseTo(without.gauge + 10, 6);
    expect(taken.judge).toEqual(without.judge);
    expect(taken.replay.chart.notes.filter((note) => note.type === 'potion')).toEqual([
      expect.objectContaining({ channel: '12', timeUs: 3_000_000, recovery: 10 }),
    ]);
  });

  test('missed, or pressed ahead of it, a potion does nothing', async () => {
    const without = await play([], TAPS, ruleset);
    expect((await play([event(3, 'F2', '0A')], TAPS, ruleset)).gauge).toBe(without.gauge);
    const ahead = await play([event(3, 'F2', '0A')], PRESSED_AHEAD, ruleset);
    const aheadWithout = await play([], PRESSED_AHEAD, ruleset);
    expect(ahead.gauge).toBe(aheadWithout.gauge);
    expect(ahead.judge).toEqual(aheadWithout.judge);
  });

  test('a potion outlives mine REMOVE, which takes the mine beside it', async () => {
    const extra = [event(3, 'F2', '0A'), event(4, 'D2', '0A')];
    const removed = await play(extra, HELD_THROUGH, ruleset, { mineModifier: 'REMOVE' });
    expect(removed.replay.chart.notes.filter((note) => note.type === 'mine')).toEqual([]);
    expect(removed.replay.chart.notes.filter((note) => note.type === 'potion')).toHaveLength(1);
    expect(removed.replay.play.mineModifierChangeCount).toBe(1);
  });

  test('dummy notes change neither the judgments, the gauge nor the replay', async () => {
    const dummies = [event(2, 'H2'), event(3, 'L2', '0A'), event(3, 'N2', '0A'), event(4, 'J2'), event(5, 'J2')];
    const without = await play([], HELD_THROUGH, ruleset);
    const drawn = await play(dummies, HELD_THROUGH, ruleset);
    expect(drawn.judge).toEqual(without.judge);
    expect(drawn.gauge).toBe(without.gauge);
    expect(drawn.replay.chart.notes).toEqual(without.replay.chart.notes);
  });
});

describe('replay potion notes', () => {
  test('a recovery belongs to a potion and is not negative', async () => {
    const { replay } = await play([event(3, 'F2', '0A')], TAPS, 'beatoraja');
    const text = serializeReplay(replay);
    expect(() => parseReplay(text.replace('"recovery":10', '"recovery":-1'))).toThrow(/recovery/);
    expect(() => parseReplay(text.replace('"type":"potion"', '"type":"mine"'))).toThrow(/recovery/);
  });
});
