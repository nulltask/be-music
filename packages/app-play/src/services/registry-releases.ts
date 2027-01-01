import { checkExternalURL } from './external-url.ts';
// Reading a Be-Music Registry release into the library (docs/registry-spec.md §4, §12 step 2). The release's BMS
// Release Manifest is validated with `@be-music/registry-schema`, the player picks the profile it supports, and the
// profile's files become a dropped folder of deferred files: the charts are fetched as the release lists, the assets as
// a play opens them. Every file's bytes are checked against the manifest's SHA-256 (and a chart's against its MD5)
// before the player uses them, so a release never plays bytes other than the ones it published.
import { canDecodeOggOpus, type AudioProbeDecoder } from '@be-music/player-browser/audio';
import {
  DeferredDroppedFile,
  md5HexOfBytes,
  remoteDownloads,
  type BrowserDroppedFile,
} from '@be-music/player-browser/collection';
import {
  DEFAULT_MAX_DOCUMENT_BYTES,
  parseBMSReleaseManifest,
  resolveProfileFiles,
  selectManifestProfile,
  type BMSReleaseManifestV0,
  type ResolvedReleaseFile,
} from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { createBemuseFetcher, FetchStatusError, limitedFetch, type Fetch } from './bemuse-fetch.ts';

/**
 * Why a Registry release cannot be played: its manifest or a file does not match what it says (`invalid`), or the
 * player supports none of its profiles (`unsupported`), or web playback is no longer authorized (`taken-down`), or it
 * does not deliver the chart asked for (`not-found`).
 */
export class RegistryReleaseError extends Error {
  public override readonly name = 'RegistryReleaseError';

  public readonly kind: 'invalid' | 'unsupported' | 'taken-down' | 'not-found';

