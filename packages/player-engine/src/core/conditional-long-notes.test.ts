import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { verifyReplayChart } from '../replay/chart-verification.ts';
import { parseReplay, serializeReplay, simulateReplay } from '../replay/index.ts';
import { observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * What a `#CONDITIONAL` block does to the notes around it when the branch taken changes the tempo: at BPM 240 a measure
 * lasts one second, and the block at measure 2 changes the BPM from there.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
const TEMPO_BLOCK = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00208:01', '#DEFAULT', '#ENDCONDITIONAL'];
/** A second block with a tempo change, so the choices need a live clock. */
const SECOND_BLOCK = ['#CONDITIONAL 6', '#WHEN COMBO>=0', '#00608:01', '#DEFAULT', '#ENDCONDITIONAL', '#00712:01'];

async function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: (typeof RULESETS)[number] = 'lr2',
  driver: 'manual' | 'auto' = 'manual',
  options: Partial<PlayerOptions> = {},
) {
  const source = parseBMS(['#BPM 240', '#WAV01 a.wav', ...lines].join('\n'));
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver,
    chart,
    options: { ...options, conditionalChart, judgeRuleset },
    script,
  });
  const summary = played.summary!;
  const replay = parseReplay(serializeReplay(played.replay!));
  // Judging the replay again gives what the play gave.
  const simulated = simulateReplay(replay, { ruleset: judgeRuleset });
  expect(simulated.judge).toMatchObject({
    pgreat: summary.perfect,
    great: summary.great,
    good: summary.good,
    bad: summary.bad,
    poor: summary.poor,
    emptyPoor: summary.emptyPoor ?? 0,
  });
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
  expect(verifyReplayChart(replay, document)).toEqual({ status: 'verified' });
  return { summary, replay };
}

describe('a long note held into a tempo change', () => {
  /** An LN from measure 1 to measure 3 and a tap after it. */
  const held = (bpm: number, more: readonly string[] = []) => [
    '#LNTYPE 1',
    `#BPM01 ${bpm}`,
    '#00151:01',
    '#00351:01',
    ...TEMPO_BLOCK,
    '#00412:01',
    ...more,
  ];

  describe.each([
    ['one block', []],
    ['two blocks', SECOND_BLOCK],
  ] as const)('%s', (_name, more) => {
    test.each([
      [240, 3],
      [120, 4],
      [480, 2.5],
    ])('at BPM %d ends at %d s', async (bpm, end) => {
      for (const ruleset of RULESETS) {
        const { summary, replay } = await play(held(bpm, more), tap(1000, '11', (end - 1) * 1000 + 20), ruleset);
        expect(summary).toMatchObject({ perfect: 1, bad: 0 });
        const long = replay.chart.notes.filter((note) => note.type === 'long');
        // The replay keeps the tail of the default branches for the fingerprint beside the tail played.
        expect(long).toEqual([expect.objectContaining({ timeUs: 1_000_000, endTimeUs: 3_000_000 })]);
        expect(long[0]!.playedEndTimeUs).toBe(end === 3 ? undefined : end * 1e6);
      }
    });

    test('is a BAD when let go at the tail of the default tempo', async () => {
      for (const ruleset of RULESETS) {
        const { summary } = await play(held(120, more), tap(1000, '11', 2000), ruleset);
        expect(summary).toMatchObject({ perfect: 0, bad: 1 });
      }
    });

    test.each([2, 3])('LNMODE %d judges its tail at the new time', async (mode) => {
      for (const ruleset of RULESETS) {
        const lines = [`#LNMODE ${mode}`, ...held(120, more)];
        const { summary } = await play(lines, tap(1000, '11', 3000), ruleset);
        expect(summary).toMatchObject({ perfect: 2, bad: 0 });
      }
    });
  });

  test('AUTO and AUTO SCRATCH complete it at the new time', async () => {
    const lines = held(120).map((line) => line.replace('51:01', '56:01'));
    const auto = await play(lines, [], 'lr2', 'auto');
    expect(auto.summary).toMatchObject({ perfect: 2, poor: 0 });
    const scratch = await play(lines, tap(6000, '12'), 'lr2', 'manual', { autoScratch: true });
    expect(scratch.summary).toMatchObject({ perfect: 2, poor: 0 });
  });

  test('a measure length of the branch moves the tail', async () => {
    const lines = [
      '#LNTYPE 1',
      '#00151:01',
      '#00351:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#00202:0.5',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00412:01',
    ];
    const { summary, replay } = await play(lines, tap(1000, '11', 1520));
    expect(summary).toMatchObject({ perfect: 1, bad: 0 });
    expect(replay.chart.notes.find((note) => note.type === 'long')?.playedEndTimeUs).toBe(2_500_000);
  });
});

