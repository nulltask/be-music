import { findFirstIndexAtOrAfter, findLastIndexAtOrBefore } from '@be-music/shared-utils/core';
import {
  normalizeChannel,
  normalizeObjectKey,
  resolveIdBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import { countBmsonBarLines } from './bmson-bar-lines.ts';
import { isScrollChannel, sortEvents, type BeatResolver } from './index.ts';
import { createTimingResolver, type TimingResolver } from './timing.ts';

export interface MeasureTimelinePoint {
  measure: number;
  seconds: number;
}

export interface BPMTimelinePoint {
  bpm: number;
  seconds: number;
}

export interface ScrollTimelinePoint {
  beat: number;
  speed: number;
}

export interface SpeedTimelinePoint {
  beat: number;
  speed: number;
}

export interface StopBeatWindow {
  beat: number;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
}

export function createMeasureTimeline(
  json: BeMusicJSON,
  resolver: TimingResolver,
  beatResolver: BeatResolver,
): MeasureTimelinePoint[] {
  const maxMeasure = resolveMaxMeasureIndex(json);
  const timeline: MeasureTimelinePoint[] = [];
  for (let measure = 0; measure <= maxMeasure + 1; measure += 1) {
    const seconds = resolver.beatToSeconds(beatResolver.measureToBeat(measure, 0));
    if (!Number.isFinite(seconds)) {
      continue;
    }
    timeline.push({ measure, seconds });
  }

  return timeline;
}

export function createBPMTimeline(json: BeMusicJSON, resolver: TimingResolver): BPMTimelinePoint[] {
  const timeline: BPMTimelinePoint[] = [];
  let previousSeconds = Number.NaN;
  let previousBPM = Number.NaN;

  for (const point of resolver.tempoPoints) {
    const seconds = resolver.beatToSeconds(point.beat);
    if (!Number.isFinite(seconds) || !Number.isFinite(point.bpm) || point.bpm === 0) {
      continue;
    }
    // The readout value: a negative `#BPMxx` shows as |trunc(BPM)| the way LR2's NOWBPM does.
    const bpm =
      seconds === resolver.reversal?.seconds
        ? (resolver.reversalDisplayBPM ?? point.displayBPM ?? point.bpm)
        : (point.displayBPM ?? point.bpm);
    if (Math.abs(seconds - previousSeconds) < 1e-6 && Math.abs(bpm - previousBPM) < 1e-6) {
      continue;
    }
    timeline.push({
      bpm,
      seconds,
    });
    previousSeconds = seconds;
    previousBPM = bpm;
  }

  if (timeline.length === 0) {
    const fallbackBPM = Number.isFinite(json.metadata.bpm) && json.metadata.bpm > 0 ? json.metadata.bpm : 130;
    timeline.push({ bpm: fallbackBPM, seconds: 0 });
  }

  return timeline;
}

export function createScrollTimeline(json: BeMusicJSON, beatResolver: BeatResolver): ScrollTimelinePoint[] {
  if (Object.keys(json.resources.scroll).length === 0) {
    return [];
  }
  return toBeatTimeline(collectScrollChanges(json, sortEvents(json.events)), beatResolver);
}

export function createSpeedTimeline(json: BeMusicJSON, beatResolver: BeatResolver): SpeedTimelinePoint[] {
  if (Object.keys(json.resources.speed).length === 0) {
    return [];
  }
  return toBeatTimeline(collectSpeedChanges(json, sortEvents(json.events)), beatResolver);
}

/** A SCROLL (`SC` + `#SCROLLxx`) or SPEED (`SP` + `#SPEEDxx`) keyframe object and the value it sets. */
export interface KeyframeChange {
  readonly event: BeMusicEvent;
  readonly value: number;
}

/**
 * The SCROLL keyframes of a chart, in chart order: `SC` objects whose `#SCROLLxx` is a finite number (negative values
 * included). Not part of the package API (the chart fingerprint reads exact positions from the events).
 */
export function collectScrollChanges(json: BeMusicJSON, sortedEvents: ReadonlyArray<BeMusicEvent>): KeyframeChange[] {
  return collectKeyframeChanges(
    json.resources.scroll,
    resolveIdBase(json),
    sortedEvents,
    isScrollChannel,
    json.sourceFormat === 'bmson',
  );
}

/**
 * The SPEED keyframes of a chart, in chart order: `SP` objects whose `#SPEEDxx` is a finite number (negative values
 * included, as in Bemuse and beatoraja). Not part of the package API (the chart fingerprint reads exact positions from
 * the events).
 */
export function collectSpeedChanges(json: BeMusicJSON, sortedEvents: ReadonlyArray<BeMusicEvent>): KeyframeChange[] {
  return collectKeyframeChanges(
    json.resources.speed,
    resolveIdBase(json),
    sortedEvents,
    (channel) => normalizeChannel(channel) === 'SP',
    json.sourceFormat === 'bmson',
  );
}

function collectKeyframeChanges(
  values: Readonly<Record<string, number>>,
  idBase: 36 | 62,
  sortedEvents: ReadonlyArray<BeMusicEvent>,
  isChannel: (channel: string) => boolean,
  allowLongKeys: boolean,
): KeyframeChange[] {
  const changes: KeyframeChange[] = [];
  for (const event of sortedEvents) {
    if (!isChannel(event.channel)) {
      continue;
    }
    const key = normalizeObjectKey(event.value, idBase, allowLongKeys);
    if (!Object.hasOwn(values, key)) {
      continue;
    }
    const value = values[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      continue;
    }
    changes.push({ event, value });
  }
  return changes;
}

function toBeatTimeline(changes: ReadonlyArray<KeyframeChange>, beatResolver: BeatResolver): ScrollTimelinePoint[] {
  const timeline: ScrollTimelinePoint[] = [];
  for (const change of changes) {
    const beat = beatResolver.eventToBeat(change.event);
    if (Number.isFinite(beat) && beat >= 0) {
      timeline.push({ beat, speed: change.value });
    }
  }
  return timeline;
}

export function createBeatAtSecondsResolver(json: BeMusicJSON): (seconds: number) => number {
  const resolver = createTimingResolver(json);
  return createBeatAtSecondsResolverFromTimingResolver(resolver);
}

/**
 * The beat a chart is at `seconds` into it. A play can start before the chart does: with `startSeconds` below 0, the beats
 * from there to beat 0 are negative and run at the header BPM ({@link TimingResolver.openingBPM}). A time before
 * `startSeconds` stands at the start.
 */
export function createBeatAtSecondsResolverFromTimingResolver(
  resolver: TimingResolver,
  startSeconds = 0,
): (seconds: number) => number {
  const start = startSeconds < 0 && Number.isFinite(startSeconds) ? startSeconds : 0;
  const beatAt = createBeatInChartResolver(resolver);
  if (start === 0) return beatAt;
  const openingBPM = resolver.openingBPM ?? resolver.bpmAtBeat(0);
  return (seconds) => (seconds < 0 ? (Math.max(start, seconds) * openingBPM) / 60 : beatAt(seconds));
}

/** The beat at `seconds` from the chart's start on; 0 before it. */
function createBeatInChartResolver(resolver: TimingResolver): (seconds: number) => number {
  const stopWindows = createStopBeatWindows(resolver);
  if (resolver.nonMonotonicEndBeat !== undefined) {
    // LR2body 0x4ad7e0 scans the table in chart order for the first closed interval
    // containing the clock. Its fallback is the last converted position (bar 999).
    const endBeat = resolver.nonMonotonicEndBeat;
    const stops = new Map(stopWindows.map((window) => [window.beat, window]));
    const beats = [...new Set([0, ...resolver.tempoPoints.map((point) => point.beat), ...stops.keys(), endBeat])].sort(
      (a, b) => a - b,
    );
    const points = beats.flatMap((beat) => {
      const seconds = resolver.beatToSeconds(beat);
      const stop = stops.get(beat);
      return stop
        ? [
            { beat, seconds },
            { beat, seconds: stop.endSeconds },
          ]
        : [{ beat, seconds }];
    });
    // Only a segment extending past every preceding timestamp can be the first match.
    // Index those segments once, so long charts and seeks both resolve in logarithmic time.
    const segments: Array<{ from: (typeof points)[number]; to: (typeof points)[number] }> = [];
    let latest = points[0]!.seconds;
    for (let index = 1; index < points.length; index++) {
      const to = points[index]!;
      if (to.seconds > latest) {
        segments.push({ from: points[index - 1]!, to });
        latest = to.seconds;
      }
    }
    return (seconds) => {
      if (!Number.isFinite(seconds) || seconds <= 0) return 0;
      const segment = segments[findFirstIndexAtOrAfter(segments, seconds, (entry) => entry.to.seconds)];
      if (!segment) return endBeat;
      const { from, to } = segment;
      return from.beat + ((to.beat - from.beat) * (seconds - from.seconds)) / (to.seconds - from.seconds);
    };
  }
  let lastSeconds = Number.NEGATIVE_INFINITY;
  let stopCursor = 0;
  let endedStopSeconds = 0;

  return (seconds: number): number => {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return 0;
    }
    const safeSeconds = Math.max(0, seconds);

    // Playback time usually increases monotonically; keep a cursor to avoid re-scanning stop windows every frame.
    if (safeSeconds < lastSeconds) {
      stopCursor = 0;
      endedStopSeconds = 0;
    }
    lastSeconds = safeSeconds;

    while (stopCursor < stopWindows.length && safeSeconds >= stopWindows[stopCursor]!.endSeconds) {
      endedStopSeconds += stopWindows[stopCursor]!.durationSeconds;
      stopCursor += 1;
    }
    const activeWindow = stopWindows[stopCursor];
    if (activeWindow && safeSeconds >= activeWindow.startSeconds && safeSeconds < activeWindow.endSeconds) {
      return activeWindow.beat;
    }

    const adjustedSeconds = Math.max(0, safeSeconds - endedStopSeconds);
    return secondsToBeatWithoutStops(resolver.tempoPoints, adjustedSeconds);
  };
}

