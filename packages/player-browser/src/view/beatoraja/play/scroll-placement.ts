// Where the beatoraja play skin puts notes and bar lines on the lane, and which of them it draws: the session's own
// distance integrator and drawing rules (`resolveChartScroll`), by the draw window the shared playfield uses
// (`chart/note-draw-window.ts`). A chart with `#SCROLL` / `#SPEED` (bmson `scroll_events` included) draws by beatoraja's
// `LaneRenderer` rules, so SCROLL gimmicks show up as they do in beatoraja; every other chart draws by LR2's, as in the
// other skins — a skin is a display choice, not a ruleset. LR2's HS-FIX CONSTANT scrolls it as it does the other skins.

import {
  createBeatAtSecondsResolverFromTimingResolver,
  resolveChart,
  type ChartPlayVariant,
  type ResolvedChart,
  type TempoReversalPoint,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { ScrollDistanceMapperLike } from '@be-music/player-engine/display';
import type { ScrollModifier } from '@be-music/player-engine/lanes';
import { flipDPChart } from '../../../chart/beatoraja/dp-flip.ts';
import {
  resolveNoteDrawWindow,
  resolveReversedDrawClock,
  type NoteDrawRules,
  type NoteDrawWindow,
} from '../../../chart/note-draw-window.ts';

/** The prepared play, as far as the skin's scroll reads it: the play session's members of these names. */
export interface BeatorajaPreparedScroll {
  /** The chart the engine plays: its scroll modifier is applied, so its beats and timelines are the effective ones. */
  readonly resolvedPlayChart: ResolvedChart | undefined;
  /** That chart on the path a `#CONDITIONAL` play has taken so far, once it has taken one. */
  readonly activePlayChart?: ResolvedChart | undefined;
  /** How the play scrolls the chart (`resolveChartScroll`), on the path taken. */
  readonly scrollMapper: ScrollDistanceMapperLike | undefined;
  readonly noteDrawRules: NoteDrawRules;
  readonly laneTimelineBeats: Float64Array;
  readonly preparedChart?: { readonly modifiers: { readonly scrollModifier: ScrollModifier } } | undefined;
  /** The chart second the play starts at: 0, or below 0 when it starts before its chart. */
  readonly chartStartSeconds?: number;
}

/** How the lanes scroll, and by whose rules they draw. */
export interface BeatorajaLaneScroll {
  readonly scrollMapper: ScrollDistanceMapperLike | undefined;
  /** beatoraja's rules when the chart's `#SCROLL` / `#SPEED` scroll it, LR2's otherwise. */
  readonly noteDrawRules: NoteDrawRules;
  /** Beats of the lane timelines, for the last timeline beatoraja's rules draw past the lane top. */
  readonly timelineBeats: Float64Array | undefined;
}

/** What a play scrolls by, in the beats its notes are at. */
export interface BeatorajaPlayScroll extends BeatorajaLaneScroll {
  /**
   * The scroll rate at a chart time, in seconds: `#SCROLL` × `#SPEED`, or what HS-FIX CONSTANT makes of the tempo.
   * `undefined` when the play scrolls at 1 throughout.
   */
  readonly rateAtSeconds?: ((seconds: number) => number) | undefined;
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
 * and STOPs. A `#CONDITIONAL` play scrolls the path it has taken. `chart` is read only when no play is prepared.
 */
export function resolveBeatorajaPlayScroll(chart: BeMusicJSON, play: BeatorajaPreparedScroll): BeatorajaPlayScroll {
  const resolved = play.activePlayChart ?? play.resolvedPlayChart ?? resolveChart(chart);
  const { scrollMapper, noteDrawRules } = play;
  return {
    scrollMapper,
    noteDrawRules,
    rateAtSeconds:
      scrollMapper !== undefined ? createRateAtSeconds(scrollMapper, resolved, play.chartStartSeconds) : undefined,
    timelineBeats: noteDrawRules === 'beatoraja' ? play.laneTimelineBeats : undefined,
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

export interface BeatorajaScrollPlacementInput extends BeatorajaLaneScroll {
  /** The beat the lane scrolls from: the mirrored display beat past an LR2 negative-BPM reversal. */
  currentBeat: number;
  /** Chart time of the playhead, in seconds. */
  nowSeconds: number;
  /** The chart's LR2 negative-BPM reversal, if any ({@link resolveReversedDrawClock}). */
  reversal?: TempoReversalPoint;
  /** The lane's height in beats of scroll distance (lane pixels over pixels per beat). */
  laneBeats: number;
  /** How far above the lane top LR2's rules still draw, in beats of scroll distance. 0 when omitted. */
  overscanBeats?: number;
  /** Bottom edge of the stage, in the lanes' coordinates (y grows downward). */
  stageBottomY: number;
}

export interface BeatorajaScrollPlacement {
  /** beatoraja's `LaneRenderer` window or LR2's, by {@link BeatorajaLaneScroll.noteDrawRules}. */
  window: NoteDrawWindow;
  /** Lane distance from the playhead to `beat`, in beats at scroll rate 1. */
  distance: (beat: number) => number;
}

export function resolveBeatorajaScrollPlacement(input: BeatorajaScrollPlacementInput): BeatorajaScrollPlacement {
  const { currentBeat, nowSeconds, reversal, scrollMapper: mapper, noteDrawRules, timelineBeats } = input;
  const { laneBeats, overscanBeats = 0, stageBottomY } = input;
  const clock = resolveReversedDrawClock(reversal, nowSeconds, currentBeat);
  const window = resolveNoteDrawWindow({
    rules: noteDrawRules,
    currentBeat,
    nowSeconds: clock.nowSeconds,
    reachedBeat: clock.reachedBeat,
    mapper,
    laneBeats,
    timelineBeats,
    overscanBeats,
    stageBottomY,
  });
  if (mapper === undefined) {
    return { window, distance: (beat) => beat - currentBeat };
  }
  return { window, distance: (beat) => mapper.distanceBetween(currentBeat, beat) };
}
