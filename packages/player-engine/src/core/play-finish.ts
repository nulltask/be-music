import { resolveFullComboVerdict } from './judge-player-score.ts';
import { PLUGOUT_SCORE_MAX } from '../ruleset/plugout.ts';
import { formatSeconds } from '../utils.ts';
import { renderSummary, writeRuntimeEventLog } from './engine-trace.ts';
import { PlayerInterruptedError, type PlayerSummary } from './engine-types.ts';
import type { GaugeType } from '../ruleset/gauge-type.ts';
import type { PlayControls } from './play-controls.ts';
import type { PlayOutcome } from './play-loop.ts';
import type { PlaySession } from './play-session.ts';
import type { PlayJudge } from './play-strategy.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * Ends a play the same way whatever judged it: an ESC returns the summary of an aborted play, a restart or Ctrl+C
 * throws {@link PlayerInterruptedError}, anything else completes (or fails). The replay is finalized and handed to
 * the host (unless the play sought), the no-TUI trace records the end, and the summary is written out.
 */
export function finishPlay(
  session: PlaySession,
  judge: PlayJudge,
  controls: PlayControls,
  outcome: PlayOutcome,
): PlayerSummary {
  const { options, summary, totalSeconds, replayRecorder, writeOutput } = session;
  const { interruptedReason, endedOnFailure } = outcome;
  // View changes the host sent as the play ended, after the loop's last drain, still belong to it.
  controls.recordPendingViewChanges();
  if (interruptedReason === 'ctrl-c' || interruptedReason === 'restart') {
    throw new PlayerInterruptedError(interruptedReason);
  }
  // Each player's verdict is their own. A play with `#CONDITIONAL` blocks keeps its own (`createSessionScores`).
  for (const player of session.secondPlayer === undefined ? [session] : [session, session.secondPlayer]) {
    if (session.conditional !== undefined) break;
    const verdict = resolveFullComboVerdict(player.ruleset, player.summary, player.score.scoreTracker);
    if (verdict !== undefined) player.summary.fullCombo = verdict;
  }
  const aborted = interruptedReason === 'escape';
  const reversal = session.reversalAnchor;
  const stoppedAt = judge.settledThroughSeconds();
  const exitedReversal =
    aborted &&
    reversal !== undefined &&
    toMicroseconds(stoppedAt) >= toMicroseconds(reversal.seconds) &&
    (!session.replay || options.replayEnd?.reason === 'quit-after-reversal');
  if (exitedReversal) judge.finish();
  else if (aborted) judge.abort?.();
  const reason = aborted ? 'escape' : endedOnFailure ? 'failed' : 'complete';
  const endSeconds = exitedReversal || outcome.completedAtReversal ? stoppedAt : totalSeconds;
  if (!session.uiEnabled) {
    writeRuntimeEventLog(writeOutput, 'playback-end', [
      ['time', formatSeconds(endSeconds)],
      ['reason', reason],
    ]);
    session.stateLogger.logResult(endSeconds, { reason, summary });
  }
  // A play that sought is practice: its replay was discarded at the first seek. So was one whose lanes AUTO took.
  if (replayRecorder && session.seekGeneration === 0 && session.autoTakeovers === 0) {
    options.onReplayRecorded?.(
      replayRecorder.finalize({
        summary,
        maxCombo: session.score.scoreTracker.maxCombo,
        reversalActivationSeconds:
          session.replay && options.replayReversalActivationUs === undefined
            ? undefined
            : session.reversalAnchor?.seconds,
        ...(session.secondPlayer !== undefined
          ? {
              secondPlayer: {
                summary: session.secondPlayer.summary,
                maxCombo: session.secondPlayer.score.scoreTracker.maxCombo,
                gauge: (session.secondPlayer.gauge ??
                  session.options.gauge2P ??
                  session.options.gauge ??
                  'GROOVE') as GaugeType,
              },
            }
          : {}),
        // A play given up ends where the judge had settled through, so a re-simulation stops there and a course counts
        // the stage's time up to it.
        end: aborted
          ? { reason: exitedReversal ? 'quit-after-reversal' : 'quit', seconds: stoppedAt }
          : { reason: outcome.completedAtReversal ? 'complete-at-reversal' : 'complete' },
      }),
    );
  }
  writeOutput(
    renderSummary(summary, session.ruleset.plugoutScore === true ? PLUGOUT_SCORE_MAX : session.ruleset.moneyScore),
  );
  return summary;
}
