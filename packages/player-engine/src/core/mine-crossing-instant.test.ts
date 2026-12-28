import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetId } from '../ruleset/index.ts';
import type { ReplayInputEvent } from '../replay/format.ts';
import { simulateReplay } from '../replay/simulate.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';

/** A mine on lane 11 at `mineUs`, and a note on 12 at 3 s that ends the chart. */
function chartWithMine(mineUs: number): BeMusicJSON {
  const json = createEmptyJSON('bms');
  // One measure per second.
  json.metadata.bpm = 240;
  json.events = [
    { measure: Math.floor(mineUs / 1e6), channel: 'D1', position: [mineUs % 1_000_000, 1_000_000], value: '05' },
    { measure: 3, channel: '12', position: [0, 1], value: '01' },
  ];
  return json;
}

const key = (seq: number, action: 'down' | 'up', timeUs: number): ReplayInputEvent => ({
  seq,
  timeUs,
  action,
  channels: ['11'],
  source: 0,
});

// Mines spread over a second, so their times in seconds and in milliseconds round every way.
const MINES_US = Array.from({ length: 60 }, (_, index) => 1_000_000 + index * 16_807 + (index % 7));

describe('a key that moves at the very microsecond a mine crosses the line', () => {
  test.each<{ name: string; ruleset: RulesetId; inputs: (mineUs: number) => ReplayInputEvent[]; goesOff: boolean }>([
    {
      name: 'let go at it does not set it off',
      ruleset: 'beatoraja',
      inputs: (mineUs) => [key(0, 'down', mineUs - 300_000), key(1, 'up', mineUs)],
      goesOff: false,
    },
    {
      name: 'pressed at it sets it off',
      ruleset: 'beatoraja',
      inputs: (mineUs) => [key(0, 'down', mineUs), key(1, 'up', mineUs + 50_000)],
      goesOff: true,
    },
    {
      name: 'let go at it does not set it off (LR2)',
      ruleset: 'lr2',
      inputs: (mineUs) => [key(0, 'down', mineUs - 300_000), key(1, 'up', mineUs)],
      goesOff: false,
    },
  ])('$name', async ({ ruleset, inputs, goesOff }) => {
    // One play at a time: a virtual clock is the engine's scheduler while its play runs.
    const plays: { mineUs: number; live: boolean; rejudged: boolean }[] = [];
    for (const mineUs of MINES_US) {
      const chart = chartWithMine(mineUs);
      const { summary, replay } = await runRecordedPlay(chart, inputs(mineUs), ruleset);
      const untouched = await runRecordedPlay(chart, [], ruleset);
      plays.push({
        mineUs,
        live: summary.gauge!.current < untouched.summary.gauge!.current,
        rejudged:
          simulateReplay(replay, { ruleset }).gauge.final < simulateReplay(untouched.replay, { ruleset }).gauge.final,
      });
    }
    expect(plays).toEqual(MINES_US.map((mineUs) => ({ mineUs, live: goesOff, rejudged: goesOff })));
  });
});
