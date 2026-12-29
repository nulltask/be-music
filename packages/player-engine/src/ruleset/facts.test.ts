import { createReplayRules } from '../replay/rules.ts';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { BeMusicReplay } from '../replay/format.ts';
import { rulesetChartFactsFromReplay } from '../replay/rulesets.ts';
import { resolvePlugoutDefaultTotal } from './plugout.ts';
import { GAUGE_JUDGE_BAD, GAUGE_JUDGE_EMPTY_POOR, RulesetGauge } from './gauge.ts';
import {
  countBaseNotes,
  countJudgmentUnits,
  DEFAULT_LONG_NOTE_TICK,
  mapLongNoteCounts,
  RULESET_IDS,
  createEmptyRulesetNoteCounts,
  resolveBeatorajaDefaultTotal,
  resolveLR2DefaultTotal,
  resolveRuleset,
  rulesetChartFactsFromChart,
  type RulesetChartFacts,
  type RulesetId,
} from './index.ts';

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

describe('ruleset/facts', () => {
  test('countBaseNotes counts every long note once', () => {
    expect(countBaseNotes({ normal: 10, long: { 1: 2, 2: 3, 3: 4, 4: 0 } })).toBe(19);
    expect(countBaseNotes(createEmptyRulesetNoteCounts())).toBe(0);
  });

  // ADR 0063: the kinds decide the judgments. It was 13 under LR2, 15 under beatoraja and 16 under AC for one chart.
  test('the judgment count follows the long-note kinds, the same under every ruleset', () => {
    const notes = { normal: 10, long: { 1: 1, 2: 1, 3: 1, 4: 1 } };
    expect(countJudgmentUnits(notes)).toBe(16);
    expect(countBaseNotes(notes)).toBe(14);
    for (const ruleset of RULESET_IDS) expect(resolveRuleset(facts({ notes }), ruleset).noteCount, ruleset).toBe(16);
  });

  test('mapLongNoteCounts moves each long note to the mode it is given', () => {
    const notes = { normal: 10, long: { 1: 1, 2: 2, 3: 3, 4: 4 } };
    expect(mapLongNoteCounts(notes, () => 2)).toEqual({ normal: 10, long: { 1: 0, 2: 10, 3: 0, 4: 0 } });
    expect(mapLongNoteCounts(notes, (mode) => mode)).toEqual(notes);
  });

  test("LR2's default TOTAL and gauge recovery scale by the judgments a charge note yields", () => {
    const charge = resolveRuleset(facts({ notes: { normal: 100, long: { 1: 0, 2: 100, 3: 0, 4: 0 } } }), 'lr2');
    const taps = resolveRuleset(facts({ notes: { normal: 300, long: { 1: 0, 2: 0, 3: 0, 4: 0 } } }), 'lr2');
    expect(charge.effectiveTotal).toBe(taps.effectiveTotal);
    expect(charge.gauge).toEqual(taps.gauge);
  });

  test('every ruleset ticks a passing HCN or HLN: its own values, or the shared ones', () => {
    const tickOf = (ruleset: RulesetId) => resolveRuleset(facts(), ruleset).hcnTick;
    expect(tickOf('lr2')).toEqual(DEFAULT_LONG_NOTE_TICK);
    expect(tickOf('beatoraja')).toEqual(DEFAULT_LONG_NOTE_TICK);
    expect(tickOf('dx')).toEqual({ heldJudge: 0, heldRate: 1, releasedJudge: 5, releasedRate: 1 });
    expect(tickOf('plugout')).toEqual({ heldJudge: 0, heldRate: 1, releasedJudge: 5, releasedRate: 1 });
  });

  test('selectedGauge maps the LR2-family pick onto each ruleset line-up', () => {
    const chart = facts();
    expect(resolveRuleset(chart, 'lr2', { selectedGauge: 'GROOVE' }).gauge.id).toBe('GROOVE');
    expect(resolveRuleset(chart, 'beatoraja', { selectedGauge: 'GROOVE' }).gauge.id).toBe('NORMAL');
    expect(resolveRuleset(chart, 'dx', { selectedGauge: 'GROOVE' }).gauge.id).toBe('NORMAL');
    expect(resolveRuleset(chart, 'beatoraja', { selectedGauge: 'DEATH' }).gauge.id).toBe('HAZARD');
    // An explicit ruleset-scoped id wins over the mapping.
    expect(resolveRuleset(chart, 'beatoraja', { selectedGauge: 'GROOVE', gauge: 'EX-HARD' }).gauge.id).toBe('EX-HARD');
  });

  test("LR2's DEATH gauge never gains and lets empty POORs through; BAD kills (OpenLR2 L27673-L27680)", () => {
    const spec = resolveRuleset(facts(), 'lr2', { selectedGauge: 'DEATH' }).gauge;
    expect(spec.id).toBe('DEATH');
    expect(spec.values).toEqual([0, 0, 0, -100, -100, 0]);

    const gauge = new RulesetGauge(spec);
    for (let index = 0; index < 50; index += 1) {
      gauge.applyJudge(GAUGE_JUDGE_EMPTY_POOR);
    }
    expect(gauge.value).toBe(100);
    expect(gauge.failedMidPlay).toBe(false);
    gauge.applyJudge(GAUGE_JUDGE_BAD);
    expect(gauge.value).toBe(0);
    expect(gauge.cleared()).toBe(false);
  });

  test("beatoraja's HAZARD keeps its own table", () => {
    const spec = resolveRuleset(facts(), 'beatoraja', { selectedGauge: 'DEATH' }).gauge;
    expect(spec.values).toEqual([0.15, 0.06, 0, -100, -100, -10].map(Math.fround));
  });

  test('the debug judge-window override reaches the ruleset window tables', () => {
    const chart = facts();
    const base = resolveRuleset(chart, 'lr2');
    const overridden = resolveRuleset(chart, 'lr2', { judgeWindowOverrideMs: 120 });
    expect(base.windows.note.judges[3]).toEqual([-200_000, 200_000]);
    expect(overridden.windows.note.judges[3]).toEqual([-120_000, 120_000]);
  });

  test('LR2 resolves dynamic #EXRANK windows from the timeline, other rulesets ignore it', () => {
    const chart = facts({
      judgeRank: { rank: { value: 2, unit: 'index' }, timeline: [{ timeUs: 5_000_000, exRankValue: 48 }] },
    });
    const lr2 = resolveRuleset(chart, 'lr2');
    expect(lr2.windowsAt(0).note.judges[0]).toEqual(lr2.windows.note.judges[0]);
    // After the change the PGREAT window narrows (EXRANK 48 → percent 36).
    expect(lr2.windowsAt(6_000_000).note.judges[0][1]).toBeLessThan(lr2.windows.note.judges[0][1]);

    const beatoraja = resolveRuleset(chart, 'beatoraja');
    expect(beatoraja.windowsAt(6_000_000)).toEqual(beatoraja.windows);
  });

  test("LR2's GAMBOL fixes the windows whatever the chart's rank, and only LR2 has it", () => {
    // An EASY chart whose `#EXRANKxx` widens the windows at 5 s and whose second NONSTOP stage starts at 10 s.
    const chart = facts({
      judgeRank: {
        rank: { value: 3, unit: 'index' },
        timeline: [{ timeUs: 5_000_000, exRankValue: 200 }],
        stageRanks: [{ timeUs: 10_000_000, rank: 3, table: 'lr2-nonstop' }],
      },
    });
    const windowsOf = (level: 1 | 2, timeUs: number) =>
      resolveRuleset(chart, 'lr2', { lr2Gambol: level })
        .windowsAt(timeUs)
        .note.judges.slice(0, 3)
        .map(([, late]) => late / 1000);
    // LEVEL 1 is VERY HARD, LEVEL 2 narrows GREAT and GOOD to 12 ms; the EXRANK change does not move them.
    expect(windowsOf(1, 0)).toEqual([8, 24, 40]);
    expect(windowsOf(1, 6_000_000)).toEqual([8, 24, 40]);
    expect(windowsOf(2, 0)).toEqual([8, 12, 12]);
    // From the NONSTOP rank object on, LR2 reads the NONSTOP table's own values.
    expect(windowsOf(1, 10_000_000)).toEqual([12, 24, 60]);
    expect(windowsOf(2, 10_000_000)).toEqual([12, 12, 12]);
    expect(() => resolveRuleset(chart, 'beatoraja', { lr2Gambol: 1 })).toThrow('GAMBOL is available only for LR2.');
  });
});

