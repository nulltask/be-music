/**
 * How a chart's asset names resolve to files (docs/registry-spec.md §5.2): the folders looked in, the names tried in
 * each and their order, for sounds, images and videos. The browser player, the Registry's scan and the players that
 * read from disk (`node-chart-folder.ts`) resolve the same way by passing their own file index as a lookup.
 *
 * A lookup takes a candidate path relative to the source's top and returns the key the file is stored under, or
 * `undefined`. Hosts compare paths without case, as real BMS archives mix `KICK.WAV` and `kick.wav`, so the lookup
 * should too. Paths a chart has no business naming (`isMaliciousAssetPath`) are never looked up.
 */
import { basename, dirname, isMaliciousAssetPath, normalizePath } from '@be-music/shared-utils/core';

/** Finds the key of a file by a path relative to the top of its source, or `undefined`. */
export type ChartAssetLookup = (candidate: string) => string | undefined;

/**
 * Where a chart's assets are looked for, as chart paths: the chart itself, then (as LR2 does) a stand-in one folder up,
 * so a 差分 (alternate difficulty) chart shipped in a sub-folder finds the keysounds and BGA beside its parent. A chart
 * directly under the top of its source has no extra entry: the lookup always tries the top.
 */
export function chartAssetLookupFolders(chartPath: string): string[] {
  const parent = dirname(dirname(chartPath));
  return parent === '' ? [chartPath] : [chartPath, `${parent}/${basename(chartPath)}`];
}

/**
 * The paths an asset is looked up under from the folder of `folderChartPath`: the asset path joined to the folder, the
 * path from the top of the source, the file name in the folder, then the file name at the top. Empty for a malicious
 * path.
 */
export function chartAssetCandidatesInFolder(folderChartPath: string, assetPath: string): string[] {
  if (isMaliciousAssetPath(assetPath)) return [];
  const base = dirname(folderChartPath);
  const normalized = normalizePath(assetPath);
  const baseName = basename(normalized);
  const inFolder = normalizePath(`${base}/${normalized}`);
  // Most assets are a bare file name, whose file-name lookups would only repeat the first two.
  if (baseName === normalized) return inFolder === normalized ? [normalized] : [inFolder, normalized];
  return [...new Set([inFolder, normalized, normalizePath(`${base}/${baseName}`), baseName])];
}

/** The key `assetPath` resolves to by name alone, in the chart's folder before its parent's. */
export function resolveChartAssetKey(
  chartPath: string,
  assetPath: string,
  lookup: ChartAssetLookup,
): string | undefined {
  const tried = new Set<string>();
  for (const folderChartPath of chartAssetLookupFolders(chartPath)) {
    const key = lookUpFirst(chartAssetCandidatesInFolder(folderChartPath, assetPath), lookup, tried);
    if (key !== undefined) return key;
  }
  return undefined;
}

/**
 * The names a sound is tried under: the name the chart gives, then the same name as `.opus`, `.ogg`, `.oga`, `.mp3`,
 * `.wav` and `.m4a`, skipping the one it names. A name without an extension (bmson allows it) gets the same list.
 */
export function chartAudioFallbackPaths(path: string): string[] {
  const lastSlash = path.lastIndexOf('/');
  const dotIndex = path.lastIndexOf('.');
  const base = dotIndex > lastSlash ? path.slice(0, dotIndex) : path;
  const alternatives = ['opus', 'ogg', 'oga', 'mp3', 'wav', 'm4a'].map((extension) => `${base}.${extension}`);
  const authored = path.toLowerCase();
  return [path, ...alternatives.filter((candidate) => candidate.toLowerCase() !== authored)];
}

/**
 * `#PATH_WAV <prefix>` joined to a sample path, or `undefined` when there is no prefix or the path already starts with
 * it (a chart naming `wav/kick.wav` with `#PATH_WAV wav/`).
 */
export function joinChartPathWAVPrefix(prefix: string | undefined, samplePath: string): string | undefined {
  if (typeof prefix !== 'string') return undefined;
  const trimmedPrefix = prefix.trim();
  if (trimmedPrefix.length === 0) return undefined;
  const normalizedPrefix = trimmedPrefix.replaceAll('\\', '/');
  const normalizedSample = samplePath.replaceAll('\\', '/');
  const prefixWithSep = normalizedPrefix.endsWith('/') ? normalizedPrefix : `${normalizedPrefix}/`;
  if (normalizedSample.startsWith(prefixWithSep)) return undefined;
  return `${prefixWithSep}${samplePath}`;
}

/**
 * The sound paths tried for `assetPath` from one folder, in order: each codec fallback, the `#PATH_WAV` form before the
 * bare one.
 */
export function chartAudioPathsInFolder(assetPath: string, pathPrefix?: string): string[] {
  const paths: string[] = [];
  for (const candidate of chartAudioFallbackPaths(assetPath.replaceAll('\\', '/'))) {
    const prefixed = joinChartPathWAVPrefix(pathPrefix, candidate);
    if (prefixed !== undefined) paths.push(prefixed);
    paths.push(candidate);
  }
  return paths;
}

