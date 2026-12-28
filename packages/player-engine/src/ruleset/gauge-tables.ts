// The gauges each ruleset plays: the default TOTAL, LR2's, beatoraja's and dx's gauge tables, and the values they
// derive from TOTAL and the note count. `definitions.ts` picks one of them for a play.

import { hasBeatorajaRulesSince, type BeatorajaRules } from './beatoraja-rules.ts';
import { BEATORAJA_MODES, resolveBeatorajaMode } from './beatoraja-windows.ts';
import type { GaugeJudgeIndex } from './gauge.ts';
import { createLR2GoodAttackGauge, createLR2PerfectAttackGauge } from './lr2-attack.ts';

export interface GaugeGutsStep {
  /** Restrict softening to these judgments; omitted preserves a source table's unrestricted behavior. */
  judges?: readonly GaugeJudgeIndex[];
  /** Gauge value below (or at, when `inclusive`) which the damage multiplier applies. */
  threshold: number;
  multiplier: number;
  inclusive?: boolean;
}

export interface GaugeSpec {
  /** Suppress every positive delta, including HCN and raw deltas; damage and initial values are unchanged. */
  recoveryDisabled?: boolean;
  /** Ruleset-scoped gauge label reported in the result. */
  id: string;
  min: number;
  max: number;
  initial: number;
  /** Clear border; survival gauges use 0 (clear = survive). */
  border: number;
  /** Survival gauges fail the moment they reach 0. */
  survival: boolean;
  /** LR2 survival gauges: values below this collapse to 0 (death border). */
  death?: number;
  /** A survival gauge that also needs this value at the end to clear: LR2's HAZARD on a single chart (80). */
  clearBorder?: number;
  /**
   * LR2: landmine damage stops at this value instead of going lower. LR2 holds HP at 2 when the player picked GROOVE
   * or EASY, in a course too (OpenLR2 `LR2f.cpp` L2054-L2056), where the course gauge itself has no 2 % floor.
   */
  mineFloor?: number;
  /** Per-judge deltas in percent, `[PG, GR, GD, BD, missPOOR, emptyPOOR]`, AFTER TOTAL modifiers. */
  values: readonly [number, number, number, number, number, number];
  /** Low-gauge damage reduction steps (first match wins). */
  guts: readonly GaugeGutsStep[];
  /**
   * plugout's grade gauges: damage scales by `base + perGauge × value` (the value before the judgment) while the gauge
   * is above 0, instead of `guts`.
   */
  damageScale?: { base: number; perGauge: number };
  /**
   * plugout's grade NORMAL / EASY: on reaching 0 the gauge does not fail but plays on `initial` lives, each judgment
   * costing `costs[judge]` (`[PG, GR, GD, BD, missPOOR, emptyPOOR]`); it fails when none are left, and clears while any
   * are.
   */
  lives?: { initial: number; costs: readonly [number, number, number, number, number, number] };
  /**
   * beatoraja: the gauge, its deltas and every update run in Java `float` (`GrooveGauge.Gauge`), so each step rounds to
   * float32. LR2 keeps HP and its deltas in `double` (#1090).
   */
  float32?: boolean;
}

/** LR2 default TOTAL (OpenLR2 `LR2_bmsload.cpp`): piecewise-linear in the note count, ×0.8. */
export function resolveLR2DefaultTotal(noteCount: number): number {
  const n = Math.max(0, noteCount);
  let base: number;
  if (n < 400) {
    base = n / 5 + 200;
  } else if (n < 600) {
    base = (n - 400) / 2.5 + 280;
  } else {
    base = (n - 600) / 5 + 360;
  }
  return base * 0.8;
}

/** beatoraja default TOTAL (`BMSPlayerRule.calculateDefaultTotal`, keyboard modes excluded). */
export function resolveBeatorajaDefaultTotal(noteCount: number): number {
  const n = Math.max(1, noteCount);
  return Math.max(260.0, (7.605 * n) / (0.01 * n + 6.5));
}

/**
 * That-Which-Must-Not-Be-Named gauge recovery unit ("a value", percent per PGREAT/GREAT) — https://iidx.org measurement: `260 / n` up to 338
 * notes, `760.5 / (n + 650)` beyond, rounded to the nearest 0.02 %.
 */
export function resolveDXGaugeUnit(noteCount: number): number {
  const n = Math.max(1, noteCount);
  const raw = n <= 338 ? 260 / n : 760.5 / (n + 650);
  return Math.round(raw / 0.02 + 1e-9) * 0.02;
}

