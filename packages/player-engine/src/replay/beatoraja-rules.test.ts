import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay } from '../core/characterization/harness.ts';
import { parseReplay, serializeReplay, type BeMusicReplay } from './format.ts';
import { resolveRulesetConfig, rulesetChartFactsFromReplay } from './rulesets.ts';
import { simulateReplay } from './simulate.ts';

/** Four notes, two of them missed. `keys` puts one on a lane only 7 KEY has. */
const chart = (keys: 5 | 7) =>
  parseBMS(
    ['#BPM 240', '#RANK 2', '#TOTAL 200', '#WAV01 a.wav', '#00111:01010101', `#0021${keys === 7 ? 8 : 2}:01`].join(
      '\n',
    ),
  );

async function record(keys: 5 | 7): Promise<BeMusicReplay> {
  const run = await observePlay({
    driver: 'manual',
    chart: chart(keys),
    options: { judgeRuleset: 'beatoraja', gauge: 'EX-HARD' },
    script: [
      { atMs: 1000, down: ['11'] },
      { atMs: 1050, up: ['11'] },
    ],
  });
  return parseReplay(serializeReplay(run.replay!));
}

/** The same play as an older build wrote it, without the release it was played by. */
function legacy(replay: BeMusicReplay): BeMusicReplay {
  const { beatorajaRules: _rules, ...play } = replay.play;
  return { ...replay, play };
}

const losses = (replay: BeMusicReplay): readonly number[] =>
  resolveRulesetConfig(replay, 'beatoraja', { gauge: 'EX-HARD' }).gauge.values.slice(3);

describe('replays played by the rules of beatoraja 0.8.9', () => {
  test('a replay names the release it was played by, and one that does not is from 0.8.9', async () => {
    const replay = await record(5);
    expect(replay.play.beatorajaRules).toBe('0.9.0');
    expect(rulesetChartFactsFromReplay(replay)).not.toHaveProperty('beatorajaRules');
    expect(rulesetChartFactsFromReplay(legacy(replay)).beatorajaRules).toBe('0.8.9');
    const named: BeMusicReplay = { ...replay, play: { ...replay.play, beatorajaRules: '0.8.9' } };
    expect(rulesetChartFactsFromReplay(parseReplay(serializeReplay(named))).beatorajaRules).toBe('0.8.9');
  });

  test('an older 5 KEY replay keeps the losses of its EX-HARD, on this gauge only', async () => {
    const replay = await record(5);
    expect(losses(replay)).toEqual([-10, -20, -10]);
    expect(losses(legacy(replay))[0]).toBeLessThan(-20);
    const failed = simulateReplay(legacy(replay), { ruleset: 'beatoraja', gauge: 'EX-HARD' });
    const kept = simulateReplay(replay, { ruleset: 'beatoraja', gauge: 'EX-HARD' });
    expect(kept.gauge.final).toBeGreaterThan(failed.gauge.final);
    expect(kept.judge).toEqual(simulateReplay(replay, { ruleset: 'beatoraja' }).judge);
    expect(simulateReplay(legacy(replay), { ruleset: 'beatoraja', gauge: 'HARD' }).gauge).toEqual(
      simulateReplay(replay, { ruleset: 'beatoraja', gauge: 'HARD' }).gauge,
    );
  });

  test('7 KEY plays the same either way', async () => {
    const replay = await record(7);
    expect(losses(legacy(replay))).toEqual(losses(replay));
  });
});
