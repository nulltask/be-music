/**
 * The graphs only beatoraja's reader of LR2 skins knows: the notes and the tempo over a chart's time, and the timing of
 * the judgments. Source: `LR2SelectSkinLoader`, `LR2PlaySkinLoader` and `LR2ResultSkinLoader`.
 */

import { appendDestinationKeyframe, toNumber } from './fields.ts';
import type { ParseContext } from './parse-context.ts';
import type { LR2BeatorajaChartKind, LR2DestinationRect } from './types.ts';

/** One graph's source, with the `#DST_*` rows after it. */
export interface BeatorajaChartEntry {
  kind: LR2BeatorajaChartKind;
  style: Record<string, number | string>;
  fieldWidth: number;
  fieldHeight: number;
  destinations: LR2DestinationRect[];
}

/** How the columns of one graph's `#SRC_*` are read. */
interface ChartColumns {
  readonly kind: LR2BeatorajaChartKind;
  /** The columns of the graph's width and height. */
  readonly size: readonly [width: number, height: number];
  readonly numbers: Readonly<Record<string, number>>;
  readonly colors?: Readonly<Record<string, number>>;
  /** Which player's play the graph shows (0 / 1), for a graph with a command for each. */
  readonly player?: number;
}

// #SRC_NOTECHART_1P,type,gr,x,y,w,h,divx,divy,cycle,timer,field_w,field_h,start,end,delay,backTexOff,orderReverse,noGap,noGapX
const NOTE_CHART: ChartColumns = {
  kind: 'note',
  size: [11, 12],
  numbers: { type: 1, delay: 15, backTexOff: 16, orderReverse: 17, noGap: 18, noGapX: 19 },
};

// #SRC_GAUGECHART_1P,index,gr,x,y,w,h,divx,divy,cycle,timer,field_w,field_h,start,end. The line is `h` thick.
const GAUGE_CHART: ChartColumns = { kind: 'gauge', size: [11, 12], numbers: { lineWidth: 6, start: 13, end: 14 } };

const CHARTS: Readonly<Record<string, ChartColumns>> = {
  NOTECHART_1P: NOTE_CHART,
  NOTECHART: NOTE_CHART,
  GAUGECHART_1P: { ...GAUGE_CHART, player: 0 },
  GAUGECHART_2P: { ...GAUGE_CHART, player: 1 },
  // #SRC_BPMCHART,field_w,field_h,delay,lineWidth,main,min,max,other,stop,transition
  BPMCHART: {
    kind: 'bpm',
    size: [1, 2],
    numbers: { delay: 3, lineWidth: 4 },
    colors: {
      mainBPMColor: 5,
      minBPMColor: 6,
      maxBPMColor: 7,
      otherBPMColor: 8,
      stopLineColor: 9,
      transitionLineColor: 10,
    },
  },
  // #SRC_TIMING_1P,index,gr,x,width,height,judgeWidthMillis,lineWidth,line,center,PG,GR,GD,BD,PR,transparent,drawDecay
  TIMING_1P: {
    kind: 'timing',
    size: [4, 5],
    numbers: { width: 4, judgeWidthMillis: 6, lineWidth: 7, transparent: 15, drawDecay: 16 },
    colors: { lineColor: 8, centerColor: 9, PGColor: 10, GRColor: 11, GDColor: 12, BDColor: 13, PRColor: 14 },
  },
  // #SRC_TIMINGCHART_1P,index,gr,x,width,height,lineWidth,graph,average,dev,PG,GR,GD,BD,PR,drawAverage,drawDev
  TIMINGCHART_1P: {
    kind: 'timing-distribution',
    size: [4, 5],
    numbers: { width: 4, lineWidth: 6, drawAverage: 15, drawDev: 16 },
    colors: {
      graphColor: 7,
      averageColor: 8,
      devColor: 9,
      PGColor: 10,
      GRColor: 11,
      GDColor: 12,
      BDColor: 13,
      PRColor: 14,
    },
  },
};

/**
 * Reads a graph's `#SRC_*` or `#DST_*` row, and tells whether `command` is one. LR2 has a gauge graph of its own under
 * the same command, so only a skin of beatoraja's dialect comes here with it.
 */
export function readBeatorajaChartCommand(context: ParseContext, command: string, row: string[]): boolean {
  const columns = CHARTS[command.slice(5)];
  if (columns === undefined) return false;
  if (command.startsWith('#SRC_')) {
    context.beatorajaCharts.push(parseChart(columns, row));
    return true;
  }
  if (!command.startsWith('#DST_')) return false;
  const chart = context.beatorajaCharts.filter(({ kind }) => kind === columns.kind).at(-1);
  if (chart !== undefined) appendDestinationKeyframe(chart.destinations, placeChart(chart, row), context);
  return true;
}

function parseChart(
  { kind, size, numbers, colors = {}, player }: ChartColumns,
  row: readonly string[],
): BeatorajaChartEntry {
  const integer = (column: number): number => Math.trunc(toNumber(row[column], 0));
  const style: BeatorajaChartEntry['style'] = {};
  for (const [name, column] of Object.entries(numbers)) style[name] = integer(column);
  for (const [name, column] of Object.entries(colors)) style[name] = row[column]?.trim() ?? '';
  if (player !== undefined) style.player = player;
  // A gauge graph's line takes the time between its start and end columns to show, from the scene's start.
  if (kind === 'gauge') style.delay = integer(numbers.end!) - integer(numbers.start!);
  return { kind, style, fieldWidth: integer(size[0]), fieldHeight: integer(size[1]), destinations: [] };
}

/** The row with the graph's own size in place of its `w` and `h`; its `y` is where the graph's bottom edge stands. */
function placeChart({ fieldWidth, fieldHeight }: BeatorajaChartEntry, row: readonly string[]): string[] {
  const placed = [...row];
  placed[4] = String(Math.trunc(toNumber(row[4], 0)) - fieldHeight);
  placed[5] = String(fieldWidth);
  placed[6] = String(fieldHeight);
  return placed;
}
