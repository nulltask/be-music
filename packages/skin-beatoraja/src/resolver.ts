// Path resolution for beatoraja skins.
//
// Inside a `.json` or `.luaskin` file every `path` field is relative to that skin file's directory. The path may
// also contain `*` wildcards (e.g. `play/background/*.png`) — beatoraja picks one matching file at random when the
// player hasn't chosen one explicitly via `filepath[]`. We resolve all of those here so consumers never need to know
// about the original path syntax.

import { basename, dirname, normalizePath } from '@be-music/shared-utils/core';
import { findCaseInsensitivePath } from './file-lookup.ts';
import type { BeatorajaSkinFileEntry } from './file-lookup.ts';
import type { BeatorajaSkinHeader } from './types.ts';

/**
 * Resolve a `path` field relative to an entry skin file. Handles `..` and `./` segments and lower-cases the lookup
 * to survive cross-platform casing drift in user-shipped themes.
 *
 * Returns the canonical path actually present in `files` (so downstream code can index into it without recomputing
 * the case-insensitive lookup), or `undefined` when nothing matches.
 */
export function resolveBeatorajaPath(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  relative: string,
): string | undefined {
  const baseDir = dirname(normalizePath(entryPath));
  const candidate = baseDir.length > 0 ? `${baseDir}/${relative}` : relative;
  const normalized = normalizePath(candidate);
  return findCaseInsensitivePath(files, normalized);
}

/** One file entry inside a directory bucket of {@link BeatorajaPathIndex}. */
interface BeatorajaDirIndexEntry {
  readonly originalKey: string;
  readonly basenameLower: string;
}

interface BeatorajaPathIndex {
  /**
   * Files grouped by their lowercased parent directory. The root directory is keyed `''`. Each entry preserves the
   * original-case key (returned to callers as the canonical path) plus its precomputed lowercase basename so the
   * wildcard pattern match doesn't repeat the slicing per call.
   */
  readonly byDir: ReadonlyMap<string, readonly BeatorajaDirIndexEntry[]>;
  /** The folders that hold files, at any depth, grouped the same way. */
  readonly foldersByDir: ReadonlyMap<string, readonly BeatorajaDirIndexEntry[]>;
}

/**
 * WeakMap-backed cache so each `files` map's directory index is built exactly once. The previous resolver iterated
 * `for (const key of files.keys()) { key.toLowerCase(); lastIndexOf('/'); slice(...) }` per wildcard expansion — every
 * `source[]` entry in `bundleBeatorajaSources` (dozens per skin) triggered a full O(allFiles) scan that re-lowered
 * every key and recomputed the same parent-dir slice on every call.
 */
const beatorajaPathIndexCache: WeakMap<ReadonlyMap<string, unknown>, BeatorajaPathIndex> = new WeakMap();

function getBeatorajaPathIndex(files: ReadonlyMap<string, BeatorajaSkinFileEntry>): BeatorajaPathIndex {
  const cacheKey = files as ReadonlyMap<string, unknown>;
  const cached = beatorajaPathIndexCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const byDir = new Map<string, BeatorajaDirIndexEntry[]>();
  for (const originalKey of files.keys()) {
    const lowerKey = originalKey.toLowerCase();
    const lastSlash = lowerKey.lastIndexOf('/');
    const dirLower = lastSlash >= 0 ? lowerKey.slice(0, lastSlash) : '';
    const basenameLower = lastSlash >= 0 ? lowerKey.slice(lastSlash + 1) : lowerKey;
    const entry: BeatorajaDirIndexEntry = { originalKey, basenameLower };
    const bucket = byDir.get(dirLower);
    if (bucket) {
      bucket.push(entry);
    } else {
      byDir.set(dirLower, [entry]);
    }
  }
  const index: BeatorajaPathIndex = { byDir, foldersByDir: indexFolders(byDir) };
  beatorajaPathIndexCache.set(cacheKey, index);
  return index;
}

function indexFolders(
  byDir: ReadonlyMap<string, readonly BeatorajaDirIndexEntry[]>,
): ReadonlyMap<string, readonly BeatorajaDirIndexEntry[]> {
  const folders = new Map<string, BeatorajaDirIndexEntry[]>();
  const seen = new Set<string>();
  for (const [dirLower, [file]] of byDir) {
    // Lowercasing can change a name's length, so both spellings are walked up together instead of sliced alike.
    let folder = file === undefined ? '' : dirname(file.originalKey);
    let folderLower = dirLower;
    while (folderLower !== '' && !seen.has(folderLower)) {
      seen.add(folderLower);
      const parentLower = dirname(folderLower);
      const entry = { originalKey: folder, basenameLower: basename(folderLower) };
      const bucket = folders.get(parentLower);
      if (bucket) bucket.push(entry);
      else folders.set(parentLower, [entry]);
      folder = dirname(folder);
      folderLower = parentLower;
    }
  }
  return folders;
}

