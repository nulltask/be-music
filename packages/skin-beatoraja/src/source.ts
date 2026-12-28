// Source-asset bundling for beatoraja skins.
//
// `BeatorajaSkin.source` lists `(id, path)` pairs that other elements reference via numeric `src`. Paths may carry
// `*` wildcards or live one or two directories above the entry script — `resolveSourcePath` handles both. The
// renderer wants a flat "id → bytes" map so it can build its `Texture` cache up-front; `bundleBeatorajaSources`
// produces that map and surfaces unresolved entries as warnings instead of throwing.

import { normalizePath } from '@be-music/shared-utils/core';
import { asLoadedBytes, lookupBytesCaseInsensitive } from './file-lookup.ts';
import type { BeatorajaSkinFileEntry } from './file-lookup.ts';
import { describeMissingWildcardDirectory, resolveSourcePath } from './resolver.ts';
import type { BeatorajaSkinFilepath, BeatorajaSkinSource, BeatorajaSkinSourceId } from './types.ts';

interface BeatorajaSourceFile {
  /** Source slot id — matches `image[].src`. May be numeric or a symbolic string. */
  id: BeatorajaSkinSourceId;
  /** Canonical case-corrected path inside the bundle. Useful for cache keys. */
  path: string;
}

/** A source that is a picture. */
export interface BeatorajaSourcePicture extends BeatorajaSourceFile {
  movie: false;
  /** Decoded bytes, ready to feed into `Texture.from(...)` / `Image.decode`. */
  bytes: Uint8Array;
}

/** A source that is a video, which beatoraja plays in a loop as the picture of every image cut from it (`SkinSourceMovie`). */
export interface BeatorajaSourceMovie extends BeatorajaSourceFile {
  movie: true;
  /** The theme's file as it is: a theme loads without reading its videos, which can take tens of megabytes. */
  file: BeatorajaSkinFileEntry;
}

export type BeatorajaSourceAsset = BeatorajaSourcePicture | BeatorajaSourceMovie;

/** The video files beatoraja plays, and two more containers browsers read. */
const MOVIE_PATH = /\.(?:mp4|wmv|m4v|webm|mpg|mpeg|m1v|m2v|avi|mov|mkv)$/i;

export interface BeatorajaUnresolvedSource {
  id: BeatorajaSkinSourceId;
  /** Original path string from `source[]` (preserved verbatim for diagnostics). */
  path: string;
  /** Why we couldn't resolve it. Populated for both "wildcard matched nothing" and "file not loadable". */
  reason: string;
}

export interface BeatorajaSourceBundle {
  /** All resolved `id → asset` pairs, ordered by declaration order. */
  assets: BeatorajaSourceAsset[];
  /** Quick lookup keyed by source id. */
  byId: Map<BeatorajaSkinSourceId, BeatorajaSourceAsset>;
  /** Sources whose path didn't resolve. Renderers fall back to a transparent texture for these. */
  unresolved: BeatorajaUnresolvedSource[];
}

export interface BundleBeatorajaSourcesOptions {
  /** Dropped theme files. Same map shape returned by `readFilesIntoBytesMap`. */
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>;
  /** Path of the skin entry — drives relative `path` resolution for every `source[]` entry. */
  entryPath: string;
  /** `source[]` array from a parsed skin. */
  sources: ReadonlyArray<Readonly<Record<string, unknown>>>;
  /** Optional `filepath[]` schema, used together with {@link filepathOverrides} for user-picked alternates. */
  filepathSchema?: ReadonlyArray<BeatorajaSkinFilepath>;
  /** User selection per `filepath[].name`. */
  filepathOverrides?: Readonly<Record<string, string>>;
}

/**
 * Resolve every `source[]` entry's path and (when the entry's bytes have been loaded already) bundle them into a
 * renderer-ready map. A movie is bundled as the file it is, loaded or not. Any other deferred file handle is reported as
 * unresolved — the caller is expected to pre-load image bytes via `readFilesIntoBytesMap({ deferAudio: true })` so that `.png`/`.jpg`/`.tga` arrive as
 * `Uint8Array`s by the time this runs.
 */
