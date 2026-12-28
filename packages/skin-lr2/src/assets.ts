import { basename, dirname, normalizePath } from '@be-music/shared-utils/core';
import { readLR2FileBytes, findCaseInsensitivePath, lookupBytesCaseInsensitive } from './file-lookup.ts';
import type { LR2SkinFileEntry } from './file-lookup.ts';
import type { LR2Skin } from './skin.ts';

/**
 * One pre-decomposed entry in a basename-keyed file index. Building these once per source map removes the per-call
 * `path.toLowerCase()` / `.split('/')` work that the previous `[...keys()].find(...)` walks repeated for every asset
 * lookup. The fields are lowercased on construction so suffix-match comparisons can run directly without re-lowering.
 */
interface BasenameIndexEntry {
  /** The original (case-preserved) key from the source map — what callers return to look the file up. */
  readonly originalKey: string;
  /** Lowercased full key for full-path comparisons. */
  readonly lowerKey: string;
  /** Lowercased final path segment (`foo/bar/baz.png` → `baz.png`). */
  readonly basenameLower: string;
  /** Lowercased parent directory name (`foo/bar/baz.png` → `bar`); `''` when the file has no parent dir. */
  readonly parentLower: string;
  /** Lowercased grandparent directory name (`foo/bar/baz.png` → `foo`); `''` when missing. */
  readonly grandParentLower: string;
  /** Its place among the entries taken basename by basename ({@link BasenameIndex.byBasename}). */
  order: number;
}

interface BasenameIndex {
  /** Bucketed by lowercase basename so a known filename lookup is O(1) on the bucket. */
  readonly byBasename: ReadonlyMap<string, readonly BasenameIndexEntry[]>;
  /**
   * Bucketed by the lowercase name of every folder the file lies in, whatever its depth, so that a path with a `*` in
   * its file name is only looked for among the files under its folder. Made for the first such path.
   */
  byFolder?: ReadonlyMap<string, readonly BasenameIndexEntry[]>;
  /** What searches of the whole map found; see {@link searchOnce}. */
  readonly searches: Map<string, unknown>;
}

/**
 * WeakMap-backed cache so we build each source map's basename index exactly once. Keyed by the map reference itself —
 * the LR2 skin's `files` map is built fresh per drop / per `readFilesIntoBytesMap` call, so cache invalidation falls
 * out naturally when the user re-imports a different theme.
 *
 * The previous resolver paths in `resolveLR2IncludePath` / `resolveLR2AssetBytes` did `[...sourceFiles.keys()]` 1–3
 * times per call, spreading the entire keys iterator into a fresh array and then re-running `path.toLowerCase()` on
 * every entry inside the `.find()` predicate. The LR2 default theme ships hundreds of files; that scan dominated theme
 * load + every per-frame `#CUSTOMFILE` wildcard resolution.
 */
const basenameIndexCache: WeakMap<ReadonlyMap<string, unknown>, BasenameIndex> = new WeakMap();

function getBasenameIndex<T>(files: ReadonlyMap<string, T>): BasenameIndex {
  const cacheKey = files as ReadonlyMap<string, unknown>;
  const cached = basenameIndexCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const byBasename = new Map<string, BasenameIndexEntry[]>();
  for (const originalKey of files.keys()) {
    const lowerKey = originalKey.toLowerCase();
    // Walk from the end to find the basename / parent / grandparent without materialising the full split array. Same
    // result as `split('/').slice(-3)` for typical paths but allocation-free.
    const lastSlash = lowerKey.lastIndexOf('/');
    const basenameLower = lastSlash === -1 ? lowerKey : lowerKey.slice(lastSlash + 1);
    let parentLower = '';
    let grandParentLower = '';
    if (lastSlash !== -1) {
      const secondSlash = lowerKey.lastIndexOf('/', lastSlash - 1);
      parentLower = secondSlash === -1 ? lowerKey.slice(0, lastSlash) : lowerKey.slice(secondSlash + 1, lastSlash);
      if (secondSlash !== -1) {
        const thirdSlash = lowerKey.lastIndexOf('/', secondSlash - 1);
        grandParentLower =
          thirdSlash === -1 ? lowerKey.slice(0, secondSlash) : lowerKey.slice(thirdSlash + 1, secondSlash);
      }
    }
    const entry: BasenameIndexEntry = { originalKey, lowerKey, basenameLower, parentLower, grandParentLower, order: 0 };
    const bucket = byBasename.get(basenameLower);
    if (bucket) {
      bucket.push(entry);
    } else {
      byBasename.set(basenameLower, [entry]);
    }
  }
  let order = 0;
  for (const bucket of byBasename.values()) for (const entry of bucket) entry.order = order++;
  const index: BasenameIndex = { byBasename, searches: new Map() };
  basenameIndexCache.set(cacheKey, index);
  return index;
}

