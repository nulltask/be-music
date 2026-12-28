import { parseBMS } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, tap, type ScriptStep } from '../core/characterization/harness.ts';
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

describe('an LN let go early', () => {
  // At BPM 240: a long note on 11 from 1 s to 2 s, one on 12 at 1.8125 s, and a last note on 11 at 3 s.
  const longNote = parseBMS(
    [
      '#BPM 240',
      '#RANK 2',
      '#TOTAL 200',
      '#WAV01 a.wav',
      '#00151:01',
      '#00251:01',
      `#00112:${'00'.repeat(13)}010000`,
      '#00311:01',
    ].join('\n'),
  );
  const play = async (beatorajaRules: '0.8.9' | '0.9.0', script: ScriptStep[], laneModeExtension = '.bms') => {
    const { replay } = await observePlay({
      driver: 'manual',
      chart: longNote,
      options: { judgeRuleset: 'beatoraja', gauge: 'GROOVE', beatorajaRules, laneModeExtension },
      script: [{ atMs: 1000, down: ['11'] }, ...script],
    });
    const recorded = parseReplay(serializeReplay(replay!));
    expect(recorded.play.beatorajaRules).toBe(beatorajaRules);
    // The play and its replay agree, each by the rules it names.
    const simulated = simulateReplay(recorded, { ruleset: 'beatoraja' });
    const native = recorded.results!.native!;
    expect(simulated.judge).toEqual(native.judge);
    expect(simulated).toMatchObject({ fast: native.fast, slow: native.slow, maxCombo: native.maxCombo });
    return { recorded, judge: native.judge, fast: native.fast, maxCombo: native.maxCombo };
  };

  // 150 ms before the tail: a GOOD against beatoraja's long-note-end windows.
  const letGo: ScriptStep = { atMs: 1850, up: ['11'] };
  const pressedAgain: ScriptStep[] = [letGo, { atMs: 1900, down: ['11'] }, { atMs: 2050, up: ['11'] }];

  test('is judged by the release under either release', async () => {
    for (const rules of ['0.8.9', '0.9.0'] as const) {
      const { judge, fast } = await play(rules, [letGo]);
      expect(judge).toMatchObject({ pgreat: 0, good: 1, bad: 0 });
      expect(fast).toBe(1);
    }
  });

  test('keeps the judgment of its head when it is pressed again before the tail, since 0.9.0', async () => {
    const { recorded, judge } = await play('0.9.0', pressedAgain);
    expect(judge).toMatchObject({ pgreat: 1, good: 0 });
    // By 0.8.9 the release settled it, and the press was one of its own.
    expect((await play('0.8.9', pressedAgain)).judge).toMatchObject({ pgreat: 0, good: 1 });
    expect(simulateReplay(legacy(recorded), { ruleset: 'beatoraja' }).judge).toMatchObject({ pgreat: 0, good: 1 });
  });

  test('is judged when its tail passes, after what was judged in between', async () => {
    // A BAD on 12 between the release and the tail breaks the combo the long note would have started.
    const released: ScriptStep = { atMs: 1880, up: ['11'] };
    const script = [released, ...tap(1905, '12', 40), ...tap(3000, '11')];
    const current = await play('0.9.0', script);
    expect(current.judge).toMatchObject({ pgreat: 1, good: 1, bad: 1 });
    expect(current.maxCombo).toBe(2);
    expect((await play('0.8.9', script)).maxCombo).toBe(1);
  });

  test('is a BAD at the tail when its margin has not run out by then, since 0.9.0', async () => {
    // Nine keys give a BAD release 0.2 s; the tail comes first.
    const script: ScriptStep[] = [{ atMs: 1820, up: ['11'] }];
    const judged = async (rules: '0.8.9' | '0.9.0') => (await play(rules, script, '.pms')).judge;
    expect(await judged('0.9.0')).toMatchObject({ pgreat: 0, bad: 1 });
    expect(await judged('0.8.9')).toMatchObject({ pgreat: 1, bad: 0 });
  });

  test('settles at once when the replay has another note inside it or at its tail', async () => {
    // At BPM 240, a long note on 11 from 1 s to 2 s. Its tap at 3 s is moved to the tail, or 62.5 ms before it: a replay
    // can hold such a note where the chart leaves it out.
    const spaced = parseBMS(
      ['#BPM 240', '#RANK 2', '#TOTAL 200', '#WAV01 a.wav', '#00151:01', '#00251:01', '#00311:01'].join('\n'),
    );
    for (const tapMs of [2000, 1937.5]) {
      // The release 100 ms before the tail is a GREAT, and the press after it a PGREAT on the tap.
      const { replay } = await observePlay({
        driver: 'manual',
        chart: spaced,
        options: { judgeRuleset: 'beatoraja', gauge: 'GROOVE' },
        script: [
          { atMs: 1000, down: ['11'] },
          { atMs: 1900, up: ['11'] },
          { atMs: tapMs, down: ['11'] },
          { atMs: tapMs + 50, up: ['11'] },
        ],
      });
      const recorded = parseReplay(serializeReplay(replay!));
      expect(recorded.play.beatorajaRules).toBe('0.9.0');
      const taps = recorded.chart.notes.filter((note) => note.type !== 'long');
      expect(taps).toHaveLength(1);
      const overlapping: BeMusicReplay = {
        ...recorded,
        chart: {
          ...recorded.chart,
          notes: recorded.chart.notes.map((note) => (note === taps[0] ? { ...note, timeUs: tapMs * 1000 } : note)),
        },
      };
      expect(simulateReplay(overlapping, { ruleset: 'beatoraja' }).judge).toMatchObject({
        pgreat: 1,
        great: 1,
        good: 0,
        bad: 0,
        poor: 0,
        emptyPoor: 0,
      });
      // Without the tap in the way, that press takes the long note back.
      expect(simulateReplay(recorded, { ruleset: 'beatoraja' }).judge).toMatchObject({ great: 0 });
    }
  });
});
