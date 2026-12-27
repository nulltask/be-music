/**
 * The blank measure a play opens with when the chart's first note stands at its very start.
 *
 * Without one, that note is on the judgement line the moment the play starts, and there is no early side to press it on.
 * LR2 looks for a note or an invisible note at the start of measure 0 once it has read the chart and, when it finds one,
 * moves every object one measure later: notes, BGM, BGA, BPM changes, STOPs and bar lines (OpenLR2 `LR2f.cpp`
 * L26400-L26407). The measure in front is as long as the chart's measure 0 and runs at the header BPM.
 *
 * The move is a rewrite of the chart JSON, made once its control flow is resolved, so timing, sounds, BGA and judging all
 * read the same chart and nothing else has to know about it. The source chart, which the fingerprints describe, stays as
 * it is.
 */
import {
  createBeatResolver,
  createTimingResolver,
  isPMSChartPath,
  type BeatResolver,
  type TimingResolver,
} from '@be-music/chart-model';
import {
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  type BeMusicEvent,
  type BeMusicJSON,
  type BmsonBGAEvent,
} from '@be-music/chart-source';
import type { ResolvedPlayChart } from './engine-types.ts';
import { resolveLR2RawLane } from './lr2-chart-objects.ts';

/**
 * What a play does with a chart whose first note stands at its very start: `lr2` moves the chart one measure later as LR2
 * does, `OFF` plays it as written.
 */
export type OpeningMeasure = 'lr2' | 'OFF';

/** The {@link OpeningMeasure} choices, the default first. */
export const OPENING_MEASURES: readonly OpeningMeasure[] = ['lr2', 'OFF'];

/** What {@link applyOpeningMeasure} takes with the chart. */
export interface OpeningMeasureOptions {
  /** The chart's path or file extension: LR2 reads the lanes of a `.pms` chart by another table. */
  chartPath?: string;
}

const DEFAULT_BMSON_RESOLUTION = 240;

/**
 * Whether LR2 moves `chart` (its control flow resolved) one measure later: a note or an invisible note stands at the
 * start of measure 0. As in LR2, a `#LNTYPE 1` long note (channels `5x` / `6x`) and a mine do not count, nor does an
 * object on a channel LR2 has no lane for (`17` / `27` outside a `.pms` chart). A lane beyond LR2's table (`A`-`Z`, more
 * than nine keys a side) counts as any lane does, and so do the notes of the formats LR2 does not read.
 */
export function needsOpeningMeasure(chart: BeMusicJSON, options: OpeningMeasureOptions = {}): boolean {
  const pms = isPMSChartPath(options.chartPath);
  return chart.events.some(
    (event) => event.measure === 0 && event.position[0] === 0 && isOpeningNoteChannel(event.channel, pms),
  );
}

function isOpeningNoteChannel(raw: string, pms: boolean): boolean {
  const channel = normalizeChannel(raw);
  if (!/^[1-4][1-9A-Z]$/.test(channel)) return false;
  return /[A-Z]$/.test(channel) || resolveLR2RawLane(channel, pms) !== undefined;
}

/**
 * `play` with the blank measure `mode` asks for in front, or `play` itself when it needs none. Both charts of a play with
 * `#CONDITIONAL` branches move alike, by what the `#DEFAULT` branches hold, and keep sharing their events. A chart that
 * has moved needs no second move, so applying this twice changes nothing.
 */
export function applyOpeningMeasure(
  play: ResolvedPlayChart,
  mode: OpeningMeasure,
  options: OpeningMeasureOptions = {},
): ResolvedPlayChart {
  if (mode === 'OFF' || !needsOpeningMeasure(play.chart, options)) return play;
  const length = play.chart.measures.find((measure) => measure.index === 0)?.length;
  const moved = new Map<BeMusicEvent, BeMusicEvent>();
  const moveEvent = (event: BeMusicEvent): BeMusicEvent => {
    let next = moved.get(event);
    if (next === undefined) moved.set(event, (next = { ...event, measure: event.measure + 1 }));
    return next;
  };
  return {
    ...play,
    chart: moveOneMeasureLater(play.chart, length, moveEvent),
    ...(play.conditionalChart !== undefined
      ? { conditionalChart: moveOneMeasureLater(play.conditionalChart, length, moveEvent) }
      : {}),
  };
}

/** How long the blank measure in front of `chart` lasts, in seconds; `undefined` when none was put there. */
export function resolveOpeningMeasureSeconds(chart: BeMusicJSON): number | undefined {
  if (chart.bms.openingMeasure !== true) return undefined;
  const beatResolver = createBeatResolver(chart);
  return createTimingResolver(chart).beatToSeconds(beatResolver.measureToBeat(1));
}

/** What {@link resolveChartStartBeat} reads of a play's `ResolvedChart`. */
export interface PlayedChartStart {
  readonly beatResolver: Pick<BeatResolver, 'measureToBeat'>;
  readonly source: { readonly bms: Pick<BeMusicJSON['bms'], 'openingMeasure'> };
}

