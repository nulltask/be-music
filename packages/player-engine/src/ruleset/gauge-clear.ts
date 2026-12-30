import type { RulesetId } from './definitions.ts';
import { resolveDXGauge, resolveBeatorajaGauge, resolveLR2Gauge, type GaugeSpec } from './gauge-tables.ts';
import { resolveGaugeTypes } from './gauge-type.ts';
import { resolvePlugoutGauge } from './plugout.ts';

// A gauge's clear border depends on neither, so any chart's will do.
const ANY_TOTAL = 300;
const ANY_NOTE_COUNT = 1000;

function gaugeOf(source: RulesetId, gaugeId: string, laneMode: string): GaugeSpec {
  switch (source) {
    case 'lr2':
      return resolveLR2Gauge(gaugeId, ANY_TOTAL, ANY_NOTE_COUNT);
    case 'beatoraja':
      return resolveBeatorajaGauge(gaugeId, ANY_TOTAL, ANY_NOTE_COUNT, laneMode);
    case 'plugout':
      return resolvePlugoutGauge(gaugeId, ANY_TOTAL, ANY_NOTE_COUNT);
    case 'dx':
      return resolveDXGauge(gaugeId, ANY_NOTE_COUNT);
  }
}

/**
 * A gauge's value in percent (0..100) of its maximum; 0 for a gauge without one. The engine's frames carry the gauge's
 * own value, which on beatoraja's 9 KEY gauges runs to 120, so whatever reads a percentage takes it from here. A whole
 * value of a 100 gauge comes out whole: LR2 truncates the figure it draws.
 */
export function gaugePercent(gauge: { readonly current: number; readonly max: number }): number {
  return gauge.max > 0 ? (gauge.current * 100) / gauge.max : 0;
}

/** Where a gauge clears, in percent of its maximum, as {@link gaugePercent} reads its value. */
export function gaugeBorderPercent(gauge: { readonly clearThreshold: number; readonly max: number }): number {
  return gaugePercent({ current: gauge.clearThreshold, max: gauge.max });
}

/**
 * Where a single play's recovery gauge clears, in percent of its maximum as a replay's result reports the final gauge
 * (`ReplayRulesetResult.gauge.final`). `gaugeId` is the gauge the play ended on (`gauge.type`) and `source` the ruleset
 * whose gauge it is; beatoraja's borders differ by `laneMode`. `undefined` for a gauge that clears by surviving, and for
 * an id `source` has no gauge of.
 */
export function resolveGaugeClearPercent(source: RulesetId, gaugeId: string, laneMode: string): number | undefined {
  const spec = gaugeOf(source, gaugeId, laneMode);
  return spec.id !== gaugeId || spec.survival || spec.border <= 0 ? undefined : (spec.border / spec.max) * 100;
}

/** A gauge's maximum and the value it clears at, 0 for one that clears by surviving. */
export interface GaugeBorder {
  readonly max: number;
  readonly border: number;
}

/** The maximum and the clear border of every gauge `source` offers a single play on `laneMode`, in its menu's order. */
export function resolveGaugeBorders(source: RulesetId, laneMode: string): readonly GaugeBorder[] {
  return resolveGaugeTypes(source).map((type) => {
    // The sources but LR2 call the default gauge by another name, and take it for a name they do not know.
    const { max, border, survival } = gaugeOf(source, type, laneMode);
    return { max, border: survival ? 0 : border };
  });
}
