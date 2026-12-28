import { findLastIndexAtOrBefore } from '@be-music/shared-utils/core';
import type { ScrollTimelinePoint, SpeedTimelinePoint, TempoPoint } from '@be-music/chart-model';

export interface ScrollDistanceMapperOptions {
  lookaheadBeats?: number;
  invalidDistance?: number;
  /**
   * The scroll distance per beat before beat 0, where the chart has no object of its own: the lead-in of a play that
   * starts before its chart, and what lies past the chart's start when a negative BPM scrolls it back. 1 by default, as
   * the timeline beatoraja inserts before a chart scrolls at 1.0.
   */
  openingRate?: number;
}

export interface ScrollDistanceMapperLike {
  /** Guaranteed positive distance for every later beat, permitting safe forward-only culling. */
  readonly strictlyIncreasing?: true;
  /** Mirrors a beat in converted scroll-distance space (LR2 CONSTANT negative-BPM reversal). */
  mirrorBeatAt?: (anchorBeat: number, forwardBeat: number) => number;
  distanceBetween: (fromBeat: number, toBeat: number) => number;
  hasBidirectionalScrollWithinLookahead: (fromBeat: number) => boolean;
  maxBeatWithinDistance: (fromBeat: number, distance: number) => number;
  /**
   * Where the chart first runs past a lane `distance` beats tall ({@link ScrollDistanceMapper.firstBeatBeyondDistance}).
   * Optional so implementations written before it keep type-checking; callers then walk without an early exit.
   */
  firstBeatBeyondDistance?: (fromBeat: number, distance: number) => number;
  /**
   * The scroll distance per beat at a beat ({@link ScrollDistanceMapper.rateAt}). Optional so implementations written
   * before it keep type-checking; callers then assume a rate of 1.
   */
  rateAt?: (beat: number) => number;
}

/** A stretch of the chart at one `#SCROLL` value, up to the next segment. */
interface ScrollSegment {
  startBeat: number;
  scrollSpeed: number;
  /** The `#SCROLL` distance from beat 0 to {@link startBeat}. */
  startDistance: number;
}

const DEFAULT_SCROLL_LOOKAHEAD_BEATS = 4 * 64;
const BEAT_EPSILON = 1e-9;

/**
 * The scroll distance between beats of a chart: its `#SCROLL` steps summed along the lane, times the `#SPEED` in effect
 * at the beat the distance is measured from. As in Bemuse and beatoraja 0.9.0 (`LaneRenderer.getCurrentSpeed`), `#SPEED`
 * is one factor for the whole lane at any instant: a ramp widens or narrows every gap on screen together.
 */
export class ScrollDistanceMapper implements ScrollDistanceMapperLike {
  private readonly segments: ScrollSegment[];
  private readonly speedPoints: ReadonlyArray<SpeedTimelinePoint>;
  private readonly lookaheadBeats: number;
  private readonly invalidDistance: number;
  private readonly rateBeforeChart: number;
  /**
   * The last `fromBeat` {@link distanceBetween} measured from, with its `#SCROLL` distance and `#SPEED`: a frame measures
   * every note and bar line from the same playhead, so both are worked out once per frame instead of once per object.
   */
  private lastFromBeat = Number.NaN;
  private lastFromDistance = 0;
  private lastFromSpeed = 1;

  constructor(
    scrollTimeline?: ReadonlyArray<ScrollTimelinePoint>,
    speedTimeline?: ReadonlyArray<SpeedTimelinePoint>,
    options: ScrollDistanceMapperOptions = {},
  ) {
    this.segments = buildScrollSegments(scrollTimeline);
    this.speedPoints = normalizeSpeedPoints(speedTimeline);
    this.lookaheadBeats = normalizeLookaheadBeats(options.lookaheadBeats);
    this.invalidDistance = options.invalidDistance ?? Number.NaN;
    this.rateBeforeChart = options.openingRate ?? 1;
  }

  distanceBetween(fromBeat: number, toBeat: number): number {
    if (!Number.isFinite(fromBeat) || !Number.isFinite(toBeat)) {
      return this.invalidDistance;
    }
    if (fromBeat !== this.lastFromBeat) {
      this.lastFromDistance = this.scrollAt(fromBeat);
      this.lastFromSpeed = resolveSpeedAtBeat(this.speedPoints, fromBeat);
      this.lastFromBeat = fromBeat;
    }
    return (this.scrollAt(toBeat) - this.lastFromDistance) * this.lastFromSpeed;
  }

