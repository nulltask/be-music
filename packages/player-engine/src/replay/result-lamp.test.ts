import { describe, expect, test } from 'vite-plus/test';
import type { ReplayRulesetResult } from './format.ts';
import { resolveRulesetResultLamp, resolveRulesetResultMissCount } from './result-lamp.ts';

function result(
  gauge: { type: string; cleared: boolean },
  judge: Partial<ReplayRulesetResult['judge']> = {},
): ReplayRulesetResult {
  const counts = { pgreat: 10, great: 5, good: 2, bad: 1, poor: 1, emptyPoor: 3, ...judge };
  return {
    ruleset: 'lr2/0',
    judge: counts,
    fast: 0,
    slow: 0,
    exScore: 25,
    // Every note judged, as in a simulated result that reached the end of its chart.
    noteCount: counts.pgreat + counts.great + counts.good + counts.bad + counts.poor,
    maxCombo: 10,
    gauge: { ...gauge, final: 80 },
  };
}

describe('resolveRulesetResultLamp', () => {
  test('a final combo break overrides even a maximum combo covering every note', () => {
    const broken = result({ type: 'NORMAL', cleared: true }, { bad: 0, poor: 0, good: 0, great: 0 });
    broken.maxCombo = broken.noteCount;
    broken.fullCombo = false;
    expect(resolveRulesetResultLamp(broken, 'beatoraja')).toBe('NORMAL');
  });

  test('a stored verdict decides over the counts; a result stored without one keeps the lamp the counts give', () => {
    // A `#CONDITIONAL` branch longer than the default's: seven notes judged on a chart that counts four.
    const longer = { ...result({ type: 'GROOVE', cleared: true }, { pgreat: 5, great: 0, good: 0, bad: 0, poor: 2 }) };
    longer.noteCount = 4;
    expect(resolveRulesetResultLamp({ ...longer, fullCombo: false }, 'lr2')).toBe('NORMAL');
    expect(resolveRulesetResultLamp(longer, 'lr2')).toBe('FULL_COMBO');
    // A shorter one: four notes judged on a chart that counts seven.
    const shorter = result({ type: 'NORMAL', cleared: true }, { pgreat: 4, great: 0, good: 0, bad: 0, poor: 0 });
    shorter.noteCount = 7;
    expect(resolveRulesetResultLamp({ ...shorter, fullCombo: true }, 'beatoraja')).toBe('MAX');
    expect(resolveRulesetResultLamp(shorter, 'beatoraja')).toBe('NORMAL');
  });

  test('LR2 awards a full combo before gauge failure, while other rulesets still require a clear', () => {
    expect(resolveRulesetResultLamp(result({ type: 'HARD', cleared: false }, { bad: 0, poor: 0 }), 'lr2')).toBe(
      'FULL_COMBO',
    );
  });

  test('an incomplete LR2 play and an uncleared beatoraja or That-Which-Must-Not-Be-Named full combo still fail', () => {
    expect(resolveRulesetResultLamp(result({ type: 'GROOVE', cleared: false }), 'lr2')).toBe('FAILED');
    for (const ruleset of ['beatoraja', 'dx'] as const) {
      expect(resolveRulesetResultLamp(result({ type: 'NORMAL', cleared: false }, { bad: 0, poor: 0 }), ruleset)).toBe(
        'FAILED',
      );
    }
  });

  test.each([
    ['ASSIST-EASY', 'beatoraja', 'LIGHT_ASSIST_EASY'],
    ['ASSISTED-EASY', 'dx', 'ASSIST_EASY'],
    ['ASSISTED-EASY', 'dx', 'ASSIST_EASY'],
    ['EASY', 'lr2', 'EASY'],
    ['GROOVE', 'lr2', 'NORMAL'],
    ['NORMAL', 'beatoraja', 'NORMAL'],
    ['HARD', 'dx', 'HARD'],
    ['EX-HARD', 'beatoraja', 'EX_HARD'],
    ['DEATH', 'lr2', 'NORMAL'],
    ['DEATH', 'beatoraja', 'EX_HARD'],
    ['HAZARD', 'beatoraja', 'FULL_COMBO'],
    ['SOMETHING-NEW', 'lr2', 'NORMAL'],
  ] as const)('a cleared %s gauge under %s gives lamp %s', (type, ruleset, lamp) => {
    expect(resolveRulesetResultLamp(result({ type, cleared: true }), ruleset)).toBe(lamp);
  });

  test('no BAD and no missed POOR is a FULL COMBO, empty POORs notwithstanding', () => {
    const fullCombo = result({ type: 'EASY', cleared: true }, { bad: 0, poor: 0, emptyPoor: 9 });
    expect(resolveRulesetResultLamp(fullCombo, 'lr2')).toBe('FULL_COMBO');
  });

  test('beatoraja awards PERFECT and MAX; LR2 and That-Which-Must-Not-Be-Named stop at FULL COMBO', () => {
    const perfect = result({ type: 'NORMAL', cleared: true }, { bad: 0, poor: 0, good: 0 });
    const max = result({ type: 'NORMAL', cleared: true }, { bad: 0, poor: 0, good: 0, great: 0 });
    expect(resolveRulesetResultLamp(perfect, 'beatoraja')).toBe('PERFECT');
    expect(resolveRulesetResultLamp(max, 'beatoraja')).toBe('MAX');
    expect(resolveRulesetResultLamp(max, 'lr2')).toBe('FULL_COMBO');
    expect(resolveRulesetResultLamp(max, 'dx')).toBe('FULL_COMBO');
  });

  test('a chart without notes takes its gauge’s lamp', () => {
    const empty = result({ type: 'HARD', cleared: true }, { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0 });
    expect(resolveRulesetResultLamp(empty, 'beatoraja')).toBe('HARD');
  });
});

