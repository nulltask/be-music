import type { TempoReversalPoint } from '@be-music/chart-model';
import type { PlaySession } from './play-session.ts';

/**
 * The LR2 negative-BPM reversal (#134) of a live or AUTO play: where the chart reverses, and the instant the play
 * anchors it at, which the lanes and the presses mirror around. A replay is anchored where its log says.
 */

/** The chart's reversal: on a chart with `#CONDITIONAL` blocks, that of the branches in play. */
export function resolvePlayReversal(session: PlaySession): TempoReversalPoint | undefined {
  return session.conditional?.reversal ? session.conditional.reversal.point : session.resolvedChart.reversal;
}

/**
 * Anchors the reversal once the play stands past it at chart second `seconds`. LR2 checks exhaustion once, on the first
 * tick strictly past the reversing event: returns whether the play ends there.
 *
 * A play that ran there anchors at that tick. One that `sought` there passed the reversal without a tick on it, so it
 * anchors at the reversal itself, and shows and judges what a play from the start does at `seconds`.
 */
export function activateReversal(session: PlaySession, seconds: number, sought = false): boolean {
  const { reversalAnchor: anchor, reversalEndSeconds } = session;
  const reversal = resolvePlayReversal(session);
  if (session.replay || !anchor || !reversal || Number.isFinite(anchor.seconds)) return false;
  const reversalMs = reversal.seconds * 1000;
  const clockMs = Math.floor(seconds * 1000);
  if (clockMs <= reversalMs) return false;
  anchor.seconds = Math.round((sought ? reversal.seconds : seconds) * 1e6) / 1e6;
  anchor.beat = session.beatAtSeconds(anchor.seconds);
  return (
    reversalEndSeconds !== undefined && (sought ? Math.floor(reversalMs) + 1 : clockMs) > reversalEndSeconds * 1000
  );
}