  hasBidirectionalScrollWithinLookahead(fromBeat: number): boolean {
    const safeFromBeat = Number.isFinite(fromBeat) ? Math.max(0, fromBeat) : 0;
    const capBeat = safeFromBeat + this.lookaheadBeats;
    let sawPositive = fromBeat < 0;
    let sawNegative = false;
    for (
      let index = findLastSegmentIndexByBeat(this.segments, safeFromBeat);
      index < this.segments.length;
      index += 1
    ) {
      const { startBeat, scrollSpeed } = this.segments[index]!;
      const endBeat = Math.min(capBeat, this.segments[index + 1]?.startBeat ?? Number.POSITIVE_INFINITY);
      const signedDistance = (endBeat - Math.max(safeFromBeat, startBeat)) * scrollSpeed;
      if (signedDistance > BEAT_EPSILON) {
        sawPositive = true;
      } else if (signedDistance < -BEAT_EPSILON) {
        sawNegative = true;
      }
      if (sawPositive && sawNegative) {
        return true;
      }
      if (endBeat >= capBeat) {
        break;
      }
    }
    return false;
  }

  maxBeatWithinDistance(fromBeat: number, distance: number): number {
    const safeFromBeat = Number.isFinite(fromBeat) ? fromBeat : 0;
    const safeDistance = Number.isFinite(distance) ? Math.max(0, distance) : 0;
    if (safeDistance <= 0) {
      return safeFromBeat;
    }
    let beat = safeFromBeat;
    let remaining = scrollWithin(safeDistance, resolveSpeedAtBeat(this.speedPoints, safeFromBeat));
    if (beat < 0) {
      const beforeChart = -beat * this.rateBeforeChart;
      if (remaining <= beforeChart) {
        return beat + remaining / this.rateBeforeChart;
      }
      beat = 0;
      remaining -= beforeChart;
    }

    const capBeat = beat + this.lookaheadBeats;
    for (let index = findLastSegmentIndexByBeat(this.segments, beat); index < this.segments.length; index += 1) {
      const rate = Math.abs(this.segments[index]!.scrollSpeed);
      const endBeat = Math.min(capBeat, this.segments[index + 1]?.startBeat ?? Number.POSITIVE_INFINITY);
      const traversable = Math.max(0, endBeat - beat) * rate;
      if (traversable > BEAT_EPSILON && traversable >= remaining) {
        return Math.min(capBeat, beat + remaining / rate);
      }
      remaining -= traversable;
      beat = Math.max(beat, endBeat);
      if (beat >= capBeat || remaining <= BEAT_EPSILON) {
        break;
      }
    }
    return capBeat;
  }

  /**
   * The first beat at or after `fromBeat` whose signed scroll distance from `fromBeat` exceeds `distance` — where the
   * chart first runs past a lane `distance` beats tall — or `+Infinity` when it never does. Negative and zero
   * `#SCROLL` segments only bring the distance down or hold it, so the walk carries on through them; unlike
   * {@link maxBeatWithinDistance} it neither takes absolute distances nor stops at the lookahead cap.
   *
   * beatoraja's `LaneRenderer` walks the chart's timelines from the playhead and stops after the first one past the lane
   * top, so nothing beyond this beat is drawn, even what a later negative `#SCROLL` brings back into the lane.
   */
  firstBeatBeyondDistance(fromBeat: number, distance: number): number {
    let beat = Number.isFinite(fromBeat) ? fromBeat : 0;
    const speed = resolveSpeedAtBeat(this.speedPoints, beat);
    const limit = scrollWithin(Number.isFinite(distance) ? Math.max(0, distance) : 0, speed);
    // `#SPEED` 0 holds the whole chart on the judgement line.
    if (limit === Number.POSITIVE_INFINITY) return limit;
    // A negative `#SPEED` turns the lane over: what `#SCROLL` sends down runs up it.
    const direction = speed < 0 ? -1 : 1;
    let travelled = 0;
    if (beat < 0) {
      const beforeChart = -beat * this.rateBeforeChart;
      if (direction > 0 && limit <= beforeChart) return beat + limit / this.rateBeforeChart;
      travelled = beforeChart * direction;
      beat = 0;
    }
    for (let index = findLastSegmentIndexByBeat(this.segments, beat); index < this.segments.length; index += 1) {
      const rate = this.segments[index]!.scrollSpeed * direction;
      const nextStartBeat = this.segments[index + 1]?.startBeat ?? Number.POSITIVE_INFINITY;
      if (rate > BEAT_EPSILON) {
        const overrunBeat = beat + (limit - travelled) / rate;
        if (overrunBeat < nextStartBeat) return Math.max(beat, overrunBeat);
      }
      if (nextStartBeat === Number.POSITIVE_INFINITY) break;
      travelled += (nextStartBeat - beat) * rate;
      beat = nextStartBeat;
    }
    return Number.POSITIVE_INFINITY;
  }

