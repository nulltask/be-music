import type { PlayerTotals } from '@be-music/player-engine/records';
import { BEATORAJA_NUM } from '../runtime-ids.ts';

/**
 * The player's totals over every play counted (`IntegerPropertyFactory`, `PlayerData`), the same on every screen: the
 * time played (17 its hours, 18 its minutes, 19 its seconds), the plays, clears and fails (30-32; a play that did not
 * clear failed), the judgments (33 PERFECT … 37 POOR, without the empty POORs) and the notes hit or broken (333, the
 * PERFECTs to the BADs). `undefined` for another id, or without totals.
 */
export function beatorajaPlayerTotalsNumber(id: number, totals: PlayerTotals | undefined): number | undefined {
  if (totals === undefined) return undefined;
  const { plays, clears, judgments } = totals;
  const seconds = Math.floor(totals.playSeconds);
  switch (id) {
    case BEATORAJA_NUM.TOTALPLAYTIME_HOUR:
      return Math.floor(seconds / 3600);
    case BEATORAJA_NUM.TOTALPLAYTIME_MINUTE:
      return Math.floor(seconds / 60) % 60;
    case BEATORAJA_NUM.TOTALPLAYTIME_SECOND:
      return seconds % 60;
    case BEATORAJA_NUM.TOTAL_PLAYCOUNT:
      return plays;
    case BEATORAJA_NUM.TOTAL_CLEARCOUNT:
      return clears;
    case BEATORAJA_NUM.TOTAL_FAILCOUNT:
      return plays - clears;
    case BEATORAJA_NUM.TOTAL_PERFECT:
      return judgments.perfect;
    case BEATORAJA_NUM.TOTAL_GREAT:
      return judgments.great;
    case BEATORAJA_NUM.TOTAL_GOOD:
      return judgments.good;
    case BEATORAJA_NUM.TOTAL_BAD:
      return judgments.bad;
    case BEATORAJA_NUM.TOTAL_POOR:
      return judgments.poor;
    case BEATORAJA_NUM.TOTAL_PLAYNOTES:
      return judgments.perfect + judgments.great + judgments.good + judgments.bad;
    default:
      return undefined;
  }
}
