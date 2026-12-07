// Reading a Be-Music Registry release into the library (docs/registry-spec.md §4, §12 step 2). The release's BMS
// Package Manifest is validated with `@be-music/registry-schema`, the player picks the profile it supports, and the
// profile's files become a dropped folder of deferred files: the charts are fetched as the release lists, the assets as
// a play opens them. Every file's bytes are checked against the manifest's SHA-256 (and a chart's against its MD5)
// before the player uses them, so a release never plays bytes other than the ones it published.
import { DeferredDroppedFile, md5HexOfBytes, type BrowserDroppedFile } from '@be-music/player-browser/collection';
import {
  parseBMSPackageManifest,
  resolveProfileFiles,
  selectManifestProfile,
  type BMSPackageManifestV1,
  type ResolvedReleaseFile,
} from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { createBemuseFetcher, type BemuseFetcher, type Fetch } from './bemuse-fetch.ts';

/** The capabilities this player supports (`REQUIRED_CAPABILITIES` of the registry spec, §4.4). */
export const PLAYER_RELEASE_CAPABILITIES: ReadonlySet<string> = new Set([
  'bms',
  'bmson',
  'lrx',
  'audio-ogg-vorbis',
  'audio-opus',
  'event-bga',
  'video-mp4',
  'video-webm',
  'dp',
  'random',
]);

/** The folder Registry releases sit in, as the select screen names it. */
export const REGISTRY_RELEASES_FOLDER = 'Be-Music Registry';

export interface RegistryReleaseFiles {
  manifest: BMSPackageManifestV1;
  manifestDigest: string;
  /** The profile the player plays. */
  profileId: string;
  /** The release's folder in the library, without a trailing `/`. */
  folder: string;
  files: BrowserDroppedFile[];
  /** The chart fingerprint each chart file should have, by its library path. */
  chartFingerprints: Map<string, string>;
  /** Charts left out, with why: their bytes did not match the manifest. */
  skipped: Array<{ path: string; reason: string }>;
  /** Warnings the manifest validation gave (an asset a profile does not map, …). */
  warnings: string[];
}

export interface RegistryReleaseReadOptions {
  fetch?: Fetch;
  pageHref?: string;
  capabilities?: ReadonlySet<string>;
  signal?: AbortSignal;
}

/** A file read when the library opens it, keeping nothing (as `bemuse-servers.ts`'s remote files). */
class ReleaseFile extends DeferredDroppedFile {
  private readonly read: () => Promise<Uint8Array>;

  constructor(relativePath: string, read: () => Promise<Uint8Array>) {
    const name = relativePath.split('/').at(-1) ?? relativePath;
    super({ name, file: () => undefined }, relativePath);
    this.read = read;
  }

  override async getFile(): Promise<File> {
    return new File([new Uint8Array(await this.read())], this.name);
  }
}

