/** What the LR2 views give their skins' states beside the scene itself: the time of day, the frame rate, the chart facts. */

import type { BeMusicJSON } from '@be-music/chart-source';
import type { LR2ChartFacts, LR2Clock } from '@be-music/skin-lr2/state';
import { resolveChartBPMRange } from '../../chart/bpm-range.ts';
import type { SceneChartFacts } from '../../collection/chart-facts.ts';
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
    ...frame.chartFacts,
    bpmRange: resolveChartBPMRange(chart),
    ...(frame.playerName !== undefined ? { playerName: frame.playerName } : {}),
    clock: lr2ClockNow(),
    fps: frameRate.tick(frame.clock.nowMs),
  };
}