/**
 * Expand a possibly-wildcarded `path` into the files and folders that match. Beatoraja only supports a single `*`
 * wildcard in the basename ("play/background/*.png"); we honor that contract and also tolerate `*` mid-segment because
 * some community themes use it as a basename prefix glob. `customize/judge/*` offers the folders of `customize/judge`
 * as beatoraja's skin options do, and the `|1|` in `cover/*|1|` only tells that entry from another one.
 *
 * The returned paths are the canonical keys found in `files` (matching {@link resolveBeatorajaPath}'s return value),
 * or a folder's path spelled as there, sorted lexicographically so callers that pick the first match are deterministic
 * across reloads.
 */
export function expandBeatorajaWildcard(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  relative: string,
): string[] {
  if (!relative.includes('*')) {
    const single = resolveBeatorajaPath(files, entryPath, relative);
    return single === undefined ? [] : [single];
  }
  return matchWildcard(files, entryPath, relative, { folders: true });
}

/** The files a wildcard matches, and the folders too when asked for, sorted. */
function matchWildcard(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  path: string,
  { folders }: { readonly folders: boolean },
): string[] {
  const pattern = withoutWildcardTag(path);
  const baseDir = dirname(entryPath);
  const normalizedGlob = normalizePath(baseDir.length > 0 ? `${baseDir}/${pattern}` : pattern);

  const slashIdx = normalizedGlob.lastIndexOf('/');
  const dirPart = slashIdx >= 0 ? normalizedGlob.slice(0, slashIdx) : '';
  const filePattern = slashIdx >= 0 ? normalizedGlob.slice(slashIdx + 1) : normalizedGlob;
  const dirPartLower = dirPart.toLowerCase();
  const parts = filePattern.toLowerCase().split('*');

  // Bucket lookup by the precomputed directory index avoids re-scanning the whole files map and re-lowering every key
  // on each call — drops the cost from O(allFiles) per wildcard to O(filesInTargetDir).
  const index = getBeatorajaPathIndex(files);
  const matches: string[] = [];
  const collect = (bucket: readonly BeatorajaDirIndexEntry[] = []): void => {
    for (const entry of bucket) if (matchesWildcard(entry.basenameLower, parts)) matches.push(entry.originalKey);
  };
  collect(index.byDir.get(dirPartLower));
  if (folders) collect(index.foldersByDir.get(dirPartLower));
  return matches.length > 1 ? matches.sort() : matches;
}

/** `cover/*|1|.png` without its tag, as `SkinLoader.getPath` reads it: `cover/*.png`. */
function withoutWildcardTag(path: string): string {
  const start = path.indexOf('|');
  return start < 0 ? path : path.slice(0, start) + path.slice(path.lastIndexOf('|') + 1);
}

/**
 * Whether `name`, a file or folder name, matches a wildcard given as the texts between its `*`s. beatoraja's wildcards
 * never use `?`, `[]` and the like, so `*` is the only special character we honor.
 */
function matchesWildcard(name: string, parts: readonly string[]): boolean {
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  if (parts.length === 1) return name === first;
  if (name.length < first.length + last.length || !name.startsWith(first) || !name.endsWith(last)) return false;
  let from = first.length;
  for (let index = 1; index < parts.length - 1; index += 1) {
    const at = name.indexOf(parts[index]!, from);
    if (at < 0) return false;
    from = at + parts[index]!.length;
  }
  return from <= name.length - last.length;
}

/**
 * Build a default `file` map (the {@link BeatorajaSkinConfig.file} field) by walking every
 * `header.filepath[]` entry and resolving each `def` against the wildcard's match set.
 *
 * Beatoraja themes use `def` to declare the author's preferred default file inside a wildcard
 * folder — e.g. ModernChic's `key` filepath has `def = "harf"` to point at `harf.png` even
 * though `#default.png` sorts earlier alphabetically. Without this seed the host's
 * `BeatorajaSkinConfig.file` starts empty (`{}`), the wildcard fallback inside
 * `resolveSourcePath` fires, and authors that intended a non-alphabetic default see whichever
 * filename happens to sort first instead.
 *
 * Matching:
 *
 *   1. Expand the entry's wildcard against the file map (sorted lexicographically by
 *      `expandBeatorajaWildcard`).
 *   2. Look for a candidate whose name, with or without its extension, matches `def` EXACTLY
 *      first, then with case-insensitive comparison as a fallback so Windows-authored themes
 *      with mixed-case `def` still resolve.
 *   3. Take the first candidate when `def` is missing or matches none, as beatoraja's skin
 *      options do: a Lua skin reads the pick by name (`skin_config.file_path["Bomb"]`) and
 *      raises when there is none.
 *
 * Returns the picked CANONICAL path string for each filepath name (matching the values the
 * skin-options panel stores). Entries whose wildcard matches nothing don't appear in the
 * returned record.
 */
