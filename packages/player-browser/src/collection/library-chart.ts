import type { ChartSourceKind, LibraryChart } from '@be-music/player-scene-model';
import { basename, dirname, normalizePath } from '@be-music/shared-utils/core';
import type { ParseChartTaskResult } from '../compute/tasks.ts';
import { isChartFilePath } from '../browser/drop.ts';
import type { BrowserDroppedFile } from './dropped-file.ts';

/**
 * `localeCompare(…, 'ja')` as one collator: the same order, without setting up a collator for each of the thousands of
 * comparisons a large drop's path sort makes.
 */
const JAPANESE_COLLATOR = new Intl.Collator('ja');

/** The chart files among a source's paths, in the order the library lists them. */
export function listChartPaths(paths: Iterable<string>): string[] {
  const charts: string[] = [];
  // Only the chart paths are sorted: the others are looked up by name.
  for (const path of paths) if (isChartFilePath(path)) charts.push(path);
  return charts.sort(JAPANESE_COLLATOR.compare);
}

/**
 * The files of a drop by how they are read: ZIP archives, each a source of its own, and loose files, which make one
 * source together. A ZIP inside a dropped folder is a plain file of the folder. `label` names the loose source: the
 * folder all the files are in, if there is one.
 */
export function splitDroppedArchives(files: readonly BrowserDroppedFile[]): {
  archives: BrowserDroppedFile[];
  loose: BrowserDroppedFile[];
  label: string;
} {
  const archives: BrowserDroppedFile[] = [];
  const loose: BrowserDroppedFile[] = [];
  const labels = new Set<string>();
  for (const file of files) {
    if (extensionOf(file.name) === '.zip' && !file.webkitRelativePath) {
      archives.push(file);
      continue;
    }
    loose.push(file);
    labels.add(firstPathSegment(file.webkitRelativePath || file.name) || file.name);
  }
  return { archives, loose, label: labels.size === 1 ? [...labels][0]! : 'Dropped files' };
}

/** The library entry of a parsed chart: what the list shows, kept for as long as the chart is in the collection. */
export function createLibraryChart(
  source: { id: string; label: string; kind: ChartSourceKind },
  path: string,
  { chart, scored }: Pick<ParseChartTaskResult, 'chart' | 'scored'>,
): LibraryChart {
  return {
    id: `${source.id}:${path}`,
    sourceId: source.id,
    sourceLabel: source.label,
    sourceKind: source.kind,
    chartPath: path,
    directoryLabel: dirname(path) || source.label,
    fileLabel: basename(path),
    title: chart.metadata.title || basenameWithoutExtension(path),
    subtitle: chart.metadata.subtitle,
    artist: chart.metadata.artist,
    genre: chart.metadata.genre,
    playLevel: chart.metadata.playLevel,
    bpm: chart.metadata.bpm,
    // The notes the engine scores: a FREE ZONE of `17` / `27` is drawn only, a judged zone (KaleidBeat's) counts
    // once without the scratch notes inside it, and mines / invisible objects are not notes. A long note counts once.
    totalNotes: scored.notes,
    chart,
  };
}

function basenameWithoutExtension(path: string): string {
  const name = basename(path);
  const dotIndex = name.lastIndexOf('.');
  return dotIndex >= 0 ? name.slice(0, dotIndex) : name;
}

function firstPathSegment(path: string): string {
  return normalizePath(path).split('/')[0] ?? '';
}

function extensionOf(path: string): string {
  const dotIndex = path.lastIndexOf('.');
  return dotIndex >= 0 ? path.slice(dotIndex).toLowerCase() : '';
}