describe('ruleset/beatoraja bmson judge_rank default', () => {
  test('a bmson chart without `judge_rank` judges like `judge_rank: 100` (the bmson default), not like #RANK 2', () => {
    const json = createEmptyJSON('bmson');
    expect(json.metadata.rank).toBeUndefined();
    const chart = { scorableNotes: [], laneDisplayMode: '7 KEY SP' };
    const absent = resolveRuleset(rulesetChartFactsFromChart(json, chart), 'beatoraja').windows;
    json.metadata.rank = { value: 100, unit: 'percent' };
    const explicit = resolveRuleset(rulesetChartFactsFromChart(json, chart), 'beatoraja').windows;
    expect(absent).toEqual(explicit);
    // beatoraja 7 KEY PGREAT at judgerank 100 is ±20 ms (it was ±15 ms, the NORMAL-rule rank-2 value of 75).
    expect(absent.note.judges[0]).toEqual([-20_000, 20_000]);
  });

  test('plugout judges a bmson chart by its judge_rank, not as the #RANK of that number', () => {
    const json = createEmptyJSON('bmson');
    const chart = { scorableNotes: [], laneDisplayMode: '7 KEY SP' };
    const goodMs = (value?: number) => {
      if (value !== undefined) json.metadata.rank = { value, unit: 'percent' };
      const goodWindow = resolveRuleset(rulesetChartFactsFromChart(json, chart), 'plugout').windows.note.judges[2]!;
      return goodWindow[1] / 1000;
    };
    // The GOOD windows of plugout's ranks 2, 2, 0 and 3.
    expect([goodMs(), goodMs(100), goodMs(33), goodMs(133)]).toEqual([100, 100, 50, 120]);
  });

  test('the replay adapter, which records `sourceExRank` only when the chart sets it, resolves the same default', () => {
    const recorded = resolveRuleset(facts({ sourceFormat: 'bmson', judgeRank: {} }), 'beatoraja');
    const explicit = resolveRuleset(
      facts({ sourceFormat: 'bmson', judgeRank: { rank: { value: 100, unit: 'percent' } } }),
      'beatoraja',
    );
    expect(recorded.windows).toEqual(explicit.windows);
    // A BMS chart without #DEFEXRANK / #RANK still falls back to beatoraja's rank-2 judgerank.
    const bms = resolveRuleset(facts({ judgeRank: {} }), 'beatoraja');
    expect(bms.windows.note.judges[0]).toEqual([-15_000, 15_000]);
  });
});

