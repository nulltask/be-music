/**
 * The Options dialog's "Output latency" row (Audio): the output latency the last play measured as it started and whether
 * it compensated it (`PlaySessionOptions.outputLatencyCompensation`).
 */

import type { PlayOutputLatency } from '@be-music/player-browser/host';
import { playerText, type PlayerCopy } from '../player-copy.ts';

/** The row's text for the last play's `latency`, or for no play yet; milliseconds rounded to whole ones. */
export function describeOutputLatency(
  latency: PlayOutputLatency | undefined,
  copy: PlayerCopy['latency'] = playerText().latency,
): string {
  if (latency === undefined) return copy.pending;
  if (latency.measuredSeconds === undefined) return copy.unreported;
  const ms = Math.round(latency.measuredSeconds * 1000);
  return latency.compensated ? copy.applied(ms) : copy.notApplied(ms);
}
