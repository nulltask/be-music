import type { BeMusicCourseBestRecord, BeMusicDanRank, LibraryCourse, LibraryEntry } from './chart.ts';
import type { BeMusicLang } from './types.ts';

/**
 * Whether deciding a course bar starts it (`canStartCourse` of `@be-music/player-scene-model`): every stage is in the
 * library, or the Be-Music Registry delivers the missing ones. A select screen greys out a course for which it is `false`.
 */
export { canStartCourse } from '@be-music/player-scene-model';

/** One row of the select list to draw this frame. */
export interface SelectListRow {
  /** Index into `frame.entries`. */
  entryIndex: number;
  /**
   * Where the row sits, in rows from the top of the list window: 0 for the first row, fractional while the list is
   * pulled (`frame.listScroll`), -1 < slot < 0 for a row sliding out at the top. Its top is `listTop + slot * rowHeight`.
   */
  slot: number;
  /** How much of the row is inside the window, 0..1: fade the row by it so rows slide in and out at the edges. */
  alpha: number;
}

/**
 * The rows of the select list to draw, top to bottom: the window's rows (`firstVisibleIndex`, `visibleRows`) moved up
 * by `listScroll` (as a fraction of `rowHeight`), plus the row sliding in at the edge it opens. At rest it is exactly
 * the window, each row at a whole slot with alpha 1. Rows past either end of `entries` are left out.
 */
export function selectListRows(
  frame: {
    readonly entries: readonly unknown[];
    readonly firstVisibleIndex: number;
    readonly visibleRows: number;
    readonly listScroll?: number;
  },
  rowHeight: number,
): SelectListRow[] {
  const shift = rowHeight > 0 ? Math.max(-1, Math.min(1, (frame.listScroll ?? 0) / rowHeight)) : 0;
  const rows: SelectListRow[] = [];
  for (let offset = -1; offset <= frame.visibleRows; offset += 1) {
    const entryIndex = frame.firstVisibleIndex + offset;
    if (entryIndex < 0 || entryIndex >= frame.entries.length) continue;
    const slot = offset - shift;
    const alpha = Math.max(0, Math.min(1, Math.min(slot + 1, frame.visibleRows - slot)));
    if (alpha <= 0) continue;
    rows.push({ entryIndex, slot, alpha });
  }
  return rows;
}

/** The headline of a select-list row: a chart's title, a folder's name, or a course's name. */
export function browseEntryTitle(entry: LibraryEntry): string {
  if (entry.kind === 'chart') return entry.chart.title;
  if (entry.kind === 'course') return entry.course.definition.name;
  return entry.folder.label;
}

/** The words of {@link browseEntryCount} and {@link describeCourseCard}, by language. */
const ENTRY_COUNT_TEXT = {
  en: {
    newCourse: 'make a course',
    randomMix: 'draw a course',
    stages: (count: number) => `${count} stage${count === 1 ? '' : 's'}`,
    random: 'random',
    missing: (count: number) => `${count} missing`,
    folders: (count: number) => `${count} folder${count === 1 ? '' : 's'}`,
    courses: (count: number) => `${count} course${count === 1 ? '' : 's'}`,
    charts: (count: number) => `${count} chart${count === 1 ? '' : 's'}`,
    playable: (count: string) => `${count} playable`,
  },
  ja: {
    newCourse: 'コースを作る',
    randomMix: 'コースを抽選',
    stages: (count: number) => `${count} ステージ`,
    random: 'ランダム',
    missing: (count: number) => `${count} 譜面なし`,
    folders: (count: number) => `${count} フォルダ`,
    courses: (count: number) => `${count} コース`,
    charts: (count: number) => `${count} 譜面`,
    playable: (count: string) => `遊べる ${count}`,
  },
} as const satisfies Record<BeMusicLang, unknown>;

/**
 * The count a row shows in place of a chart's facts, in `lang` (English by default): a folder's charts (or courses, for
 * a course folder, or folders, for a folder of folders), or a course's stages with how many are missing from the
 * collection (`random` for a random course, whose stages are drawn on start). A folder with a `count`
 * (a difficulty table or one of its levels) shows its charts and how many can be played (`40 charts · 12 playable`, or
 * `12+` while more may turn out to be). A folder still being read shows its loading text instead; its loading bar, and a folder read only once it is
 * opened, show nothing. `undefined` for a chart row.
 */