/**
 * lr2oraja `MODIFY_DAMAGE` — LR2 HARD/EX-HARD damage multiplier from TOTAL (fix1) and note count (fix2).
 */
export function resolveLR2HardDamageMultiplier(total: number, noteCount: number): number {
  const fix1 = 10.0 / Math.min(10.0, Math.max(1.0, Math.floor(total / 16.0) - 5.0));
  const n = noteCount;
  let fix2: number;
  if (n <= 20) fix2 = 10.0;
  else if (n < 30) fix2 = 8.0 + 0.2 * (30 - n);
  else if (n < 60) fix2 = 5.0 + (0.2 * (60 - n)) / 3.0;
  else if (n < 125) fix2 = 4.0 + (125 - n) / 65.0;
  else if (n < 250) fix2 = 3.0 + 0.008 * (250 - n);
  else if (n < 500) fix2 = 2.0 + 0.004 * (500 - n);
  else if (n < 1000) fix2 = 1.0 + 0.002 * (1000 - n);
  else fix2 = 1.0;
  return Math.max(fix1, fix2);
}

/** beatoraja `LIMIT_INCREMENT` — HARD/EX-HARD recovery scale from TOTAL and note count. */
export function resolveBeatorajaHardRecoverMultiplier(total: number, noteCount: number): number {
  const pg = Math.max(Math.min(0.15, (2 * total - 320) / Math.max(1, noteCount)), 0);
  return pg / 0.15;
}

/** A gauge's judgment deltas, `[PG, GR, GD, BD, missPOOR, emptyPOOR]`. */
export type GaugeValues = GaugeSpec['values'];

/** Maps each of a gauge's six judgment deltas, keeping the six-value shape. */
export function mapGaugeValues(values: GaugeValues, map: (value: number, index: number) => number): GaugeValues {
  return [
    map(values[0], 0),
    map(values[1], 1),
    map(values[2], 2),
    map(values[3], 3),
    map(values[4], 4),
    map(values[5], 5),
  ];
}

/**
 * LR2's recovery gauges: PGREAT and GREAT gain `total / (float)notes` and GOOD `total / (float)(notes + notes)`, a
 * float32 division, which EASY then multiplies by 1.2 in `double` (OpenLR2 `LR2f.cpp` L27658-L27684) [R]. Damage stays
 * as given.
 */
function lr2RecoveryValues(
  multiplier: number,
  damage: readonly [number, number, number],
  total: number,
  noteCount: number,
): GaugeValues {
  const notes = Math.max(1, noteCount);
  const gain = Math.fround(total / notes) * multiplier;
  return [gain, gain, Math.fround(total / (notes + notes)) * multiplier, ...damage];
}

const FLOAT_0_15 = Math.fround(0.15);

/** MODIFY_DAMAGE's TOTAL steps and their damage multipliers (`GaugeModifier`), the multipliers in Java `float`. */
const BEATORAJA_DAMAGE_TOTALS: readonly number[] = [240, 230, 210, 200, 180, 160, 150, 130, 120, 0];
const BEATORAJA_DAMAGE_MULTIPLIERS: readonly number[] = [1, 1.11, 1.25, 1.5, 1.666, 2, 2.5, 3.333, 5, 10].map(
  Math.fround,
);

/** What scales a gauge's gains or losses; `legacy-damage` is MODIFY_DAMAGE up to beatoraja 0.8.9. */
type BeatorajaGaugeModifier = 'total' | 'limit' | 'damage' | 'legacy-damage';

/** MODIFY_DAMAGE's factor from the note count, in Java `float` (`GaugeModifier.lr2NoteDamageMultiplier`, 0.9.0) [V]. */
function beatorajaNoteDamage(notes: number): number {
  const f32 = Math.fround;
  if (notes >= 1000) return 1;
  if (notes >= 500) return f32(1 + f32((1000 - notes) * f32(0.002)));
  if (notes >= 250) return f32(2 + f32((500 - notes) * f32(0.004)));
  if (notes >= 125) return f32(3 + f32((250 - notes) * f32(0.008)));
  if (notes >= 60) return f32(4 + f32((125 - notes) / 65));
  if (notes >= 30) return f32(5 + f32((60 - notes) / 15));
  if (notes >= 20) return f32(8 + f32((30 - notes) * f32(0.2)));
  return 10;
}

/** The same factor up to 0.8.9. Its loop runs on past the note count, so only a chart of a few notes loses more. */
function legacyBeatorajaNoteDamage(notes: number): number {
  const f32 = Math.fround;
  let factor = 1;
  let note = 1000;
  let step = f32(0.002);
  while (note > notes || note > 1) {
    factor = f32(factor + f32(step * (note - Math.max(notes, Math.trunc(note / 2)))));
    note = Math.trunc(note / 2);
    step = f32(step * 2);
  }
  return factor;
}

