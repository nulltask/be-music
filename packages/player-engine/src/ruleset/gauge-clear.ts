import type { RulesetId } from './definitions.ts';
import { resolve____Gauge, resolveBeatorajaGauge, resolveLR2Gauge, type GaugeSpec } from './gauge-tables.ts';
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
    default:
      return resolve____Gauge(gaugeId, ANY_NOTE_COUNT);
  }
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