  /**
   * The scroll distance per beat at `beat`: the `#SCROLL` multiplier times the interpolated `#SPEED`. Negative while the
   * chart scrolls backwards, 0 while it stands still.
   */
  rateAt(beat: number): number {
    const safeBeat = Number.isFinite(beat) ? beat : 0;
    const scroll =
      safeBeat < 0
        ? this.rateBeforeChart
        : this.segments[findLastSegmentIndexByBeat(this.segments, safeBeat)]!.scrollSpeed;
    return scroll * resolveSpeedAtBeat(this.speedPoints, safeBeat);
  }

  /** The `#SCROLL` distance from beat 0 to a finite `beat`. */
  private scrollAt(beat: number): number {
    if (beat < 0) return beat * this.rateBeforeChart;
    const segment = this.segments[findLastSegmentIndexByBeat(this.segments, beat)]!;
    return segment.startDistance + (beat - segment.startBeat) * segment.scrollSpeed;
  }
}

export function createScrollDistanceMapper(
  scrollTimeline?: ReadonlyArray<ScrollTimelinePoint>,
  speedTimeline?: ReadonlyArray<SpeedTimelinePoint>,
  options?: ScrollDistanceMapperOptions,
): ScrollDistanceMapper {
  return new ScrollDistanceMapper(scrollTimeline, speedTimeline, options);
}

/** The `#SCROLL` distance that takes up `distance` of the lane at a `#SPEED`: without end when the chart stands still. */
function scrollWithin(distance: number, speed: number): number {
  const factor = Math.abs(speed);
  return factor > BEAT_EPSILON ? distance / factor : Number.POSITIVE_INFINITY;
}

function buildScrollSegments(timeline?: ReadonlyArray<ScrollTimelinePoint>): ScrollSegment[] {
  const segments: ScrollSegment[] = [{ startBeat: 0, scrollSpeed: 1, startDistance: 0 }];
  for (const { beat, speed } of collectTimelinePoints(timeline)) {
    const previous = segments.at(-1)!;
    if (beat - previous.startBeat < BEAT_EPSILON) {
      previous.scrollSpeed = speed;
    } else if (Math.abs(speed - previous.scrollSpeed) >= BEAT_EPSILON) {
      const startDistance = previous.startDistance + (beat - previous.startBeat) * previous.scrollSpeed;
      segments.push({ startBeat: beat, scrollSpeed: speed, startDistance });
    }
  }
  return segments;
}

/** The `#SPEEDxx` keyframes in time order; of several on one beat the last counts. */
function normalizeSpeedPoints(timeline?: ReadonlyArray<SpeedTimelinePoint>): SpeedTimelinePoint[] {
  const points: Array<{ beat: number; speed: number }> = [];
  for (const { beat, speed } of collectTimelinePoints(timeline)) {
    const previous = points.at(-1);
    if (previous !== undefined && beat - previous.beat < BEAT_EPSILON) previous.speed = speed;
    else points.push({ beat, speed });
  }
  return points;
}

/** The usable points of a timeline, by beat: finite, and not before beat 0. */
function collectTimelinePoints(
  timeline: ReadonlyArray<ScrollTimelinePoint | SpeedTimelinePoint> | undefined,
): Array<{ beat: number; speed: number }> {
  return (timeline ?? [])
    .filter(({ beat, speed }) => Number.isFinite(beat) && Number.isFinite(speed) && beat >= 0)
    .sort((left, right) => left.beat - right.beat);
}

