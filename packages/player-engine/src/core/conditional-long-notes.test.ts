import { describe, expect, test } from 'vite-plus/test';
import { playConditional } from './characterization/conditional.ts';
import { tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';

/*
 * What a `#CONDITIONAL` block does to the notes around it when the branch taken changes the tempo: at BPM 240 a measure
 * lasts one second, and the block at measure 2 changes the BPM from there.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
const TEMPO_BLOCK = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00208:01', '#DEFAULT', '#ENDCONDITIONAL'];
/** A second block with a tempo change, so the choices need a live clock. */
const SECOND_BLOCK = ['#CONDITIONAL 6', '#WHEN COMBO>=0', '#00608:01', '#DEFAULT', '#ENDCONDITIONAL', '#00712:01'];

function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: (typeof RULESETS)[number] = 'lr2',
  driver: 'manual' | 'auto' = 'manual',
  options: Partial<PlayerOptions> = {},
) {
  return playConditional({ lines, script, judgeRuleset, driver, options });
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

describe('a long note that ended before the block', () => {
  // From 1 s to 2.5 s. The branch taken at 4 s has an object at 2 s, where the long note would end without the block.
  const lines = [
    '#LNTYPE 1',
    '#00151:01',
    '#00251:0001',
    '#CONDITIONAL 4',
    '#WHEN COMBO>=0',
    '#00251:0100',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00512:01',
  ];

  test.each([
    ['held to its end', tap(1000, '11', 1500), { perfect: 1 }],
    ['left alone', [], { perfect: 0 }],
  ] as const)('keeps the end it was played to, %s', async (_name, script, expected) => {
    for (const ruleset of RULESETS) {
      const { summary, replay } = await play(lines, [...script], ruleset);
      expect(summary).toMatchObject(expected);
      const long = replay.chart.notes.find((note) => note.type === 'long')!;
      expect(long).toMatchObject({ timeUs: 1_000_000, endTimeUs: 2_500_000 });
      expect(long.playedEndTimeUs).toBeUndefined();
    }
  });
});

test('a long note held into a block whose branch has its end earlier ends at the block', async () => {
  // From 1 s to 5 s. The branch taken at 4 s has an object at 2 s, which the play has passed by then.
  const lines = [
    '#LNTYPE 1',
    '#00151:01',
    '#00551:01',
    '#00212:0001',
    '#00313:01',
    '#CONDITIONAL 4',
    '#WHEN COMBO>=0',
    '#00251:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00712:01',
  ];
  for (const ruleset of RULESETS) {
    // The note at 2.5 s is hit and the one at 3 s missed before the long note is judged.
    const { summary, replay } = await play(lines, [...tap(1000, '11', 4500), ...tap(2500, '12')], ruleset);
    expect(summary).toMatchObject({ perfect: 2, maxCombo: 1 });
    const long = replay.chart.notes.find((note) => note.type === 'long')!;
    expect(long).toMatchObject({ timeUs: 1_000_000, endTimeUs: 5_000_000, playedEndTimeUs: 4_000_000 });
  }
});

describe('a long note let go just before a tempo change', () => {
  // From 2 s to 2.125 s, let go at 1.992 s. The branch moves the tail to 2.25 s.
  const lines = [
    '#BPM01 120',
    '#LNTYPE 1',
    '#00251:0101000000000000',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    '#00208:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00414:01',
  ];
  const script = tap(1960, '11', 32);

  test.each([
    ['lr2', { bad: 1, good: 0 }],
    ['beatoraja', { bad: 0, good: 1 }],
  ] as const)('keeps the tail it was judged against under %s', async (ruleset, expected) => {
    const { counts, replay } = await play(lines, script, ruleset);
    expect(counts).toMatchObject(expected);
    const long = replay.chart.notes.find((note) => note.type === 'long')!;
    expect(long).toMatchObject({ timeUs: 2_000_000, endTimeUs: 2_125_000 });
    expect(long.playedEndTimeUs).toBeUndefined();
  });

  test('resumes when it is pressed again before that tail under beatoraja', async () => {
    const head = tap(1985, '11', 7);
    expect((await play(lines, head, 'beatoraja')).counts).toMatchObject({ pgreat: 0, good: 1 });
    // Before the branch and after it.
    for (const again of [1995, 2050]) {
      const { counts } = await play(lines, [...head, ...tap(again, '11', 400)], 'beatoraja');
      expect(counts).toMatchObject({ pgreat: 1, good: 0, bad: 0 });
    }
  });

  test('stops a Hell Charge note there too', async () => {
    for (const ruleset of RULESETS) await play(['#LNMODE 3', ...lines], script, ruleset);
  });

  test.each(['#LNMODE 2', '#LNMODE 3'])('keeps the tail of a 9 KEY charge note in its margin: %s', async (mode) => {
    // From 1 s to 3 s, let go at 1.95 s. Within the 200 ms that beatoraja gives to press a 9 KEY lane again, the branch
    // moves the tail to 2.12 s, near enough to the release for a GOOD.
    const keys = ['12', '13', '14', '15', '16', '17', '18', '19'].map((channel) => `#004${channel}:01`);
    const charge = [
      '#PLAYER 3',
      mode,
      '#BPM01 2000',
      '#LNTYPE 1',
      '#00151:01',
      '#00351:01',
      ...lines.slice(3),
      ...keys,
    ];
    const early = tap(1000, '11', 950);
    const again = { never: [], shortly: tap(2050, '11', 30), untilTheTail: tap(2050, '11', 950) };
    for (const ruleset of RULESETS) {
      const pgreats: Record<string, number> = {};
      for (const [pressed, steps] of Object.entries(again)) {
        const { counts, replay } = await play(charge, [...early, ...steps], ruleset);
        expect(counts.good).toBe(0);
        pgreats[pressed] = counts.pgreat;
        const long = replay.chart.notes.find((note) => note.type === 'long')!;
        expect(long).toMatchObject({ timeUs: 1_000_000, endTimeUs: 3_000_000 });
        expect(long.playedEndTimeUs).toBeUndefined();
      }
      expect(pgreats).toEqual({ never: 1, shortly: 1, untilTheTail: ruleset === 'beatoraja' ? 2 : 1 });
    }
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

  test('a default note before its own block is played, though the block then takes another branch', async () => {
    // Lane 11 at measure 3 goes from 3 s to 4 s; its block at measure 4 picks after it.
    const own = ['#CONDITIONAL 4', '#WHEN COMBO>=0', '#00513:01', '#DEFAULT', '#00311:01', '#ENDCONDITIONAL'];
    const { summary, replay } = await play(
      [...change(['#00208:01'], []), ...own],
      [...tap(4000, '11'), ...tap(8000, '13')],
    );
    expect(summary).toMatchObject({ perfect: 2, poor: 1 });
    expect(replay.chart.conditionalBlocks?.map(({ branch }) => branch)).toContain(0);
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

  describe.each(RULESETS)('over a block that picks its inner notes, under %s', (ruleset) => {
    /** A zone from measure 1 to measure 3, and the block at measure 2 inside it. */
    const over = (branch: readonly string[], fallback: readonly string[], condition = 'COMBO>=0') => [
      '#001SG:01',
      '#CONDITIONAL 2',
      `#WHEN ${condition}`,
      ...branch,
      '#DEFAULT',
      ...fallback,
      '#ENDCONDITIONAL',
      '#003SG:01',
      '#00412:01',
    ];
    const zone = (perfect: number, great: number) => ({ perfect: perfect + 1, great, poor: 0 });
    const last = tap(4000, '12');

    test('needs the inner notes of the branch taken only', async () => {
      const lines = over(['#00216:0001'], ['#00216:01010101']);
      expect((await play(lines, [...tap(2500, '16'), ...last], ruleset)).summary).toMatchObject(zone(1, 0));
      expect((await play(lines, [...tap(1500, '16'), ...last], ruleset)).summary).toMatchObject(zone(0, 1));
    });

    test('needs a press alone when the branch taken holds none', async () => {
      const script = [...tap(1500, '16'), ...last];
      expect((await play(over([], ['#00216:01']), script, ruleset)).summary).toMatchObject(zone(1, 0));
      const untaken = over(['#00216:01'], [], 'COMBO>=99');
      expect((await play(untaken, script, ruleset)).summary).toMatchObject(zone(1, 0));
    });

    test('counts a press just before the block for the inner note of the branch taken, sounded once', async () => {
      const script = [...tap(1985, '16'), ...last];
      for (const lines of [over(['#00216:02'], []), over(['#00216:02'], ['#00216:01'])]) {
        const { summary, audio } = await play(lines, script, ruleset);
        expect(summary).toMatchObject(zone(1, 0));
        expect(audio.filter((line) => line.includes('16:0'))).toHaveLength(1);
      }
      // The default's note leaves with its branch.
      const left = await play(over(['#00216:0001'], ['#00216:01']), script, ruleset);
      expect(left.summary).toMatchObject(zone(0, 1));
    });
  });
});
