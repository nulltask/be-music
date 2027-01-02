import {
  MANIFEST_SCHEMA_VERSION,
  validateBMSReleaseManifest,
  type AssetMapping,
  type BlobDescriptor,
  type BMSReleaseManifestV0,
  type Chart,
  type FileRole,
  type Profile,
  type Rights,
  type SourceFile,
} from '@be-music/registry-schema';
import type { ScanReport } from '../scan/analyze.ts';

/**
 * The recipe of a profile that delivers the original assets as they are, when the draft does not allow downloading the
 * originals: it converts nothing. It is the profile every browser plays, beside the converted ones
 * (docs/registry-spec.md sections 4.5 and 5.3).
 */
export const PASSTHROUGH_RECIPE = { recipeId: 'passthrough-0', toolchain: 'none', parameters: {} } as const;

const MEDIA_TYPES: Record<string, string> = {
  bms: 'text/plain',
  bme: 'text/plain',
  bml: 'text/plain',
  pms: 'text/plain',
  mbm: 'text/plain',
  bmc: 'text/plain',
  bmd: 'text/plain',
  lrx: 'application/octet-stream',
  n2s: 'application/octet-stream',
  bmson: 'application/json',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  m1v: 'video/mpeg',
  m2v: 'video/mpeg',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  txt: 'text/plain',
  md: 'text/markdown',
};

/** The media type delivery serves a file as, from its extension; never an executable type (section 10). */
export function mediaTypeOf(path: string): string {
  const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
  return MEDIA_TYPES[extension] ?? 'application/octet-stream';
}

const README = /(^|\/)readme(\.[a-z]+)?$/i;

/** The URL of a blob, relative to the manifest: the release's own delivery path (section 4.6). */
export const blobURL = (sha256: string) => `files/${sha256}`;

export interface ManifestInput {
  issuer: string;
  distributionId: string;
  trackId: string;
  releaseId: string;
  revision: number;
  publishedAt: string;
  publisher: { id: string; kind: 'artist' | 'team'; name: string };
  track: { title: string; artist: string; genre?: string };
  rights: Rights;
  report: ScanReport;
  /** The chart ID of each chart path; a chart without one is not described. */
  chartIds: ReadonlyMap<string, string>;
  /** The Bemuse export, when one was made: its song manifest, relative to this one, and the charts it holds. */
  bemuse?: { manifestURL: string; chartIds: string[] };
  /** The ZIP of the original files, when they may be downloaded (`distributions.originalArchive`). */
  originalArchive?: BlobDescriptor;
  /** The ZIP of the download profile's files (`distributions.compactArchive`). */
  compactArchive?: BlobDescriptor;
  /**
   * The preview made for charts that name none (`release-preview.ts`). Without one, such a chart takes the first
   * preview another chart names.
   */
  preview?: DeliveredFile;
  /** The profiles to write, in the order a player tries them; without any, the one `defaultProfilePlan` gives. */
  profiles?: readonly ProfilePlan[];
}

/** A file a profile delivers in place of a source file. */
export interface DeliveredFile {
  sha256: string;
  size: number;
  mediaType: string;
}

/** A delivery profile before its assets are laid out (section 4.5). */
export interface ProfilePlan {
  id: string;
  kind: Profile['kind'];
  /** The capabilities its converted files need, beside those of its charts. */
  capabilities?: readonly string[];
  conversion?: NonNullable<Profile['conversion']>;
  /** The file delivered in place of a source file, by the source's SHA-256; any other source is delivered as it is. */
  converted?: ReadonlyMap<string, DeliveredFile>;
  /** The bundles stored for the profile's small assets; an asset in none is a blob of its own. */
  bundles?: readonly PreparedBundle[];
}

/**
 * The profile of a draft nothing was converted for: `native-original` when the originals may be downloaded, otherwise
 * `native-web` passing the original assets through.
 */
