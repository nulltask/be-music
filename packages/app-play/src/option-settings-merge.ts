// The Options dialog's document is one value every open tab writes. A page writes only what was changed on it since its
// last save, over the document as it is stored now, so it keeps what the other tabs changed and does not bring back what
// one of them reset.
import type { OptionSettings } from './option-settings.ts';

type Settings = Partial<OptionSettings>;

/**
 * The settings with a store of their own, which a tab reads again before it changes one. A capture holds them as they
 * are stored now, not as the page had them, so it is right about all of them.
 */
const STORED_APART: ReadonlySet<string> = new Set<keyof OptionSettings>([
  'skinSettings',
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

const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

/** `stored` with the entries that differ between `before` and `after` as `after` has them. */
function withEdits(
  stored: Readonly<Record<string, unknown>>,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  valueOf: (key: string) => unknown = (key) => after[key],
): Record<string, unknown> {
  const merged = { ...stored };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (same(before[key], after[key])) continue;
    const value = valueOf(key);
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return merged;
}

/**
 * The settings to store after an edit: `stored`, with the options that differ between `before` (the page's settings at
 * its last save, or as it opened) and `after` (its settings now).
 */
export function mergeOptionEdits(stored: Settings, before: Settings, after: Settings): Settings {
  const [kept, from, to] = [stored, before, after] as Record<string, unknown>[];
  const merged = withEdits(kept!, from!, to!, (key) =>
    HOLDS_OPTIONS.has(key) && to![key] !== undefined
      ? withEdits({ ...(kept![key] as object) }, { ...(from![key] as object) }, { ...(to![key] as object) })
      : to![key],
  );
  for (const key of STORED_APART) {
    if (to![key] === undefined) delete merged[key];
    else merged[key] = to![key];
  }
  return merged as Settings;
}
