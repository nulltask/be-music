import type { BeMusicChartBestRecord, BeMusicChartScoreboard } from './chart.ts';
import type { BeMusicLang } from './types.ts';

/** With fewer players than this a clear rate says little, so none is shown. */
export const CLEAR_RATE_MIN_PLAYERS = 10;

/** What a select card shows of a chart's Scoreboard summary ({@link describeChartScoreboard}). */
export interface ChartScoreboardSummary {
  /** The opponent's name, absent without an opponent. Draw it apart from the score, so a long name is cut, not the score. */
  rivalName?: string;
  /** The opponent's EX score, then by how many points the player leads (`+12`) or trails (`-24`): `712 (-12)`. */
  rivalScore?: string;
  /** The player's place among the players, or how many there are: `#12 / 340 players`. */
  standing: string;
  /** How many of the players cleared the chart, absent with fewer than {@link CLEAR_RATE_MIN_PLAYERS} of them. */
  clearRate?: string;
}

/**
 * The texts of a chart's Scoreboard summary (`frame.chartScoreboard`), the player's own best being `record`. The clear
 * rate is of the players who have a record, cut to a whole percent.
 */
export function describeChartScoreboard(
  scoreboard: BeMusicChartScoreboard | undefined,
  record?: Pick<BeMusicChartBestRecord, 'exScore'>,
  lang: BeMusicLang = 'en',
): ChartScoreboardSummary | undefined {
  if (scoreboard === undefined) return undefined;
  const { players, clearedPlayers, myRank, rival } = scoreboard;
  const ja = lang === 'ja';
  const total = ja ? `${players} 人` : `${players} ${players === 1 ? 'player' : 'players'}`;
  const summary: ChartScoreboardSummary = {
    standing: myRank === undefined ? total : `${ja ? `${myRank} 位` : `#${myRank}`} / ${total}`,
  };
  if (players >= CLEAR_RATE_MIN_PLAYERS) {
    const percent = Math.floor((clearedPlayers * 100) / players);
    summary.clearRate = ja ? `${percent}% がクリア` : `${percent}% cleared`;
  }
  if (rival !== undefined) {
    summary.rivalName = rival.name;
    summary.rivalScore = String(rival.exScore);
    if (record?.exScore !== undefined) {
      const gap = record.exScore - rival.exScore;
      summary.rivalScore += ` (${gap > 0 ? '+' : gap === 0 ? '±' : ''}${gap})`;
    }
  }
  return summary;
}
