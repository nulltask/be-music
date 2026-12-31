/**
 * The clear lamps' order in SQL. A result keeps its lamp by a stored rank, which names the lamp and is not an order
 * (`clearLampRank`), so a query that wants the best lamp compares places in the lamps' order instead.
 */
import { CLEAR_LAMPS, clearLampRank } from '@be-music/player-engine/ruleset';

/** The SQL for the place in the lamps' order of the stored rank `rank` holds: higher is better, NO PLAY for an unknown rank. */
export function clearLampOrderSQL(rank: string): string {
  return `case ${rank} ${CLEAR_LAMPS.map((lamp, order) => `when ${clearLampRank(lamp)} then ${order}`).join(' ')} else 0 end`;
}

/** The SQL for the stored rank of the lamp at the place `order` holds ({@link clearLampOrderSQL}); null for null. */
export function clearLampRankAtOrderSQL(order: string): string {
  return `case ${order} ${CLEAR_LAMPS.map((lamp, place) => `when ${place} then ${clearLampRank(lamp)}`).join(' ')} end`;
}