export function createStopBeatWindows(resolver: TimingResolver): StopBeatWindow[] {
  const durationByBeat = new Map<number, number>();
  for (const point of resolver.stopPoints) {
    const current = durationByBeat.get(point.beat) ?? 0;
    durationByBeat.set(point.beat, current + point.seconds);
  }

  return [...durationByBeat.entries()]
    .sort(([leftBeat], [rightBeat]) => leftBeat - rightBeat)
    .map(([beat, durationSeconds]) => {
      const startSeconds = resolver.beatToSeconds(beat);
      return {
        beat,
        startSeconds,
        endSeconds: startSeconds + durationSeconds,
        durationSeconds,
      } satisfies StopBeatWindow;
    });
}

/**
 * The beats bar lines sit at: the start of every measure from 0 to the last one with data, as beatoraja builds its
 * sections (jbms-parser `BMSDecoder`: sections `0..maxsec`, each opening with a bar line) — no line after the last
 * measure. A bmson chart that authors `lines` gets exactly those (one per measure start), as beatoraja's
 * `BMSONDecoder` draws them; without `lines` the spec's line every 4 beats applies over the chart's measures.
 */
export function createMeasureBoundariesBeats(json: BeMusicJSON, beatResolver: BeatResolver): number[] {
  const authored = json.sourceFormat === 'bmson' ? countBmsonBarLines(json) : 0;
  const lastMeasure = authored > 0 ? authored - 1 : resolveMaxMeasureIndex(json);
  const boundaries: number[] = [];
  let previous = Number.NaN;

  for (let measure = 0; measure <= lastMeasure; measure += 1) {
    const beat = beatResolver.measureToBeat(measure, 0);
    if (!Number.isFinite(beat)) {
      continue;
    }
    if (Math.abs(beat - previous) < 1e-9) {
      continue;
    }
    boundaries.push(beat);
    previous = beat;
  }

  return json.sourceFormat === 'bms' ? addExtraBarLines(json, beatResolver, boundaries) : boundaries;
}