/**
 * The `#SPEED` at a beat, as Bemuse and beatoraja 0.9.0 have it: linear in beats between keyframes, the first one's value
 * before it and the last one's after it, and 1 without any.
 */
function resolveSpeedAtBeat(points: ReadonlyArray<SpeedTimelinePoint>, beat: number): number {
  if (points.length === 0) return 1;
  const index = findLastIndexAtOrBefore(points, beat, keyframeBeat);
  const current = points[Math.max(0, index)]!;
  const next = points[index + 1];
  if (index < 0 || next === undefined) return current.speed;
  return current.speed + (next.speed - current.speed) * ((beat - current.beat) / (next.beat - current.beat));
}

const keyframeBeat = (point: SpeedTimelinePoint): number => point.beat;
const segmentStartBeat = (segment: ScrollSegment): number => segment.startBeat;

function findLastSegmentIndexByBeat(segments: ScrollSegment[], beat: number): number {
  const index = findLastIndexAtOrBefore(segments, beat, segmentStartBeat);
  return Math.max(0, index);
}

function normalizeLookaheadBeats(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_SCROLL_LOOKAHEAD_BEATS;
  }
  return value;
}

/**
 * LR2 beta3 HS-FIX CONSTANT: 150-BPM distance, excluding STOP duration. The playhead's
 * STOP-aware beat clock freezes the mapper during stops. LR2 has no #SCROLL/#SPEED directives.
 * OpenLR2 583a3850 LR2f.cpp L26529-L26540: converted distance += elapsedMilliseconds * 1.2.
 * Requires the resolved chart's finite tempo map, including its beat-zero tempo. `openingBPM` is the BPM before beat 0
 * where it is not that tempo (`TimingResolver.openingBPM`).
 */
export function createLR2ConstantScrollMapper(
  tempoPoints: readonly Pick<TempoPoint, 'beat' | 'bpm'>[],
  openingBPM?: number,
): ScrollDistanceMapper & {
  readonly strictlyIncreasing: true;
  mirrorBeatAt: (anchorBeat: number, forwardBeat: number) => number;
} {
  if (!tempoPoints.some((point) => point.beat === 0)) throw new RangeError('LR2 CONSTANT requires a beat-zero tempo.');
  let maxTempoRatio = 1;
  const timeline = tempoPoints.map(({ beat, bpm }) => {
    const speed = 150 / Math.abs(bpm);
    if (!Number.isFinite(beat) || beat < 0 || !Number.isFinite(bpm) || !Number.isFinite(speed) || speed <= 0)
      throw new RangeError('LR2 CONSTANT requires finite beats and nonzero BPM values.');
    maxTempoRatio = Math.max(maxTempoRatio, Math.abs(bpm) / 150);
    return { beat, speed };
  });
  const openingRate =
    openingBPM !== undefined && openingBPM > 0
      ? 150 / openingBPM
      : timeline.filter((point) => point.beat === 0).at(-1)!.speed;
  return new LR2ConstantScrollMapper(timeline, openingRate, DEFAULT_SCROLL_LOOKAHEAD_BEATS * maxTempoRatio);
}

/** Source LR2f.cpp L2186-L2188 mirrors converted positions, including positions before chart zero. */
class LR2ConstantScrollMapper extends ScrollDistanceMapper {
  readonly strictlyIncreasing = true as const;
  private readonly openingRate: number;
  constructor(timeline: ScrollTimelinePoint[], openingRate: number, lookaheadBeats: number) {
    super(timeline, undefined, { invalidDistance: 0, lookaheadBeats, openingRate });
    this.openingRate = openingRate;
  }

  mirrorBeatAt(anchorBeat: number, forwardBeat: number): number {
    if (!Number.isFinite(anchorBeat) || !Number.isFinite(forwardBeat)) return 0;
    const target = 2 * this.distanceBetween(0, anchorBeat) - this.distanceBetween(0, forwardBeat);
    return target < 0 ? target / this.openingRate : this.firstBeatBeyondDistance(0, target);
  }
}
