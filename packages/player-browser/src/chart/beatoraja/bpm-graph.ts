// The BPM graph a beatoraja skin's `bpmgraph` draws, as beatoraja's `SkinBPMGraph` works it out
// (exch-bms2/beatoraja 8223d817, `SongInformation(BMSModel)` and `SkinBPMGraph.updateTexture`): the values it plots
// over the chart's time ({@link computeBeatorajaBPMGraph}), and the lines it draws them with
// ({@link layoutBeatorajaBPMGraph}). The select, decide, play and result screens all draw theirs from here.

import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';
import { resolveChartMainBPM, type ResolvedChart } from '@be-music/chart-model';
import type { PlayResult } from '@be-music/player-scene-model';
import { resolveShownChart } from '../main-bpm.ts';
import { collectLaneTimelineBeats, collectResolvedLaneTimelineBeats } from '../note-draw-window.ts';
import type { BeatorajaBPMSegment } from './note-distribution.ts';
import { hasBeatorajaEventValue, resolveBeatorajaInitialBPM } from './timing.ts';

/** What a `bpmgraph` plots of a chart. */
export interface BeatorajaBPMGraph {
  /** Each BPM × SCROLL value and when it starts, from the header BPM at 0 on; 0 while a STOP holds. */
  readonly segments: readonly BeatorajaBPMSegment[];
  /** The BPM most judged notes sit at (`resolveChartMainBPM`), without SCROLL: the graph's vertical centre. */
  readonly mainBPM: number;
  /** The lowest value plotted above 0. */
  readonly minBPM: number;
  /** The highest value plotted. */
  readonly maxBPM: number;
  /** The chart time at the graph's right edge: a second past the chart's end. */
  readonly totalMs: number;
}

/** The scroll modifier a play ran with, for a chart that keeps its own tempo and SCROLL. */
export type BeatorajaPlayedScroll = Pick<PlayResult, 'scrollModifier' | 'scrollModifierTimeline'>;

/** How far the graph runs past the chart's end, as `SkinBPMGraph.updateTexture` adds to its last time. */
const END_MARGIN_MS = 1000;

/** Beats closer than this are one timeline: a bmson BGA event's beat is worked out apart from the notes'. */
const SAME_BEAT = 1e-9;

/**
 * The BPM graph of `chart`: BPM × SCROLL at every timeline, where a STOP reads 0 until the next timeline. The main BPM
 * is the raw one, so a chart scrolling at 0.5 throughout runs below the centre. `played` applies a play's scroll
 * modifier to a chart that does not have it applied: REMOVE holds the first BPM and SCROLL with no STOPs, ADD and
 * SOFTLANDING replace the SCROLL values. `undefined` when beatoraja draws nothing: no judged note, or no length.
 *
 * Times are the chart's own. beatoraja also puts up to a second in front of a chart whose first note comes sooner, which
 * Be-Music's plays do not have.
 */
export function computeBeatorajaBPMGraph(
  chart: ResolvedChart,
  played: BeatorajaPlayedScroll = {},
): BeatorajaBPMGraph | undefined {
  const { timing } = chart;
  const holds = played.scrollModifier === 'REMOVE';
  const mainBPM = holds && chart.notes.length > 0 ? timing.bpmAtBeat(0) : resolveChartMainBPM(chart);
  if (mainBPM === undefined || !(mainBPM > 0)) return undefined;

  const scroll = played.scrollModifierTimeline ?? chart.scroll;
  const { beats: mediaBeats, lastSeconds } = readMediaTimelines(chart);
  const beats = collectLaneTimelineBeats(
    collectResolvedLaneTimelineBeats(chart),
    mediaBeats,
    scroll.map((point) => point.beat),
  );
  const stops = new Set(timing.stopPoints.filter((point) => point.seconds > 0).map((point) => point.beat));

  let value = resolveBeatorajaInitialBPM(chart.source);
  const segments: BeatorajaBPMSegment[] = [{ timeMs: 0, bpm: value }];
  let minBPM = value;
  let maxBPM = value;
  let scrollIndex = 0;
  let rate = 1;
  for (let index = 0; index < beats.length; index += 1) {
    const start = beats[index]!;
    let stopped = stops.has(start);
    while (index + 1 < beats.length && beats[index + 1]! - start < SAME_BEAT) {
      index += 1;
      stopped ||= stops.has(beats[index]!);
    }
    const beat = beats[index]!;
    while (scrollIndex < scroll.length && scroll[scrollIndex]!.beat <= beat) rate = scroll[scrollIndex++]!.speed;
    const next = stopped && !holds ? 0 : timing.bpmAtBeat(beat) * rate;
    if (next !== value) {
      value = next;
      segments.push({ timeMs: timing.beatToSeconds(start) * 1000, bpm: value });
      if (value > 0) minBPM = Math.min(minBPM, value);
      maxBPM = Math.max(maxBPM, value);
    }
    // REMOVE gives every timeline the BPM and SCROLL of the first one.
    if (holds) break;
  }

  // The graph ends with the last timeline that sounds or shows something (`BMSModel.getLastTime`).
  let endSeconds = lastSeconds;
  for (const notes of [chart.notes, chart.mines, chart.invisibleNotes]) {
    for (const note of notes) endSeconds = Math.max(endSeconds, note.endSeconds ?? note.seconds);
  }
  if (endSeconds <= 0 && segments.length < 2) return undefined;
  return { segments, mainBPM, minBPM, maxBPM, totalMs: endSeconds * 1000 + END_MARGIN_MS };
}

