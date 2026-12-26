import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { recordPlayFromSummary } from '../../records/best-record.ts';
import { createCourseReplay, simulateCourseReplay, type ReplayCourseInfo } from '../../replay/course.ts';
import {
  parseReplay,
  serializeReplay,
  simulateReplay,
  type BeMusicReplay,
  type ReplayRulesetResult,
} from '../../replay/index.ts';
import { resolveRulesetResultMissCount } from '../../replay/result-lamp.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type ScriptStep } from './harness.ts';

/**
 * What a play of a chart with `#CONDITIONAL` blocks counts when the branch taken holds more or fewer notes than its
 * `#DEFAULT` branch: the note count stays the chart's with its `#DEFAULT` branches, and the notes the play left unjudged
 * are those of the branches it played. Live play and re-judging agree on every figure.
 */

/** Notes at 1 s and 2 s, a block at 3 s whose `#WHEN` branch always holds, and the lines of `after`. */
function chartWith(taken: readonly string[], defaults: readonly string[], after: readonly string[] = ['#00511:01']) {
  const source = [
    '#PLAYER 1',
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    '#WAV01 a.wav',
    '#00111:01',
    '#00211:01',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    ...taken,
    '#DEFAULT',
    ...defaults,
    '#ENDCONDITIONAL',
    ...after,
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

/** The branch taken has three notes more than the default's: seven notes on a chart that counts four. */
const LONGER = [['#00311:01010101'], ['#00311:01']] as const;
/** The branch taken has three notes fewer: four notes on a chart that counts seven. */
const SHORTER = [['#00311:01'], ['#00311:01010101']] as const;

type JudgeRuleset = 'lr2' | 'beatoraja' | 'plugout';

async function play(
  chartSource: ReturnType<typeof chartWith>,
  judgeRuleset: JudgeRuleset,
  script: readonly ScriptStep[],
  options: PlayerOptions = {},
) {
  const { chart, randomDraws, conditionalChart } = chartSource;
  const observed = await observePlay({
    driver: 'manual',
    chart,
    script: [...script].sort((left, right) => left.atMs - right.atMs),
    options: { judgeRuleset, randomDraws, conditionalChart, ...options },
  });
  const summary = observed.summary!;
  // The replay as a host stores it and reads it back.
  const replay = parseReplay(serializeReplay(observed.replay!));
  const native = replay.results!.native!;
  const rejudged = simulateReplay(replay, { ruleset: judgeRuleset });
  expect(figuresOf(rejudged)).toEqual(figuresOf(native));
  const missCount = resolveRulesetResultMissCount(native);
  expect(resolveRulesetResultMissCount(rejudged)).toBe(missCount);
  expect(recordPlayFromSummary(summary, native.maxCombo, judgeRuleset).missCount).toBe(missCount);
  return { summary, replay, native, rejudged, missCount };
}

/** The figures of a result that live play and re-judging must agree on: all but the ruleset's label. */
function figuresOf(result: ReplayRulesetResult): Omit<ReplayRulesetResult, 'ruleset'> {
  const { ruleset: _ruleset, ...figures } = result;
  return figures;
}

const taps = (...times: readonly number[]): ScriptStep[] => times.flatMap((atMs) => tap(atMs, '11'));
const escapeAt = (atMs: number): ScriptStep => command(atMs, { kind: 'interrupt', reason: 'escape' });

describe("plugout's AUTO SCRATCH", () => {
  test('takes only the scratch notes of the #DEFAULT branches out of the note count', async () => {
    const taken = await play(chartWith(['#00316:0101'], [], []), 'plugout', taps(1000, 2000), { autoScratch: true });
    expect(taken.summary).toMatchObject({ total: 2, perfect: 2, score: 100000 });
    const replaced = await play(chartWith([], ['#00316:0101'], []), 'plugout', taps(1000, 2000), { autoScratch: true });
    expect(replaced.summary).toMatchObject({ total: 2, perfect: 2, score: 100000 });
  });

  test('counts the 2P side of a two-player play the same way', async () => {
    const { summary, replay } = await play(chartWith(['#00316:0101'], [], []), 'plugout', taps(1000, 2000), {
      autoScratch: true,
      autoScratch2P: true,
      battleMode: 'TWO-PLAYER',
    });
    expect(summary.total).toBe(2);
    expect(summary.secondPlayer).toMatchObject({ total: 2 });
    const second = simulateReplay(replay, { ruleset: 'plugout', player: 2 });
    expect(figuresOf(second)).toEqual(figuresOf(replay.results!.secondPlayer!));
  });
});

test("LR2's money score stops at its maximum when a longer branch gives more hits than notes counted", async () => {
  const { native, rejudged } = await play(chartWith(...LONGER), 'lr2', taps(1000, 2000, 3000, 3250, 5000));
  expect(native).toMatchObject({ noteCount: 4, judge: { pgreat: 5, poor: 2 }, score: 200000 });
  expect(rejudged.score).toBe(200000);
});

describe.each(['lr2', 'beatoraja'] as const)('the BP of a branch under %s', (judgeRuleset) => {
  test('a shorter branch played to its end leaves no note unjudged', async () => {
    const full = await play(chartWith(...SHORTER), judgeRuleset, taps(1000, 2000, 3000, 5000));
    expect(full.summary).toMatchObject({ total: 7, perfect: 4 });
    expect(full.missCount).toBe(0);
    const missed = await play(chartWith(...SHORTER), judgeRuleset, taps(1000, 2000, 3000));
    expect(missed.summary).toMatchObject({ total: 7, perfect: 3, poor: 1 });
    expect(missed.missCount).toBe(1);
  });

  test('a longer branch counts each note missed once', async () => {
    const { missCount } = await play(chartWith(...LONGER), judgeRuleset, taps(1000, 2000, 3000, 3250, 5000));
    expect(missCount).toBe(2);
  });

  test('a play given up counts the notes left of the branch taken', async () => {
    // Three of the longer branch's notes and the last note are left.
    const longer = await play(chartWith(...LONGER), judgeRuleset, [...taps(1000, 2000, 3000), escapeAt(3100)]);
    expect(longer.missCount).toBe(4);
    const shorter = await play(chartWith(...SHORTER), judgeRuleset, [...taps(1000, 2000, 3000), escapeAt(3500)]);
    expect(shorter.missCount).toBe(1);
  });

  test('a play given up before a block counts its #DEFAULT branch', async () => {
    const { summary, missCount } = await play(chartWith(...LONGER), judgeRuleset, [
      ...taps(1000, 2000),
      escapeAt(2300),
    ]);
    expect(summary).toMatchObject({ total: 4, perfect: 2 });
    expect(missCount).toBe(2);
  });

  test('a #DEFAULT note judged just before its block stays in the count beside the branch taken', async () => {
    const chart = chartWith(['#00312:01', '#00313:01', '#00314:01'], ['#00351:0101'], ['#00511:01']);
    const { summary, missCount } = await play(chart, judgeRuleset, [...taps(1000, 2000), ...tap(2990, '11', 510)]);
    expect(summary).toMatchObject({ perfect: 3, poor: 4, playedNoteCount: 7 });
    expect(missCount).toBe(4);
  });

  test('a charge note of the branch counts its head and its tail', async () => {
    const chart = chartWith(['#00351:0101'], ['#00311:01'], ['#LNMODE 2']);
    const { missCount } = await play(chart, judgeRuleset, [...taps(1000, 2000), escapeAt(3050)]);
    expect(missCount).toBe(2);
  });
});

describe.each(['lr2', 'beatoraja'] as const)(
  'a %s course with a stage whose branch differs from #DEFAULT',
  (ruleset) => {
    const COURSE: ReplayCourseInfo = { name: 'Conditional course', kind: 'grade', constraints: [], trophies: [] };

    /** A one-stage course run of `script`, as the run records it and re-judged. */
    async function course(chart: ReturnType<typeof chartWith>, script: readonly ScriptStep[]) {
      const { replay } = await play(chart, ruleset, script, { course: { kind: 'grade' } });
      const run = createCourseReplay({ course: COURSE, stages: [{ played: true, replay: replay as BeMusicReplay }] });
      const native = run.results!.native!;
      const rejudged = simulateCourseReplay(run, { ruleset });
      for (const result of [native, rejudged]) expect(result.stagesPlayed).toBe(1);
      const { ruleset: _native, stages: _nativeStages, ...expected } = native;
      expect(rejudged).toMatchObject(expected);
      return native;
    }

    test('clears with a miss when it was played to its end', async () => {
      const shorter = await course(chartWith(...SHORTER), taps(1000, 2000, 3000));
      expect(shorter).toMatchObject({ gauge: { cleared: true }, lamp: 'NORMAL', missCount: 1 });
      const longer = await course(chartWith(...LONGER), taps(1000, 2000, 3000, 3250, 3500, 5000));
      expect(longer).toMatchObject({ gauge: { cleared: true }, lamp: 'NORMAL', missCount: 1 });
    });

    test('fails when it was given up, though the judgments reach the note count', async () => {
      const { lamp, gauge, missCount } = await course(chartWith(...LONGER), [
        ...taps(1000, 2000, 3000, 3250),
        escapeAt(3400),
      ]);
      expect(lamp).toBe('FAILED');
      expect(gauge.cleared).toBe(false);
      expect(missCount).toBe(3);
    });
  },
);

test('a host that plays the #DEFAULT content on its own records it without branch tags', async () => {
  const { chart } = resolvePlayChart(
    parseChart(
      '#BPM 240\n#WAV01 a.wav\n#00111:01\n#CONDITIONAL 2\n#WHEN MISS>0\n#00311:01\n#DEFAULT\n#00312:01\n#ENDCONDITIONAL',
      'bms',
    ),
    { conditionalBranches: true },
  );
  const { replay } = await observePlay({ driver: 'manual', chart, options: { judgeRuleset: 'lr2' } });
  const { conditionalBlocks, notes } = parseReplay(serializeReplay(replay!)).chart;
  expect(conditionalBlocks).toBeUndefined();
  expect(notes.map((note) => [note.channel, note.conditional])).toEqual([
    ['11', undefined],
    ['12', undefined],
  ]);
});
