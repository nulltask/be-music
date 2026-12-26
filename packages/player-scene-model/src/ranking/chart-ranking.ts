import type { ClearLamp } from '@be-music/player-engine/ruleset';

/**
 * How the reading of a chart's internet ranking stands: none is read (`offline`: signed out, off the network, or no
 * ranking for the ruleset), one is read but not for this bar (`none`: a folder, a course), the reading waits for the
 * cursor to rest or for its turn (`waiting`), the ranking is being read or the play sent to it (`loading`), it has been
 * read (`loaded`, with no players when none has a score on the chart) or could not be (`failed`).
 */
export type ChartRankingState = 'offline' | 'none' | 'waiting' | 'loading' | 'loaded' | 'failed';

/** The rival's best on a chart. */
export interface ChartRankingRival {
  readonly name: string;
  readonly exScore: number;
  readonly lamp: ClearLamp;
}

/**
 * A chart's internet ranking as a skin's readouts take it. The Be-Music Scoreboard is the ranking Be-Music Play reads;
 * what it does not tell (how many players hold each lamp, a rival's judgments) is not here.
 */
export interface ChartRanking {
  readonly state: ChartRankingState;
  /** When the state began, on the host's clock (`performance.now()`): a skin's timers count from it. */
  readonly sinceMs?: number;
  /** When the play was sent to the ranking, on the same clock, on a result. */
  readonly sentAtMs?: number;
  readonly players?: number;
  /** How many of the players cleared the chart. */
  readonly clearedPlayers?: number;
  /** How many of them have a FULL COMBO or better. */
  readonly fullComboPlayers?: number;
  /** The player's place, from 1; absent without a score on it. */
  readonly myRank?: number;
  /** The player's place before the play, on a result. */
  readonly previousRank?: number;
  readonly rival?: ChartRankingRival;
  /** What became of the play sent to the ranking, in the player's language, on a result (LR2's text 20). */
  readonly message?: string;
}

/** No internet ranking is read. */
export const OFFLINE_RANKING: ChartRanking = { state: 'offline' };