export function browseEntryCount(entry: LibraryEntry, lang: BeMusicLang = 'en'): string | undefined {
  const text = ENTRY_COUNT_TEXT[lang];
  if (entry.kind === 'chart') return undefined;
  if (entry.kind === 'course') {
    if (entry.course.newCourse === true) return text.newCourse;
    if (entry.course.randomMix === true) return text.randomMix;
    const stages = text.stages(entry.course.stages.length);
    if (entry.course.random !== undefined) return `${stages} · ${text.random}`;
    const missing = entry.course.stages.filter((stage) => stage.chart === undefined).length;
    return missing > 0 ? `${stages} · ${text.missing(missing)}` : stages;
  }
  // A folder still being read says so (in the host's words); its loading bar and the search results' headings count
  // nothing.
  if (entry.folder.kind === 'loading' || entry.folder.kind === 'section') return '';
  if (entry.folder.loading !== undefined) return entry.folder.loading.label;
  const { count } = entry.folder;
  if (count !== undefined) {
    const charts = text.charts(count.total);
    if (count.playable >= count.total) return charts;
    return `${charts} · ${text.playable(`${count.playable}${count.partial === true ? '+' : ''}`)}`;
  }
  const folders = entry.folder.folders?.length;
  // A folder read once it is opened (a Registry Package, a difficulty table) has no size to show yet.
  const listed = entry.folder.charts.length + (entry.folder.courses?.length ?? 0) + (folders ?? 0);
  if (entry.folder.moreId !== undefined && listed === 0) return '';
  if (folders !== undefined) return text.folders(folders);
  // Neither a NEW COURSE nor a RANDOM MIX bar is a course.
  const courses = entry.folder.courses?.filter((course) => course.newCourse !== true && course.randomMix !== true);
  if (courses !== undefined) return text.courses(courses.length);
  return text.charts(entry.folder.charts.length);
}

/**
 * The short badge a row shows where a chart shows its level: `DIR` for a folder, `DAN` for a dan course, `CRS` for
 * another course ({@link COURSE_KIND_LABELS} names its kind in full), and the level (or `-`) for a chart.
 */
export function browseEntryBadge(entry: LibraryEntry): string {
  if (entry.kind === 'folder') return entry.folder.kind === 'loading' || entry.folder.kind === 'section' ? '' : 'DIR';
  if (entry.kind === 'course') {
    if (entry.course.newCourse === true) return 'NEW';
    if (entry.course.randomMix === true) return 'RND';
    return entry.course.definition.kind === 'grade' ? 'DAN' : 'CRS';
  }
  return entry.chart.playLevel !== undefined ? String(entry.chart.playLevel) : '-';
}

/** How a select row, a select card and a course result name a course's kind. */
export const COURSE_KIND_LABELS = { grade: 'DAN', expert: 'EXPERT', nonstop: 'NONSTOP' } as const;

/**
 * What a select card shows for a focused course bar in place of a chart: the course's name, a line naming its kind and
 * its stage count (`make a course` on a NEW COURSE bar, `draw a course` on a RANDOM MIX bar), and its stage titles in order. With the player's `record`
 * on the course (`frame.courseBestRecord`), the line also names its best lamp and trophy (`DAN · 4 stages · HARD ·
 * goldmedal`); a lamp of `NO_PLAY` is left out. The counts are in `lang` (English by default); the kind, lamp and trophy
 * keep their names.
 */
export function describeCourseCard(
  course: LibraryCourse,
  record?: BeMusicCourseBestRecord,
  lang: BeMusicLang = 'en',
): { title: string; detail: string; stages: string[] } {
  const title = course.definition.name;
  if (course.newCourse === true) return { title, detail: ENTRY_COUNT_TEXT[lang].newCourse, stages: [] };
  if (course.randomMix === true) return { title, detail: ENTRY_COUNT_TEXT[lang].randomMix, stages: [] };
  const kind = course.random !== undefined ? 'RANDOM COURSE' : COURSE_KIND_LABELS[course.definition.kind];
  const count = browseEntryCount({ kind: 'course', course }, lang) ?? '';
  const best = [
    record !== undefined && record.lamp !== 'NO_PLAY' ? record.lamp.replaceAll('_', ' ') : undefined,
    record?.trophy,
  ].filter((part): part is string => part !== undefined);
  return {
    title,
    detail: [`${kind} · ${count}`, ...best].join(' · '),
    stages: course.stages.map((stage) => stage.title),
  };
}

/**
 * The player's dan ranks (`frame.danRanks`) on one line, fewest keys first: `7K 七段 · 14K 初段`. Empty without any.
 */
export function describeDanRanks(ranks: readonly BeMusicDanRank[] | undefined): string {
  if (ranks === undefined || ranks.length === 0) return '';
  return [...ranks]
    .sort((a, b) => a.keyMode - b.keyMode)
    .map((rank) => `${rank.keyMode}K ${rank.label}`)
    .join(' · ');
}