describe('effective TOTAL', () => {
  // 100 base notes: LR2 default (100 / 5 + 200) × 0.8 = 176; beatoraja default max(260, 760.5 / 7.5) = 260.
  const lr2Default = resolveLR2DefaultTotal(100);
  const beatorajaDefault = resolveBeatorajaDefaultTotal(100);
  // plugout: LR2's curve without the ×0.8, truncated — 100 / 5 + 200 = 220.
  const defaults = { lr2: lr2Default, beatoraja: beatorajaDefault, dx: lr2Default, plugout: 220 } as const;

  test('the default formulas give the expected values for 100 notes', () => {
    expect(lr2Default).toBeCloseTo(176, 9);
    expect(beatorajaDefault).toBe(260);
  });

  test('LR2 keeps TOTAL in an int: #TOTAL and the default are truncated, below 1 is the default (#1081)', () => {
    expect(resolveRuleset(facts({ total: { value: 179.68, unit: 'absolute' } }), 'lr2').effectiveTotal).toBe(179);
    expect(resolveRuleset(facts({ total: { value: 0.5, unit: 'absolute' } }), 'lr2').effectiveTotal).toBe(176);
    // 123 notes: (123 / 5 + 200) × 0.8 = 179.68, kept as 179.
    expect(resolveLR2DefaultTotal(123)).toBeCloseTo(179.68, 9);
    expect(
      resolveRuleset(facts({ notes: { ...createEmptyRulesetNoteCounts(), normal: 123 } }), 'lr2').effectiveTotal,
    ).toBe(179);
    // The other rulesets keep the fraction.
    expect(resolveRuleset(facts({ total: { value: 179.68, unit: 'absolute' } }), 'beatoraja').effectiveTotal).toBe(
      179.68,
    );
  });

  for (const id of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
    describe(id, () => {
      test('BMS #TOTAL is an absolute TOTAL', () => {
        expect(resolveRuleset(facts({ total: { value: 300, unit: 'absolute' } }), id).effectiveTotal).toBe(300);
      });

      test('BMS without #TOTAL (or with #TOTAL <= 0) uses the ruleset default', () => {
        expect(resolveRuleset(facts(), id).effectiveTotal).toBeCloseTo(defaults[id], 9);
        expect(resolveRuleset(facts({ total: { value: 0, unit: 'absolute' } }), id).effectiveTotal).toBeCloseTo(
          defaults[id],
          9,
        );
      });

      test('bmson total is a percentage of the ruleset default', () => {
        // The parser pins an absent bmson `total` to the spec default 100, so 100 and "absent" must agree.
        expect(resolveRuleset(facts({ sourceFormat: 'bmson' }), id).effectiveTotal).toBeCloseTo(defaults[id], 9);
        expect(
          resolveRuleset(facts({ sourceFormat: 'bmson', total: { value: 100, unit: 'percent' } }), id).effectiveTotal,
        ).toBeCloseTo(defaults[id], 9);
        expect(
          resolveRuleset(facts({ sourceFormat: 'bmson', total: { value: 150, unit: 'percent' } }), id).effectiveTotal,
        ).toBeCloseTo(defaults[id] * 1.5, 9);
      });

      test('bmson total 0 falls back to 100 % of the ruleset default (beatoraja BMSPlayerRule)', () => {
        expect(
          resolveRuleset(facts({ sourceFormat: 'bmson', total: { value: 0, unit: 'percent' } }), id).effectiveTotal,
        ).toBeCloseTo(defaults[id], 9);
      });
    });
  }

  test('the lr2 GROOVE gauge recovers from the effective TOTAL of a bmson chart', () => {
    // 100 % of the LR2 default over 100 notes: +1.76 per PGREAT, not +1.00 (an absolute TOTAL 100).
    const gauge = resolveRuleset(facts({ sourceFormat: 'bmson', total: { value: 100, unit: 'percent' } }), 'lr2').gauge;
    // LR2 divides in float32: `total / (float)notes` (#1090).
    expect(gauge.values[0]).toBe(Math.fround(lr2Default / 100));
  });
});

