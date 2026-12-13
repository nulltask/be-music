/**
 * Score panel captions for a cabinet layout. Beside a second playfield each panel names its side; in the narrow
 * double-play layout, whose chart panel has no player plates, it names the side's player instead (the signed-in
 * player, a ghost's rival), so both names show under their own playfield.
 */

import type { CabinetLayout } from './cabinet.ts';
import type { BeMusicGameplayRuntime } from './types.ts';

/** Whether the score panels carry the players' names: two playfields in the narrow double-play layout. */
export function namesPlayersOnScore(cabinet: Pick<CabinetLayout, 'doublePlay' | 'secondSide'>): boolean {
  return cabinet.doublePlay === true && cabinet.secondSide !== undefined;
}

/** The 1P score panel's caption: `SCORE`, `1P SCORE` beside a second playfield, or `1P <name>` (see the module). */
export function firstScoreCaption(
  cabinet: Pick<CabinetLayout, 'doublePlay' | 'secondSide'>,
  runtime: Pick<BeMusicGameplayRuntime, 'playerName'>,
): string {
  if (cabinet.secondSide === undefined) return 'SCORE';
  return namedCaption('1P', namesPlayersOnScore(cabinet) ? runtime.playerName : undefined);
}

/** The 2P score panel's caption: `2P SCORE`, or `2P <name>` (see the module). */
export function secondScoreCaption(
  cabinet: Pick<CabinetLayout, 'doublePlay' | 'secondSide'>,
  runtime: Pick<BeMusicGameplayRuntime, 'secondPlayer'>,
): string {
  return namedCaption('2P', namesPlayersOnScore(cabinet) ? runtime.secondPlayer?.name : undefined);
}

function namedCaption(side: '1P' | '2P', name: string | undefined): string {
  const trimmed = name?.trim();
  return trimmed ? `${side} ${trimmed}` : `${side} SCORE`;
}