export function defaultProfilePlan(rights: Pick<Rights, 'originalDownload'>): ProfilePlan {
  return rights.originalDownload
    ? { id: 'native-original', kind: 'original' }
    : { id: 'native-web', kind: 'optimized', conversion: { ...PASSTHROUGH_RECIPE, parameters: {} } };
}

/** A stored bundle: the blob that holds it, and where each file it holds starts, by the delivered file's SHA-256. */
export interface PreparedBundle {
  id: string;
  sha256: string;
  size: number;
  offsets: ReadonlyMap<string, number>;
}

/** The media type of a bundle blob: plain concatenated bytes. */
export const BUNDLE_MEDIA_TYPE = 'application/octet-stream';
/** The largest file a bundle holds: a larger one costs more to fetch than its own request does. */
export const BUNDLE_FILE_MAX_BYTES = 1024 * 1024;
/** The most bytes of one bundle: a player fetches it whole, and the prepare job builds it in memory. */
export const BUNDLE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Groups a profile's small assets into bundles (section 4.5): a release of a thousand keysounds otherwise costs a
 * thousand requests, and the requests, not the bytes, are what a play waits for. Files keep the order given, so those
 * of one directory share a bundle; a file listed twice is held once; a group of one stays a blob of its own.
 */
export function planBundles(
  files: readonly { sha256: string; size: number }[],
  limits: { fileMaxBytes: number; bundleMaxBytes: number } = {
    fileMaxBytes: BUNDLE_FILE_MAX_BYTES,
    bundleMaxBytes: BUNDLE_MAX_BYTES,
  },
): { sha256: string; size: number }[][] {
  return groupSmallFiles(files, limits);
}

/**
 * The bundles of `files` that a profile still has when it delivers other files in place of those `replaced` names:
 * the ones `planBundles` closes before it reaches the first such file. Whatever takes that file's place has another
 * size, so the bundle it would be in and every later one come out differently. Without a replaced file these are the
 * bundles of `planBundles`.
 */
export function planBundlesBeforeReplaced(
  files: readonly { sha256: string; size: number }[],
  replaced: (index: number) => boolean,
  limits: { fileMaxBytes: number; bundleMaxBytes: number } = {
    fileMaxBytes: BUNDLE_FILE_MAX_BYTES,
    bundleMaxBytes: BUNDLE_MAX_BYTES,
  },
): { sha256: string; size: number }[][] {
  return groupSmallFiles(files, limits, replaced);
}

function groupSmallFiles(
  files: readonly { sha256: string; size: number }[],
  limits: { fileMaxBytes: number; bundleMaxBytes: number },
  stop?: (index: number) => boolean,
): { sha256: string; size: number }[][] {
  const groups: { sha256: string; size: number }[][] = [];
  const seen = new Set<string>();
  let group: { sha256: string; size: number }[] = [];
  let bytes = 0;
  for (const [index, { sha256, size }] of files.entries()) {
    // The group still open would hold or end at this file: only the groups closed so far are sure.
    if (stop?.(index) === true) return groups.filter((files) => files.length > 1);
    if (size === 0 || size > limits.fileMaxBytes || seen.has(sha256)) continue;
    seen.add(sha256);
    if (bytes + size > limits.bundleMaxBytes) {
      groups.push(group);
      group = [];
      bytes = 0;
    }
    group.push({ sha256, size });
    bytes += size;
  }
  groups.push(group);
  return groups.filter((files) => files.length > 1);
}

/** The ID of the `index`th bundle of a profile. */
export const bundleId = (index: number) => `bundle-${String(index + 1).padStart(4, '0')}`;

export interface PreparedManifest {
  manifest: BMSReleaseManifestV0;
  /** Charts no profile delivers, and why (section 4.4). */
  excludedCharts: { path: string; reason: 'unresolved-assets' }[];
}

export class ManifestProblem extends Error {
  readonly issues: readonly string[];
  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.issues = issues;
  }
}

