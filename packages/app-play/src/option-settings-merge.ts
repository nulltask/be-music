// The Options dialog's document is one value that every open tab and every device of the player writes. Each writes only
// what was changed on it, over the document as it is stored now, so it keeps what the others changed and does not bring
// back what one of them reset. A tab tells its edits from the settings at its last save, a device from the document the
// server last acknowledged. Both merge here, by one rule: each option on its own, and the later write of the same one.
import type { OptionSettings } from './option-settings.ts';

type Settings = Partial<OptionSettings>;

/**
 * The lists of a library and the favourites, which merge by entry (`mergeSourceEdits`, `mergeFavoriteEdits`). They have a
 * store of their own, which a tab reads again before it changes one: a capture holds them as they are stored now, not as
 * the page had them, so between tabs it is right about all of them.
 */
const LISTS: ReadonlySet<string> = new Set<keyof OptionSettings>([
  'courseTableURLs',
  'removedDefaultCourseTableURLs',
  'bemuseServerURLs',
  'externalSources',
  'folderOnlySourceURLs',
  'favorites',
]);

/**
 * The settings that hold several options, each changed on its own: a compressor's tuning, a part of the replay view, the
 * keys of a lane group, an operation's keys. START and SELECT are not among them: they trade keys, as the lanes of a
 * group do, so `controlKeys` is one option.
 */
const HOLDS_OPTIONS: ReadonlySet<string> = new Set<keyof OptionSettings>([
  'compressorTuning',
  'replayView',
  'laneKeys',
  'actionKeys',
]);

type Entries = Readonly<Record<string, unknown>>;

const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

const entriesOf = (value: unknown): Entries => ({ ...(value as object | undefined) });

/** How many levels of entries `key` holds, each entry an option of its own: a skin's settings are keyed by skin first. */
const entryLevels = (key: string): number => (key === 'skinSettings' ? 2 : HOLDS_OPTIONS.has(key) ? 1 : 0);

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

/** The options of `after` that differ from `before`. One `after` lacks was dropped by an older version, not by the player. */
function editedOptions(before: Settings, after: Settings): [string, unknown][] {
  return Object.entries(after).filter(
    ([key, value]) => !LISTS.has(key) && value !== undefined && !same((before as Entries)[key], value),
  );
}

/**
 * The settings to store after an edit: `stored`, with the options that differ between `before` (what both sides started
 * from) and `after` (the settings now), and the lists as `after` has them.
 */
export function mergeOptionEdits(stored: Settings, before: Settings, after: Settings): Settings {
  const [kept, from, to] = [stored, before, after] as [Entries, Entries, Entries];
  const merged: Record<string, unknown> = { ...kept };
  for (const [key, value] of editedOptions(before, after)) {
    merged[key] = withEdits(kept[key], from[key], value, entryLevels(key));
  }
  for (const key of LISTS) {
    if (to[key] === undefined) delete merged[key];
    else merged[key] = to[key];
  }
  return merged as Settings;
}

/** Whether an option differs between `before` and `after`. The lists do not count. */
export function hasOptionEdits(before: Settings, after: Settings): boolean {
  return editedOptions(before, after).length > 0;
}

/** `settings` without the lists. */
export function withoutLists(settings: Settings): Settings {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => !LISTS.has(key)));
}