describe('the notes around a tempo change', () => {
  /** Two choices, so the first needs a live clock. */
  const change = (branch: readonly string[], fallback: readonly string[]) => [
    '#BPM01 120',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    ...branch,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
    ...SECOND_BLOCK,
  ];

  test('mines the branch brings sooner go off on a key held through them', async () => {
    // The mine is at 3 s on the default clock and at 2.5 s on the branch's.
    const lines = change(['#002D1:00ZZ'], ['#00208:01']);
    const script = [...tap(2100, '11', 800), ...tap(8000, '12')];
    expect((await play(lines, script)).summary).toMatchObject({ perfect: 1, poor: 1, emptyPoor: 0 });
  });

  test('a shared note judged before the block stays where it was judged', async () => {
    // Lane 11 at 2 s, and lane 12 at 2.125 s, which the branch moves to 2.25 s. The last note goes by.
    const lines = ['#RANK 3', '#00211:01', '#00212:0001000000000000', ...change(['#00208:01'], [])];
    for (const ruleset of RULESETS) {
      const { summary } = await play(lines, [...tap(1990, '11'), ...tap(1995, '12')], ruleset);
      expect(summary).toMatchObject({ perfect: 1, bad: 1, poor: 1, emptyPoor: 0 });
    }
  });
});

describe('the notes an empty POOR is measured against', () => {
  test('move with the tempo of the branch', async () => {
    // The tap at measure 4 is at 4 s on the default clock and at 6 s once the BPM is 120.
    const lines = ['#BPM01 120', '#00112:01', ...TEMPO_BLOCK, '#00414:01'];
    for (const ruleset of RULESETS) {
      expect((await play(lines, tap(3600, '14'), ruleset)).summary.emptyPoor ?? 0).toBe(0);
      expect((await play(lines, tap(5600, '14'), ruleset)).summary.emptyPoor).toBe(1);
    }
  });

  test('leave out the branch a block did not take', async () => {
    const lines = [
      '#00112:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=99',
      '#00414:01',
      '#DEFAULT',
      '#00413:01',
      '#ENDCONDITIONAL',
    ];
    for (const ruleset of RULESETS) {
      expect((await play(lines, tap(3600, '14'), ruleset)).summary.emptyPoor ?? 0).toBe(0);
      expect((await play(lines, tap(3600, '13'), ruleset)).summary.emptyPoor).toBe(1);
    }
  });
});

describe('a judged FREE ZONE', () => {
  test.each([
    [240, [2.5, 3, 3.5]],
    [120, [3, 4, 5]],
    [480, [2.25, 2.5, 2.75]],
  ] as const)('held into a change to BPM %d is judged at its new end', async (bpm, inner) => {
    const lines = [`#BPM01 ${bpm}`, '#001SG:0001', '#00216:0001', '#00316:0101', '#004SG:01', ...TEMPO_BLOCK];
    for (const ruleset of RULESETS) {
      const all = inner.flatMap((seconds) => tap(seconds * 1000, '16'));
      expect((await play(lines, all, ruleset)).summary).toMatchObject({ perfect: 1, great: 0, poor: 0 });
      expect((await play(lines, all.slice(0, 2), ruleset)).summary).toMatchObject({ perfect: 0, great: 1, poor: 0 });
    }
  });

  test('gathers the inner notes of its own branch', async () => {
    const zone = ['#004SG:01', '#00416:0001', '#00516:01', '#006SG:01'];
    const lines = ['#CONDITIONAL 2', '#WHEN COMBO>=0', ...zone, '#DEFAULT', ...zone, '#ENDCONDITIONAL'];
    for (const ruleset of RULESETS) {
      expect((await play(lines, tap(4500, '16'), ruleset)).summary).toMatchObject({ perfect: 0, great: 1, poor: 0 });
      const both = [...tap(4500, '16'), ...tap(5000, '16')];
      expect((await play(lines, both, ruleset)).summary).toMatchObject({ perfect: 1, great: 0, poor: 0 });
    }
  });
});