describe('ruleset chart-facts adapters agree', () => {
  test('the engine adapter and the replay adapter derive the same facts from one chart', () => {
    // A live play and a replay of that same play must resolve the SAME ruleset, so the two adapters have to agree.
    const json = createEmptyJSON('bms');
    json.metadata.rank = { value: 2, unit: 'index' };
    json.metadata.total = { value: 300, unit: 'absolute' };
    json.metadata.lnMode = 2;

    const scorableNotes = [
      { channel: '11', seconds: 1, beat: 0, judged: false, event: {} as never },
      { channel: '12', seconds: 2, endSeconds: 3, beat: 0, judged: false, event: {} as never },
    ] as never;
    const fromChart = rulesetChartFactsFromChart(json, { scorableNotes, laneDisplayMode: '7 KEY SP' });

    const replay: BeMusicReplay = {
      format: 'be-music-replay',
      version: '0.0.0',
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bms',
        laneMode: '7 KEY SP',
        total: { value: 300, unit: 'absolute' },
        lnMode: 2,
        judgeRank: { rank: { value: 2, unit: 'index' } },
        notes: [
          { channel: '11', type: 'normal', timeUs: 1_000_000 },
          { channel: '12', type: 'long', timeUs: 2_000_000, endTimeUs: 3_000_000, lnMode: 2 },
        ],
      },
      inputs: [],
      play: {
        inputSources: [],
        mode: 'manual',
        autoScratch: { p1: false, p2: false },
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
      },
    };
    const fromReplay = rulesetChartFactsFromReplay(replay);

    expect(fromChart).toEqual(fromReplay);
    // …and therefore resolve identical rulesets.
    for (const id of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
      expect(resolveRuleset(fromChart, id).noteCount).toBe(resolveRuleset(fromReplay, id).noteCount);
      expect(resolveRuleset(fromChart, id).effectiveTotal).toBe(resolveRuleset(fromReplay, id).effectiveTotal);
    }
  });

  test('a bmson play and its replay resolve the same effective TOTAL', () => {
    const json = createEmptyJSON('bmson');
    json.metadata.total = { value: 150, unit: 'percent' };
    const scorableNotes = [{ channel: '11', seconds: 1, beat: 0, judged: false, event: {} as never }] as never;
    const fromChart = rulesetChartFactsFromChart(json, { scorableNotes, laneDisplayMode: '7 KEY SP' });
    const replay: BeMusicReplay = {
      format: 'be-music-replay',
      version: '0.0.0',
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bmson',
        laneMode: '7 KEY SP',
        total: { value: 150, unit: 'percent' },
        lnMode: 1,
        judgeRank: {},
        notes: [{ channel: '11', type: 'normal', timeUs: 1_000_000 }],
      },
      inputs: [],
      play: {
        inputSources: [],
        mode: 'manual',
        autoScratch: { p1: false, p2: false },
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
      },
    };
    const fromReplay = rulesetChartFactsFromReplay(replay);
    expect(fromChart).toEqual(fromReplay);
    for (const id of ['lr2', 'beatoraja', 'dx', 'plugout'] as const) {
      const live = resolveRuleset(fromChart, id).effectiveTotal;
      expect(resolveRuleset(fromReplay, id).effectiveTotal).toBe(live);
      // 150 % of the ruleset's default for one note, never an absolute TOTAL 150.
      const fallback =
        id === 'beatoraja'
          ? resolveBeatorajaDefaultTotal(1)
          : id === 'plugout'
            ? resolvePlugoutDefaultTotal(1)
            : id === 'lr2'
              ? Math.trunc(resolveLR2DefaultTotal(1))
              : resolveLR2DefaultTotal(1);
      expect(live).toBeCloseTo(fallback * 1.5, 9);
    }
  });
});

