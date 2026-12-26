import { BEATORAJA_NUM } from '../runtime-ids.ts';
import type { BeatorajaDensity, BeatorajaNoteBreakdown } from './inputs.ts';

/**
 * A chart's note kinds (350 plain, 351 long, 352 scratch, 353 long scratch) and its notes per second (360 / 361 the
 * peak, 362 / 363 the end, 364 / 365 the average, each a whole number and two decimals), which every screen reads of
 * its chart (`SongInformation`). `undefined` for another id, or without the facts.
 */
export function beatorajaNoteKindNumber(
  id: number,
  chart: { readonly noteBreakdown?: BeatorajaNoteBreakdown; readonly density?: BeatorajaDensity },
): number | undefined {
  const { noteBreakdown, density } = chart;
  switch (id) {
    case BEATORAJA_NUM.TOTALNOTE_NORMAL:
      return noteBreakdown?.normal;
    case BEATORAJA_NUM.TOTALNOTE_LN:
      return noteBreakdown?.ln;
    case BEATORAJA_NUM.TOTALNOTE_SCRATCH:
      return noteBreakdown?.scratch;
    case BEATORAJA_NUM.TOTALNOTE_BSS:
      return noteBreakdown?.bss;
    case BEATORAJA_NUM.DENSITY_PEAK:
      return density?.peak.whole;
    case BEATORAJA_NUM.DENSITY_PEAK_AFTERDOT:
      return density?.peak.afterDot;
    case BEATORAJA_NUM.DENSITY_END:
      return density?.end.whole;
    case BEATORAJA_NUM.DENSITY_END_AFTERDOT:
      return density?.end.afterDot;
    case BEATORAJA_NUM.DENSITY_AVERAGE:
      return density?.average.whole;
    case BEATORAJA_NUM.DENSITY_AVERAGE_AFTERDOT:
      return density?.average.afterDot;
    default:
      return undefined;
  }
}