/**
 * The numeric selection metadata of a scanned chart.
 */
export function selectionStats(chart: Pick<ScanReport['charts'][number], 'bpm' | 'stats'>) {
  return {
    ...(Number.isFinite(chart.bpm) && chart.bpm !== 0
      ? {
          bpm: {
            initial: Math.abs(chart.bpm),
            min: chart.stats !== undefined && chart.stats.bpmMin > 0 ? chart.stats.bpmMin : Math.abs(chart.bpm),
            max: chart.stats !== undefined && chart.stats.bpmMax > 0 ? chart.stats.bpmMax : Math.abs(chart.bpm),
          },
        }
      : {}),
    ...(chart.stats === undefined
      ? {}
      : {
          durationMs: Math.min(Number.MAX_SAFE_INTEGER, Math.round(chart.stats.durationSeconds * 1000)),
          noteCount: { value: chart.stats.notes, algorithm: chart.stats.noteCountAlgorithm },
        }),
  };
}

/** Whether a chart is delivered, and how many sounds it misses when it is because its author accepted that. */
function resolutionOf({ resolutionComplete, missingAudio }: ScanReport['charts'][number]) {
  return {
    resolutionComplete,
    ...(resolutionComplete && missingAudio.length > 0 ? { missingSoundCount: missingAudio.length } : {}),
  };
}

/**
 * The manifest of a prepared draft (docs/registry-spec.md section 4). Every file of the scan is a source file. The
 * charts are delivered by each of `input.profiles`, which map a source file to its converted file or to itself. A chart
 * whose sounds did not all resolve is described but delivered by no profile. Throws `ManifestProblem` when there is nothing to publish or the
 * result does not validate: neither gets better by trying again.
 */