/**
 * The beat the chart itself starts at: 0, or the end of the blank measure in front. What describes the chart rather than
 * the play (its lowest and highest BPM, whether its BPM changes) is read from here on, since the header BPM the blank
 * measure runs at may be one the chart replaces at its first beat and never plays a note at.
 */
export function resolveChartStartBeat(chart: PlayedChartStart): number {
  return chart.source.bms.openingMeasure === true ? chart.beatResolver.measureToBeat(1) : 0;
}

/** The BPMs of the chart from {@link resolveChartStartBeat} on, in order. */
export function resolveChartBPMs(
  chart: PlayedChartStart & { readonly timing: Pick<TimingResolver, 'tempoPoints'> },
): number[] {
  const { tempoPoints } = chart.timing;
  const start = resolveChartStartBeat(chart);
  const first = tempoPoints.filter((point) => point.beat <= start).at(-1);
  return [...(first !== undefined ? [first] : []), ...tempoPoints.filter((point) => point.beat > start)].map(
    (point) => point.bpm,
  );
}

/**
 * `chart` one measure later, behind a blank measure of `length` (a 4/4 measure when absent). Moves what a play reads;
 * the lines a chart writer keeps (`preservation.bmson` but its bar lines) stay as written, as a moved chart is for
 * playing only.
 */
function moveOneMeasureLater(
  chart: BeMusicJSON,
  length: number | undefined,
  moveEvent: (event: BeMusicEvent) => BeMusicEvent,
): BeMusicJSON {
  const { conditionalReversals: _reversals, ...bms } = chart.bms;
  const beats = 4 * (length ?? 1);
  const moved: BeMusicJSON = {
    ...chart,
    measures: [
      ...(length !== undefined ? [{ index: 0, length }] : []),
      ...chart.measures.map((measure) => ({ ...measure, index: measure.index + 1 })),
    ],
    events: chart.events.map(moveEvent),
    bms: {
      ...bms,
      openingMeasure: true,
      stp: chart.bms.stp.map(moveStpLine),
      ...(chart.bms.conditionalBlocks !== undefined
        ? {
            conditionalBlocks: chart.bms.conditionalBlocks.map((block) => ({
              ...block,
              measure: block.measure + 1,
              ...(block.measureLengths !== undefined
                ? { measureLengths: block.measureLengths.map((entry) => ({ ...entry, index: entry.index + 1 })) }
                : {}),
            })),
          }
        : {}),
    },
    preservation: {
      ...chart.preservation,
      bms: {
        ...chart.preservation.bms,
        objectLines: chart.preservation.bms.objectLines.map((line) => ({
          ...line,
          measure: line.measure + 1,
          events: line.events.map(moveEvent),
        })),
      },
    },
  };
  if (chart.sourceFormat === 'bmson') moveBmsonPulses(moved, chart, beats);
  if (chart.lrx !== undefined) {
    const ticks = beats * LRX_TICKS_PER_BEAT;
    const { endTick, barTicks, bga } = chart.lrx;
    moved.lrx = {
      ...chart.lrx,
      ...(endTick !== undefined ? { endTick: endTick + ticks } : {}),
      ...(barTicks !== undefined ? { barTicks: [0, ...barTicks.map((tick) => tick + ticks)] } : {}),
      ...(bga !== undefined
        ? {
            bga: bga.map((cue) => ({
              ...cue,
              tick: cue.tick + ticks,
              ...(cue.endTick !== undefined ? { endTick: cue.endTick + ticks } : {}),
            })),
          }
        : {}),
    };
  }
  return moved;
}

/** Moves the bar lines and the BGA events of a bmson chart, which are placed by pulse. */
function moveBmsonPulses(moved: BeMusicJSON, chart: BeMusicJSON, beats: number): void {
  const { info, bga } = chart.bmson;
  const resolution = info.resolution !== undefined && info.resolution > 0 ? info.resolution : DEFAULT_BMSON_RESOLUTION;
  const pulses = beats * resolution;
  const moveBGA = (event: BmsonBGAEvent): BmsonBGAEvent => ({ ...event, y: event.y + pulses });
  // The branches a resolution left out are not played.
  const { conditional: _conditional, ...bmson } = chart.bmson;
  moved.bmson = {
    ...bmson,
    bga: {
      ...bga,
      events: bga.events.map(moveBGA),
      layerEvents: bga.layerEvents.map(moveBGA),
      poorEvents: bga.poorEvents.map(moveBGA),
    },
  };
  const { lines } = chart.preservation.bmson;
  if (lines.length > 0)
    moved.preservation.bmson = {
      ...chart.preservation.bmson,
      lines: [0, ...lines.map((line) => line + pulses)],
    };
}

/** A `#STP xxx.yyy ms` line one measure later. Its measure has three digits, so one in measure 999 goes with it. */
function moveStpLine(line: string): string {
  return line.replace(/^(\s*)(\d{3})(?!\d)/u, (_match, space: string, measure: string) => {
    return `${space}${String(Number(measure) + 1).padStart(3, '0')}`;
  });
}
