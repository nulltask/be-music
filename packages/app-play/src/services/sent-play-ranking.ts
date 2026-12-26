// The internet ranking a finished play was sent to, as the result skins show it: the ranking known from before the play,
// then what the Scoreboard answers. Pure; `scoreboard-ui.ts` sends the play and keeps the state.

import type { ChartRanking } from '@be-music/player-scene-model';
import type { ScoreboardSubmitResult } from '../scoreboard.ts';

/** The board a play is ranked on (`RecordPolicy.scoreboard`). */
type Board = 'main' | 'assisted' | 'unranked';

/** Not sent, and `message` says why. A skin goes on showing the ranking from before the play. */
export function unsentPlayRanking(message: string): ChartRanking {
  return { state: 'offline', message };
}

/**
 * On its way since `atMs`. The place from before the play stays until the answer; it is that of the main board, which an
 * assisted play does not move.
 */
export function sendingPlayRanking(before: ChartRanking | undefined, board: Board, atMs: number): ChartRanking {
  const { message: _message, previousRank: _previousRank, ...known } = before ?? { state: 'waiting' };
  return {
    ...known,
    state: 'loading',
    sinceMs: atMs,
    sentAtMs: atMs,
    ...(board === 'main' && known.myRank !== undefined ? { previousRank: known.myRank } : {}),
  };
}

/** The sending failed at `atMs`. */
export function failedPlayRanking(sending: ChartRanking, atMs: number, message: string): ChartRanking {
  return { ...sending, state: 'failed', sinceMs: atMs, message };
}

/**
 * Answered at `atMs`: the player's place and the players under the ruleset the play was judged by. A play the Scoreboard
 * keeps without ranking it leaves the ranking as it was, which then counts as read only if it had been.
 */
export function answeredPlayRanking(
  sending: ChartRanking,
  result: Exclude<ScoreboardSubmitResult, { status: 'failed' }>,
  playedRuleset: string,
  atMs: number,
  message: string,
): ChartRanking {
  const ranked =
    result.unranked === undefined
      ? result.results.find((entry) => entry.ruleset === playedRuleset && entry.outcome !== 'legacy-long-notes')
      : undefined;
  if (ranked === undefined) {
    return { ...sending, state: sending.players !== undefined ? 'loaded' : 'failed', sinceMs: atMs, message };
  }
  const { myRank: _myRank, players: _players, ...rest } = sending;
  return {
    ...rest,
    state: 'loaded',
    sinceMs: atMs,
    message,
    players: ranked.players,
    ...(ranked.rank > 0 ? { myRank: ranked.rank } : {}),
  };
}

/**
 * `sent` with what only a chart's summary says: how many of the players cleared it, taken from the latest summary of as
 * many players, and the rival. An older summary's counts would be of other players.
 */
export function withSummaryCounts(sent: ChartRanking, summary: ChartRanking | undefined): ChartRanking {
  if (sent.state !== 'loaded') return sent;
  const { clearedPlayers: _cleared, fullComboPlayers: _fullCombo, ...rest } = sent;
  const rival = summary?.rival ?? sent.rival;
  const counted = summary?.players === sent.players ? summary : undefined;
  return {
    ...rest,
    ...(counted?.clearedPlayers !== undefined ? { clearedPlayers: counted.clearedPlayers } : {}),
    ...(counted?.fullComboPlayers !== undefined ? { fullComboPlayers: counted.fullComboPlayers } : {}),
    ...(rival !== undefined ? { rival } : {}),
  };
}