/**
 * beatoraja's gauge table as `GrooveGauge.Gauge` builds it in Java `float`: the base values are float constants, and
 * TOTAL, LIMIT_INCREMENT and MODIFY_DAMAGE round to float32 where Java does (`GaugeModifier`, beatoraja 0.9.0) [V].
 */
function beatorajaGaugeValues(
  modifier: BeatorajaGaugeModifier | undefined,
  base: GaugeValues,
  total: number,
  noteCount: number,
): GaugeValues {
  const notes = Math.max(1, noteCount);
  const f32 = Math.fround;
  // LIMIT_INCREMENT scales the gains and MODIFY_DAMAGE the losses, each by one factor; TOTAL rescales each gain itself.
  let scale = 1;
  if (modifier === 'limit') {
    const pg = f32(Math.max(Math.min(FLOAT_0_15, (2 * total - 320) / notes), 0));
    scale = f32(pg / FLOAT_0_15);
  } else if (modifier === 'damage' || modifier === 'legacy-damage') {
    const totals = BEATORAJA_DAMAGE_TOTALS;
    let index = 0;
    while (index < totals.length - 1 && total < totals[index]!) index++;
    const noteDamage = modifier === 'damage' ? beatorajaNoteDamage(notes) : legacyBeatorajaNoteDamage(notes);
    scale = Math.max(BEATORAJA_DAMAGE_MULTIPLIERS[index]!, noteDamage);
  }
  return mapGaugeValues(base, (baseValue) => {
    const value = f32(baseValue);
    if (modifier === 'total') return value > 0 ? f32((value * total) / notes) : value;
    if (modifier === 'limit') return value > 0 ? f32(value * scale) : value;
    if (modifier !== undefined && value < 0) return f32(value * scale);
    return value;
  });
}

function scaleNegative(values: GaugeValues, multiplier: number): GaugeValues {
  return mapGaugeValues(values, (value) => (value < 0 ? value * multiplier : value));
}

export function resolveLR2Gauge(gaugeId: string, total: number, noteCount: number): GaugeSpec {
  switch (gaugeId) {
    case 'P-ATTACK':
      return createLR2PerfectAttackGauge();
    case 'G-ATTACK':
      return createLR2GoodAttackGauge(resolveLR2HardDamageMultiplier(total, noteCount));
    case 'EASY':
      return {
        id: 'EASY',
        min: 2,
        max: 100,
        initial: 20,
        border: 80,
        survival: false,
        values: lr2RecoveryValues(1.2, [-3.2, -4.800000000000001, -1.6], total, noteCount),
        guts: [],
      };
    case 'HARD': {
      const damage = resolveLR2HardDamageMultiplier(total, noteCount);
      return {
        id: 'HARD',
        min: 0,
        max: 100,
        initial: 100,
        border: 0,
        survival: true,
        death: 2,
        values: scaleNegative([0.1, 0.1, 0.05, -6.0, -10.0, -2.0], damage),
        guts: [{ threshold: 32, multiplier: 0.6 }],
      };
    }
    case 'EX-HARD': {
      const damage = resolveLR2HardDamageMultiplier(total, noteCount);
      return {
        id: 'EX-HARD',
        min: 0,
        max: 100,
        initial: 100,
        border: 0,
        survival: true,
        death: 2,
        values: scaleNegative([0.1, 0.1, 0.05, -12.0, -20.0, -2.0], damage),
        guts: [],
      };
    }
    case 'DEATH':
    case 'DEATH-CORRECTED':
      // LR2's own DEATH table (OpenLR2 LR2f.cpp L27673-L27680; LR2body.exe `ParseBMSFile` case 2 at 0x4b5c2e):
      // no gain at all, BAD / POOR kill, and an empty POOR costs nothing. beatoraja's HAZARD_LR2 differs. LR2's
      // CheckClear also wants HP 80 at the end of a single chart, as for GROOVE (L1842-L1862), so a mine can leave a
      // surviving run FAILED; the corrected HAZARD clears by surviving (#1082).
      return {
        id: gaugeId,
        min: 0,
        max: 100,
        initial: 100,
        border: 0,
        survival: true,
        death: 2,
        values: [0, 0, 0, -100, -100, 0],
        guts: [],
        ...(gaugeId === 'DEATH' ? { clearBorder: 80 } : {}),
      };
    default:
      return {
        id: 'GROOVE',
        min: 2,
        max: 100,
        initial: 20,
        border: 80,
        survival: false,
        values: lr2RecoveryValues(1, [-4.0, -6.0, -2.0], total, noteCount),
        guts: [],
      };
  }
}

