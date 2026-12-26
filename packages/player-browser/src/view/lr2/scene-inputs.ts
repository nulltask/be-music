/** What the LR2 views give their skins' states beside the scene itself: the time of day, the frame rate, the chart facts. */

import type { BeMusicJSON } from '@be-music/chart-source';
import type { ChartRanking } from '@be-music/player-scene-model';
import { beatorajaRankingTimerStart, type BeatorajaRankingScreen } from '@be-music/skin-beatoraja/scene';
import type { LR2Skin } from '@be-music/skin-lr2';
import { LR2_TIMER } from '@be-music/skin-lr2/ids';
import type { LR2ChartFacts, LR2Clock } from '@be-music/skin-lr2/state';
import { resolveChartBPMRange } from '../../chart/bpm-range.ts';
import type { HostChartFacts, SceneChartFacts } from '../../collection/chart-facts.ts';
import type { SceneClock } from '../types.ts';

/** The time now on the local clock, for the clock numbers (21-26). */
export function lr2ClockNow(now: Date = new Date()): LR2Clock {
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: now.getSeconds(),
  };
}

/** The frame rate over one-second windows, for the frame-rate number (20). */
export class LR2FrameRate {
  /** The rate of the last full window; 0 before the first one ends. */
  public value = 0;
  private frames = 0;
  private windowStartMs: number | undefined;

  /** Counts a frame drawn at `nowMs` and returns the rate. */
  public tick(nowMs: number): number {
    if (this.windowStartMs === undefined) {
      this.windowStartMs = nowMs;
      return this.value;
    }
    this.frames += 1;
    const elapsed = nowMs - this.windowStartMs;
    if (elapsed >= 1000) {
      this.value = (this.frames * 1000) / elapsed;
      this.windowStartMs = nowMs;
      this.frames = 0;
    }
    return this.value;
  }
}

/** What the host tells of a chart as the LR2 states take it: they read the rival of its ranking on its own. */
export function lr2ChartFactsOf<Facts extends HostChartFacts>(facts: Facts): Facts & Pick<LR2ChartFacts, 'rival'> {
  const rival = facts.ranking?.rival;
  return rival !== undefined ? { ...facts, rival } : facts;
}

/**
 * What a result reads of the ranking its play was sent to: the ranking in place of the chart's from before the play, and
 * what became of the play. One that was not sent leaves the chart's ranking and only says why.
 */
export function lr2ResultRanking(
  sent: ChartRanking | undefined,
): Pick<LR2ChartFacts, 'ranking' | 'rival'> & { readonly rankingMessage?: string } {
  if (sent === undefined) return {};
  return {
    ...(sent.state !== 'offline' ? lr2ChartFactsOf({ ranking: sent }) : {}),
    ...(sent.message !== undefined ? { rankingMessage: sent.message } : {}),
  };
}

/**
 * When a timer that follows the internet ranking began, on the host clock; `undefined` for one that is off and for
 * another timer. LR2 runs 177 while the reading waits for its turn on select; it runs 172 for the AUTO key held there,
 * and 173 and 174 never. beatoraja, whose LR2 dialect a skin may be of, gives 172-174 to the ranking on select and on a
 * result.
 */
export function lr2RankingTimerStart(
  timer: number,
  ranking: ChartRanking | undefined,
  screen: BeatorajaRankingScreen,
  dialect: LR2Skin['dialect'],
): number | undefined {
  if (dialect === 'beatoraja') return beatorajaRankingTimerStart(timer, ranking, screen);
  if (timer !== LR2_TIMER.IR_WAIT || screen !== 'select' || ranking?.state !== 'waiting') return undefined;
  return ranking.sinceMs;
}

/** What a frame of the decide or the result screen says of the player and the chart. */
export interface LR2SceneInputFrame {
  readonly clock: SceneClock;
  readonly chartFacts?: SceneChartFacts;
  readonly playerName?: string;
}

/**
 * The inputs the LR2 states of decide and result share: what the player and the library have on the chart, the BPMs of
 * `chart` as it is played, the player's name, the time of day and the frame rate.
 */
export function lr2SceneInputs(
  frame: LR2SceneInputFrame,
  chart: BeMusicJSON,
  frameRate: LR2FrameRate,
): LR2ChartFacts & { readonly playerName?: string; readonly clock: LR2Clock; readonly fps: number } {
  return {
    ...(frame.chartFacts !== undefined ? lr2ChartFactsOf(frame.chartFacts) : {}),
    bpmRange: resolveChartBPMRange(chart),
    ...(frame.playerName !== undefined ? { playerName: frame.playerName } : {}),
    clock: lr2ClockNow(),
    fps: frameRate.tick(frame.clock.nowMs),
  };
}
