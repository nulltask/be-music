/**
 * The Options dialog's output latency rows (Audio): the latency now, from the live monitor
 * (`output-latency-monitor.ts`), and the one the last play measured as it started and whether it compensated it
 * (`PlaySessionOptions.outputLatencyCompensation`). Milliseconds are rounded to whole ones.
 */

import type { PlayOutputLatency } from '@be-music/player-browser/host';
import { playerText, type PlayerCopy } from '../player-copy.ts';
import type { LiveOutputLatency } from './output-latency-monitor.ts';

/** The "Output latency (now)" row's text. */
export function describeLiveOutputLatency(
  latency: LiveOutputLatency,
  copy: PlayerCopy['latency'] = playerText().latency,
): string {
  if (latency.kind === 'idle') return copy.idle;
  if (latency.kind === 'unreported') return copy.unreported;
  return copy.live(Math.round(latency.seconds * 1000));
}

/** The "Output latency (last play)" row's text for the last play's `latency`, or for no play yet. */
export function describeOutputLatency(
  latency: PlayOutputLatency | undefined,
  copy: PlayerCopy['latency'] = playerText().latency,
): string {
  if (latency === undefined) return copy.pending;
  if (latency.measuredSeconds === undefined) return copy.notMeasured;
  const ms = Math.round(latency.measuredSeconds * 1000);
  return latency.compensated ? copy.applied(ms) : copy.notApplied(ms);
}