/**
 * The outcome of a `search` through every path of a file map, looked for once per `key`. All the play skins of a theme
 * declare the same `#CUSTOMFILE`s, and each search tries its pattern on every file.
 */
export function searchOnce<T>(files: ReadonlyMap<string, unknown>, key: string, search: () => T): T {
  const { searches } = getBasenameIndex(files);
  if (!searches.has(key)) searches.set(key, search());
  return searches.get(key) as T;
}

/** Prefer the longest authored directory suffix when a distribution omits LR2files/Theme. */
function findPathSuffixMatch(entries: readonly BasenameIndexEntry[], path: string): BasenameIndexEntry | undefined {
  for (let suffix = path.toLowerCase(); suffix.includes('/'); suffix = suffix.slice(suffix.indexOf('/') + 1)) {
    const pattern = suffix.includes('*') ? wildcardToRegExp(`*/${suffix}`) : undefined;
    const directPattern = suffix.includes('*') ? wildcardToRegExp(suffix) : undefined;
    let best: BasenameIndexEntry | undefined;
    for (const entry of entries) {
      const matches = pattern
        ? pattern.test(entry.lowerKey) || directPattern!.test(entry.lowerKey)
        : entry.lowerKey === suffix || entry.lowerKey.endsWith(`/${suffix}`);
      if (!matches) continue;
      const shorter = best === undefined ? -1 : entry.originalKey.length - best.originalKey.length;
      if (shorter < 0 || (shorter === 0 && entry.order < best!.order)) best = entry;
    }
    if (best) return best;
  }
  return undefined;
}

/**
 * Returns the bucket for an exact-basename lookup, or `undefined` if no file in the source map shares this basename.
 * Centralised so the call sites don't have to reach into the index's internals.
 */
function getBasenameBucket<T>(
  files: ReadonlyMap<string, T>,
  basenameLower: string,
): readonly BasenameIndexEntry[] | undefined {
  const index = getBasenameIndex(files);
  return index.byBasename.get(basenameLower);
}

/** The first of `entries` in the index's order, or `undefined` when there is none. */
function firstEntry(entries: readonly BasenameIndexEntry[]): BasenameIndexEntry | undefined {
  let first: BasenameIndexEntry | undefined;
  for (const entry of entries) if (first === undefined || entry.order < first.order) first = entry;
  return first;
}

/** The entry `path` names by its longest folder suffix, else by the names of its last two folders, else of its last. */
function findInFolders(entries: readonly BasenameIndexEntry[], path: string): BasenameIndexEntry | undefined {
  const suffixMatch = findPathSuffixMatch(entries, path);
  if (suffixMatch) return suffixMatch;
  const parentDir = dirname(path);
  const parentName = basename(parentDir).toLowerCase();
  if (!parentName) return undefined;
  const grandParent = basename(dirname(parentDir)).toLowerCase();
  const inParent = entries.filter((entry) => entry.parentLower === parentName);
  const inGrandParent = grandParent ? inParent.filter((entry) => entry.grandParentLower === grandParent) : [];
  return firstEntry(inGrandParent) ?? firstEntry(inParent);
}

/**
 * What a folder is indexed by. Names a case-insensitive pattern takes for the same one share a key (`ς` and `σ`, whose
 * lowercase forms differ, too); the pattern then tells the files under it apart.
 */
const folderKey = (name: string): string => name.toLowerCase().toUpperCase();

