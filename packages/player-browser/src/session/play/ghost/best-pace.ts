/**
 * The course of the player's best score, for the pacemakers of the LR2 and beatoraja skins: both references keep the
 * judgments of the best score (LR2's `ghost` of the record, beatoraja's `ScoreData.ghost`) and pace a play against its
 * EX score at the notes judged so far, whatever the GHOST option or the target says. Be-Music has them in the replay of
 * that play. Without one, a share of the final score stands in, as beatoraja's does.
 */

import { countJudgedNotes } from '@be-music/player-engine/ruleset';
import { logger } from '../../../logger.ts';
import { buildGhostPace, type GhostPace } from './ghost-pace.ts';
import { buildGhostTimeline, type GhostTimeline } from './ghost-timeline.ts';
import type { GhostPaceScore, GhostSource } from './ghost.ts';

const log = logger('gameplay');

/** The pace of a best score and the notes it was made over. */
export interface BestScorePace extends GhostPace {
  readonly noteCount: number;
}

/** The pace of a replay's timeline as a best score's. */
export function bestScorePaceOf(timeline: Pick<GhostTimeline, 'judgments' | 'noteCount'>): BestScorePace {
  return { ...buildGhostPace(timeline), noteCount: timeline.noteCount };
}

/** Reads and re-simulates the replay of `source`; `undefined` when it has none or it cannot be read. Never rejects. */
export async function loadBestScorePace(
  source: GhostSource,
  wanted: () => boolean = () => true,
): Promise<BestScorePace | undefined> {
  try {
    const replay = await source.load();
    return replay !== undefined && wanted() ? bestScorePaceOf(buildGhostTimeline(replay)) : undefined;
  } catch (error) {
    log.warn('the replay of the best score could not be read; pacing by a share of it', error);
    return undefined;
  }
}

/**
 * The best score's EX score at the notes `score` has judged. `undefined` when `pace` is of another play than the best
 * record's, that is with another EX score, or was made over another number of notes than the play has (beatoraja's rule).
 */
export function resolveBestPaceEXScore(
  pace: BestScorePace | undefined,
  bestEXScore: number | undefined,
  score: GhostPaceScore & { readonly total: number },
): number | undefined {
  if (pace === undefined || pace.finalEXScore !== bestEXScore || pace.noteCount !== score.total) return undefined;
  return pace.exScoreAt(countJudgedNotes(score));
}
