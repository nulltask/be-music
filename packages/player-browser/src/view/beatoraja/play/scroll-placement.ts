// Where the beatoraja play skin puts notes and bar lines on the lane, and which of them it draws: the same distance
// integrator and draw window the shared playfield uses (`chart/note-draw-window.ts`). A chart with `#SCROLL` /
// `#SPEED` (bmson `scroll_events` included) draws by beatoraja's `LaneRenderer` rules, so SCROLL gimmicks show up as they
// do in beatoraja; every other chart draws by LR2's, as in the other skins — a skin is a display choice, not a ruleset.

import {
  createBeatAtSecondsResolverFromTimingResolver,
  resolveChart,
  type ChartPlayVariant,
  type ResolvedChart,
  type TempoReversalPoint,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { createScrollDistanceMapper, type ScrollDistanceMapperLike } from '@be-music/player-engine/display';
import type { ScrollModifier } from '@be-music/player-engine/lanes';
import { flipDPChart } from '../../../chart/beatoraja/dp-flip.ts';
import {
  changesScrollRate,
  collectResolvedLaneTimelineBeats,
  resolveNoteDrawRules,
  resolveNoteDrawWindow,
  resolveReversedDrawClock,
  type NoteDrawWindow,
} from '../../../chart/note-draw-window.ts';

/**
 * A resolved chart's `#SCROLL` / `#SPEED` distance integrator, or `undefined` when it has neither (or only points at 1).
 * `ignoreSpeed` leaves `#SPEED` out, as beatoraja's `LaneRenderer` does while Visual CONSTANT is drawn.
 */
export function mapBeatorajaScroll(
  chart: Pick<ResolvedChart, 'scroll' | 'speed'>,
  options: { readonly ignoreSpeed?: boolean } = {},
): ScrollDistanceMapperLike | undefined {
  const speed = options.ignoreSpeed === true ? [] : chart.speed;
  return changesScrollRate(chart.scroll, speed)
    ? createScrollDistanceMapper(chart.scroll, speed, { invalidDistance: 0 })
    : undefined;
}

/** The prepared play, as far as the skin's scroll reads it: the play session's members of these names. */
export interface BeatorajaPreparedScroll {
  /** The chart the engine plays: its scroll modifier is applied, so its beats and timelines are the effective ones. */
  readonly resolvedPlayChart: ResolvedChart | undefined;
  readonly preparedChart?: { readonly modifiers: { readonly scrollModifier: ScrollModifier } } | undefined;
  /** The chart second the play starts at: 0, or below 0 when it starts before its chart. */
  readonly chartStartSeconds?: number;
}

/** What a play scrolls by, in the beats its notes are at. */
export interface BeatorajaPlayScroll {
  readonly scrollMapper: ScrollDistanceMapperLike | undefined;
  /** The `#SCROLL` × `#SPEED` rate at a chart time, in seconds; `undefined` when the play scrolls at 1 throughout. */
  readonly rateAtSeconds?: ((seconds: number) => number) | undefined;
  /** Beats of the lane timelines, for the last timeline drawn past the lane top. Only a chart that scrolls has them. */
  readonly timelineBeats: Float64Array | undefined;
  /** Chart time of a beat, in seconds, for hiding bar lines whose time has come. */
  readonly beatToSeconds: (beat: number) => number;
  readonly barLines: readonly number[];
  /** The BPM scroll REMOVE holds the whole play at; `undefined` when the chart keeps its tempo. */
  readonly steadyBPM: number | undefined;
  /** The chart the scroll is of, in the time the play runs on. */
  readonly source: ResolvedChart;
}

/**
 * The chart a play plays, resolved in its own tempo for what a beatoraja skin reads of it (`beatorajaPlayChartTraits`, the
 * note graphs and counts): `source` is the chart with its branches drawn, and the lanes are the play's.
 */
export function resolveBeatorajaPlayedChart(
  source: BeMusicJSON,
  play: { readonly chartPlayVariant: ChartPlayVariant; readonly footPedalChannel?: string | undefined },
  dpFlip = false,
): ResolvedChart {
  return resolveChart(dpFlip ? flipDPChart(source) : source, {
    playVariant: play.chartPlayVariant,
    ...(play.footPedalChannel !== undefined ? { recordedLaneMode: 'FOOTPEDAL' } : {}),
  });
}

/**
 * The scroll of a play. It comes from the prepared play, not from the chart's own events: beatoraja's
 * `ScrollSpeedModifier` rewrites the timelines `LaneRenderer` walks. ADD, and LR2's SOFTLANDING, replace the SCROLL
 * values; REMOVE also moves every timeline, bar lines included, to its time at the first BPM and drops the BPM changes
 * and STOPs. `chart` is read only when no play is prepared.
 */
export function resolveBeatorajaPlayScroll(
  chart: BeMusicJSON,
  play: BeatorajaPreparedScroll,
  options: { readonly ignoreSpeed?: boolean } = {},
): BeatorajaPlayScroll {
  const resolved = play.resolvedPlayChart ?? resolveChart(chart);
  const scrollMapper = mapBeatorajaScroll(resolved, options);
  return {
    scrollMapper,
    rateAtSeconds:
      scrollMapper !== undefined ? createRateAtSeconds(scrollMapper, resolved, play.chartStartSeconds) : undefined,
    timelineBeats: scrollMapper !== undefined ? collectResolvedLaneTimelineBeats(resolved) : undefined,
    beatToSeconds: resolved.timing.beatToSeconds,
    barLines: resolved.barLines,
    steadyBPM: play.preparedChart?.modifiers.scrollModifier === 'REMOVE' ? resolved.timing.bpmAtBeat(0) : undefined,
    source: resolved,
  };
}

function createRateAtSeconds(
  mapper: ScrollDistanceMapperLike,
  chart: Pick<ResolvedChart, 'timing'>,
  startSeconds: number | undefined,
): (seconds: number) => number {
  const beatAtSeconds = createBeatAtSecondsResolverFromTimingResolver(chart.timing, startSeconds);
  return (seconds) => mapper.rateAt?.(beatAtSeconds(seconds)) ?? 1;
}

export interface BeatorajaScrollPlacementInput {
  /** The beat the lane scrolls from: the mirrored display beat past an LR2 negative-BPM reversal. */
  currentBeat: number;
  /** Chart time of the playhead, in seconds. */
  nowSeconds: number;
  /** The chart's LR2 negative-BPM reversal, if any ({@link resolveReversedDrawClock}). */
  reversal?: TempoReversalPoint;
  mapper: ScrollDistanceMapperLike | undefined;
  /** The lane's height in beats of scroll distance (lane pixels over pixels per beat). */
  laneBeats: number;
  /** Beats of the chart's lane timelines ({@link BeatorajaPlayScroll.timelineBeats}). */
  timelineBeats?: ArrayLike<number>;
  /** Bottom edge of the stage, in the lanes' coordinates (y grows downward). */
  stageBottomY: number;
}

export interface BeatorajaScrollPlacement {
  /** beatoraja's `LaneRenderer` window when the chart scrolls, LR2's otherwise ({@link resolveNoteDrawRules}). */
  window: NoteDrawWindow;
  /** Lane distance from the playhead to `beat`, in beats at scroll rate 1. */
  distance: (beat: number) => number;
}

export function resolveBeatorajaScrollPlacement(input: BeatorajaScrollPlacementInput): BeatorajaScrollPlacement {
  const { currentBeat, nowSeconds, reversal, mapper, laneBeats, timelineBeats, stageBottomY } = input;
  const clock = resolveReversedDrawClock(reversal, nowSeconds, currentBeat);
  const window = resolveNoteDrawWindow({
    rules: resolveNoteDrawRules(mapper !== undefined),
    currentBeat,
    nowSeconds: clock.nowSeconds,
    reachedBeat: clock.reachedBeat,
    mapper,
    laneBeats,
    timelineBeats,
    overscanBeats: 0,
    stageBottomY,
  });
  if (mapper === undefined) {
    return { window, distance: (beat) => beat - currentBeat };
  }
  return { window, distance: (beat) => mapper.distanceBetween(currentBeat, beat) };
}