describe('resolveRulesetResultMissCount', () => {
  test('a play that reached the end counts its BADs, POORs and empty POORs', () => {
    expect(resolveRulesetResultMissCount(result({ type: 'NORMAL', cleared: true }))).toBe(5);
  });

  test('a play that failed or was given up mid-way also counts the notes it never judged', () => {
    const early = { ...result({ type: 'HARD', cleared: false }), noteCount: 40 };
    // 1 BAD + 1 POOR + 3 empty POORs, plus the 21 notes never reached.
    expect(resolveRulesetResultMissCount(early)).toBe(26);
  });

  test('a mine POOR (counted in an LR2 POOR) judges no note', () => {
    const mines = { ...result({ type: 'GROOVE', cleared: false }, { poor: 3 }), noteCount: 21, minePoor: 2 };
    // 1 BAD + 3 POORs + 3 empty POORs, plus the 2 notes the mine POORs do not stand for.
    expect(resolveRulesetResultMissCount(mines)).toBe(9);
  });

  test('the play’s own count tells the notes never judged where a note goes by without a POOR', () => {
    const early = { ...result({ type: 'HARD', cleared: false }), noteCount: 40, judgedNotes: 22 };
    // 1 BAD + 1 POOR + 3 empty POORs, plus the 18 notes never reached.
    expect(resolveRulesetResultMissCount(early)).toBe(23);
  });

  test('a play of a chart with `#CONDITIONAL` blocks counts the unjudged notes of the branches it took', () => {
    // 19 of the notes are judged, 5 of them (with the empty POORs) in the BP.
    const ended = { ...result({ type: 'NORMAL', cleared: true }), fullCombo: false, playedNoteCount: 19 };
    expect(resolveRulesetResultMissCount({ ...ended, noteCount: 30 })).toBe(5);
    expect(resolveRulesetResultMissCount({ ...ended, noteCount: 10 })).toBe(5);
    expect(resolveRulesetResultMissCount({ ...ended, noteCount: 10, playedNoteCount: 25 })).toBe(11);
  });

  test('an older result without the played notes left none unjudged when it is a full combo by its own verdict', () => {
    const shorter = { ...result({ type: 'NORMAL', cleared: true }, { bad: 0, poor: 0, emptyPoor: 0 }), noteCount: 30 };
    expect(resolveRulesetResultMissCount({ ...shorter, fullCombo: true })).toBe(0);
    expect(resolveRulesetResultMissCount({ ...shorter, fullCombo: false })).toBeGreaterThan(0);
  });
});
