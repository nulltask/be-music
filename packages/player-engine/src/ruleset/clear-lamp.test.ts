import { describe, expect, it } from 'vite-plus/test';
import {
  betterClearLamp,
  CLEAR_LAMPS,
  clearLampAtRank,
  clearLampOrder,
  clearLampRank,
  compareClearLampRanks,
  compareClearLamps,
  isClearLamp,
  isFullCombo,
  reachesFullCombo,
  resolveClearLamp,
  resolveCourseClearLamp,
  resolveMissCount,
  topClearLamp,
  type CourseClearLampFacts,
} from './clear-lamp.ts';

const score = (perfect: number, great: number, good: number, total = 100) => ({ total, perfect, great, good });

describe('clear lamp ranks', () => {
  it('keeps the stored ranks of the lamps that predate LIGHT ASSIST EASY, which is appended as 10', () => {
    expect(CLEAR_LAMPS.map(clearLampRank)).toEqual([0, 1, 2, 10, 3, 4, 5, 6, 7, 8, 9]);
    expect(clearLampRank('FAILED')).toBe(1);
    expect(clearLampRank('ASSIST_EASY')).toBe(2);
    expect(clearLampRank('EASY')).toBe(3);
    expect(clearLampRank('MAX')).toBe(9);
    expect(clearLampRank('LIGHT_ASSIST_EASY')).toBe(10);
    expect(clearLampRank('SUPER' as never)).toBe(0);
  });

  it('reads a rank back as its lamp', () => {
    expect(CLEAR_LAMPS.every((lamp) => clearLampAtRank(clearLampRank(lamp)) === lamp)).toBe(true);
    expect(clearLampAtRank(10)).toBe('LIGHT_ASSIST_EASY');
    expect(clearLampAtRank(11)).toBeUndefined();
    expect(clearLampAtRank(-1)).toBeUndefined();
    expect(clearLampAtRank(1.5)).toBeUndefined();
  });

  it('orders LIGHT ASSIST EASY between ASSIST EASY and EASY, by lamp and by stored rank', () => {
    expect(CLEAR_LAMPS.map(clearLampOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(compareClearLamps('LIGHT_ASSIST_EASY', 'ASSIST_EASY')).toBeGreaterThan(0);
    expect(compareClearLamps('LIGHT_ASSIST_EASY', 'EASY')).toBeLessThan(0);
    expect(compareClearLamps('HARD', 'HARD')).toBe(0);
    expect(compareClearLampRanks(10, 9)).toBeLessThan(0);
    expect(compareClearLampRanks(10, 2)).toBeGreaterThan(0);
    expect(compareClearLampRanks(10, 3)).toBeLessThan(0);
    expect(compareClearLampRanks(99, 0)).toBe(0);
    expect(betterClearLamp('LIGHT_ASSIST_EASY', 'EASY')).toBe('EASY');
    expect(betterClearLamp('LIGHT_ASSIST_EASY', 'ASSIST_EASY')).toBe('LIGHT_ASSIST_EASY');
  });

  it('knows the lamp names', () => {
    expect(isClearLamp('EX_HARD')).toBe(true);
    expect(isClearLamp('EX-HARD')).toBe(false);
    expect(isClearLamp(7)).toBe(false);
  });

  it('keeps the better lamp, the current one on a tie', () => {
    expect(betterClearLamp('HARD', 'EASY')).toBe('HARD');
    expect(betterClearLamp('HARD', 'FULL_COMBO')).toBe('FULL_COMBO');
    expect(betterClearLamp('NO_PLAY', 'FAILED')).toBe('FAILED');
  });

  it('tops LR2 and That-Which-Must-Not-Be-Named at FULL COMBO, beatoraja and unknown rulesets at MAX', () => {
    expect(topClearLamp('lr2')).toBe('FULL_COMBO');
    expect(topClearLamp('dx')).toBe('FULL_COMBO');
    expect(topClearLamp('beatoraja')).toBe('MAX');
    expect(topClearLamp(undefined)).toBe('MAX');
  });
});

describe('isFullCombo', () => {
  it("follows the play's own verdict where it gives one, whatever the note count says", () => {
    expect(isFullCombo({ ...score(100, 0, 0), fullCombo: false })).toBe(false);
    expect(isFullCombo({ ...score(100, 0, 0), fullCombo: true })).toBe(true);
    // A `#CONDITIONAL` branch with more notes than the default's, some of them missed, and one with fewer, all hit.
    expect(isFullCombo({ ...score(101, 0, 0), fullCombo: false })).toBe(false);
    expect(isFullCombo({ ...score(99, 0, 0), fullCombo: true })).toBe(true);
    expect(isFullCombo(score(99, 0, 0))).toBe(false);
  });

  it('needs every note judged GOOD or better', () => {
    expect(isFullCombo(score(80, 15, 5))).toBe(true);
    expect(isFullCombo(score(80, 15, 4))).toBe(false);
  });

  it('does not call an empty chart a full combo', () => {
    expect(isFullCombo(score(0, 0, 0, 0))).toBe(false);
  });
});

describe('reachesFullCombo', () => {
  it('needs the combo to cover every note', () => {
    expect(reachesFullCombo({ total: 100, combo: 99 })).toBe(false);
    expect(reachesFullCombo({ total: 100, combo: 100 })).toBe(true);
    expect(reachesFullCombo({ total: 0, combo: 0 })).toBe(false);
  });

  it("follows the play's own verdict where it gives one", () => {
    expect(reachesFullCombo({ total: 100, combo: 100, fullCombo: false })).toBe(false);
    expect(reachesFullCombo({ total: 100, combo: 90, fullCombo: true })).toBe(true);
    expect(reachesFullCombo({ total: 100, combo: 100, fullCombo: undefined })).toBe(true);
  });
});

describe('resolveClearLamp', () => {
  it('reports a failed gauge as FAILED, whatever the judgements', () => {
    expect(resolveClearLamp({ cleared: false, score: score(100, 0, 0), gauge: 'HARD' })).toBe('FAILED');
  });

  it('grades full combos by their worst judgement', () => {
    expect(resolveClearLamp({ cleared: true, score: score(100, 0, 0) })).toBe('MAX');
    expect(resolveClearLamp({ cleared: true, score: score(90, 10, 0) })).toBe('PERFECT');
    expect(resolveClearLamp({ cleared: true, score: score(80, 15, 5), gauge: 'EASY' })).toBe('FULL_COMBO');
  });

  it('takes the gauge lamp for a clear with misses', () => {
    const cases: [string, string][] = [
      ['GROOVE', 'NORMAL'],
      ['NORMAL', 'NORMAL'],
      ['EASY', 'EASY'],
      // beatoraja's ASSIST EASY gauge clears on LightAssistEasy; That-Which-Must-Not-Be-Named's ASSISTED EASY on its ASSIST CLEAR.
      ['ASSIST-EASY', 'LIGHT_ASSIST_EASY'],
      ['ASSISTED-EASY', 'ASSIST_EASY'],
      ['HARD', 'HARD'],
      ['EX-HARD', 'EX_HARD'],
      ['DEATH', 'EX_HARD'],
      ['HAZARD', 'EX_HARD'],
      ['hard', 'HARD'],
      ['CLASS', 'NORMAL'],
      ['SOMETHING-NEW', 'NORMAL'],
    ];
    for (const [gauge, lamp] of cases) {
      expect(resolveClearLamp({ cleared: true, score: score(80, 10, 5), gauge })).toBe(lamp);
    }
    expect(resolveClearLamp({ cleared: true, score: score(80, 10, 5) })).toBe('NORMAL');
  });

  it('does not call an empty chart a full combo', () => {
    expect(resolveClearLamp({ cleared: true, score: score(0, 0, 0, 0), gauge: 'HARD' })).toBe('HARD');
  });

  it('does not call a play that stopped before its last note a full combo', () => {
    expect(resolveClearLamp({ cleared: true, score: score(60, 0, 0), gauge: 'HARD' })).toBe('HARD');
  });
});

describe('resolveClearLamp under a ruleset', () => {
  it('LR2 and That-Which-Must-Not-Be-Named stop at FULL COMBO, beatoraja keeps PERFECT and MAX', () => {
    const max = score(100, 0, 0);
    expect(resolveClearLamp({ cleared: true, score: max, ruleset: 'lr2' })).toBe('FULL_COMBO');
    expect(resolveClearLamp({ cleared: true, score: max, ruleset: 'dx' })).toBe('FULL_COMBO');
    expect(resolveClearLamp({ cleared: true, score: max, ruleset: 'beatoraja' })).toBe('MAX');
    expect(resolveClearLamp({ cleared: true, score: score(90, 10, 0), ruleset: 'beatoraja' })).toBe('PERFECT');
    expect(resolveClearLamp({ cleared: true, score: max })).toBe('MAX');
  });

  it('uses HAZARD’s gauge lamp only after failure and full-combo checks under beatoraja', () => {
    const hazard = { gauge: 'HAZARD', ruleset: 'beatoraja' } as const;
    const max = score(100, 0, 0);
    expect(resolveClearLamp({ ...hazard, cleared: false, score: max })).toBe('FAILED');
    expect(resolveClearLamp({ ...hazard, cleared: true, score: max })).toBe('MAX');
    expect(resolveClearLamp({ ...hazard, cleared: true, score: score(90, 10, 0) })).toBe('PERFECT');
    expect(resolveClearLamp({ ...hazard, cleared: true, score: { ...max, fullCombo: false } })).toBe('FULL_COMBO');
  });

  it('a DEATH clear is NORMAL under LR2 only', () => {
    const missed = score(90, 0, 0);
    expect(resolveClearLamp({ cleared: true, score: missed, gauge: 'DEATH', ruleset: 'lr2' })).toBe('NORMAL');
    expect(resolveClearLamp({ cleared: true, score: missed, gauge: 'DEATH', ruleset: 'beatoraja' })).toBe('EX_HARD');
    expect(resolveClearLamp({ cleared: true, score: missed, gauge: 'HAZARD', ruleset: 'beatoraja' })).toBe(
      'FULL_COMBO',
    );
    expect(resolveClearLamp({ cleared: true, score: missed, gauge: 'HARD', ruleset: 'lr2' })).toBe('HARD');
  });
});

describe('resolveCourseClearLamp', () => {
  const run = (overrides: Partial<CourseClearLampFacts> = {}): CourseClearLampFacts => ({
    ruleset: 'lr2',
    cleared: true,
    gauge: 'GRADE',
    gaugeType: 'GROOVE',
    noteCount: 100,
    maxCombo: 40,
    judge: { great: 10, good: 5 },
    ...overrides,
  });

  it('is FAILED when the run did not clear', () => {
    expect(resolveCourseClearLamp(run({ cleared: false, maxCombo: 100 }))).toBe('FAILED');
  });

  it("follows the run's own full-combo verdict over its note count", () => {
    expect(resolveCourseClearLamp(run({ maxCombo: 100 }))).toBe('FULL_COMBO');
    expect(resolveCourseClearLamp(run({ maxCombo: 101, fullCombo: false }))).toBe('NORMAL');
    expect(resolveCourseClearLamp(run({ maxCombo: 98, fullCombo: true }))).toBe('FULL_COMBO');
  });

  it('follows the gauge pick under LR2: EASY, HARD, and NORMAL for GROOVE and DEATH', () => {
    expect(resolveCourseClearLamp(run({ gaugeType: 'EASY', gauge: 'COURSE-EASY' }))).toBe('EASY');
    // A grade course resets an EASY pick to GROOVE.
    expect(resolveCourseClearLamp(run({ gaugeType: 'EASY' }))).toBe('NORMAL');
    expect(resolveCourseClearLamp(run({ gaugeType: 'HARD', gauge: 'GRADE-HARD' }))).toBe('HARD');
    expect(resolveCourseClearLamp(run({ gaugeType: 'DEATH', gauge: 'GRADE-DEATH' }))).toBe('NORMAL');
    expect(resolveCourseClearLamp(run())).toBe('NORMAL');
  });

  it('follows the class gauge under beatoraja and That-Which-Must-Not-Be-Named', () => {
    expect(resolveCourseClearLamp(run({ ruleset: 'beatoraja', gauge: 'CLASS' }))).toBe('NORMAL');
    expect(resolveCourseClearLamp(run({ ruleset: 'beatoraja', gauge: 'EXCLASS' }))).toBe('HARD');
    expect(resolveCourseClearLamp(run({ ruleset: 'dx', gauge: 'EXHARDCLASS' }))).toBe('EX_HARD');
  });

  it('is a full combo when the course max combo covers every note, kept to the ruleset’s lamps', () => {
    expect(resolveCourseClearLamp(run({ maxCombo: 100 }))).toBe('FULL_COMBO');
    const max = run({ maxCombo: 100, judge: { great: 0, good: 0 } });
    expect(resolveCourseClearLamp(max)).toBe('FULL_COMBO');
    expect(resolveCourseClearLamp({ ...max, ruleset: 'beatoraja', gauge: 'CLASS' })).toBe('MAX');
    expect(resolveCourseClearLamp({ ...max, ruleset: 'beatoraja', judge: { great: 3, good: 0 } })).toBe('PERFECT');
  });

  it('reads an unknown ruleset’s gauge from the course gauge tables and stops it at FULL COMBO', () => {
    expect(resolveCourseClearLamp(run({ ruleset: 'be-music', gauge: 'COURSE-HARD' }))).toBe('HARD');
    expect(resolveCourseClearLamp(run({ ruleset: 'be-music', gauge: 'GRADE-DEATH' }))).toBe('HARD');
    expect(resolveCourseClearLamp(run({ ruleset: 'be-music', gauge: 'COURSE-EASY' }))).toBe('EASY');
    expect(resolveCourseClearLamp(run({ ruleset: 'be-music', maxCombo: 100, judge: { great: 0, good: 0 } }))).toBe(
      'FULL_COMBO',
    );
  });

  it('does not call a course without notes a full combo', () => {
    expect(resolveCourseClearLamp(run({ noteCount: 0, maxCombo: 0, gaugeType: 'HARD' }))).toBe('HARD');
  });
});

describe('resolveMissCount', () => {
  it('counts BADs, missed POORs and empty POORs', () => {
    // LR2 adds an empty POOR to its POOR count, so its BP includes them like beatoraja's.
    expect(resolveMissCount({ bad: 2, poor: 3, emptyPoor: 4 })).toBe(9);
  });

  it('adds the notes a play never judged', () => {
    expect(resolveMissCount({ bad: 2, poor: 3, emptyPoor: 1 }, 50)).toBe(56);
    expect(resolveMissCount({ bad: 2, poor: 3, emptyPoor: 1 }, -3)).toBe(6);
  });
});

it('awards LR2 FULL COMBO before a failed GROOVE gauge, while other rulesets still require a clear', () => {
  const play = { cleared: false, gauge: 'GROOVE', score: score(80, 15, 5) };
  expect(resolveClearLamp({ ...play, ruleset: 'lr2' })).toBe('FULL_COMBO');
  expect(resolveClearLamp({ ...play, ruleset: 'beatoraja' })).toBe('FAILED');
  expect(resolveClearLamp({ ...play, ruleset: 'dx' })).toBe('FAILED');
  expect(resolveClearLamp({ ...play, ruleset: 'lr2', score: score(80, 15, 4) })).toBe('FAILED');
});

it('classifies LR2 P.ATTACK as HARD with full-combo priority', () => {
  expect(
    resolveClearLamp({
      ruleset: 'lr2',
      cleared: true,
      gauge: 'P-ATTACK',
      score: { ...score(1, 1, 0, 2), fullCombo: false },
    }),
  ).toBe('HARD');
  expect(resolveClearLamp({ ruleset: 'lr2', cleared: true, gauge: 'P-ATTACK', score: score(1, 1, 0, 2) })).toBe(
    'FULL_COMBO',
  );
  expect(
    resolveCourseClearLamp({
      ruleset: 'lr2',
      cleared: true,
      gauge: 'P-ATTACK',
      gaugeType: 'P-ATTACK',
      noteCount: 2,
      maxCombo: 1,
      judge: { great: 2, good: 0 },
    }),
  ).toBe('HARD');
});

it('classifies LR2 G.ATTACK as HARD with full-combo priority', () => {
  expect(resolveClearLamp({ ruleset: 'lr2', cleared: true, gauge: 'G-ATTACK', score: score(0, 0, 99, 100) })).toBe(
    'HARD',
  );
  expect(resolveClearLamp({ ruleset: 'lr2', cleared: true, gauge: 'G-ATTACK', score: score(0, 0, 100, 100) })).toBe(
    'FULL_COMBO',
  );
  expect(
    resolveCourseClearLamp({
      ruleset: 'lr2',
      cleared: true,
      gauge: 'G-ATTACK',
      gaugeType: 'G-ATTACK',
      noteCount: 100,
      maxCombo: 99,
      judge: { great: 0, good: 99 },
    }),
  ).toBe('HARD');
});
