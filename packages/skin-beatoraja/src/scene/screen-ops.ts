import { BEATORAJA_OP } from '../runtime-ids.ts';
import { beatorajaOnlineOps } from './ranking.ts';
import { resolveBeatorajaPlayStyleOps, type BeatorajaPlayStyle } from './play-style.ts';

/** What the ops every screen lights read. */
export interface BeatorajaScreenOpInput {
  /** Whether an internet ranking is read; not when absent. */
  readonly online?: boolean;
  /** Whether the play the screen is about may better the record's score; an assisted one may not. Yes when absent. */
  readonly savesScore?: boolean;
  /** How the play is played; SINGLE when absent. */
  readonly playStyle?: BeatorajaPlayStyle;
  /** Whether the folder of the chart the screen is about has a text file (its README); absent for no chart. */
  readonly readme?: boolean;
}

/**
 * The ops every screen lights: whether an internet ranking is read (`ONLINE` 51, else `OFFLINE` 50), whether the play
 * saves its score (60 when not, 61 when it does), the play style (10-13), whether the chart comes with a text file
 * (`HAS_TEXT` 175, else `NO_TEXT` 174: `SongData.hasDocument`) and the result flip, which beatoraja has off always (350).
 * beatoraja lights `NO_SAVE_CLEAR` (62) with 61, though its name says the opposite, and has no 63-66.
 */
export function resolveBeatorajaScreenOps(input: BeatorajaScreenOpInput = {}): number[] {
  return [
    ...beatorajaOnlineOps(input.online === true),
    ...(input.savesScore === false
      ? [BEATORAJA_OP.DISABLE_SAVE_SCORE]
      : [BEATORAJA_OP.ENABLE_SAVE_SCORE, BEATORAJA_OP.NO_SAVE_CLEAR]),
    BEATORAJA_OP.DISABLE_RESULT_FLIP,
    ...resolveBeatorajaPlayStyleOps(input.playStyle ?? 'SINGLE'),
    ...(input.readme !== undefined ? [input.readme ? BEATORAJA_OP.HAS_TEXT : BEATORAJA_OP.NO_TEXT] : []),
  ];
}