describe('LR2 and beatoraja TOTAL counts charge tails', () => {
  test.each([
    [{ normal: 100, long: { 1: 0, 2: 0, 3: 0, 4: 0 } }, 100],
    [{ normal: 0, long: { 1: 100, 2: 0, 3: 0, 4: 0 } }, 100],
    [{ normal: 0, long: { 1: 0, 2: 100, 3: 0, 4: 0 } }, 200],
    [{ normal: 0, long: { 1: 0, 2: 0, 3: 100, 4: 0 } }, 200],
    [{ normal: 100, long: { 1: 100, 2: 200, 3: 100, 4: 0 } }, 800],
  ] as const)('uses every judgment note for recovery: %j', (notes, count) => {
    const chart = facts({ notes, total: { value: 165, unit: 'absolute' } });
    const rule = resolveRuleset(chart, 'beatoraja');
    expect(rule.noteCount).toBe(count);
    // beatoraja's TOTAL modifier rounds to float32 (#1090).
    expect(rule.gauge.values[0]).toBe(Math.fround(165 / count));
    expect(resolveRuleset(chart, 'beatoraja', { gauge: 'HARD' }).gauge.values[0]).toBeCloseTo(
      Math.min(0.15, 10 / count),
      6,
    );
    const lr2 = resolveRuleset(chart, 'lr2');
    expect(lr2.noteCount).toBe(count);
    expect(lr2.gauge.values[0]).toBe(Math.fround(165 / count));
  });

  test('uses judgment notes for default TOTAL and bmson percentage TOTAL', () => {
    const notes = { normal: 0, long: { 1: 0, 2: 500, 3: 0, 4: 0 } };
    expect(resolveRuleset(facts({ notes }), 'beatoraja').effectiveTotal).toBe(resolveBeatorajaDefaultTotal(1000));
    expect(
      resolveRuleset(facts({ notes, sourceFormat: 'bmson', total: { value: 150, unit: 'percent' } }), 'beatoraja')
        .effectiveTotal,
    ).toBe(resolveBeatorajaDefaultTotal(1000) * 1.5);
    expect(resolveRuleset(facts({ notes }), 'lr2').effectiveTotal).toBe(Math.trunc(resolveLR2DefaultTotal(1000)));
  });
});

