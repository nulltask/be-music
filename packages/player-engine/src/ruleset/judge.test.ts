import { describe, expect, test } from 'vite-plus/test';
import { createEmptyRulesetNoteCounts, type RulesetChartFacts } from './facts.ts';
import { resolveRuleset } from './definitions.ts';
import {
  classifyRulesetJudge,
  pgreatWindowReachUs,
  judgeWindowEarlyReachUs,
  judgeWindowLateReachUs,
  RULESET_JUDGE_NONE,
  selectJudgeWindowSet,
} from './judge.ts';

function facts(overrides: Partial<RulesetChartFacts> = {}): RulesetChartFacts {
  return {
    sourceFormat: 'bms',
    laneMode: '7 KEY SP',
    lnMode: 1,
    judgeRank: { rank: { value: 2, unit: 'index' } },
    notes: { ...createEmptyRulesetNoteCounts(), normal: 100 },
    ...overrides,
  };
}

describe('ruleset judge windows', () => {
  test('selectJudgeWindowSet picks the table matching the lane kind and the note context', () => {
    const tables = resolveRuleset(facts(), 'beatoraja').windows;

    expect(selectJudgeWindowSet(tables, {})).toBe(tables.note);
    expect(selectJudgeWindowSet(tables, { scratch: true })).toBe(tables.scratch);
    expect(selectJudgeWindowSet(tables, { longNoteEnd: true })).toBe(tables.longNoteEnd);
    expect(selectJudgeWindowSet(tables, { scratch: true, longNoteEnd: true })).toBe(tables.longScratchEnd);
    // beatoraja is the ruleset that actually distinguishes them; LR2 shares one table across all four contexts,
    // so callers never have to know which rulesets differentiate.
    expect(tables.scratch).not.toEqual(tables.note);
    const lr2 = resolveRuleset(facts(), 'lr2').windows;
    expect(lr2.scratch).toEqual(lr2.note);
  });

  test("classifyRulesetJudge honours both legs of beatoraja's asymmetric BAD window", () => {
    // SEVENKEYS at judgerank 100. `dm = noteTime - inputTime`, so the pair reads [late bound, early bound]: BAD
    // reaches 280 ms LATE but only 220 ms early.
    const set = resolveRuleset(facts({ judgeRank: { rank: { value: 3, unit: 'index' } } }), 'beatoraja').windows.note;
    expect(set.judges[3]).toEqual([-280_000, 220_000]);

    expect(classifyRulesetJudge(-250_000, set)).toBe(3); // 250 ms late — inside
    expect(classifyRulesetJudge(250_000, set)).toBe(RULESET_JUDGE_NONE); // 250 ms early — out of reach
    expect(classifyRulesetJudge(0, set)).toBe(0);
    expect(classifyRulesetJudge(-40_000, set)).toBe(1);
    expect(classifyRulesetJudge(100_000, set)).toBe(2);
  });

  test('the reaches follow the widest leg on each side, not the BAD window alone', () => {
    const set = resolveRuleset(facts({ judgeRank: { rank: { value: 3, unit: 'index' } } }), 'beatoraja').windows.note;

    expect(judgeWindowLateReachUs(set)).toBe(280_000);
    expect(judgeWindowEarlyReachUs(set)).toBe(220_000);
    expect(pgreatWindowReachUs(set)).toEqual([20_000, 20_000]);
  });

  test('That-Which-Must-Not-Be-Named windows are symmetric and rank independent', () => {
    const veryHard = resolveRuleset(facts({ judgeRank: { rank: { value: 0, unit: 'index' } } }), 'dx').windows.note;
    const easy = resolveRuleset(facts({ judgeRank: { rank: { value: 3, unit: 'index' } } }), 'dx').windows.note;

    expect(veryHard).toEqual(easy);
    expect(judgeWindowLateReachUs(veryHard)).toBe(250_000);
    expect(judgeWindowEarlyReachUs(veryHard)).toBe(250_000);
  });
});

describe('That-Which-Must-Not-Be-Named provisional windows (#1189)', () => {
  const ac = resolveRuleset(facts({ judgeRank: { rank: { value: 2, unit: 'index' } } }), 'dx').windows;
  // beatoraja's SEVENKEYS tables at judgerank 100, where no window is scaled: the donor of the borrowed values.
  const donor = resolveRuleset(
    facts({ sourceFormat: 'bmson', judgeRank: { rank: { value: 100, unit: 'percent' } } }),
    'beatoraja',
  ).windows;

  test('the ordinary-note windows are the game’s own, not the donor’s', () => {
    expect(ac.note.judges).toEqual([
      [-16667, 16667],
      [-33333, 33333],
      [-116667, 116667],
      [-250000, 250000],
    ]);
    expect(ac.note.judges).not.toEqual(donor.note.judges);
    expect(ac.scratch).toBe(ac.note);
  });

  test('the empty-POOR window is borrowed from beatoraja’s miss window', () => {
    expect(ac.note.ms).toEqual([-150000, 500000]);
    expect(ac.note.ms).toEqual(donor.note.ms);
  });

  test('a CN release has only PGREAT inside the GOOD window, whose bounds and the BAD window are the donor’s', () => {
    expect(ac.longNoteEnd.judges).toEqual([
      [-200000, 200000],
      [-200000, 200000],
      [-200000, 200000],
      [-280000, 220000],
    ]);
    // The GOOD and BAD bounds are borrowed from beatoraja's long-note end windows; its PGREAT and GREAT are not used.
    expect(ac.longNoteEnd.judges[2]).toEqual(donor.longNoteEnd.judges[2]);
    expect(ac.longNoteEnd.judges[3]).toEqual(donor.longNoteEnd.judges[3]);
    expect(ac.longScratchEnd).toBe(ac.longNoteEnd);
  });

  test.each([
    [120_000, 0],
    [120_001, 0],
    [-120_000, 0],
    [160_001, 0],
    [200_000, 0],
    [-200_000, 0],
    [200_001, 3],
    [220_000, 3],
    [220_001, RULESET_JUDGE_NONE],
    [-280_000, 3],
    [-280_001, RULESET_JUDGE_NONE],
  ] as const)('a CN release %i µs from the tail judges %i', (dmUs, judge) => {
    expect(classifyRulesetJudge(dmUs, ac.longNoteEnd)).toBe(judge);
  });
});