/**
 * The key a sound resolves to: every codec in the chart's folder before any in its parent's, as LR2 does, each with the
 * `#PATH_WAV` prefix before the bare name.
 */
export function resolveChartAudioKey(
  chartPath: string,
  assetPath: string,
  lookup: ChartAssetLookup,
  options: { pathPrefix?: string } = {},
): string | undefined {
  if (isMaliciousAssetPath(assetPath)) return undefined;
  const tried = new Set<string>();
  for (const folderChartPath of chartAssetLookupFolders(chartPath)) {
    for (const path of chartAudioPathsInFolder(assetPath, options.pathPrefix)) {
      const key = lookUpFirst(chartAssetCandidatesInFolder(folderChartPath, path), lookup, tried);
      if (key !== undefined) return key;
    }
  }
  return undefined;
}

/**
 * The video extensions tried, in order, when a chart's declared video is not there under its own name: packs often
 * re-encode `_bga.mpg` / `_bga.wmv` to `_bga.mp4` without touching the chart. Browser-native containers come first.
 */
const VIDEO_FALLBACK_EXTENSIONS = [
  'mp4',
  'webm',
  'm4v',
  'mov',
  'mpg',
  'mpeg',
  'm1v',
  'm2v',
  'wmv',
  'avi',
  'mkv',
] as const;

/** The video containers every supported browser plays without a transcode. */
const NATIVE_VIDEO_EXTENSIONS: readonly string[] = ['mp4', 'webm', 'm4v'];

/** Whether `path` names a video by its extension. */
export function isChartVideoPath(path: string): boolean {
  return /\.(mpg|mpeg|m1v|m2v|mp4|m4v|avi|mov|wmv|webm|mkv)$/iu.test(path);
}

/** The still-image names tried for a file stem: `.webp`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.bmp`. */
export function chartStillImageFallbackPaths(base: string): string[] {
  return ['webp', 'png', 'jpg', 'jpeg', 'gif', 'bmp'].map((extension) => `${base}.${extension}`);
}

/**
 * The names an image or video BGA is tried under:
 *
 * - An image: the name the chart gives first, as LR2 looks images up (a same-stem file is not guaranteed to be the same
 *   picture), then the still-image names.
 * - A video in a container the browser plays: its name, then the other video extensions.
 * - A video the browser cannot play (`.mpg`, `.wmv`, …): the browser-native re-encode a pack ships beside it first, then
 *   its name, then the other extensions. A Be-Music policy; beatoraja also looks for `.mp4` before the written name.
 */
export function chartImageFallbackPaths(path: string): string[] {
  const lastSlash = path.lastIndexOf('/');
  const dotIndex = path.lastIndexOf('.');
  if (dotIndex < 0 || dotIndex < lastSlash) return [path];
  if (isChartVideoPath(path)) {
    const videoBase = path.slice(0, dotIndex);
    const declared = path.slice(dotIndex + 1).toLowerCase();
    const others = VIDEO_FALLBACK_EXTENSIONS.filter((ext) => ext !== declared).map((ext) => `${videoBase}.${ext}`);
    if (NATIVE_VIDEO_EXTENSIONS.includes(declared)) return [path, ...others];
    const native = others.slice(0, NATIVE_VIDEO_EXTENSIONS.length);
    return [...native, path, ...others.slice(NATIVE_VIDEO_EXTENSIONS.length)];
  }
  const base = path.slice(0, dotIndex);
  const authored = path.toLowerCase();
  return [path, ...chartStillImageFallbackPaths(base).filter((candidate) => candidate.toLowerCase() !== authored)];
}

/**
 * The key an image or video BGA resolves to, and the asset path it resolved as (a video declared `_bga.mpg` may resolve
 * to `_bga.mp4`). Every video name in both folders comes before a still image of the video's stem.
 */
export function resolveChartBGAKey(
  chartPath: string,
  assetPath: string,
  lookup: ChartAssetLookup,
): { key: string; path: string } | undefined {
  const primary = chartImageFallbackPaths(assetPath);
  const stills = isChartVideoPath(assetPath)
    ? chartStillImageFallbackPaths(assetPath.slice(0, assetPath.lastIndexOf('.')))
    : [];
  const tried = new Set<string>();
  for (const paths of [primary, stills]) {
    for (const folderChartPath of chartAssetLookupFolders(chartPath)) {
      for (const path of paths) {
        const key = lookUpFirst(chartAssetCandidatesInFolder(folderChartPath, path), lookup, tried);
        if (key !== undefined) return { key, path };
      }
    }
  }
  return undefined;
}

/** The first candidate the lookup finds. A candidate missed once stays missed, so `tried` skips it after. */
function lookUpFirst(candidates: readonly string[], lookup: ChartAssetLookup, tried: Set<string>): string | undefined {
  for (const candidate of candidates) {
    if (tried.has(candidate)) continue;
    tried.add(candidate);
    const key = lookup(candidate);
    if (key !== undefined) return key;
  }
  return undefined;
}