export function buildDefaultSkinConfigFiles(
  header: Pick<BeatorajaSkinHeader, 'filepath'>,
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(header.filepath)) return out;
  for (const fp of header.filepath) {
    if (fp === null || typeof fp !== 'object') continue;
    if (typeof fp.name !== 'string' || fp.name.length === 0) continue;
    if (typeof fp.path !== 'string' || fp.path.length === 0) continue;
    const candidates = expandBeatorajaWildcard(files, entryPath, fp.path);
    const picked = (typeof fp.def === 'string' ? pickCandidateByName(candidates, fp.def) : undefined) ?? candidates[0];
    if (picked !== undefined) out[fp.name] = picked;
  }
  return out;
}

/**
 * Locate the candidate path whose file name or its stem matches `def`. Stem extraction strips ONLY the
 * last extension (e.g. `diamond SCUROed..png` → `diamond SCUROed.`) so authors who use trailing
 * dots in their filenames still match correctly. Tries case-sensitive equality first, then
 * case-insensitive — Windows-authored themes occasionally drift case between `def` and the
 * actual filename.
 */
function pickCandidateByName(candidates: ReadonlyArray<string>, def: string): string | undefined {
  const exact = candidates.find((path) => stemOf(path) === def || basename(path) === def);
  if (exact !== undefined) return exact;
  const defLower = def.toLowerCase();
  return candidates.find(
    (path) => stemOf(path).toLowerCase() === defLower || basename(path).toLowerCase() === defLower,
  );
}

function stemOf(path: string): string {
  const name = basename(path);
  const dotIdx = name.lastIndexOf('.');
  return dotIdx > 0 ? name.slice(0, dotIdx) : name;
}

/**
 * The `filepath[]` pick a path goes through, and what follows the pick in it: beatoraja replaces the start of any path
 * that begins with a `filepath[]` entry's own (`SkinLoader.getPath`), so the folder picked for `judge/*` also decides
 * where a file below it is read from. The longest entry wins when several match.
 */
function findFilepathPick(
  path: string,
  picks?: Readonly<Record<string, string>>,
  schema?: ReadonlyArray<{ name: string; path: string }>,
): { key: string; chosen: string; rest: string } | undefined {
  // Honor explicit user override. Lua skins frequently authored as `filepath = {}` historically
  // came through as `{}` (record) instead of `[]` (array) — guard against any non-iterable value
  // here so a malformed schema doesn't crash the source bundler. (We also fixed the upstream Lua
  // → JS conversion to default empty tables to arrays, but skins reading from JSON or hand-built
  // configs still hit this path with arbitrary shapes.)
  if (!picks || !Array.isArray(schema)) return undefined;
  let found: { key: string; chosen: string; rest: string } | undefined;
  for (const entry of schema) {
    const key: unknown = entry?.path;
    if (typeof key !== 'string' || key === '' || !path.startsWith(key)) continue;
    const chosen = picks[entry.name];
    if (typeof chosen !== 'string' || chosen === '' || (found !== undefined && found.key.length >= key.length))
      continue;
    found = { key, chosen, rest: path.slice(key.length) };
  }
  return found;
}

/**
 * What a path with a `*` stands for, relative to the entry's folder as the path itself is: the player's pick, else the
 * first match. `undefined` when nothing matches. For `skin_config.get_path`, whose result a skin takes apart again.
 */
export function resolveBeatorajaWildcardPath(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  path: string,
  picks?: Readonly<Record<string, string>>,
  schema?: ReadonlyArray<{ name: string; path: string }>,
): string | undefined {
  const pick = findFilepathPick(path, picks, schema);
  const pattern = pick?.key ?? path;
  const target = pick?.chosen ?? expandBeatorajaWildcard(files, entryPath, path)[0];
  if (target === undefined) return undefined;
  return `${pattern.slice(0, pattern.lastIndexOf('/') + 1)}${basename(target)}${pick?.rest ?? ''}`;
}

