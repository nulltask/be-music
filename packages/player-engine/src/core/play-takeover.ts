import { formatSeconds } from '../utils.ts';
import { writeRuntimeEventLog } from './engine-trace.ts';
import type { PendingAutoLongNoteState } from './judge-rules.ts';
import type { PlaySession } from './play-session.ts';
import type { PlayJudge } from './play-strategy.ts';

/**
 * AUTO taking the lanes of a manual play, and handing them back: a command to the running play (`auto-play`), handled
 * by the play loop between two ticks. Unlike a seek it moves nothing: the audio, the clock, the score, the gauge and
 * the combo go on, and only who judges the notes from here changes.
 */

/** What the judge that has the lanes hands to the one that takes them. */
export interface LaneHandover {
  /** The chart second the lanes change hands at. */
  fromSeconds: number;
  /** The combo so far. */
  combo: number;
  /** The long notes in flight: their head is judged and their tail is still to come. The taker finishes them. */
  longNotes: readonly PendingAutoLongNoteState[];
}

/**
 * Gives the lanes to AUTO (`enabled`) or back to the player at chart second `nowSec`, when the judge can
 * ({@link PlayJudge.setAutoPlay}); returns whether they changed hands. A play whose lanes changed hands records no
 * replay: its inputs no longer say what was played.
 */
export function applyAutoPlay(session: PlaySession, judge: PlayJudge, enabled: boolean, nowSec: number): boolean {
  if (judge.setAutoPlay?.(enabled, Math.max(0, nowSec)) !== true) return false;
  session.autoTakeovers += 1;
  session.replayRecorder?.discard();
  if (!session.uiEnabled) {
    writeRuntimeEventLog(session.writeOutput, 'auto-play', [
      ['time', formatSeconds(Math.max(0, nowSec))],
      ['state', enabled ? 'on' : 'off'],
    ]);
  }
  return true;
}