describe('beatoraja scaled BAD limits', () => {
  test.each([
    ['5K', [-187500, 187500], [-200000, 200000], [-312500, 312500], [-325000, 325000]],
    ['7K', [-350000, 275000], [-362500, 287500], [-350000, 275000], [-362500, 287500]],
    ['24K', [-400000, 300000], [-400000, 300000], [-400000, 300000], [-400000, 300000]],
  ] as const)('scales all %s contexts above 100%%', (laneMode, note, scratch, tail, scratchTail) => {
    const windows = resolveRuleset(
      facts({ laneMode, judgeRank: { rank: { value: 4, unit: 'index' } } }),
      'beatoraja',
    ).windows;
    expect(windows.note.judges[3]).toEqual(note);
    expect(windows.scratch.judges[3]).toEqual(scratch);
    expect(windows.longNoteEnd.judges[3]).toEqual(tail);
    expect(windows.longScratchEnd.judges[3]).toEqual(scratchTail);
  });

  test('includes both scaled BAD boundaries and excludes the next microsecond', () => {
    const set = resolveRuleset(facts({ judgeRank: { rank: { value: 4, unit: 'index' } } }), 'beatoraja').windows.note;
    expect([-350001, -350000, 275000, 275001].map((dm) => classifyRulesetJudge(dm, set))).toEqual([-1, 3, 3, -1]);
  });

  test('uses the same scaling for bmson judge_rank and BMS DEFEXRANK', () => {
    const bmson = resolveRuleset(
      facts({ sourceFormat: 'bmson', judgeRank: { rank: { value: 150, unit: 'percent' } } }),
      'beatoraja',
    ).windows;
    const bms = resolveRuleset(facts({ judgeRank: { defExRank: 200 } }), 'beatoraja').windows;
    expect(bms).toEqual(bmson);
    expect(bms.note.judges[3]).toEqual([-420000, 330000]);
  });

  // `BMSPlayerRule.validate` converts on `int` values, by the 75 of `#RANK 2`, or the 70 of 9 KEY.
  test.each([
    ['7 KEY SP', 50, 37, [-7400, 7400], [-22200, 22200], [-55500, 55500], [-103600, 81400]],
    ['7 KEY SP', 133, 99, [-19800, 19800], [-59400, 59400], [-148500, 148500], [-277200, 217800]],
    ['7 KEY SP', 120, 90, [-18000, 18000], [-54000, 54000], [-135000, 135000], [-252000, 198000]],
    ['9 KEY (PMS-STD)', 55, 38, [-20000, 20000], [-20000, 20000], [-44460, 44460], [-183000, 183000]],
  ] as const)(
    'drops the fraction of the judgerank: %s #DEFEXRANK %i is %i',
    (laneMode, defExRank, judgeRank, ...judges) => {
      const { windows } = resolveRuleset(facts({ laneMode, judgeRank: { defExRank } }), 'beatoraja');
      expect(windows.note.judges).toEqual(judges);
      const bmson = facts({
        laneMode,
        sourceFormat: 'bmson',
        judgeRank: { rank: { value: judgeRank, unit: 'percent' } },
      });
      expect(windows).toEqual(resolveRuleset(bmson, 'beatoraja').windows);
    },
  );

  test('a #DEFEXRANK that truncates to 0 judges at judgerank 100, as the second validation in beatoraja leaves it', () => {
    const windows = (judgeRank: RulesetChartFacts['judgeRank']) =>
      resolveRuleset(facts({ judgeRank }), 'beatoraja').windows;
    expect(windows({ defExRank: 1 })).toEqual(windows({ rank: { value: 3, unit: 'index' } }));
    expect(windows({ defExRank: 2 }).note.judges[0]).toEqual([-200, 200]);
  });

  test('keeps the fraction of a bmson judge_rank', () => {
    const bmson = facts({ sourceFormat: 'bmson', judgeRank: { rank: { value: 37.5, unit: 'percent' } } });
    expect(resolveRuleset(bmson, 'beatoraja').windows.note.judges[0]).toEqual([-7500, 7500]);
  });

  test('keeps ordinary-rank scaling and PMS fixed BAD limits', () => {
    expect(resolveRuleset(facts(), 'beatoraja').windows.note.judges[3]).toEqual([-210000, 165000]);
    const pms = resolveRuleset(
      facts({ laneMode: '9 KEY (PMS-STD)', judgeRank: { rank: { value: 4, unit: 'index' } } }),
      'beatoraja',
    ).windows;
    expect(pms.note.judges[0]).toEqual([-20000, 20000]);
    expect(pms.note.judges[3]).toEqual([-183000, 183000]);
    expect(pms.longNoteEnd.judges[3]).toEqual([-283000, 283000]);
  });
});
