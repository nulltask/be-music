// The Options dialog's document is one value that every open tab and every device of the player writes. Each writes only
// what was changed on it, over the document as it is stored now, so it keeps what the others changed and does not bring
// back what one of them reset. A tab tells its edits from the settings at its last save, a device from the document the
// server last acknowledged. Both merge here, by one rule: each option on its own, and the later write of the same one.
//
// They merge what is stored, not what this version can read of it: an entry from a newer version stays as it is.
import type { OptionSettings, RawOptionSettings } from './option-settings.ts';
import { sourcesOfUnknownKind } from './services/external-sources.ts';
import { unknownFavorites } from './services/favorites-storage.ts';

/** The options whose value has parts: a list, or an object. */
type OptionWithParts = {
  [Key in keyof OptionSettings]-?: NonNullable<OptionSettings[Key]> extends string | number | boolean ? never : Key;
}[keyof OptionSettings];

/**
 * How two edits of an option with parts merge. A new one fails the type check until it is here.
 *
 * - `'list'`: a list of the owner's library, or their favourites, which merge by entry (`mergeSourceEdits`,
 *   `mergeFavoriteEdits`). They have a store of their own, which a tab reads again before it changes one: a capture holds
 *   them as they are stored now, not as the page had them, so between tabs it is right about all of them. They belong to
 *   the owner, so a page that cannot tell whose they are does not store them.
 * - A number: how many levels of entries it holds, each entry an option of its own, changed on its own. None means one
 *   option: START and SELECT trade keys, as the lanes of a group do. A skin's settings are keyed by skin first.
 */
const MERGE_RULES = {
  courseTableURLs: 'list',
  removedDefaultCourseTableURLs: 'list',
  bemuseServerURLs: 'list',
  externalSources: 'list',
  folderOnlySourceURLs: 'list',
  favorites: 'list',
  compressorTuning: 1,
  replayView: 1,
  laneKeys: 1,
  actionKeys: 1,
  controlKeys: 0,
  beatorajaSkinPaths: 1,
  skinSettings: 2,
} as const satisfies Record<OptionWithParts, 'list' | 0 | 1 | 2>;

/** The options that are lists of the owner's library, or their favourites. */
export type LibraryList = {
  [Key in OptionWithParts]: (typeof MERGE_RULES)[Key] extends 'list' ? Key : never;
}[OptionWithParts];

export const LIBRARY_LISTS = Object.entries(MERGE_RULES).flatMap(([key, rule]) =>
  rule === 'list' ? [key as LibraryList] : [],
);

const ruleOf = (key: string): 'list' | number =>
  Object.hasOwn(MERGE_RULES, key) ? MERGE_RULES[key as OptionWithParts] : 0;

type Entries = Readonly<Record<string, unknown>>;

const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

const entriesOf = (value: unknown): Entries => ({ ...(value as object | undefined) });

/**
 * `after`, or where the value holds `levels` levels of entries, `stored` with the entries that differ between `before`
 * and `after`. An entry `after` no longer has was reset, so it goes.
 */
function withEdits(stored: unknown, before: unknown, after: unknown, levels: number): unknown {
  if (levels === 0) return after;
  const [kept, from, to] = [entriesOf(stored), entriesOf(before), entriesOf(after)];
  const merged: Record<string, unknown> = { ...kept };
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (same(from[key], to[key])) continue;
    if (to[key] === undefined) delete merged[key];
    else merged[key] = withEdits(kept[key], from[key], to[key], levels - 1);
  }
  return merged;
}

/** The entries of `stored` that the edits from `before` to `after` leave, with those edits. */
export function mergeEntries(stored: Entries, before: Entries, after: Entries): Entries {
  return withEdits(stored, before, after, 1) as Entries;
}

/** The options of `after` that differ from `before`. One `after` lacks was dropped by an older version, not by the player. */
function editedOptions(before: RawOptionSettings, after: RawOptionSettings): [string, unknown][] {
  return Object.entries(after).filter(
    ([key, value]) => ruleOf(key) !== 'list' && value !== undefined && !same((before as Entries)[key], value),
  );
}

/**
 * The lists of `after`, read by this version, with what `stored` holds beside them that it cannot read: a source of
 * another kind, with whether it stays out of the everyday library, and another kind of favourite.
 */
function withUnreadEntries(stored: RawOptionSettings, after: RawOptionSettings): RawOptionSettings {
  const sources = sourcesOfUnknownKind(stored.externalSources);
  const favorites = unknownFavorites(stored.favorites);
  const lists = { ...after };
  if (sources.length > 0) {
    const listed = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
    const urls = new Set<unknown>(sources.map((source) => source.url));
    lists.externalSources = [...listed(after.externalSources), ...sources];
    lists.folderOnlySourceURLs = [
      ...new Set([
        ...listed(after.folderOnlySourceURLs),
        ...listed(stored.folderOnlySourceURLs).filter((url) => urls.has(url)),
      ]),
    ];
  }
  if (Object.keys(favorites).length > 0) lists.favorites = { ...entriesOf(after.favorites), ...favorites };
  return lists;
}

/**
 * The settings to store after an edit: `stored`, with the options that differ between `before` (what both sides started
 * from) and `after` (the settings now), and the lists as `after` has them.
 */
export function mergeOptionEdits(
  stored: RawOptionSettings,
  before: RawOptionSettings,
  after: RawOptionSettings,
): RawOptionSettings {
  const [kept, from] = [stored, before] as [Entries, Entries];
  const merged: Record<string, unknown> = { ...kept };
  for (const [key, value] of editedOptions(before, after)) {
    const rule = ruleOf(key);
    merged[key] = withEdits(kept[key], from[key], value, rule === 'list' ? 0 : rule);
  }
  const lists = withUnreadEntries(stored, after);
  for (const key of LIBRARY_LISTS) {
    if (lists[key] === undefined) delete merged[key];
    else merged[key] = lists[key];
  }
  return merged as RawOptionSettings;
}

/** Whether an option differs between `before` and `after`. The lists do not count. */
export function hasOptionEdits(before: RawOptionSettings, after: RawOptionSettings): boolean {
  return editedOptions(before, after).length > 0;
}

/**
 * `settings` without the options, which is what a reset leaves: the lists, and an entry with parts that this version does
 * not know, since it may be a newer version's list.
 */
export function withoutOptions(settings: RawOptionSettings): RawOptionSettings {
  return Object.fromEntries(
    Object.entries(settings).filter(([key, value]) =>
      Object.hasOwn(MERGE_RULES, key) ? ruleOf(key) === 'list' : typeof value === 'object' && value !== null,
    ),
  );
}

/** `settings` without the lists. */
export function withoutLists(settings: RawOptionSettings): RawOptionSettings {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => ruleOf(key) !== 'list'));
}
