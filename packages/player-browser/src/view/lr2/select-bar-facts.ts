/**
 * What each bar of an LR2 select skin's list shows: its body, title, level, lamps, and on a skin of beatoraja's dialect
 * its trophy, labels and folder distribution. LR2's rules come from `@be-music/skin-lr2/state` (`select-bars.ts`),
 * beatoraja's from `@be-music/skin-beatoraja/scene`; the bars themselves are drawn by `select-bars.ts`.
 */

import type { ClearLamp } from '@be-music/player-engine/ruleset';
import {
  resolveLibraryChartDifficultyValue,
  type LibraryChart,
  type LibraryEntry,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import {
  BEATORAJA_BAR_VALUE,
  BEATORAJA_CLEAR_INDICES,
  beatorajaBarLevel,
  beatorajaBarLevelIndex,
  beatorajaBarTrophyIndex,
  beatorajaFolderLampIndex,
  isBeatorajaBarNew,
  resolveBeatorajaBarLabels,
  resolveBeatorajaBarTextIndex,
  resolveBeatorajaBarValue,
  resolveBeatorajaFolderDistribution,
} from '@be-music/skin-beatoraja/scene';
import type { LR2BarBodySource, LR2BarLayout, LR2BarLevelKind, LR2BarRivalKind } from '@be-music/skin-lr2';
import { LR2_BAR_LEVEL_KINDS } from '@be-music/skin-lr2/ids';
import {
  isLR2NewChart,
  pickLR2BarBody,
  pickLR2DialectBarBody,
  resolveLR2BarLamps,
  resolveLR2BarLevel,
  resolveLR2BarRival,
  resolveLR2DialectBarLamps,
  type LR2BarLamps,
} from '@be-music/skin-lr2/state';
import { beatorajaBarFeatures, beatorajaBarTitle } from '../beatoraja/select/bar-facts.ts';
import type { FolderStatus } from '../beatoraja/select/folder-status.ts';
import type { SelectRecords } from '../types.ts';

/** What a bar shows. */
export interface LR2BarFacts {
  readonly entry: LibraryEntry;
  readonly body?: LR2BarBodySource;
  readonly title: string;
  /** The `#SRC_BAR_TITLE` that draws the title. */
  readonly titleIndex: number;
  readonly level?: { readonly kind: LR2BarLevelKind; readonly level: number };
  readonly lamps: LR2BarLamps;
  readonly rival?: LR2BarRivalKind;
  /** The `#SRC_BAR_TROPHY` of a course. */
  readonly trophy?: number;
  /** The `#SRC_BAR_LABEL`s, in drawing order. */
  readonly labels: readonly number[];
  /** A folder's charts by clear lamp or by rank, the worst first (`#SRC_BAR_GRAPH`). */
  readonly distribution?: readonly number[];
}

/** What the bars read of the select view. */
export interface LR2BarFactsInput {
  readonly layout: LR2BarLayout;
  readonly records: Pick<SelectRecords, 'chart' | 'course' | 'scoreboard'>;
  /** The time of day, in ms since the epoch. */
  readonly epochMs: number;
}

/** What the bars of a skin of beatoraja's dialect read besides. */
export interface LR2DialectBarFactsInput extends LR2BarFactsInput {
  /** The player's LN mode: 0 LN, 1 CN, 2 HCN. */
  readonly lnMode: 0 | 1 | 2;
  /** The counts of a folder on the list, once they are made. */
  listedFolderStatusOf(folder: LibraryFolder): FolderStatus | undefined;
}

/** What the bar of `entry` shows in LR2 (OpenLR2 `Proc_Songselect_Draw`). */
export function resolveLR2BarFacts(entry: LibraryEntry, input: LR2BarFactsInput): LR2BarFacts {
  const { layout, records, epochMs } = input;
  const body = pickLR2BarBody(layout.bodies, entry);
  const base = {
    entry,
    ...(body !== undefined ? { body } : {}),
    title: beatorajaBarTitle(entry),
    titleIndex: 0,
    labels: [],
  };
  // LR2 draws NO PLAY on a folder, unless its folder lamps are on (off by default).
  if (entry.kind === 'folder') return { ...base, lamps: resolveLR2BarLamps(undefined, undefined) };
  if (entry.kind === 'course') {
    const lamps = resolveLR2BarLamps(records.course(entry.course)?.lamp, undefined);
    return { ...base, lamps };
  }
  const { chart } = entry;
  const record = records.chart(chart);
  const rival = records.scoreboard?.(chart)?.rival;
  const level = resolveLR2BarLevel(chart);
  const mark = resolveLR2BarRival(record?.exScore, rival?.exScore);
  return {
    ...base,
    titleIndex: isLR2NewChart(chart, epochMs) ? 1 : 0,
    ...(level !== undefined ? { level } : {}),
    lamps: resolveLR2BarLamps(record?.lamp, rival),
    ...(mark !== undefined ? { rival: mark } : {}),
  };
}

/** What the bar of `entry` shows on a skin of beatoraja's dialect (`BarRenderer.prepare` and `render`). */
export function resolveLR2DialectBarFacts(entry: LibraryEntry, input: LR2DialectBarFactsInput): LR2BarFacts {
  const { layout, records, epochMs } = input;
  const value = resolveBeatorajaBarValue(entry);
  const body = pickLR2DialectBarBody(layout.bodies, value);
  const isNew = entry.kind === 'chart' && isBeatorajaBarNew(entry.chart.addedAtMs, epochMs);
  const base = {
    entry,
    ...(body !== undefined ? { body } : {}),
    title: beatorajaBarTitle(entry),
    titleIndex: resolveBeatorajaBarTextIndex(value, layout.titles, isNew),
    labels: layout.labels.length > 0 ? dialectLabels(entry, input) : [],
  };
  if (entry.kind === 'folder') {
    const status = readsFolderStatus(layout) ? input.listedFolderStatusOf(entry.folder) : undefined;
    const distribution = layout.graph && dialectDistribution(entry, status, layout.graph.distribution);
    return {
      ...base,
      lamps: resolveLR2DialectBarLamps(layout, beatorajaFolderLampIndex(status?.lamps.lamps)),
      ...(distribution !== undefined ? { distribution } : {}),
    };
  }
  if (entry.kind === 'course') {
    // A course drawn from a list of charts is another kind of bar to beatoraja, which keeps no record.
    const record = entry.course.random === undefined ? records.course(entry.course) : undefined;
    const trophy = beatorajaBarTrophyIndex(record?.trophy);
    return {
      ...base,
      lamps: resolveLR2DialectBarLamps(layout, clearIndex(record?.lamp)),
      ...(trophy !== undefined ? { trophy } : {}),
    };
  }
  const { chart } = entry;
  const rival = records.scoreboard?.(chart)?.rival;
  return {
    ...base,
    ...(value === BEATORAJA_BAR_VALUE.SONG ? { level: dialectLevel(chart) } : {}),
    lamps: resolveLR2DialectBarLamps(
      layout,
      clearIndex(records.chart(chart)?.lamp),
      rival !== undefined ? clearIndex(rival.lamp) : undefined,
    ),
  };
}

function clearIndex(lamp: ClearLamp | undefined): number {
  return lamp !== undefined ? BEATORAJA_CLEAR_INDICES[lamp] : 0;
}

function dialectLevel(chart: LibraryChart): { kind: LR2BarLevelKind; level: number } {
  const index = beatorajaBarLevelIndex(resolveLibraryChartDifficultyValue(chart));
  return { kind: LR2_BAR_LEVEL_KINDS[index]!, level: beatorajaBarLevel(chart.playLevel) };
}

function dialectLabels(entry: LibraryEntry, { layout, lnMode }: LR2DialectBarFactsInput): readonly number[] {
  const labels: (object | undefined)[] = [];
  for (const label of layout.labels) labels[label.index] = label;
  return resolveBeatorajaBarLabels(beatorajaBarFeatures(entry, lnMode), labels);
}

/** Whether a skin draws anything that needs a folder's charts counted. */
function readsFolderStatus(layout: LR2BarLayout): boolean {
  return layout.graph !== undefined || layout.lamps.length + layout.myLamps.length > 0;
}

function dialectDistribution(
  entry: LibraryEntry,
  status: FolderStatus | undefined,
  kind: 'lamp' | 'rank',
): readonly number[] | undefined {
  if (status === undefined) return undefined;
  return resolveBeatorajaFolderDistribution(kind, {
    focused: entry,
    folderLamps: status.lamps,
    folderRanks: status.ranks,
  });
}