export function buildManifest(input: ManifestInput): PreparedManifest {
  const { report, rights } = input;
  if (!rights.webPlayback) {
    throw new ManifestProblem('Allow playing in the browser: a release without it can be played nowhere.');
  }
  const byPath = new Map(report.files.map((file) => [file.path, file]));
  const inherited = (path: string) =>
    Object.hasOwn(report.inherited?.assets ?? {}, path) ? report.inherited?.assets[path] : undefined;
  const plans = input.profiles ?? [defaultProfilePlan(rights)];
  const media = (path: string | undefined, type: 'audio' | 'image'): BlobDescriptor | undefined => {
    if (path === undefined) return undefined;
    const source = byPath.get(path);
    if (source === undefined || inherited(path) !== undefined) return undefined;
    const plan = plans.find((plan) => type === 'image' || !plan.capabilities?.includes('audio-opus'));
    if (plan === undefined) return undefined;
    const file = plan.converted?.get(source.sha256) ?? {
      sha256: source.sha256,
      size: source.size,
      mediaType: mediaTypeOf(path),
    };
    return file.mediaType.startsWith(`${type}/`) ? { ...file, url: blobURL(file.sha256) } : undefined;
  };
  const charts: Chart[] = [];
  const excludedCharts: PreparedManifest['excludedCharts'] = [];
  for (const chart of report.charts) {
    const chartId = input.chartIds.get(chart.path);
    if (chartId === undefined) continue;
    const preview = chart.resolutionComplete ? media(chart.previewPath, 'audio') : undefined;
    const banner = chart.resolutionComplete ? media(chart.bannerPath, 'image') : undefined;
    charts.push({
      chartId,
      format: chart.format,
      sourcePath: chart.path,
      sha256: chart.sha256,
      md5: chart.md5,
      chartFingerprint: chart.chartFingerprint,
      encoding: chart.encoding,
      mode: chart.mode as Chart['mode'],
      title: chart.title,
      ...(chart.subtitle === undefined ? {} : { subtitle: chart.subtitle }),
      ...(chart.artist === undefined ? {} : { artist: chart.artist }),
      ...(chart.difficulty === undefined ? {} : { difficulty: chart.difficulty }),
      ...(chart.level === undefined ? {} : { level: chart.level }),
      ...selectionStats(chart),
      features: chart.features,
      requiredCapabilities: chart.requiredCapabilities,
      assetRefs: chart.assetRefs,
      ...resolutionOf(chart),
      ...(preview === undefined && banner === undefined
        ? {}
        : {
            presentation: {
              ...(preview === undefined ? {} : { preview }),
              ...(banner === undefined ? {} : { banner }),
            },
          }),
    });
    if (!chart.resolutionComplete) excludedCharts.push({ path: chart.path, reason: 'unresolved-assets' });
  }
  const delivered = charts.filter((chart) => chart.resolutionComplete);
  if (delivered.length === 0)
    throw new ManifestProblem('No chart has all of its sounds; fix the files and scan again.');
  const chartPaths = new Set(charts.map((chart) => chart.sourcePath));
  const sourceFiles: SourceFile[] = report.files.map((file) => {
    const role: FileRole = file.role === 'other' && README.test(file.path) ? 'readme' : file.role;
    // A chart's own file always has a URL; any other only when the originals may be downloaded (section 4.4).
    const url =
      (rights.originalDownload || chartPaths.has(file.path)) && inherited(file.path) === undefined
        ? { url: blobURL(file.sha256) }
        : {};
    return { path: file.path, role, sha256: file.sha256, size: file.size, mediaType: mediaTypeOf(file.path), ...url };
  });
  const assetPaths = [...new Set(delivered.flatMap((chart) => chart.assetRefs))].sort();
  const chartCapabilities = delivered.flatMap((chart) => chart.requiredCapabilities);
  const profileOf = (plan: ProfilePlan): Profile => {
    const bundles = plan.bundles ?? [];
    const asset = (sourcePath: string): AssetMapping => {
      const borrowed = inherited(sourcePath);
      if (borrowed !== undefined) return borrowed;
      const source = byPath.get(sourcePath)!;
      const converted = plan.converted?.get(source.sha256);
      const file = converted ?? { sha256: source.sha256, size: source.size, mediaType: mediaTypeOf(sourcePath) };
      const bundle = bundles.find((candidate) => candidate.offsets.has(file.sha256));
      if (bundle === undefined) return { sourcePath, blob: { ...file, url: blobURL(file.sha256) } };
      return {
        sourcePath,
        bundleSlice: {
          bundleId: bundle.id,
          offset: bundle.offsets.get(file.sha256)!,
          length: file.size,
          sha256: file.sha256,
          mediaType: file.mediaType,
        },
      };
    };
    const inheritedCapabilities = report.inherited?.capabilities ?? [];
    const borrowedCapabilities = (paths: readonly string[]) =>
      paths.some((path) => inherited(path) !== undefined) ? inheritedCapabilities : [];
    const assets = assetPaths.map(asset);
    const usedBundles = new Set(
      assets.flatMap(({ bundleSlice }) => (bundleSlice === undefined ? [] : [bundleSlice.bundleId])),
    );
    const borrowedBundles = (report.inherited?.bundles ?? []).filter(({ id }) => usedBundles.has(id));
    return {
      id: plan.id,
      kind:
        borrowedCapabilities(assetPaths).length > 0 ||
        assets.some(({ sourcePath }) => inherited(sourcePath) !== undefined)
          ? 'optimized'
          : plan.kind,
      chartIds: delivered.map((chart) => chart.chartId),
      requiredCapabilities: [
        ...new Set([...chartCapabilities, ...(plan.capabilities ?? []), ...borrowedCapabilities(assetPaths)]),
      ].sort(),
      chartCapabilities: Object.fromEntries(
        delivered.map((chart) => {
          const required = new Set(plan.capabilities);
          // Opus is declared for this chart only when one of its files used the Opus plan's conversion.
          if (
            !chart.assetRefs.some((path) => {
              const file = plan.converted?.get(byPath.get(path)!.sha256);
              return file?.mediaType === 'audio/ogg';
            })
          )
            required.delete('audio-opus');
          for (const path of chart.assetRefs) {
            const source = byPath.get(path)!;
            const mediaType = plan.converted?.get(source.sha256)?.mediaType ?? mediaTypeOf(path);
            if (mediaType === 'video/webm') required.add('video-webm');
            if (mediaType === 'video/mp4') required.add('video-mp4');
          }
          return [chart.chartId, [...new Set([...required, ...borrowedCapabilities(chart.assetRefs)])].sort()];
        }),
      ),
      assets,
      ...(bundles.length + borrowedBundles.length === 0
        ? {}
        : {
            bundles: [
              ...borrowedBundles,
              ...bundles.map(({ id, sha256, size }) => ({
                id,
                blob: { sha256, size, mediaType: BUNDLE_MEDIA_TYPE, url: blobURL(sha256) },
              })),
            ],
          }),
      ...(plan.conversion === undefined ? {} : { conversion: plan.conversion }),
    };
  };
  const profiles = plans.map(profileOf);
  const readme = sourceFiles.find((file) => file.role === 'readme');
  const preview = releasePreview(delivered, input.preview);
  const bemuse =
    input.bemuse === undefined || input.bemuse.chartIds.length === 0
      ? undefined
      : { manifestURL: input.bemuse.manifestURL, chartIds: input.bemuse.chartIds };
  const distributions =
    bemuse === undefined && input.originalArchive === undefined && input.compactArchive === undefined
      ? undefined
      : {
          ...(input.originalArchive === undefined ? {} : { originalArchive: input.originalArchive }),
          ...(input.compactArchive === undefined ? {} : { compactArchive: input.compactArchive }),
          ...(bemuse === undefined ? {} : { bemuse }),
        };
  const manifest: BMSReleaseManifestV0 = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    issuer: input.issuer,
    distributionId: input.distributionId,
    trackId: input.trackId,
    releaseId: input.releaseId,
    revision: input.revision,
    publishedAt: input.publishedAt,
    publisher: input.publisher,
    track: {
      title: input.track.title,
      artist: input.track.artist,
      ...(input.track.genre === undefined ? {} : { genre: input.track.genre }),
      credits: [],
    },
    rights,
    sourceFiles,
    charts,
    profiles,
    ...(distributions === undefined ? {} : { distributions }),
    ...(readme === undefined && preview === undefined
      ? {}
      : {
          presentation: {
            ...(preview === undefined ? {} : { preview }),
            ...(readme === undefined ? {} : { readmePath: readme.path }),
          },
        }),
  };
  const result = validateBMSReleaseManifest(manifest);
  if (!result.ok) {
    throw new ManifestProblem(
      'The prepared manifest does not validate.',
      result.issues.map((issue) => `${issue.path} ${issue.message}`),
    );
  }
  return { manifest, excludedCharts };
}

/**
 * The preview of a release for its charts that name none: the one another chart names, or else the one `made` for
 * them. Undefined when every chart has its own.
 */
function releasePreview(delivered: readonly Chart[], made: DeliveredFile | undefined): BlobDescriptor | undefined {
  if (delivered.every((chart) => chart.presentation?.preview !== undefined)) return undefined;
  const named = delivered.find((chart) => chart.presentation?.preview !== undefined)?.presentation?.preview;
  return named ?? (made === undefined ? undefined : { ...made, url: blobURL(made.sha256) });
}

/** What the charts share of a name, for a track the author left unnamed: the first chart's value. */
export function trackDefaults(report: ScanReport): { title: string; artist: string; genre?: string } {
  const first = report.charts[0];
  return {
    title: first?.title ?? '',
    artist: first?.artist ?? '',
    ...(first?.genre === undefined ? {} : { genre: first.genre }),
  };
}