export function bundleBeatorajaSources(options: BundleBeatorajaSourcesOptions): BeatorajaSourceBundle {
  const assets: BeatorajaSourceAsset[] = [];
  const byId = new Map<BeatorajaSkinSourceId, BeatorajaSourceAsset>();
  const unresolved: BeatorajaUnresolvedSource[] = [];

  for (const raw of options.sources) {
    const source = coerceSource(raw);
    if (source === undefined) continue;

    const resolved = resolveSourcePath(
      options.files,
      options.entryPath,
      source.path,
      options.filepathOverrides,
      options.filepathSchema,
    );
    if (resolved === undefined) {
      // For wildcard misses, append the resolved search directory + how many entries the file
      // map has anywhere under that directory. This distinguishes the three failure modes the
      // user typically hits:
      //   - "search directory absent from drop"  → 0 nearby entries
      //   - "directory present but no `.png`s"   → N nearby entries, none matching the basename
      //   - "directory present, basename mismatch (typo / case)" → N nearby entries, hint at a sibling
      // Without the breadcrumb the warning just says "no files matched wildcard" and the user
      // can't tell which scenario they're in.
      const reason = source.path.includes('*')
        ? `no files matched wildcard '${source.path}'${describeMissingWildcardDirectory(options.files, options.entryPath, source.path)}`
        : `file not found: '${source.path}'`;
      unresolved.push({ id: source.id, path: source.path, reason });
      continue;
    }

    const entry = lookupBytesCaseInsensitive(options.files, resolved);
    const bytes = asLoadedBytes(entry);
    let asset: BeatorajaSourceAsset;
    if (entry !== undefined && MOVIE_PATH.test(resolved)) {
      asset = { id: source.id, path: resolved, movie: true, file: entry };
    } else if (bytes !== undefined) {
      asset = { id: source.id, path: resolved, movie: false, bytes };
    } else {
      unresolved.push({
        id: source.id,
        path: source.path,
        reason: `file '${resolved}' was deferred — pre-load image bytes before bundling sources`,
      });
      continue;
    }

    assets.push(asset);
    byId.set(source.id, asset);
  }

  return { assets, byId, unresolved };
}

function coerceSource(raw: Readonly<Record<string, unknown>>): BeatorajaSkinSource | undefined {
  const id = raw.id;
  const path = raw.path;
  // Accept both numeric ids (LR2-style `0..N`) and symbolic string ids (`"bg"`,
  // `"notes_src"`). Beatoraja's loader treats them interchangeably — `image[].src` and
  // `source[].id` carry whichever shape the skin author chose, and the renderer keys its
  // texture cache by the literal value (number or string). Earlier versions of this coercer
  // dropped string-id sources entirely, which made any community skin that exclusively used
  // string ids (e.g. GdbG_Skin) load no textures at all.
  if (typeof id !== 'number' && typeof id !== 'string') return undefined;
  if (typeof id === 'number' && !Number.isFinite(id)) return undefined;
  if (typeof id === 'string' && id.length === 0) return undefined;
  if (typeof path !== 'string' || path.length === 0) return undefined;
  return { id, path };
}

/**
 * Convenience: resolve every `source[]` path WITHOUT pulling bytes — useful when the host wants to enumerate
 * which files a skin will demand before paying the I/O cost. Returns `undefined` for entries that don't match
 * anything in `files`, and the canonical case-corrected path otherwise.
 *
 * `entryPath` accepts the same shape as {@link BundleBeatorajaSourcesOptions.entryPath}; the helper normalizes it
 * the same way the bundler does.
 */
export function listBeatorajaSourcePaths(
  files: ReadonlyMap<string, BeatorajaSkinFileEntry>,
  entryPath: string,
  sources: ReadonlyArray<Readonly<Record<string, unknown>>>,
  filepathSchema?: ReadonlyArray<BeatorajaSkinFilepath>,
  filepathOverrides?: Readonly<Record<string, string>>,
): Array<{ id: BeatorajaSkinSourceId; path: string; resolved: string | undefined }> {
  const normalizedEntry = normalizePath(entryPath);
  return sources
    .map(coerceSource)
    .filter((s): s is BeatorajaSkinSource => s !== undefined)
    .map((s) => ({
      id: s.id,
      path: s.path,
      resolved: resolveSourcePath(files, normalizedEntry, s.path, filepathOverrides, filepathSchema),
    }));
}