  public constructor(kind: RegistryReleaseError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

/**
 * The capabilities this player supports (`REQUIRED_CAPABILITIES` of the registry spec, §4.4) in a browser that decodes
 * everything; `playerReleaseCapabilities` takes out what this browser does not.
 */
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

let detectedCapabilities: Promise<ReadonlySet<string>> | undefined;

/**
 * The capabilities of this player in this browser: `PLAYER_RELEASE_CAPABILITIES` without `audio-opus` where Ogg Opus
 * does not decode, so such a browser plays a release's profile of original sounds instead (registry spec §4.5). Found
 * once per page.
 */
export function playerReleaseCapabilities(decode?: AudioProbeDecoder): Promise<ReadonlySet<string>> {
  const detect = async (): Promise<ReadonlySet<string>> => {
    const capabilities = new Set(PLAYER_RELEASE_CAPABILITIES);
    if (!(await (decode === undefined ? canDecodeOggOpus() : canDecodeOggOpus(decode)))) {
      capabilities.delete('audio-opus');
    }
    return capabilities;
  };
  if (decode !== undefined) return detect();
  detectedCapabilities ??= detect();
  return detectedCapabilities;
}

/** The folder Registry releases sit in, as the select screen names it. */
export const REGISTRY_RELEASES_FOLDER = 'Be-Music Registry';

export interface RegistryReleaseFiles {
  manifest: BMSReleaseManifestV0;
  manifestDigest: string;
  /** The profile the player plays. */
  profileId: string;
  /** The release's folder in the library, without a trailing `/`. */
  folder: string;
  files: BrowserDroppedFile[];
  /** The chart fingerprint each chart file should have, by its library path. */
  chartFingerprints: Map<string, string>;
  /** Charts left out, with why: they could not be read, or their bytes did not match the manifest. */
  skipped: Array<{ path: string; reason: string }>;
  /** Warnings the manifest validation gave (an asset a profile does not map, …). */
  warnings: string[];
}

export interface RegistryReleaseReadOptions {
  fetch?: Fetch;
  pageHref?: string;
  /** The capabilities to pick a profile with; by default what this browser decodes (`playerReleaseCapabilities`). */
  capabilities?: ReadonlySet<string>;
  chartIds?: readonly string[];
  /**
   * Set for a play link, which opens on one chart: the one named, or without `chartId` the release's first. The read
   * then throws where that chart cannot be opened, rather than leave it out for another to be opened in its place.
   */
  opening?: { readonly chartId?: string };
  expectedRelease?: Pick<BMSReleaseManifestV0, 'issuer' | 'releaseId'> & { manifestDigest: string };
  signal?: AbortSignal;
  /** Told how many of the release's chart files are read, of how many, as each one is. */
  onChartRead?: (read: number, total: number) => void;
}

/** A file read when the library opens it, keeping nothing (as `bemuse-servers.ts`'s remote files). */
class ReleaseFile extends DeferredDroppedFile {
  private readonly read: () => Promise<Uint8Array>;

  constructor(relativePath: string, read: () => Promise<Uint8Array>, remoteSize?: number) {
    const name = relativePath.split('/').at(-1) ?? relativePath;
    super({ name, file: () => undefined }, relativePath, remoteSize);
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
export function registryReleaseFolder(manifest: {
  releaseId: string;
  track: { artist: string; title: string };
}): string {
  const name = `${manifest.track.artist} - ${manifest.track.title}`;
  return `${REGISTRY_RELEASES_FOLDER}/${pathSegment(name)} [${manifest.releaseId.slice(-8)}]`;
}

/** Throws unless `bytes` are the file the manifest describes. */
export async function verifyReleaseFileBytes(file: ResolvedReleaseFile, bytes: Uint8Array): Promise<void> {
  if (bytes.length !== file.size) {
    throw new RegistryReleaseError('invalid', `${file.path}: expected ${file.size} bytes, got ${bytes.length}`);
  }
  const sha256 = await sha256HexAsync(bytes);
  if (sha256 !== file.sha256) {
    throw new RegistryReleaseError('invalid', `${file.path}: SHA-256 does not match the manifest`);
  }
  if (file.md5 !== undefined && md5HexOfBytes(bytes) !== file.md5) {
    throw new RegistryReleaseError('invalid', `${file.path}: MD5 does not match the manifest`);
  }
}

/** How long a fetched bundle is kept after its last slice was read: a play opens its files in one burst. */
export const BUNDLE_KEEP_MS = 30_000;

/**
 * Reads bundle slices. The first slice of a bundle fetches the bundle whole, and the slices asked for meanwhile and
 * soon after are cut from those bytes: a release of a thousand keysounds costs a request per bundle instead of one per
 * sound (docs/registry-spec.md §4.5). A bundle is dropped once no slice was read for `BUNDLE_KEEP_MS`, and a failed
 * fetch at once, so the next slice tries again.
 */
export class BundleReader {
  private readonly whole = new Map<string, { bytes: Promise<Uint8Array>; drop?: ReturnType<typeof setTimeout> }>();
  private readonly fetchBytes: (url: string) => Promise<Uint8Array>;
  private readonly keepMs: number;

  constructor(fetchBytes: (url: string) => Promise<Uint8Array>, keepMs = BUNDLE_KEEP_MS) {
    this.fetchBytes = fetchBytes;
    this.keepMs = keepMs;
  }

  async slice(url: string, offset: number, length: number): Promise<Uint8Array> {
    let kept = this.whole.get(url);
    if (kept === undefined) {
      const fetched = { bytes: this.fetchBytes(url) };
      kept = fetched;
      this.whole.set(url, kept);
      fetched.bytes.catch(() => {
        if (this.whole.get(url) === fetched) this.whole.delete(url);
      });
    }
    const entry = kept;
    const bytes = await entry.bytes;
    clearTimeout(entry.drop);
    entry.drop = setTimeout(() => {
      if (this.whole.get(url) === entry) this.whole.delete(url);
    }, this.keepMs);
    if (bytes.length < offset + length) {
      throw new Error(`${url}: the bundle has ${bytes.length} bytes, too few for a slice ending at ${offset + length}`);
    }
    return bytes.subarray(offset, offset + length);
  }
}

/**
 * How a release's file is read: `whole` where it is a file of its own, `range` for a slice worth a request of its own,
 * and `bundle` for one cut from its bundle, which is fetched once for all.
 */
export type ReleaseFileRead = 'whole' | 'range' | 'bundle';

/**
 * How each file of a release is read. Where one chart is opened (`oneChart`), the only slice of a bundle that chart
 * needs is read alone when it is at most a quarter of the bundle: it costs one request either way.
 */
export function planReleaseReads<T extends Pick<ResolvedReleaseFile, 'url' | 'range'>>(
  files: readonly T[],
  bundleSizes: ReadonlyMap<string, number>,
  oneChart: boolean,
): (file: T) => ReleaseFileRead {
  const slices = new Map<string, number>();
  if (oneChart) {
    for (const file of files) if (file.range !== undefined) slices.set(file.url, (slices.get(file.url) ?? 0) + 1);
  }
  return ({ url, range }) => {
    if (range === undefined) return 'whole';
    return slices.get(url) === 1 && range.length * 4 <= (bundleSizes.get(url) ?? 0) ? 'range' : 'bundle';
  };
}

/** Throws unless the manifest is that of the catalog's release. */
function requireExpectedRelease(
  manifest: BMSReleaseManifestV0,
  manifestDigest: string,
  expected: RegistryReleaseReadOptions['expectedRelease'],
): void {
  if (
    expected !== undefined &&
    (expected.issuer !== manifest.issuer ||
      expected.releaseId !== manifest.releaseId ||
      expected.manifestDigest !== manifestDigest)
  )
    throw new RegistryReleaseError('invalid', 'The manifest does not match the catalog release.');
}

/** The profile a player of these capabilities plays. Throws, saying what each profile needs, when it plays none. */
function requireSupportedProfile(
  manifest: BMSReleaseManifestV0,
  capabilities: ReadonlySet<string>,
  chartIds: readonly string[] | undefined,
) {
  const selection = selectManifestProfile(manifest, capabilities, chartIds?.length === 1 ? chartIds[0] : undefined);
  if (selection.profile !== undefined) return selection.profile;
  const reasons = selection.unsupported.map(
    ({ profileId, missingCapabilities }) => `${profileId} needs ${missingCapabilities.join(', ')}`,
  );
  throw new RegistryReleaseError('unsupported', `no profile of the release is supported: ${reasons.join('; ')}`);
}

/**
 * The charts to read for a link to `chartId`: all of the profile a player of these capabilities plays (`undefined`), or
 * that chart alone where the profile does not deliver it, or no profile can be played whole. Throws when none delivers it.
 */
function linkedChartIds(
  manifest: BMSReleaseManifestV0,
  capabilities: ReadonlySet<string>,
  chartId: string | undefined,
): readonly string[] | undefined {
  if (chartId === undefined) return undefined;
  if (!manifest.profiles.some((profile) => profile.chartIds.includes(chartId)))
    throw new RegistryReleaseError('not-found', `the release does not deliver chart ${chartId}`);
  const { profile } = selectManifestProfile(manifest, capabilities);
  return profile?.chartIds.includes(chartId) === true ? undefined : [chartId];
}

/**
 * Throws why the chart a link opens on could not be read (`errors`, by path), when it could not. Without `chartId` the
 * link opens on the first chart there is, so one whose file is gone or is not the published one is passed over, as long
 * as another was read; one that may be there on another try is not.
 */
function requireOpenedChart(
  manifest: BMSReleaseManifestV0,
  charts: readonly ResolvedReleaseFile[],
  errors: ReadonlyMap<string, unknown>,
  chartId: string | undefined,
): void {
  const read = new Set(charts.map(({ path }) => path));
  const opened = manifest.charts.find((chart) =>
    chartId === undefined ? read.has(chart.sourcePath) : chart.chartId === chartId,
  );
  if (opened === undefined || !errors.has(opened.sourcePath)) return;
  const error = errors.get(opened.sourcePath);
  const lasting =
    error instanceof RegistryReleaseError ||
    (error instanceof FetchStatusError && (error.status === 404 || error.status === 410));
  if (chartId !== undefined || !lasting || errors.size === read.size) throw error;
}

function requireWebPlayback(manifest: BMSReleaseManifestV0): void {
  if (!manifest.rights.webPlayback)
    throw new RegistryReleaseError('taken-down', 'The publisher does not allow web playback.');
}

/** What the play dialog shows of a release before it loads its files: the manifest's track and who issued it. */
export interface RegistryReleaseSummary {
  releaseId: string;
  distributionId: string;
  charts: BMSReleaseManifestV0['charts'];
  manifestURL: string;
  issuer: string;
  trackId: string;
  title: string;
  artist: string;
  manifest: BMSReleaseManifestV0;
  manifestDigest: string;
}

async function readManifest(
  manifestURL: string,
  options: Pick<RegistryReleaseReadOptions, 'fetch' | 'pageHref' | 'signal'>,
) {
  if (!checkExternalURL(manifestURL).ok) throw new RegistryReleaseError('invalid', 'Invalid release URL.');
  const fetcher = createBemuseFetcher({
    fetch: limitedFetch(options.fetch ?? fetch, { maxBytes: DEFAULT_MAX_DOCUMENT_BYTES }),
    ...(options.pageHref ? { pageHref: options.pageHref } : {}),
    proxiedOrigins: { has: () => false, add: () => undefined },
  });
  return parseBMSReleaseManifest(
    await fetcher.bytes(manifestURL, {
      cache: 'no-cache',
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    }),
  );
}

/** Reads only the manifest at `manifestURL`, as {@link readRegistryReleaseFiles} does first. */
export async function readRegistryReleaseSummary(
  manifestURL: string,
  options: Pick<RegistryReleaseReadOptions, 'fetch' | 'pageHref' | 'signal'> = {},
): Promise<RegistryReleaseSummary> {
  const parsed = await readManifest(manifestURL, options);
  if (!parsed.ok) throw new RegistryReleaseError('invalid', 'the release manifest is not valid');
  const { manifest, manifestDigest } = parsed;
  requireWebPlayback(manifest);
  return {
    manifestURL,
    releaseId: manifest.releaseId,
    distributionId: manifest.distributionId,
    charts: manifest.charts,
    issuer: manifest.issuer,
    trackId: manifest.trackId,
    title: manifest.track.title,
    artist: manifest.track.artist,
    manifest,
    manifestDigest,
  };
}

/**
 * Reads the release whose manifest is at `manifestURL` into a folder the library loads as a drop. Throws when the
 * manifest is invalid or no profile is supported, saying why; a chart that cannot be read, or whose bytes do not match,
 * is left out, unless it is the one a link opens on (`opening`).
 */
export async function readRegistryReleaseFiles(
  manifestURL: string,
  options: RegistryReleaseReadOptions = {},
): Promise<RegistryReleaseFiles> {
  const { signal } = options;
  const parsed = await readManifest(manifestURL, options);
  const fetcher = createBemuseFetcher({
    fetch: (url, init) =>
      (options.fetch ?? fetch)(url, { ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }),
    ...(options.pageHref ? { pageHref: options.pageHref } : {}),
    // A Registry lets other sites read it, so every read goes to it first: one failed request must not send a
    // release's megabytes through the player's proxy from then on, as it does for a server without CORS headers.
    proxiedOrigins: { has: () => false, add: () => undefined },
  });
  if (!parsed.ok) {
    const issues = parsed.issues.slice(0, 5).map((issue) => `${issue.code} ${issue.path || '/'}`);
    throw new RegistryReleaseError('invalid', `the release manifest is not valid: ${issues.join(', ')}`);
  }
  const { manifest, manifestDigest } = parsed;
  requireExpectedRelease(manifest, manifestDigest, options.expectedRelease);
  requireWebPlayback(manifest);
  const capabilities = options.capabilities ?? (await playerReleaseCapabilities());
  const chartIds = options.chartIds ?? linkedChartIds(manifest, capabilities, options.opening?.chartId);
  const profile = requireSupportedProfile(manifest, capabilities, chartIds);
  const folder = registryReleaseFolder(manifest);
  const resolved = resolveProfileFiles(manifest, profile, manifestURL, chartIds);
  if (resolved.some((file) => !checkExternalURL(file.url).ok))
    throw new RegistryReleaseError('invalid', 'Invalid release file URL.');
  // What arrives is counted for the play's Now Loading (`remoteDownloads`), which follows the assets it waits for.
  const downloaded = (count: number): void => remoteDownloads.add(count);
  const bundles = new BundleReader((url) => fetcher.bytes(url, undefined, downloaded));
  const bundleSizes = new Map(
    (profile.bundles ?? []).map(({ blob }) => [new URL(blob.url, manifestURL).href, blob.size]),
  );
  const wayOf = planReleaseReads(resolved, bundleSizes, chartIds?.length === 1);
  const readVerified = async (file: ResolvedReleaseFile): Promise<Uint8Array> => {
    const { range, url } = file;
    const way = wayOf(file);
    let bytes: Uint8Array;
    if (range === undefined || way === 'whole') {
      bytes = await fetcher.bytes(
        url,
        file.role === 'chart' && signal !== undefined ? { signal } : undefined,
        file.role === 'asset' ? downloaded : undefined,
      );
    } else if (way === 'range') {
      const end = range.offset + range.length;
      const body = await fetcher.bytes(url, { headers: { range: `bytes=${range.offset}-${end - 1}` } }, downloaded);
      bytes = body.byteLength === bundleSizes.get(url) ? body.subarray(range.offset, end) : body;
    } else {
      bytes = await bundles.slice(url, range.offset, range.length);
    }
    await verifyReleaseFileBytes(file, bytes);
    return bytes;
  };

  const files: BrowserDroppedFile[] = [];
  const errors = new Map<string, unknown>();
  const chartFingerprints = new Map<string, string>();
  const fingerprintBySource = new Map(manifest.charts.map((chart) => [chart.sourcePath, chart.chartFingerprint]));
  const added = new Set<string>();
  const charts = resolved.filter((file) => file.role === 'chart');
  let read = 0;
  const chartBytes = await Promise.all(
    charts.map(async (file) => {
      try {
        return await readVerified(file);
      } catch (error) {
        signal?.throwIfAborted();
        errors.set(file.path, error);
        return undefined;
      } finally {
        options.onChartRead?.(++read, charts.length);
      }
    }),
  );
  if (options.opening !== undefined) requireOpenedChart(manifest, charts, errors, options.opening.chartId);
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
    files.push(new ReleaseFile(`${folder}/${file.path}`, () => readVerified(file), file.size));
  }
  return {
    manifest,
    manifestDigest,
    profileId: profile.id,
    folder,
    files,
    chartFingerprints,
    skipped: [...errors].map(([path, error]) => ({
      path,
      reason: error instanceof Error ? error.message : String(error),
    })),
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
  // The library may key a chart by its path inside the drop's source, so a path matches the end of an expected one, the
  // first of several.
  const byEnd = new Map<string, string>();
  for (const [path, fingerprint] of expected) {
    const lower = path.toLowerCase();
    for (let start = 0; ;) {
      const end = lower.slice(start);
      if (!byEnd.has(end)) byEnd.set(end, fingerprint);
      const slash = lower.indexOf('/', start);
      if (slash < 0) break;
      start = slash + 1;
    }
  }
  const mismatches: Array<{ chartPath: string; expected: string; actual: string | undefined }> = [];
  for (const { chartPath, fingerprint } of charts) {
    const want = byEnd.get(chartPath.toLowerCase());
    if (want !== undefined && want !== fingerprint) {
      mismatches.push({ chartPath, expected: want, actual: fingerprint });
    }
  }
  return mismatches;
}