/** The entries that lie in a folder called `name`, at any depth. */
function entriesUnderFolder<T>(files: ReadonlyMap<string, T>, name: string): readonly BasenameIndexEntry[] {
  const index = getBasenameIndex(files);
  if (index.byFolder === undefined) {
    const byFolder = new Map<string, BasenameIndexEntry[]>();
    for (const bucket of index.byBasename.values()) {
      for (const entry of bucket) {
        for (const folder of new Set(entry.lowerKey.split('/').slice(0, -1).map(folderKey))) {
          const entries = byFolder.get(folder);
          if (entries) entries.push(entry);
          else byFolder.set(folder, [entry]);
        }
      }
    }
    index.byFolder = byFolder;
  }
  return index.byFolder.get(folderKey(name)) ?? [];
}

/**
 * The entry a path with a `*` in its file name stands for, such as a `#CUSTOMFILE`'s `*.bmp`: one in its folders, else
 * the first whose file name fits. Only the files under the path's folder are tried for the former.
 */
function findWildcardFile<T>(files: ReadonlyMap<string, T>, path: string): BasenameIndexEntry | undefined {
  const pattern = wildcardToRegExp(basename(path));
  const { byBasename } = getBasenameIndex(files);
  const folder = basename(dirname(path));
  const entries = folder.includes('*') ? [...byBasename.values()].flat() : entriesUnderFolder(files, folder);
  const match = findInFolders(
    entries.filter((entry) => pattern.test(entry.basenameLower)),
    path,
  );
  if (match) return match;
  for (const [name, bucket] of byBasename) if (pattern.test(name)) return bucket[0];
  return undefined;
}

export function resolveLR2IncludePath(
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  baseDirectory: string,
  rawPath: string,
): string | undefined {
  const normalized = normalizeLR2Path(rawPath);
  const fileName = basename(normalized).toLowerCase();
  const candidates = [
    normalizePath(`${baseDirectory}/${normalized}`),
    normalized,
    normalizePath(`${baseDirectory}/${basename(normalized)}`),
  ];
  // Case-insensitive exact-match: real LR2 themes reference paths like `LR2files\Theme\LR2\Result\result_normal.csv`
  // while the dropped directory layout might be `LR2files/theme/lr2/Result/...`. `findCaseInsensitivePath` returns the
  // original key (so the recursive `readLR2Path(sourceFiles.get(returnedKey))` lookup hits a real entry), or undefined
  // to fall through to the partial-path walks below.
  for (const candidate of candidates) {
    const matched = findCaseInsensitivePath(sourceFiles, candidate);
    if (matched) {
      return matched;
    }
  }
  // Suffix-match walks: previously did `[...sourceFiles.keys()].find(path => path.toLowerCase().endsWith(...))` for
  // every fallback level, spreading the whole key set into a fresh array each time. The basename index lets us bucket
  // candidates by basename up front and then check just the parent / grandparent segments.
  const bucket = getBasenameBucket(sourceFiles, fileName);
  if (!bucket) {
    return undefined;
  }
  // The original code accepted both `…/fileName` and bare `fileName` (no slash) — both forms now land in the same
  // basename bucket since basenames don't include the leading slash.
  return (findInFolders(bucket, normalized) ?? bucket[0])?.originalKey;
}

/** A file or folder a `#CUSTOMFILE` pattern fits, and the part its `*` stands for. */
export interface LR2PatternFile {
  readonly path: string;
  readonly value: string;
}

/**
 * The files a `#CUSTOMFILE` pattern offers, in name order as LR2 lists them, each with the part its `*` stands for.
 * They lie in the pattern's own folder, wherever in the dropped tree that is, and LR2 leaves the `.txt` files out.
 */
export function listLR2PatternFiles(files: ReadonlyMap<string, unknown>, pattern: string): readonly LR2PatternFile[] {
  return searchOnce(files, `files:${pattern}`, () => searchPatternFiles(files, normalizeLR2Path(pattern)));
}

function searchPatternFiles(files: ReadonlyMap<string, unknown>, normalized: string): LR2PatternFile[] {
  for (let suffix = normalized; suffix.includes('/'); suffix = suffix.slice(suffix.indexOf('/') + 1)) {
    const escaped = suffix
      .replace(/[.+?^${}()|[\]\\]/gu, '\\$&')
      .replace('*', '([^/]*)')
      .replaceAll('*', '[^/]*');
    const expression = new RegExp(`(?:^|/)${escaped}$`, 'iu');
    const matches: LR2PatternFile[] = [];
    for (const path of files.keys()) {
      const match = expression.exec(path);
      if (match && !path.toLowerCase().endsWith('.txt')) matches.push({ path, value: match[1] ?? '' });
    }
    if (matches.length > 0) return matches.sort((a, b) => (a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1));
  }
  return [];
}

