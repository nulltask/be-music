import type { ChartRanking } from '@be-music/player-scene-model';
import {
  BEATORAJA_NUM,
  BEATORAJA_OP,
  TIMER_IR_CONNECT_BEGIN,
  TIMER_IR_CONNECT_FAIL,
  TIMER_IR_CONNECT_SUCCESS,
} from '../runtime-ids.ts';

/** The screens with a ranking: the select screen reads the focused chart's, a result the one its play was sent to. */
export type BeatorajaRankingScreen = 'select' | 'result';

/** Whether an internet ranking is read at all: `ONLINE` (51) or `OFFLINE` (50); neither when nobody says. */
export function beatorajaOnlineOps(online: boolean | undefined): number[] {
  return online === undefined ? [] : [online ? BEATORAJA_OP.ONLINE : BEATORAJA_OP.OFFLINE];
}

/**
 * The ops of the focused chart's ranking and rival on the select screen (`BooleanPropertyFactory`): no player on it
 * (603), the reading failed (604), nothing read yet, a folder's bar and the offline player's included (606), and being
 * read (608); and whether there is a rival to compare with (625) or not (624).
 */
export function beatorajaSelectRankingOps(ranking: ChartRanking | undefined): number[] {
  const compare = ranking?.rival !== undefined ? BEATORAJA_OP.COMPARE_RIVAL : BEATORAJA_OP.NOT_COMPARE_RIVAL;
  switch (ranking?.state) {
    case 'loaded':
      return (ranking.players ?? 0) > 0 ? [compare] : [compare, BEATORAJA_OP.IR_NOPLAYER];
    case 'failed':
      return [compare, BEATORAJA_OP.IR_FAILED];
    case 'loading':
      return [compare, BEATORAJA_OP.IR_BUSY];
    default:
      return [compare, BEATORAJA_OP.IR_WAITING];
  }
}

/** `count` of `players` in tenths of a percent, cut to a whole one. */
function permille(count: number, players: number): number {
  return Math.floor((count * 1000) / players);
}

/**
 * The ranking's numbers (`IntegerPropertyFactory`), `undefined` for another id and for one that hides:
 *
 * - the player's place (179; 0 without one) and the players (180, 200): on select once the ranking is read, on a result
 *   from the moment the play is sent; and there the place before the play (182);
 * - the players who cleared (226) or have a FULL COMBO or better (228), in percent of them all (227 and its decimal 241,
 *   229 and 242), once the ranking is read;
 * - the seconds until select reads it (220): 1 while the cursor's rest, which is shorter, runs.
 *
 * The counts of the single clear lamps (202-219, 222-225, 230-240) and the ranking's rows (380-399) hide: the ranking
 * Be-Music reads does not say them.
 */
export function beatorajaRankingNumber(
  id: number,
  ranking: ChartRanking | undefined,
  screen: BeatorajaRankingScreen,
): number | undefined {
  if (ranking === undefined || ranking.state === 'offline') return undefined;
  const { state, players = 0 } = ranking;
  const read = state === 'loaded';
  const shown = screen === 'result' || read;
  const share = (count: number | undefined): number | undefined =>
    read && players > 0 && count !== undefined ? permille(count, players) : undefined;
  switch (id) {
    case BEATORAJA_NUM.IR_RANK:
      return shown ? (ranking.myRank ?? 0) : undefined;
    case BEATORAJA_NUM.IR_TOTALPLAYER:
    case BEATORAJA_NUM.IR_TOTALPLAYER2:
      return shown ? players : undefined;
    case BEATORAJA_NUM.IR_PREVRANK:
      return screen === 'result' ? (ranking.previousRank ?? 0) : undefined;
    case BEATORAJA_NUM.IR_UPDATE_WAITING:
      return screen === 'select' && state === 'waiting' ? 1 : undefined;
    case BEATORAJA_NUM.IR_TOTALCLEAR:
      return read ? ranking.clearedPlayers : undefined;
    case BEATORAJA_NUM.IR_TOTALFULLCOMBO:
      return read ? ranking.fullComboPlayers : undefined;
    case BEATORAJA_NUM.IR_TOTALCLEARRATE:
    case BEATORAJA_NUM.IR_TOTALFULLCOMBORATE: {
      const rate = share(id === BEATORAJA_NUM.IR_TOTALCLEARRATE ? ranking.clearedPlayers : ranking.fullComboPlayers);
      return rate !== undefined ? Math.floor(rate / 10) : undefined;
    }
    case BEATORAJA_NUM.IR_TOTALCLEARRATE_AFTERDOT:
    case BEATORAJA_NUM.IR_TOTALFULLCOMBORATE_AFTERDOT: {
      const cleared = id === BEATORAJA_NUM.IR_TOTALCLEARRATE_AFTERDOT;
      const rate = share(cleared ? ranking.clearedPlayers : ranking.fullComboPlayers);
      return rate !== undefined ? rate % 10 : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * When the ranking's timers began, on the ranking's clock; `undefined` for one that is off and for another id. On
 * select one runs at a time: while the ranking is read (172), once it is (173) or could not be (174). On a result 172
 * runs on from the sending, and 173 or 174 starts with the answer.
 */
export function beatorajaRankingTimerStart(
  id: number,
  ranking: ChartRanking | undefined,
  screen: BeatorajaRankingScreen,
): number | undefined {
  if (ranking === undefined) return undefined;
  const { state, sinceMs } = ranking;
  switch (id) {
    case TIMER_IR_CONNECT_BEGIN:
      if (screen === 'result') return ranking.sentAtMs;
      return state === 'loading' ? sinceMs : undefined;
    case TIMER_IR_CONNECT_SUCCESS:
      return state === 'loaded' ? sinceMs : undefined;
    case TIMER_IR_CONNECT_FAIL:
      return state === 'failed' ? sinceMs : undefined;
    default:
      return undefined;
  }
}

/**
 * Where a result's ranking list stands (slider 8, `AbstractResult.getRankingPosition`): its first row over the players,
 * the player's own place five rows below it past the tenth place. 0 until the play has been ranked.
 */
export function beatorajaResultRankingPosition(ranking: ChartRanking | undefined): number {
  if (ranking?.state !== 'loaded') return 0;
  const { myRank = 0, players = 0 } = ranking;
  return (myRank > 10 ? myRank - 5 : 0) / Math.max(1, players);
}
