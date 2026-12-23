import { browseBPM, browseLevel, browseNotes } from './metadata.ts';
import type { LibraryChart, LibraryEntry } from '../library/entries.ts';
import { isScoreboardSort, type BrowseSort } from './list-options.ts';

/**
 * Case-insensitive text order in the runtime's locale: `a.localeCompare(b, undefined, { sensitivity: 'base' })` as one
 * collator, so sorting thousands of bars does not set one up per comparison.
 */
const TEXT_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });

/** Folders sort before charts, charts before courses (a list never mixes them today; this keeps the order sensible). */
const KIND_RANK: Readonly<Record<LibraryEntry['kind'], number>> = { folder: 0, chart: 1, course: 2 };

/**
 * The bars in `sort` order ({@link BrowseSort}), as a new array. Folders sort by label under every order but `OFF`,
 * `LASTPLAY` and the Scoreboard's, which keep the list ({@link sortEntriesByKeys} orders those); courses keep their order. The sort is stable: bars that compare equal keep the library's order.
 */
export function sortLibraryEntries(entries: readonly LibraryEntry[], sort: BrowseSort): LibraryEntry[] {
  if (sort === 'OFF' || sort === 'LASTPLAY' || isScoreboardSort(sort)) return [...entries];
  const indexed = entries.map((entry, index) => ({ entry, index }));
  indexed.sort((a, b) => {
    const cmp = compareEntries(a.entry, b.entry, sort);
    return cmp !== 0 ? cmp : a.index - b.index;
  });
  return indexed.map((item) => item.entry);
}

/**
 * The charts of `entries` by their key in `keys` (chart id to number), the lowest first, as a new array. Charts without
 * a key come last, and equal ones keep their order.
 */
export function sortEntriesByKeys(entries: readonly LibraryEntry[], keys: ReadonlyMap<string, number>): LibraryEntry[] {
  const keyOf = (entry: LibraryEntry) => numericKey(entry.kind === 'chart' ? keys.get(entry.chart.id) : undefined);
  return entries
    .map((entry, index) => ({ entry, index, key: keyOf(entry) }))
    .sort((a, b) => (a.key === b.key ? a.index - b.index : a.key - b.key))
    .map(({ entry }) => entry);
}

function compareEntries(a: LibraryEntry, b: LibraryEntry, sort: BrowseSort): number {
  if (a.kind !== b.kind) return KIND_RANK[a.kind] - KIND_RANK[b.kind];
  if (a.kind === 'folder' && b.kind === 'folder') return TEXT_COLLATOR.compare(a.folder.label, b.folder.label);
  if (a.kind === 'chart' && b.kind === 'chart') return compareCharts(a.chart, b.chart, sort);
  return 0;
}

function compareCharts(a: LibraryChart, b: LibraryChart, sort: BrowseSort): number {
  switch (sort) {
    case 'LEVEL': {
      const levelA = numericKey(browseLevel(a));
      const levelB = numericKey(browseLevel(b));
      if (levelA !== levelB) return levelA - levelB;
      return compareText(a.title, b.title);
    }
    case 'TITLE':
    case 'CLEAR':
      return compareText(a.title, b.title);
    case 'ARTIST':
      return compareText(a.artist, b.artist);
    case 'GENRE':
      return compareText(a.genre, b.genre);
    case 'BPM':
      return compareNumbers(browseBPM(a), browseBPM(b));
    case 'NOTES':
      return compareNumbers(browseNotes(a), browseNotes(b));
    case 'OFF':
    case 'LASTPLAY':
    case 'RIVAL_DIFF':
    case 'RANK':
    case 'CLEAR_RATE':
      return 0;
  }
}

function numericKey(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : Infinity;
}

function compareNumbers(a: number | undefined, b: number | undefined): number {
  const left = numericKey(a);
  const right = numericKey(b);
  return left === right ? 0 : left - right;
}

function compareText(a: string | undefined, b: string | undefined): number {
  if (!a?.trim()) return b?.trim() ? 1 : 0;
  return b?.trim() ? TEXT_COLLATOR.compare(a, b) : -1;
}
