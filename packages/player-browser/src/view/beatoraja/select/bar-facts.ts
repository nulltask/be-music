/**
 * What a bar of the beatoraja select view's list says of its chart, folder or course: its title and what its labels
 * tell (`SongData.getFeature`), the latter worked out once per chart.
 */

import { isLongNoteMode, resolveChartLongNoteMode } from '@be-music/chart-model';
import { canStartCourse, isPlayableListing, resolveListedChart } from '@be-music/player-scene-model';
import type { LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { isBeatorajaBarNew, joinBeatorajaText, type BeatorajaBarFeatures } from '@be-music/skin-beatoraja/scene';
import { resolveLR2ChartFeatures } from '@be-music/skin-lr2/state';

/** The title a bar shows (`Bar.getTitle`): a chart's with its subtitle, a folder's or a course's name. */
export function beatorajaBarTitle(entry: LibraryEntry): string {
  switch (entry.kind) {
    case 'chart':
      return joinBeatorajaText(entry.chart.title, entry.chart.subtitle);
    case 'folder':
      return entry.folder.label;
    case 'course':
      return entry.course.definition.name;
  }
}

const FOLDER_ADDED_AT = new WeakMap<LibraryFolder, number>();

/** When the newest chart of a folder, and of the folders inside it, came into the library; -Infinity when unknown. */
function folderAddedAtMs(folder: LibraryFolder): number {
  const kept = FOLDER_ADDED_AT.get(folder);
  if (kept !== undefined) return kept;
  let newest = Number.NEGATIVE_INFINITY;
  for (const { addedAtMs } of folder.charts) if (addedAtMs !== undefined && addedAtMs > newest) newest = addedAtMs;
  for (const inner of folder.folders ?? []) newest = Math.max(newest, folderAddedAtMs(inner));
  FOLDER_ADDED_AT.set(folder, newest);
  return newest;
}

/** Whether a bar is a chart the library took in within the last day, or a folder with one. */
export function isNewBar(entry: LibraryEntry, nowMs: number): boolean {
  if (entry.kind === 'chart') return isBeatorajaBarNew(entry.chart.addedAtMs, nowMs);
  return entry.kind === 'folder' && isBeatorajaBarNew(folderAddedAtMs(entry.folder), nowMs);
}

/** A chart's features; `longNote` is `'player'` for long notes whose kind the chart leaves to the player's LN mode. */
interface ChartFeatures {
  readonly longNote?: 0 | 1 | 2 | 'player';
  readonly mine: boolean;
  readonly random: boolean;
}

const CHART_FEATURES = new WeakMap<LibraryChart['chart'], ChartFeatures>();
const NO_FEATURES: BeatorajaBarFeatures = { mine: false, random: false };

/** Off the chart as a list shows it, before any `#RANDOM` draw. */
function chartFeatures({ chart }: LibraryChart): ChartFeatures {
  const cached = CHART_FEATURES.get(chart);
  if (cached !== undefined) return cached;
  const { longNote, random } = resolveLR2ChartFeatures(chart);
  const listed = resolveListedChart(chart);
  const mine = listed.events.some((event) => /^[de][1-9a-z]$/iu.test(event.channel));
  const features = { ...(longNote ? { longNote: longNoteKind(listed) } : {}), mine, random };
  CHART_FEATURES.set(chart, features);
  return features;
}

function longNoteKind(chart: LibraryChart['chart']): 0 | 1 | 2 | 'player' {
  const mode = resolveChartLongNoteMode(chart);
  const declared = chart.sourceFormat === 'bms' ? chart.bms.lnMode : chart.bmson.info.lnType;
  // LN is also what an undeclared mode resolves to.
  if (mode === 1) return isLongNoteMode(declared) ? 0 : 'player';
  // HLN, which beatoraja does not have, ticks the gauge like HCN.
  return mode === 2 ? 1 : 2;
}

/**
 * What the labels of a bar tell: a playable chart's features, or those of a course's charts together when it can start.
 * `lnMode` is the player's LN mode (0 LN, 1 CN, 2 HCN), for the charts that name none. A folder has none, nor has a
 * course drawn from a list of charts.
 */
export function beatorajaBarFeatures(entry: LibraryEntry, lnMode: 0 | 1 | 2): BeatorajaBarFeatures {
  const features = barCharts(entry).map(chartFeatures);
  if (features.length === 0) return NO_FEATURES;
  const longNotes = features.flatMap(({ longNote }) =>
    longNote === undefined ? [] : [longNote === 'player' ? lnMode : longNote],
  );
  return {
    ...(longNotes.length > 0 ? { longNote: Math.max(...longNotes) as 0 | 1 | 2 } : {}),
    mine: features.some(({ mine }) => mine),
    random: features.some(({ random }) => random),
  };
}

function barCharts(entry: LibraryEntry): readonly LibraryChart[] {
  if (entry.kind === 'chart') return isPlayableListing(entry.chart) ? [entry.chart] : [];
  if (entry.kind === 'folder' || entry.course.random !== undefined || !canStartCourse(entry.course)) return [];
  return entry.course.stages.flatMap(({ chart }) => (chart !== undefined ? [chart] : []));
}
