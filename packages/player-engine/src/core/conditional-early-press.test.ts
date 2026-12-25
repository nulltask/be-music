import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { parseReplay, serializeReplay, simulateReplay } from '../replay/index.ts';
import { observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * Presses just before a `#CONDITIONAL` block picks its branch: at BPM 240 a measure lasts one second, and the block
 * is at measure 2. Judging the replay again gives what the play gave.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;

async function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: (typeof RULESETS)[number],
  options: Partial<PlayerOptions> = {},
) {
  const source = parseBMS(['#BPM 240', '#RANK 3', '#WAV01 a.wav', '#WAV02 b.wav', ...lines].join('\n'));
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'manual',
    chart,
    options: { ...options, conditionalChart, judgeRuleset },
    script,
  });
  const summary = played.summary!;
  const counts = {
    pgreat: summary.perfect,
    great: summary.great,
    good: summary.good,
    bad: summary.bad,
    poor: summary.poor,
    emptyPoor: summary.emptyPoor ?? 0,
  };
  const replay = parseReplay(serializeReplay(played.replay!));
  const simulated = simulateReplay(replay, { ruleset: judgeRuleset });
  expect(simulated.judge).toMatchObject(counts);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  return { counts, judges: played.judges, audio: played.audio };
}

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
/** The condition holds: the branch puts its notes on lane 11 from the block on. */
const taken = (...notes: string[]) => ['#CONDITIONAL 2', '#WHEN COMBO>=0', ...notes, '#DEFAULT', '#ENDCONDITIONAL'];

describe.each(RULESETS)('a press just before a block under %s', (ruleset) => {
  test('hits the note of the branch taken, at the time it was made', async () => {
    const { counts, judges, audio } = await play(taken('#00211:02'), tap(1985, '11', 5), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
    expect(judges.at(-1)).toContain('PERFECT combo=1 ch=11 delta=-15');
    // The note sounds once, with the press.
    const sounds = audio.filter((line) => line.includes('11:02'));
    expect(sounds).toHaveLength(1);
    expect(Number.parseFloat(sounds[0]!)).toBeLessThan(2000);
  });

  test('is harmless when its branch is not taken', async () => {
    const lines = ['#CONDITIONAL 2', '#WHEN COMBO>=9', '#00211:02', '#DEFAULT', '#ENDCONDITIONAL', '#00412:01'];
    const { counts } = await play(lines, [...tap(1985, '11', 5), ...tap(4000, '12', 50)], ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });

  test('judges a note in play at once when that note is the one it resolves against', async () => {
    // 1.875 s on the lane, and the branch's note at 2 s.
    const lines = ['#00111:0000000000000001', ...taken('#00211:02')];
    const { counts, judges } = await play(lines, [...tap(1880, '11', 30), ...tap(1985, '11', 45)], ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    expect(judges[1]).toMatch(/^1880/);
  });

  test('keeps the order of the presses on its lane', async () => {
    // Notes at 2 s and 2.0625 s.
    const lines = taken('#00211:02020000000000000000000000000000');
    const { counts } = await play(lines, [...tap(1970, '11', 10), ...tap(1995, '11', 45)], ruleset);
    expect(counts.pgreat + counts.great + counts.good).toBe(2);
    expect(counts.poor + counts.emptyPoor).toBe(0);
  });

  test('starts a long note of the branch and holds it to its end', async () => {
    const lines = ['#LNTYPE 1', ...taken('#00251:02000200')];
    const { counts } = await play(lines, tap(1985, '11', 515), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });

  test('lets go of that long note when the key came up before the block', async () => {
    const lines = ['#LNTYPE 1', ...taken('#00251:02000200')];
    const { counts } = await play(lines, tap(1985, '11', 7), ruleset);
    expect(counts.pgreat).toBe(0);
    expect(counts.bad + counts.poor).toBe(1);
  });

  test('takes the lane of the note the branch brings under ANY KEY', async () => {
    const { counts } = await play(taken('#00211:02'), tap(1985, '15', 45), ruleset, { anyKey: true });
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });
});

test('an LR2 BAD goes on to the note of the branch taken', async () => {
  // The press is 154 ms late for the note at 1.75 s and 96 ms early for the branch's at 2 s.
  const lines = ['#00111:00000001', ...taken('#00211:02')];
  const { counts } = await play(lines, tap(1904, '11', 36), 'lr2');
  expect(counts).toEqual({ ...NONE, bad: 1, good: 1 });
});