test('keeps EX-HARD source tables distinct from HAZARD and rejects a new LR2 EX-HARD pick', () => {
  const chart = facts();
  const beatoraja = resolveRuleset(chart, 'beatoraja', { selectedGauge: 'EX-HARD' }).gauge;
  const ac = resolveRuleset(chart, 'dx', { selectedGauge: 'EX-HARD' }).gauge;
  expect(beatoraja.id).toBe('EX-HARD');
  expect(ac.id).toBe('EX-HARD');
  expect(beatoraja.survival).toBe(true);
  expect(ac.survival).toBe(true);
  expect(beatoraja.min).toBe(0);
  expect(beatoraja.death).toBeUndefined();
  expect(beatoraja.values.slice(3)).toEqual([-8, -16, -8]);
  expect(ac.values.slice(3)).toEqual([-10, -18, -10]);
  expect(ac.death).toBeUndefined();
  expect(() => resolveRuleset(chart, 'lr2', { selectedGauge: 'EX-HARD' })).toThrow(/no EX-HARD/);
});

test('refuses a bare DEATH under That-Which-Must-Not-Be-Named outside a course, as LR2 refuses EX-HARD', () => {
  const chart = facts();
  for (const selectedGauge of ['DEATH', 'DEATH-CORRECTED'] as const) {
    expect(() => resolveRuleset(chart, 'dx', { selectedGauge })).toThrow(new RegExp(`no ${selectedGauge} gauge`));
  }
  // Another source's DEATH keeps its source's gauge, and a course stage plays DEATH on the course gauges.
  expect(resolveRuleset(chart, 'dx', { selectedGauge: 'lr2:DEATH' }).gauge.id).toBe('DEATH');
  expect(resolveRuleset(chart, 'dx', { selectedGauge: 'DEATH', course: { kind: 'grade' } }).gauge.id).toBe(
    'EXHARDCLASS',
  );
});

test('uses each source ASSIST EASY border and damage without changing input assists', () => {
  const beatoraja = resolveRuleset(facts(), 'beatoraja', { selectedGauge: 'ASSIST-EASY' }).gauge;
  const ac = resolveRuleset(facts(), 'dx', { selectedGauge: 'ASSIST-EASY' }).gauge;
  expect(beatoraja).toMatchObject({ id: 'ASSIST-EASY', initial: 20, border: 60, survival: false });
  expect(beatoraja.values.slice(3)).toEqual([-1.5, -3, -0.5]);
  expect(ac).toMatchObject({ id: 'ASSISTED-EASY', initial: 22, border: 60, survival: false });
  expect(ac.values.slice(3)).toEqual([-1.6, -4.8, -1.6]);
  expect(
    resolveRuleset(facts({ laneMode: '5 KEY SP' }), 'beatoraja', { selectedGauge: 'ASSIST-EASY' }).gauge.border,
  ).toBe(50);
  expect(() => resolveRuleset(facts(), 'lr2', { selectedGauge: 'ASSIST-EASY' })).toThrow(/no ASSIST-EASY/);
});