/**
 * Look up the source path for a `source[]` entry, applying the user's `filepath[]` override when one is present.
 * Returns the canonical key in `files` (or `undefined` when nothing matched). When the path includes a wildcard and
 * no override is given, picks the first sorted match for determinism.
 *
 * Override-path resolution accepts BOTH canonical (full files-map key) and relative (skin-entry-relative)
 * inputs. {@link buildDefaultSkinConfigFiles} and the skin-options panel's user picks both produce canonical
 * paths (matching upstream beatoraja's Java side, which stores absolute disk paths in `config.json`); we try
 * those as direct lookups first, falling back to {@link resolveBeatorajaPath}'s base-dir-prepend for any
 * caller that stored relative paths (hand-edited config payloads, future API changes). Without the canonical
 * branch, every wildcard source gated by a `filepath[]` entry resolves to `undefined` because the canonical
 * path gets re-prepended with `dirname(entryPath)` and lands at a non-existent doubled key — most of
 * ModernChic's chrome textures (bg / judge / keybeam / bomb / glow / ...) hit this path.
 */
export function resolveSourcePath(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  sourcePath: string,
  filepathOverrides?: Readonly<Record<string, string>>,
  filepathSchema?: ReadonlyArray<{ name: string; path: string }>,
): string | undefined {
  const pick = findFilepathPick(sourcePath, filepathOverrides, filepathSchema);
  if (pick !== undefined) {
    const chosen = `${pick.chosen}${pick.rest}`;
    // Canonical path branch — direct files-map lookup. Wins for the common case where
    // the host stored a canonical path (every default-pick + every user pick today).
    // Relative-path fallback — defends against hand-edited config payloads or future
    // API shifts that emit relative paths. `resolveBeatorajaPath` does the base-dir
    // prepend that breaks canonical inputs but works correctly for relative ones.
    return findCaseInsensitivePath(files, normalizePath(chosen)) ?? resolveBeatorajaPath(files, entryPath, chosen);
  }
  if (sourcePath.includes('*')) {
    // A source is a file, so the folders a bare `*` also matches are passed over.
    return matchWildcard(files, entryPath, sourcePath, { folders: false })[0];
  }
  return resolveBeatorajaPath(files, entryPath, sourcePath);
}

/**
 * Build a parenthesized diagnostic suffix explaining WHY a wildcard expansion returned nothing.
 * The unresolved-source warning concatenates this onto the user-facing message so the next
 * reproduction is self-diagnostic — the warning alone tells the user whether their drop is
 * missing the directory entirely vs. the basename pattern just doesn't match.
 *
 * Output shape, joined by `; ` inside parentheses:
 *
 *   - " (resolved dir: <abs>; <N> files under that dir; closest siblings: a, b, c)"
 *
 * `closest siblings` lists up to 3 lexicographically-earliest entries inside the resolved
 * directory. Bounded so a directory with hundreds of assets doesn't dominate the log line.
 *
 * Returns the empty string when the input path doesn't include a wildcard — callers should
 * gate on that themselves, but the no-op fallback keeps the helper safe to use unconditionally.
 */
export function describeMissingWildcardDirectory(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  relative: string,
): string {
  if (!relative.includes('*')) return '';
  const baseDir = dirname(normalizePath(entryPath));
  const fullGlob = baseDir.length > 0 ? `${baseDir}/${relative}` : relative;
  const normalizedGlob = normalizePath(fullGlob);
  const slashIdx = normalizedGlob.lastIndexOf('/');
  const dirPart = slashIdx >= 0 ? normalizedGlob.slice(0, slashIdx) : '';
  const dirPartLower = dirPart.toLowerCase();
  const insidePrefix = `${dirPartLower}/`;

  // Reuse the precomputed directory index: `bucket` is the list of files directly inside the resolved directory, and
  // every other bucket whose `dirLower` starts with `${dirPartLower}/` lives under the resolved tree. This replaces
  // two full `for (const key of files.keys())` scans with one pass over the much-smaller set of unique directories.
  const index = getBeatorajaPathIndex(files);
  const insideBucket = index.byDir.get(dirPartLower);
  const insideDir: string[] = insideBucket ? insideBucket.map((entry) => entry.originalKey) : [];
  let underTree = insideDir.length;
  for (const [otherDir, bucket] of index.byDir) {
    if (otherDir === dirPartLower) continue;
    if (otherDir === dirPartLower || otherDir.startsWith(insidePrefix)) {
      underTree += bucket.length;
    }
  }

  if (insideDir.length === 0 && underTree === 0) {
    return ` (search dir '${dirPart}' absent from drop)`;
  }
  insideDir.sort();
  const sample = insideDir.slice(0, 3).map((p) => p.slice(p.lastIndexOf('/') + 1));
  return ` (search dir '${dirPart}'; ${insideDir.length} sibling file(s), ${underTree} entries under tree; samples: ${sample.join(', ')})`;
}
