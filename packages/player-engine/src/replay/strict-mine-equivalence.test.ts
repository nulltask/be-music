import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

function event(measure: number, channel: string, value = '01'): BeMusicEvent {
  return { measure, channel, position: [0, 1], value };
}

/** BPM 240: measure `n` starts at `n` s. A tap on 11 at 1 s, `extra` on lane 12 at 3 s, a tap on 11 at 6 s. */
function chart(extra: BeMusicEvent | BeMusicEvent[], options: string[]): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.metadata.total = { value: 4, unit: 'absolute' };
  json.bms.options = options;
  json.events = [event(1, '11'), ...[extra].flat(), event(6, '11')];
  return json;
}

function input(seq: number, timeUs: number, action: 'down' | 'up', channel: string): ReplayInputEvent {
  return { seq, timeUs, action, channels: [channel], source: 0 };
}

/** Both taps, and a press on lane 12 10 ms ahead of 3 s that lets go before it. */
const PRESSED_AHEAD = [
  input(0, 1_000_000, 'down', '11'),
  input(1, 1_100_000, 'up', '11'),
  input(2, 2_990_000, 'down', '12'),
  input(3, 2_995_000, 'up', '12'),
  input(4, 6_000_000, 'down', '11'),
];

async function play(
  extra: BeMusicEvent | BeMusicEvent[],
  options: string[],
  ruleset: 'beatoraja' | 'lr2',
  inputs: ReplayInputEvent[] = PRESSED_AHEAD,
) {
  const run = await runRecordedPlay(chart(extra, options), inputs, ruleset, { gauge: 'GROOVE' });
  const replay = parseReplay(serializeReplay(run.replay));
  const simulated = simulateReplay(replay, { ruleset });
  expect(simulated.judge).toEqual(replay.results!.native!.judge);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  return { replay, gauge: simulated.gauge.final, judge: simulated.judge };
}

const MINE = event(3, 'D2', '0A');
const POTION = event(3, 'F2', '0A');
/** 1/64 of a measure (15.6 ms) after the object at 3 s, on the same lane. */
const AFTER = { measure: 3, position: [1, 64] as [number, number], value: '01' };

describe('KaleidBeat #OPTION STRICTMINE', () => {
  test('under beatoraja rules a press ahead of a mine sets it off only when the chart declares it', async () => {
    const plain = await play(MINE, [], 'beatoraja');
    const strict = await play(MINE, ['STRICTMINE'], 'beatoraja');
    expect(plain.replay.chart.chartPlayOptions).toBeUndefined();
    expect(strict.replay.chart.chartPlayOptions).toEqual({ version: 0, options: { strictMine: true } });
    expect(strict.gauge).toBeLessThan(plain.gauge);
  });

  test('under LR2 rules the press already sets the mine off, with or without the word', async () => {
    const plain = await play(MINE, [], 'lr2');
    const strict = await play(MINE, ['strictmine'], 'lr2');
    expect(strict.gauge).toBe(plain.gauge);
  });

  test.each(['beatoraja', 'lr2'] as const)(
    'a potion is taken by a press ahead of it under %s rules',
    async (ruleset) => {
      const plain = await play(POTION, [], ruleset);
      const strict = await play(POTION, ['STRICTMINE'], ruleset);
      expect(strict.gauge).toBeCloseTo(plain.gauge + 10, 6);
    },
  );

  test.each(['beatoraja', 'lr2'] as const)(
    'the mine takes the press, so the note behind it is not judged under %s rules',
    async (ruleset) => {
      const events = [MINE, { ...AFTER, channel: '12' }];
      const plain = await play(events, [], ruleset);
      const strict = await play(events, ['STRICTMINE'], ruleset);
      // Two taps on lane 11 either way; beatoraja's own rule has the press judge the lane-12 note.
      expect(strict.judge.pgreat).toBe(2);
      expect(plain.judge.pgreat + plain.judge.great).toBe(ruleset === 'lr2' ? 2 : 3);
      // LR2 gives the press to the mine without the word too.
      if (ruleset === 'lr2') expect(strict).toMatchObject({ judge: plain.judge, gauge: plain.gauge });
      else expect(strict.gauge).toBeLessThan(plain.gauge);
    },
  );

  test('a note at or before the mine keeps the press, and the press does not set the mine off', async () => {
    const events = [event(3, '12'), { ...AFTER, channel: 'D2', value: '0A' }];
    const plain = await play(events, [], 'lr2');
    const strict = await play(events, ['STRICTMINE'], 'lr2');
    expect(strict.judge.pgreat).toBe(3);
    expect(plain.judge.pgreat).toBe(3);
    // LR2's own rule puts the note first in line too.
    expect(strict.gauge).toBe(plain.gauge);
  });

  test.each(['beatoraja', 'lr2'] as const)(
    'a mine further ahead than GREAT takes the press under %s',
    async (ruleset) => {
      const early = [
        input(0, 1_000_000, 'down', '11'),
        input(1, 1_100_000, 'up', '11'),
        input(2, 2_600_000, 'down', '12'),
        input(3, 2_700_000, 'up', '12'),
        input(4, 6_000_000, 'down', '11'),
      ];
      const events = [MINE, { ...AFTER, channel: '12' }];
      const plain = await play(events, [], ruleset, early);
      const strict = await play(events, ['STRICTMINE'], ruleset, early);
      // Without going off or charging an empty POOR. beatoraja's own rule charges one for the note 416 ms ahead.
      expect(strict.judge.emptyPoor).toBe(0);
      expect(plain.judge.emptyPoor).toBe(ruleset === 'lr2' ? 0 : 1);
      if (ruleset === 'lr2') expect(strict.gauge).toBe(plain.gauge);
      else expect(strict.gauge).toBeGreaterThan(plain.gauge);
    },
  );

  test('re-judging under the other ruleset keeps the recorded rule', async () => {
    const strict = await play(MINE, ['STRICTMINE'], 'beatoraja');
    const plain = await play(MINE, [], 'beatoraja');
    const strictAsLR2 = simulateReplay(strict.replay, { ruleset: 'lr2' });
    const plainAsLR2 = simulateReplay(plain.replay, { ruleset: 'lr2' });
    // LR2 sets the mine off on the press either way.
    expect(strictAsLR2.gauge).toEqual(plainAsLR2.gauge);
    const lr2Strict = await play(MINE, ['STRICTMINE'], 'lr2');
    const lr2Plain = await play(MINE, [], 'lr2');
    const strictAsBeatoraja = simulateReplay(lr2Strict.replay, { ruleset: 'beatoraja' });
    const plainAsBeatoraja = simulateReplay(lr2Plain.replay, { ruleset: 'beatoraja' });
    expect(strictAsBeatoraja.gauge.final).toBeLessThan(plainAsBeatoraja.gauge.final);
  });
});

test.each(['beatoraja', 'lr2'] as const)(
  'STRICTMINE accepts a late GREAT once for mines and potions under %s',
  async (ruleset) => {
    const after = (delay: number) =>
      PRESSED_AHEAD.map((e) => (e.channels.includes('12') ? { ...e, timeUs: e.timeUs + 10000 + delay } : e));
    for (const item of [MINE, POTION]) {
      const plain = await play(item, [], ruleset, after(10000));
      const late = await play(item, ['STRICTMINE'], ruleset, after(10000));
      const outside = await play(item, ['STRICTMINE'], ruleset, after(200000));
      expect(late.gauge).toBeCloseTo(plain.gauge + (item === MINE ? -10 : 10), 6);
      expect(outside.gauge).toBeCloseTo(plain.gauge, 6);
    }
  },
);