const BEATORAJA_HARD_GUTS: readonly GaugeGutsStep[] = [
  { threshold: 10, multiplier: 0.4 },
  { threshold: 20, multiplier: 0.5 },
  { threshold: 30, multiplier: 0.6 },
  { threshold: 40, multiplier: 0.7 },
  { threshold: 50, multiplier: 0.8 },
];

/** beatoraja `GaugeProperty`: the gauge table family; a play mode picks its own unless PRACTICE names one. */
export type BeatorajaGaugeCategory = 'FIVEKEYS' | 'SEVENKEYS' | 'PMS' | 'KEYBOARD' | 'LR2';

// GaugeProperty.java: modifier, minimum, maximum, initial value, clear border, judge deltas and guts.
type BeatorajaGaugeProperty = readonly [
  modifier: BeatorajaGaugeModifier | undefined,
  min: number,
  max: number,
  initial: number,
  border: number,
  values: GaugeValues,
  guts?: readonly GaugeGutsStep[],
];
const BEATORAJA_SINGLE_GAUGES: Record<BeatorajaGaugeCategory, readonly BeatorajaGaugeProperty[]> = {
  // Selectable only from PRACTICE's GAUGE CATEGORY.
  LR2: [
    ['total', 2, 100, 20, 60, [1.2, 1.2, 0.6, -3.2, -4.8, -1.6]],
    ['total', 2, 100, 20, 80, [1.2, 1.2, 0.6, -3.2, -4.8, -1.6]],
    ['total', 2, 100, 20, 80, [1, 1, 0.5, -4, -6, -2]],
    ['damage', 0, 100, 100, 0, [0.1, 0.1, 0.05, -6, -10, -2], [{ threshold: 30, multiplier: 0.6 }]],
    ['damage', 0, 100, 100, 0, [0.1, 0.1, 0.05, -12, -20, -2]],
    [undefined, 0, 100, 100, 0, [0.15, 0.06, 0, -100, -100, -10]],
  ],
  FIVEKEYS: [
    ['total', 2, 100, 20, 50, [1, 1, 0.5, -1.5, -3, -0.5]],
    ['total', 2, 100, 20, 75, [1, 1, 0.5, -1.5, -4.5, -1]],
    ['total', 2, 100, 20, 75, [1, 1, 0.5, -3, -6, -2]],
    ['limit', 0, 100, 100, 0, [0, 0, 0, -5, -10, -5]],
    ['limit', 0, 100, 100, 0, [0, 0, 0, -10, -20, -10]],
    [undefined, 0, 100, 100, 0, [0, 0, 0, -100, -100, -100]],
  ],
  SEVENKEYS: [
    ['total', 2, 100, 20, 60, [1, 1, 0.5, -1.5, -3, -0.5]],
    ['total', 2, 100, 20, 80, [1, 1, 0.5, -1.5, -4.5, -1]],
    ['total', 2, 100, 20, 80, [1, 1, 0.5, -3, -6, -2]],
    ['limit', 0, 100, 100, 0, [0.15, 0.12, 0.03, -5, -10, -5], BEATORAJA_HARD_GUTS],
    ['limit', 0, 100, 100, 0, [0.15, 0.06, 0, -8, -16, -8]],
    [undefined, 0, 100, 100, 0, [0.15, 0.06, 0, -100, -100, -10]],
  ],
  PMS: [
    ['total', 2, 120, 30, 65, [1, 1, 0.5, -1, -2, -2]],
    ['total', 2, 120, 30, 85, [1, 1, 0.5, -1, -3, -3]],
    ['total', 2, 120, 30, 85, [1, 1, 0.5, -2, -6, -6]],
    ['limit', 0, 100, 100, 0, [0.15, 0.12, 0.03, -5, -10, -10], BEATORAJA_HARD_GUTS],
    ['limit', 0, 100, 100, 0, [0.15, 0.06, 0, -10, -15, -15]],
    [undefined, 0, 100, 100, 0, [0.15, 0.06, 0, -100, -100, -100]],
  ],
  KEYBOARD: [
    ['total', 2, 100, 30, 50, [1, 1, 0.5, -1, -2, -1]],
    ['total', 2, 100, 20, 70, [1, 1, 0.5, -1, -3, -1]],
    ['total', 2, 100, 20, 70, [1, 1, 0.5, -2, -4, -2]],
    ['limit', 0, 100, 100, 0, [0.2, 0.2, 0.1, -4, -8, -4], BEATORAJA_HARD_GUTS],
    ['limit', 0, 100, 100, 0, [0.2, 0.1, 0, -6, -12, -6]],
    [undefined, 0, 100, 100, 0, [0.2, 0.1, 0, -100, -100, -100]],
  ],
};
/**
 * EX-HARD on 5 and 10 keys up to beatoraja 0.8.9, whose losses grew with a low TOTAL or only a few notes. 0.9.0 leaves
 * them as they are, as on the other modes.
 */