/**
 * Adds the bar lines a chart places itself: KaleidBeat's channel `ST`, one line at each object, whatever its value.
 * A line on top of another one (a measure start, or a second object) is drawn once.
 */
function addExtraBarLines(json: BeMusicJSON, beatResolver: BeatResolver, boundaries: number[]): number[] {
  let extra: number[] | undefined;
  for (const event of json.events) {
    if (event.channel.length !== 2 || normalizeChannel(event.channel) !== 'ST') continue;
    const value = event.value.toUpperCase();
    if (value === '' || value === '00') continue;
    const beat = beatResolver.eventToBeat(event);
    if (Number.isFinite(beat)) (extra ??= []).push(beat);
  }
  if (extra === undefined) return boundaries;
  const merged: number[] = [];
  for (const beat of [...boundaries, ...extra].sort((left, right) => left - right)) {
    if (merged.length === 0 || Math.abs(beat - merged.at(-1)!) >= 1e-9) merged.push(beat);
  }
  return merged;
}

function secondsToBeatWithoutStops(
  tempoPoints: ReadonlyArray<{ beat: number; bpm: number; seconds: number }>,
  seconds: number,
): number {
  if (tempoPoints.length === 0 || seconds <= 0) {
    return 0;
  }
  const index = findLastIndexAtOrBefore(tempoPoints, seconds, (point) => point.seconds);

  const point = tempoPoints[Math.max(0, index)]!;
  const elapsed = Math.max(0, seconds - point.seconds);
  return point.beat + (elapsed * point.bpm) / 60;
}

function resolveMaxMeasureIndex(json: BeMusicJSON): number {
  let maxMeasure = 0;
  for (const event of json.events) {
    if (event.measure > maxMeasure) {
      maxMeasure = event.measure;
    }
  }
  for (const measure of json.measures) {
    if (measure.index > maxMeasure) {
      maxMeasure = measure.index;
    }
  }
  return Math.max(0, maxMeasure);
}
