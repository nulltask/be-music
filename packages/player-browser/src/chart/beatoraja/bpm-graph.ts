// The values a beatoraja skin's `bpmgraph` plots over the chart's time, as beatoraja works them out
// (exch-bms2/beatoraja 8223d817, `SongInformation(BMSModel)` and `SkinBPMGraph.updateTexture`). The select, decide, play
// and result screens all take theirs from here, those of an LR2 CSV skin written for beatoraja too; `layoutBPMGraph`
// turns them into lines.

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
