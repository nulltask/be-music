import { gaugeBorderPercent } from '@be-music/player-engine/ruleset';
import type { PlayGauge } from '../play-state/types.ts';
import type { PlayResult } from './result.ts';

/**
 * The gauge a play or a run ended on as its result carries it: on its own scale, with its clear border in percent and its
 * TOTAL beside it. The results of a single play and of a course run both go through here.
 */
export function resultGaugeOf(finalGauge: PlayGauge): Pick<PlayResult, 'finalGauge' | 'gaugeBorder' | 'gaugeTotal'> {
  const { border, max, total } = finalGauge;
  return {
    finalGauge,
    ...(border !== undefined && max > 0 ? { gaugeBorder: gaugeBorderPercent({ clearThreshold: border, max }) } : {}),
    ...(total !== undefined ? { gaugeTotal: total } : {}),
  };
}