/**
 * What a `#CUSTOMFILE` pattern that ends with its `*` offers: the files and the folders of the folder it names, in name
 * order, each file under its whole name.
 */
export function listLR2PatternFolder(files: ReadonlyMap<string, unknown>, pattern: string): readonly LR2PatternFile[] {
  return searchOnce(files, `folder:${pattern}`, () => searchPatternFolder(files, normalizeLR2Path(pattern)));
}

function searchPatternFolder(files: ReadonlyMap<string, unknown>, normalized: string): LR2PatternFile[] {
  for (let suffix = normalized; suffix.includes('/'); suffix = suffix.slice(suffix.indexOf('/') + 1)) {
    const escaped = suffix.slice(0, -1).replace(/[.+?^${}()|[\]\\*]/gu, '\\$&');
    const expression = new RegExp(`^((?:.*/)?${escaped}([^/]+))(/|$)`, 'iu');
    const matches = new Map<string, LR2PatternFile>();
    for (const key of files.keys()) {
      const match = expression.exec(key);
      if (match === null || (match[3] === '' && key.toLowerCase().endsWith('.txt'))) continue;
      matches.set(match[1]!.toLowerCase(), { path: match[1]!, value: match[2]! });
    }
    if (matches.size > 0) {
      return [...matches.values()].sort((a, b) => (a.path.toLowerCase() < b.path.toLowerCase() ? -1 : 1));
    }
  }
  return [];
}

/**
 * The skin's `#HELPFILE` text number `index` (0-9), or `undefined` when it has none or the file is missing. It is found
 * by its folder and name, as a theme often comes without the `LR2files` folder around it.
 */
export function readLR2HelpFile(
  skin: Pick<LR2Skin, 'files' | 'helpFiles'>,
  index: number,
): { readonly name: string; readonly bytes: Uint8Array } | undefined {
  const path = normalizeLR2Path(skin.helpFiles[index] ?? '');
  const match = findPathSuffixMatch(getBasenameBucket(skin.files, basename(path).toLowerCase()) ?? [], path);
  const bytes = match && readLR2FileBytes(skin.files.get(match.originalKey));
  return bytes && { name: basename(match.originalKey), bytes };
}

export function resolveLR2AssetBytes(skin: LR2Skin, rawPath: string): Uint8Array | undefined {
  const normalized = normalizeLR2Path(rawPath);
  const candidates = [normalized, basename(normalized)];
  // Skin assets (TGA / PNG / BMP / DXA / .lr2font) are non-audio, so their bytes are at hand, in the skin's files map or
  // in an archive there. Case-insensitive exact-match: skin elements that reference
  // `LR2files\Theme\LR2\Result\parts.tga` should resolve when the dropped tree spells the file `Parts.TGA`. Falls
  // through to the wildcard / parent-suffix walks below for genuinely partial-path references (e.g. `*.bmp`
  // `#CUSTOMFILE` patterns).
  for (const candidate of candidates) {
    const bytes = readLR2FileBytes(lookupBytesCaseInsensitive(skin.files, candidate));
    if (bytes) {
      return bytes;
    }
  }
  const fileName = basename(normalized);
  const bucket = getBasenameBucket(skin.files, fileName.toLowerCase()) ?? [];
  const match = fileName.includes('*')
    ? findWildcardFile(skin.files, normalized)
    : (findInFolders(bucket, normalized) ?? bucket[0]);
  return match && readLR2FileBytes(skin.files.get(match.originalKey));
}

export function normalizeLR2Path(path: string): string {
  // A spreadsheet that saved a skin may leave quotes behind, and no Windows file name has one.
  return normalizePath(path.replaceAll('"', '').replace(/^\.\\?/u, ''));
}

export function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '.*');
  return new RegExp(`^${escaped}$`, 'iu');
}
