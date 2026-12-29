import type { ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import {
  resolveConditionalBranches,
  type TimedLandmineNote,
  type TimedPlayableNote,
} from '@be-music/player-engine/display';

/** What tells the notes in play from those of the `#CONDITIONAL` branches that are not. */
export interface NotesInPlayContext {
  readonly conditionalChart?: BeMusicJSON | undefined;
  /** The chart the branches taken make, once the engine plays it. */
  readonly activePlayChart?: ResolvedChart | undefined;
}

/**
 * The notes or mines in play. A play holds those of every `#CONDITIONAL` branch: the engine hides the ones of the
 * branches not taken, and until it starts, only the `#DEFAULT` branches count.
 */
export function selectNotesInPlay<Note extends TimedPlayableNote | TimedLandmineNote>(
  ctx: NotesInPlayContext,
  notes: readonly Note[],
): readonly Note[] {
  const blocks = ctx.conditionalChart?.prepared?.conditionalBlocks;
  if (blocks === undefined) return notes;
  if (ctx.activePlayChart !== undefined) return notes.filter((note) => note.conditionalHidden !== true);
  const branches = resolveConditionalBranches(blocks);
  return notes.filter(
    ({ event: { prepared: { conditional: tag } = {} } }) => tag === undefined || branches[tag.block] === tag.branch,
  );
}