const LEGACY_FIVEKEYS_EX_HARD: BeatorajaGaugeProperty = ['legacy-damage', 0, 100, 100, 0, [0, 0, 0, -10, -20, -10]];
const BEATORAJA_SINGLE_GAUGE_IDS = ['ASSIST-EASY', 'EASY', 'NORMAL', 'HARD', 'EX-HARD', 'HAZARD'];

export function resolveBeatorajaGaugeCategory(laneMode: string): BeatorajaGaugeCategory {
  const mode = resolveBeatorajaMode(laneMode);
  return mode === BEATORAJA_MODES.FIVEKEYS
    ? 'FIVEKEYS'
    : mode === BEATORAJA_MODES.PMS
      ? 'PMS'
      : mode === BEATORAJA_MODES.KEYBOARD
        ? 'KEYBOARD'
        : 'SEVENKEYS';
}

/** How a beatoraja gauge is read other than by the chart's lane mode and the present tables. */
export interface BeatorajaGaugeOptions {
  /** PRACTICE's `GAUGE CATEGORY`, in place of the lane mode's. */
  category?: BeatorajaGaugeCategory;
  /** The release whose tables are read; the current one's when absent. */
  rules?: BeatorajaRules;
}

export function resolveBeatorajaGauge(
  gaugeId: string,
  total: number,
  noteCount: number,
  laneMode: string,
  { category = resolveBeatorajaGaugeCategory(laneMode), rules }: BeatorajaGaugeOptions = {},
): GaugeSpec {
  const index = BEATORAJA_SINGLE_GAUGE_IDS.indexOf(gaugeId);
  const row =
    category === 'FIVEKEYS' && gaugeId === 'EX-HARD' && !hasBeatorajaRulesSince(rules, '0.9.0')
      ? LEGACY_FIVEKEYS_EX_HARD
      : BEATORAJA_SINGLE_GAUGES[category][index >= 0 ? index : 2]!;
  const [modifier, min, max, initial, border, base, guts = []] = row;
  const values = beatorajaGaugeValues(modifier, base, total, noteCount);
  const f32Guts = guts.map((step) => ({ ...step, multiplier: Math.fround(step.multiplier) }));
  return {
    id: index >= 0 ? gaugeId : 'NORMAL',
    min,
    max,
    initial,
    border,
    survival: min === 0,
    values,
    guts: f32Guts,
    float32: true,
  };
}

export function resolveDXGauge(gaugeId: string, noteCount: number): GaugeSpec {
  const a = resolveDXGaugeUnit(noteCount);
  switch (gaugeId) {
    case 'ASSISTED-EASY':
      return {
        id: 'ASSISTED-EASY',
        min: 0,
        max: 100,
        initial: 22,
        border: 60,
        survival: false,
        values: [a, a, a / 2, -1.6, -4.8, -1.6],
        guts: [],
      };
    case 'EASY':
      return {
        id: 'EASY',
        min: 0,
        max: 100,
        initial: 22,
        border: 80,
        survival: false,
        values: [a, a, a / 2, -1.6, -4.8, -1.6],
        guts: [],
      };
    case 'HARD':
      return {
        id: 'HARD',
        min: 0,
        max: 100,
        initial: 100,
        border: 0,
        survival: true,
        // Low Life Adjustment: at or below 30 %, BAD / POOR damage is halved (https://iidx.org).
        values: [0.16, 0.16, 0, -5, -9, -5],
        guts: [{ threshold: 30, multiplier: 0.5, inclusive: true }],
      };
    case 'EX-HARD':
      return {
        id: 'EX-HARD',
        min: 0,
        max: 100,
        initial: 100,
        border: 0,
        survival: true,
        values: [0.16, 0.16, 0, -10, -18, -10],
        guts: [],
      };
    default:
      return {
        id: 'NORMAL',
        min: 0,
        max: 100,
        initial: 22,
        border: 80,
        survival: false,
        values: [a, a, a / 2, -2, -6, -2],
        guts: [],
      };
  }
}
