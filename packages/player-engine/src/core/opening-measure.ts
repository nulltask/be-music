/**
 * The lead-in a play opens with when the chart's first note stands at its very start.
 *
 * Without one, that note is on the judgement line the moment the play starts, and there is no early side to press it on.
 * LR2 looks for a note or an invisible note at the start of measure 0 once it has read the chart and, when it finds one,
 * puts a blank measure in front: as long as the chart's measure 0, at the header BPM (OpenLR2 `LR2f.cpp`
 * L26400-L26407).
 *
 * The play keeps that length but leaves the chart as it is: it starts that much before the chart's second 0
 * (`PlayerPlaySettings.openingMeasureSeconds`), as a tape runs before the music on it. Every chart time (notes, sounds,
 * BGA, bar lines, the times a replay records) stays the source chart's, so nothing that reads the chart has to know
 * whether the play had a lead-in.
 */
import { createTimingResolver, isPMSChartPath } from '@be-music/chart-model';
import { normalizeChannel, type BeMusicJSON } from '@be-music/chart-source';
import { resolveLR2RawLane } from './lr2-chart-objects.ts';

/**
 * What a play does with a chart whose first note stands at its very start: `lr2` starts one measure before the chart, the
 * room LR2's blank measure gives; `OFF` starts on the chart's first beat.
 */
export type OpeningMeasure = 'lr2' | 'OFF';

/** The {@link OpeningMeasure} choices, the default first. */
export const OPENING_MEASURES: readonly OpeningMeasure[] = ['lr2', 'OFF'];

/** What {@link resolveOpeningMeasureSeconds} takes with the chart. */
export interface OpeningMeasureOptions {
  /** The chart's path or file extension: LR2 reads the lanes of a `.pms` chart by another table. */
  chartPath?: string;
}

/**
 * Whether LR2 puts a blank measure in front of `chart` (its control flow resolved): a note or an invisible note stands at
 * the start of measure 0. As in LR2, a `#LNTYPE 1` long note (channels `5x` / `6x`) and a mine do not count, nor does an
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
 * How long before the chart a play of `chart` (its control flow resolved) starts under `mode`, in chart seconds: one
 * measure as long as measure 0, at the header BPM. `undefined` when the play starts with the chart. A chart with
 * `#CONDITIONAL` branches is read by its `#DEFAULT` branches, the ones known before the play.
 */
export function resolveOpeningMeasureSeconds(
  chart: BeMusicJSON,
  mode: OpeningMeasure,
  options: OpeningMeasureOptions = {},
): number | undefined {
  if (mode === 'OFF' || !needsOpeningMeasure(chart, options)) return undefined;
  const beats = 4 * (chart.measures.find((measure) => measure.index === 0)?.length ?? 1);
  // The tempo the beats before the chart run at. A chart that opens at a negative BPM has no way to lead in.
  const timing = createTimingResolver(chart);
  const seconds = (beats * 60) / (timing.openingBPM ?? timing.bpmAtBeat(0));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}
