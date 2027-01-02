import {
  formatChartLength,
  formatPlayVariantLabel,
  resolveChartRowFacts,
  resolveChartStats,
  resolveDifficulty,
  type LibraryChart,
  type LibraryCourse,
} from '@be-music/player-skin-sdk';
import type { BeMusicPreviewSection } from './models.ts';

/** One chart or course as the preview's lists show it. */
export interface PreviewRow {
  readonly id: string;
  readonly title: string;
  /** The chart's artist, or the course's stages in their order. */
  readonly artist: string;
  /** The chart's genre, or the course's kind, its length and whether it misses charts. */
  readonly genre: string;
  /**
   * The difficulty the chart itself names (`ANOTHER`); `undefined` for a chart that names none, whose title usually
   * says it, and for a course.
   */
  readonly difficulty: string | undefined;
  /** The chart's level (`Lv. 12`); `undefined` for a chart without one and for a course. */
  readonly level: string | undefined;
  /**
   * What the play is like, as far as it is known: the keys, the BPM, the notes, the length, and `LN`, `STOP` and `MINE`
   * for a chart that has them. A course sums its stages.
   */
  readonly stats: readonly string[];
  /** A course with missing charts cannot be picked. */
  readonly disabled: boolean;
}

/** The rows of a preview's list: `courses` when set, or else `charts`. */
export function resolvePreviewRows(list: {
  readonly charts?: readonly LibraryChart[] | undefined;
  readonly courses?: readonly LibraryCourse[] | undefined;
}): PreviewRow[] {
  if (list.courses !== undefined)
    return list.courses.map((course) => ({
      id: course.id,
      title: course.definition.name,
      artist: course.stages.map((stage) => stage.title).join(' → '),
      genre: `${course.definition.kind.toUpperCase()} · ${course.stages.length} stages${course.playable ? '' : ' · Missing charts'}`,
      difficulty: undefined,
      level: undefined,
      stats: courseStats(course),
      disabled: !course.playable,
    }));
  return (list.charts ?? []).map((chart) => {
    const difficulty = resolveDifficulty(chart);
    return {
      id: chart.id,
      title: [chart.title, chart.subtitle].filter(Boolean).join(' '),
      artist: chart.artist ?? '',
      genre: chart.genre ?? '',
      difficulty: difficulty?.basis === 'chart' ? difficulty.name : undefined,
      level: chart.playLevel === undefined ? undefined : `Lv. ${chart.playLevel}`,
      stats: chartStats(chart),
      disabled: false,
    };
  });
}

/** Rows that stand together in a list: a section's under its heading, or one or more without a heading. */
export interface PreviewGroup {
  readonly section: BeMusicPreviewSection | undefined;
  /** Each row with its index in the whole list, by which it is picked. */
  readonly rows: readonly { readonly row: PreviewRow; readonly index: number }[];
}

/**
 * The rows of a list ({@link resolvePreviewRows}) by section. Under a heading a row leaves out the title and the artist
 * the heading already says: its title is then the chart's subtitle alone, or empty. Courses have no sections.
 */
export function resolvePreviewGroups(list: {
  readonly charts?: readonly LibraryChart[] | undefined;
  readonly courses?: readonly LibraryCourse[] | undefined;
  readonly sections?: readonly BeMusicPreviewSection[] | undefined;
}): PreviewGroup[] {
  const sectionOf = new Map(
    list.courses === undefined
      ? list.sections?.flatMap((section) => section.chartIds.map((id) => [id, section] as const))
      : [],
  );
  const groups: { section: BeMusicPreviewSection | undefined; rows: { row: PreviewRow; index: number }[] }[] = [];
  for (const [index, row] of resolvePreviewRows(list).entries()) {
    const section = sectionOf.get(row.id);
    let group = groups.at(-1);
    if (group === undefined || group.section !== section) groups.push((group = { section, rows: [] }));
    group.rows.push({ row: section === undefined ? row : rowUnder(section, row, list.charts![index]!), index });
  }
  return groups;
}

function rowUnder(section: BeMusicPreviewSection, row: PreviewRow, chart: LibraryChart): PreviewRow {
  const same = (a: string, b: string): boolean => a.trim() === b.trim();
  return {
    ...row,
    title: same(chart.title, section.title) ? (chart.subtitle ?? '') : row.title,
    artist: same(row.artist, section.artist) ? '' : row.artist,
  };
}

function chartStats(chart: LibraryChart): string[] {
  const { bpm, notes, length, tags } = resolveChartRowFacts(chart);
  // A dash stands for what a catalog leaves out, and for a chart without a tempo.
  const known = (value: string): boolean => value !== '—' && value !== '-';
  return [
    formatPlayVariantLabel(chart),
    ...(known(bpm) ? [`BPM ${bpm}`] : []),
    ...(known(notes) ? [formatNotes(Number(notes))] : []),
    ...(known(length) ? [length] : []),
    ...tags,
  ];
}

/** The keys its stages share, and their notes and length together; nothing while a stage has no chart yet. */
function courseStats(course: LibraryCourse): string[] {
  const charts = course.stages.flatMap(({ chart }) => chart ?? []);
  if (charts.length === 0 || charts.length !== course.stages.length) return [];
  const keys = new Set(charts.map((chart) => formatPlayVariantLabel(chart)));
  const shared = keys.size === 1 ? [...keys] : [];
  // A NONSTOP course cuts its charts where it joins them, so their sums are not its own.
  if (course.definition.kind === 'nonstop') return shared;
  const sum = (count: (chart: LibraryChart) => number): number =>
    charts.reduce((total, chart) => total + count(chart), 0);
  return [
    ...shared,
    formatNotes(sum((chart) => Math.max(0, chart.totalNotes))),
    formatChartLength(sum((chart) => resolveChartStats(chart).lengthSeconds)),
  ];
}

function formatNotes(count: number): string {
  return `${count} ${count === 1 ? 'note' : 'notes'}`;
}
