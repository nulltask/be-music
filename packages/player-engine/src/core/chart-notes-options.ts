import type {
  ChartNotesOption,
  ChartOptionDiagnostic,
  ChartPlayOptionProgram,
  ChartPlayVariant,
  ResolvedChart,
} from '@be-music/chart-model';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { duplicateBattleChart } from './battle-chart.ts';
import { resolveLaneOptionChannels } from './lane-layout.ts';
import { nanasiDoubleSupports } from './nanasi-notes-double.ts';

/**
 * Chart-authored `774:NOTES_*` (#932, #1184; docs/adr/0035-chart-authored-notes-options.md), as nanasigroove converts
 * the chart:
 *
 * - `DOUBLE`: nanasigroove's lane copies (`doubleNanasiChartNotes`), on 5 / 7 / 9 / 10 / 14 KEY.
 * - `COPY`: the 5 / 7 KEY chart copied onto the 2P side, mirrored, without its mines; 10 / 14 KEY.
 * - `DBLCOPY`: COPY, then DOUBLE on the double-play chart.
 *
 * COPY does nothing in a course (its stages keep one key mode) and DBLCOPY keeps its DOUBLE where its COPY cannot run.
 */

/** Where a chart's options run: the variant its notes were authored for, and whether the play is a course stage. */
export interface ChartPlayOptionContext {
  /** The chart's own play variant, before any conversion. */
  playVariant: ChartPlayVariant;
  /** A course stage (GRADE, EXPERT or NONSTOP): its key mode must stay the course's. */
  course: boolean;
}

/** The single-play variants COPY makes double-play, and what they become. */
const COPIED_VARIANTS = { '5': '10', '7': '14' } as const;

/** Whether `option` copies the chart onto the 2P side. */
export function chartNotesCopies(option: ChartNotesOption | undefined): boolean {
  return option === 'COPY' || option === 'DBLCOPY';
}

/** Whether `option` doubles the key notes. */
export function chartNotesDoubles(option: ChartNotesOption | undefined): boolean {
  return option === 'DOUBLE' || option === 'DBLCOPY';
}

/** Whether a declared NOTES conversion's COPY takes effect: on a 5 / 7 KEY chart outside a course. */
export function chartNotesCopyRuns(option: ChartNotesOption | undefined, context: ChartPlayOptionContext): boolean {
  return chartNotesCopies(option) && !context.course && context.playVariant in COPIED_VARIANTS;
}

/**
 * The part of a declared NOTES conversion that takes effect: COPY only on a 5 / 7 KEY chart outside a course, DOUBLE on
 * the variants nanasigroove defines it for. DBLCOPY keeps its DOUBLE where its COPY cannot run.
 */
export function resolveChartNotesOption(
  option: ChartNotesOption | undefined,
  context: ChartPlayOptionContext,
): ChartNotesOption | undefined {
  if (option === undefined) return undefined;
  const copies = chartNotesCopyRuns(option, context);
  const doubles = chartNotesDoubles(option) && nanasiDoubleSupports(context.playVariant);
  return copies ? (doubles ? 'DBLCOPY' : 'COPY') : doubles ? 'DOUBLE' : undefined;
}

/** The play variant a chart plays as under its effective NOTES conversion. */
export function resolveChartNotesPlayVariant(
  playVariant: ChartPlayVariant,
  option: ChartNotesOption | undefined,
): ChartPlayVariant {
  return chartNotesCopies(option) && playVariant in COPIED_VARIANTS
    ? COPIED_VARIANTS[playVariant as keyof typeof COPIED_VARIANTS]
    : playVariant;
}

/**
 * The chart's gameplay program as it runs in `context`, the form a play records (a replay keeps only what took effect):
 * the NOTES conversion narrowed by {@link resolveChartNotesOption}. A declared conversion that lost its effect is
 * diagnosed `unsupported-option` with its declaration.
 */
export function resolveEffectiveChartPlayOptions(
  program: ChartPlayOptionProgram,
  context: ChartPlayOptionContext,
): { program: ChartPlayOptionProgram; diagnostics: ChartOptionDiagnostic[] } {
  const declared = program.options.notes;
  if (declared === undefined) return { program, diagnostics: [] };
  const effective = resolveChartNotesOption(declared, context);
  const { notes: _declared, ...options } = program.options;
  return {
    program: {
      version: program.version,
      options: effective === undefined ? options : { ...options, notes: effective },
    },
    diagnostics: effective === declared ? [] : [{ code: 'unsupported-option', declaration: `774:NOTES_${declared}` }],
  };
}

/**
 * COPY: the 5 / 7 KEY chart copied onto the 2P side (`duplicateBattleChart`), then the 2P keys mirrored, so the 2P side
 * is the 1P side's mirror image with the scratch on the 2P scratch. The chart becomes 10 / 14 KEY. The mines stay on 1P,
 * as in nanasigroove.
 */
export function copyChartNotes(
  source: ResolvedChart,
  notes: TimedPlayableNote[],
  mines: TimedLandmineNote[],
  invisible: TimedPlayableNote[],
): { chart: ResolvedChart; changedObjectCount: number } {
  if (!(source.playVariant in COPIED_VARIANTS)) throw new RangeError('NOTES COPY requires a 5KEY or 7KEY chart.');
  const copied = duplicateBattleChart(source, notes, mines, invisible, { duplicateMines: false });
  const keys = resolveLaneOptionChannels('2P', copied.chart.playVariant);
  const mirror = new Map(keys.map((key, index) => [key, keys[keys.length - 1 - index]!]));
  for (const objects of [notes, mines, invisible] as Array<Array<{ channel: string; seconds: number }>>) {
    for (const object of objects) object.channel = mirror.get(object.channel) ?? object.channel;
    objects.sort((a, b) => a.seconds - b.seconds || a.channel.localeCompare(b.channel));
  }
  return copied;
}