/**
 * {@link computeBeatorajaBPMGraph} for a screen that shows a chart outside its play: `chart` is resolved as those
 * screens read it (`resolveShownChart`), and one that does not resolve draws no graph.
 */
export function computeBeatorajaShownBPMGraph(
  chart: BeMusicJSON,
  options: BeatorajaPlayedScroll & { readonly chartPath?: string } = {},
): BeatorajaBPMGraph | undefined {
  const resolved = resolveShownChart(chart, options.chartPath);
  return resolved === undefined ? undefined : computeBeatorajaBPMGraph(resolved, options);
}

/** The timelines beatoraja has beside the lane ones, those of the BGM, BGA and layer objects, and the last one's time. */
function readMediaTimelines(chart: ResolvedChart): { beats: number[]; lastSeconds: number } {
  const beats: number[] = [];
  let lastSeconds = 0;
  for (const event of chart.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    if (channel !== '01' && channel !== '04' && channel !== '07') continue;
    if (!hasBeatorajaEventValue(event.value)) continue;
    beats.push(chart.beatResolver.eventToBeat(event));
    lastSeconds = Math.max(lastSeconds, chart.timing.eventToSeconds(event));
  }
  if (chart.source.sourceFormat === 'bmson') {
    const { bga, info } = chart.source.bmson;
    const resolution = Math.max(1, info.resolution || 240);
    for (const event of [...bga.events, ...bga.layerEvents]) beats.push(event.y / resolution);
    for (const cue of [...chart.bga.base, ...chart.bga.layer]) lastSeconds = Math.max(lastSeconds, cue.seconds);
  }
  return { beats, lastSeconds };
}

/** One filled rectangle of the graph, in its box: x from the left, y from the top. */
export interface BeatorajaBPMGraphRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: number;
}

/** `SkinBPMGraph`'s defaults for the settings a skin leaves out. */
const LINE_WIDTH = 2;
const MAIN_COLOR = 0x00ff00;
const MIN_COLOR = 0x0000ff;
const MAX_COLOR = 0xff0000;
const OTHER_COLOR = 0xffff00;
const STOP_COLOR = 0xff00ff;
const TRANSITION_COLOR = 0x7f7f7f;

/** The graph's vertical range, as ratios to the main BPM on a log scale: 1/8 at the bottom, 8 at the top. */
const MIN_RATIO = 1 / 8;
const MAX_RATIO = 8;

/**
 * The lines of `graph` in a box of `width` × `height`, in drawing order: a horizontal line per value (green for the main
 * BPM, blue for the lowest, red for the highest, magenta for a STOP or a scroll of 0 or less, yellow for any other) and
 * a grey vertical one where it changes. They fall on whole pixels and stay inside the box, as beatoraja draws them into
 * a texture of its size.
 */
export function layoutBeatorajaBPMGraph(
  graph: BeatorajaBPMGraph,
  width: number,
  height: number,
): BeatorajaBPMGraphRect[] {
  const { segments, totalMs } = graph;
  const rects: BeatorajaBPMGraphRect[] = [];
  const xOf = (timeMs: number): number => Math.trunc((width * timeMs) / totalMs);
  // The line's height over the bottom of the box.
  const levelOf = (bpm: number): number => {
    const ratio = Math.min(MAX_RATIO, Math.max(MIN_RATIO, bpm / graph.mainBPM));
    const share = (Math.log10(ratio) - Math.log10(MIN_RATIO)) / (Math.log10(MAX_RATIO) - Math.log10(MIN_RATIO));
    return Math.trunc(share * (height - LINE_WIDTH));
  };
  const add = (x: number, level: number, rectWidth: number, rectHeight: number, color: number): void => {
    const visible = Math.min(width, x + rectWidth) - x;
    if (visible > 0 && rectHeight > 0)
      rects.push({ x, y: height - level - rectHeight, width: visible, height: rectHeight, color });
  };
  segments.forEach((segment, index) => {
    const x = xOf(segment.timeMs);
    const level = levelOf(segment.bpm);
    const next = segments[index + 1];
    if (next === undefined) {
      add(x, level, width - x, LINE_WIDTH, colorOf(graph, segment.bpm));
      return;
    }
    const nextX = xOf(next.timeMs);
    const nextLevel = levelOf(next.bpm);
    add(
      nextX,
      Math.min(level, nextLevel) + LINE_WIDTH,
      LINE_WIDTH,
      Math.abs(nextLevel - level) - LINE_WIDTH,
      TRANSITION_COLOR,
    );
    add(x, level, nextX - x + LINE_WIDTH, LINE_WIDTH, colorOf(graph, segment.bpm));
  });
  return rects;
}

function colorOf(graph: BeatorajaBPMGraph, bpm: number): number {
  if (bpm === graph.mainBPM) return MAIN_COLOR;
  if (bpm === graph.minBPM) return MIN_COLOR;
  if (bpm === graph.maxBPM) return MAX_COLOR;
  return bpm <= 0 ? STOP_COLOR : OTHER_COLOR;
}