/** A path segment without the characters the loader reads as separators. */
function pathSegment(name: string): string {
  const cleaned = name
    .replace(/[\\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 && cleaned !== '.' && cleaned !== '..' ? cleaned : '_';
}

/** The library folder of a release: one per release, named after its track. */
export function registryReleaseFolder(manifest: BMSPackageManifestV1): string {
  const name = `${manifest.track.artist} - ${manifest.track.title}`;
  return `${REGISTRY_RELEASES_FOLDER}/${pathSegment(name)} [${manifest.releaseId.slice(-8)}]`;
}

/** Throws unless `bytes` are the file the manifest describes. */
export async function verifyReleaseFileBytes(file: ResolvedReleaseFile, bytes: Uint8Array): Promise<void> {
  if (bytes.length !== file.size) {
    throw new Error(`${file.path}: expected ${file.size} bytes, got ${bytes.length}`);
  }
  const sha256 = await sha256HexAsync(bytes);
  if (sha256 !== file.sha256) {
    throw new Error(`${file.path}: SHA-256 does not match the manifest`);
  }
  if (file.md5 !== undefined && md5HexOfBytes(bytes) !== file.md5) {
    throw new Error(`${file.path}: MD5 does not match the manifest`);
  }
}

/**
 * Reads bundle slices. A server that honours `Range` sends the slice; one that does not sends the whole bundle, which
 * is then kept for the release's other slices.
 */
class BundleReader {
  private readonly whole = new Map<string, Promise<Uint8Array>>();
  private readonly fetcher: BemuseFetcher;

  constructor(fetcher: BemuseFetcher) {
    this.fetcher = fetcher;
  }

  async slice(url: string, offset: number, length: number): Promise<Uint8Array> {
    const kept = this.whole.get(url);
    if (kept !== undefined) return (await kept).subarray(offset, offset + length);
    const bytes = await this.fetcher.bytes(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
    if (bytes.length === length) return bytes;
    if (bytes.length >= offset + length) {
      this.whole.set(url, Promise.resolve(bytes));
      return bytes.subarray(offset, offset + length);
    }
    throw new Error(`${url}: the server sent ${bytes.length} bytes for a ${length}-byte slice`);
  }
}

/**
 * Reads the release whose manifest is at `manifestURL` into a folder the library loads as a drop. Throws when the
 * manifest is invalid or no profile is supported, saying why; a chart whose bytes do not match is left out.
 */
export async function readRegistryReleaseFiles(
  manifestURL: string,
  options: RegistryReleaseReadOptions = {},
): Promise<RegistryReleaseFiles> {
  const { signal } = options;
  const fetcher = createBemuseFetcher({
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.pageHref ? { pageHref: options.pageHref } : {}),
  });
  const parsed = parseBMSPackageManifest(
    await fetcher.bytes(manifestURL, { cache: 'no-cache', ...(signal === undefined ? {} : { signal }) }),
  );
  if (!parsed.ok) {
    const issues = parsed.issues.slice(0, 5).map((issue) => `${issue.code} ${issue.path || '/'}`);
    throw new Error(`the release manifest is not valid: ${issues.join(', ')}`);
  }
  const { manifest, manifestDigest } = parsed;
  const selection = selectManifestProfile(manifest, options.capabilities ?? PLAYER_RELEASE_CAPABILITIES);
  if (selection.profile === undefined) {
    const reasons = selection.unsupported.map(
      ({ profileId, missingCapabilities }) => `${profileId} needs ${missingCapabilities.join(', ')}`,
    );
    throw new Error(`no profile of the release is supported: ${reasons.join('; ')}`);
  }
  const profile = selection.profile;
  const folder = registryReleaseFolder(manifest);
  const resolved = resolveProfileFiles(manifest, profile, manifestURL);
  const bundles = new BundleReader(fetcher);
  const readVerified = async (file: ResolvedReleaseFile): Promise<Uint8Array> => {
    const bytes =
      file.range === undefined
        ? await fetcher.bytes(file.url)
        : await bundles.slice(file.url, file.range.offset, file.range.length);
    await verifyReleaseFileBytes(file, bytes);
    return bytes;
  };

  const files: BrowserDroppedFile[] = [];
  const skipped: RegistryReleaseFiles['skipped'] = [];
  const chartFingerprints = new Map<string, string>();
  const fingerprintBySource = new Map(manifest.charts.map((chart) => [chart.sourcePath, chart.chartFingerprint]));
  const added = new Set<string>();
  const charts = resolved.filter((file) => file.role === 'chart');
  const chartBytes = await Promise.all(
    charts.map(async (file) => {
      try {
        return await readVerified(file);
      } catch (error) {
        signal?.throwIfAborted();
        skipped.push({ path: file.path, reason: error instanceof Error ? error.message : String(error) });
        return undefined;
      }
    }),
  );
  charts.forEach((file, index) => {
    const bytes = chartBytes[index];
    if (bytes === undefined || added.has(file.path)) return;
    added.add(file.path);
    const relativePath = `${folder}/${file.path}`;
    files.push(new ReleaseFile(relativePath, async () => bytes));
    const fingerprint = fingerprintBySource.get(file.path);
    if (fingerprint !== undefined) chartFingerprints.set(relativePath, fingerprint);
  });
  for (const file of resolved) {
    if (file.role !== 'asset' || added.has(file.path)) continue;
    added.add(file.path);
    files.push(new ReleaseFile(`${folder}/${file.path}`, () => readVerified(file)));
  }
  return {
    manifest,
    manifestDigest,
    profileId: profile.id,
    folder,
    files,
    chartFingerprints,
    skipped,
    warnings: parsed.issues.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`),
  };
}

/**
 * The charts whose computed chart fingerprint differs from the manifest's: same bytes, but this player reads them
 * differently from the publisher's, so their records would not meet the publisher's rankings.
 */
export function releaseFingerprintMismatches(
  expected: ReadonlyMap<string, string>,
  charts: Iterable<{ chartPath: string; fingerprint: string | undefined }>,
): Array<{ chartPath: string; expected: string; actual: string | undefined }> {
  // The library may key a chart by its path inside the drop's source, so a path matches the end of an expected one.
  const entries = [...expected].map(([path, fingerprint]) => [path.toLowerCase(), fingerprint] as const);
  const mismatches: Array<{ chartPath: string; expected: string; actual: string | undefined }> = [];
  for (const { chartPath, fingerprint } of charts) {
    const lower = chartPath.toLowerCase();
    const want = entries.find(([path]) => path === lower || path.endsWith(`/${lower}`))?.[1];
    if (want !== undefined && want !== fingerprint) {
      mismatches.push({ chartPath, expected: want, actual: fingerprint });
    }
  }
  return mismatches;
}
