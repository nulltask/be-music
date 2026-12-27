/** What a beatoraja skin reads of the player's host on every screen, from the {@link HostChartFacts} of its frame. */

import type { ChartRanking } from '@be-music/player-scene-model';
import {
  beatorajaRankingTimerStart,
  type BeatorajaChartTextInput,
  type BeatorajaHostTextInput,
  type BeatorajaRankingScreen,
  type BeatorajaScreenNumberInput,
} from '@be-music/skin-beatoraja/scene';
import type { HostChartFacts, SceneChartFacts } from '../../collection/chart-facts.ts';
import type { SceneClock } from '../types.ts';

/** What the host keeps of a screen's chart and of the player, and whether the chart's folder has a text file. */
export type BeatorajaHostFacts = HostChartFacts & Partial<Pick<SceneChartFacts, 'readme'>>;

export interface BeatorajaHostInputs extends Pick<BeatorajaScreenNumberInput, 'playerTotals'> {
  /** Whether an internet ranking is read: the player is signed in to one, and it ranks the ruleset. */
  readonly online: boolean;
  /** Whether the chart's folder has a text file; absent without a chart. */
  readonly readme?: boolean;
  readonly host: BeatorajaHostTextInput;
}

/**
 * The player's totals, whether a ranking is read, whether the chart has a text file, and the texts about the host. The
 * ranking and the player's name on it are named only while one is read, as beatoraja names the first ranking it is
 * connected to.
 */
export function beatorajaHostInputs(facts: BeatorajaHostFacts | undefined, playerName?: string): BeatorajaHostInputs {
  const { app, playerTotals, ranking, readme } = facts ?? {};
  const online = ranking !== undefined && ranking.state !== 'offline';
  return {
    online,
    host: {
      ...(app?.version !== undefined ? { version: app.version } : {}),
      ...(online && app?.rankingName !== undefined ? { rankingName: app.rankingName } : {}),
      ...(online && playerName !== undefined ? { rankingPlayerName: playerName } : {}),
    },
    ...(playerTotals !== undefined ? { playerTotals } : {}),
    ...(readme !== undefined ? { readme } : {}),
  };
}

/** What the texts of a chart read of the host: the hashes of its file and the difficulty table it was picked from. */
export function beatorajaHostChartText(
  facts: HostChartFacts | undefined,
): Pick<BeatorajaChartTextInput, 'md5' | 'sha256' | 'table'> {
  return { ...facts?.hashes, ...(facts?.table !== undefined ? { table: facts.table } : {}) };
}

/**
 * When a ranking timer (172-174) began, in ms since the screen was entered; `undefined` for one that is off and for
 * another timer. One that began before the screen counts from the screen's start, as beatoraja's do.
 */
export function beatorajaRankingTimerOnScreen(
  id: number,
  ranking: ChartRanking | undefined,
  screen: BeatorajaRankingScreen,
  clock: Pick<SceneClock, 'enteredAtMs'>,
): number | undefined {
  const startedAt = beatorajaRankingTimerStart(id, ranking, screen);
  return startedAt !== undefined ? Math.max(0, startedAt - clock.enteredAtMs) : undefined;
}
