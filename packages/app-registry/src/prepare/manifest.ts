import {
  validateBMSPackageManifest,
  type BMSPackageManifestV1,
  type BlobDescriptor,
  type Chart,
  type FileRole,
  type Profile,
  type Rights,
  type SourceFile,
} from '@be-music/registry-schema';
import type { ScanReport } from '../scan/analyze.ts';

/** The manifest version the Registry writes. */
export const MANIFEST_SCHEMA_VERSION = '1.0.0';

/**
 * The profile of original assets delivered as they are, when the draft does not allow downloading the originals: its
 * assets are the original files, under a recipe that converts nothing. The conversion Container replaces it with an
 * optimized recipe (docs/registry-spec.md sections 4.5 and 5.3).
 */
export const PASSTHROUGH_RECIPE = { recipeId: 'passthrough-1', toolchain: 'none', parameters: {} } as const;

const MEDIA_TYPES: Record<string, string> = {
  bms: 'text/plain',
  bme: 'text/plain',
  bml: 'text/plain',
  pms: 'text/plain',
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
  publisher: { id: string; kind: 'artist' | 'organization'; name: string };
  track: { title: string; artist: string; genre?: string };
  rights: Rights;
  report: ScanReport;
  /** The chart ID of each chart path; a chart without one is not described. */
  chartIds: ReadonlyMap<string, string>;
  /** The Bemuse export, when one was made: its song manifest, relative to this one, and the charts it holds. */
  bemuse?: { manifestURL: string; chartIds: string[] };
}

export interface PreparedManifest {
  manifest: BMSPackageManifestV1;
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
 * The manifest of a prepared draft (docs/registry-spec.md section 4). Every file of the scan is a source file. The
 * charts are delivered by `native-original` when the originals may be downloaded, otherwise by `native-web`, which
 * passes the original assets through until the conversion Container exists. A chart whose sounds did not all
 * resolve is described but delivered by no profile. Throws `ManifestProblem` when there is nothing to publish or the
 * result does not validate: neither gets better by trying again.
 */
export function buildManifest(input: ManifestInput): PreparedManifest {
  const { report, rights } = input;
  if (!rights.webPlayback) {
    throw new ManifestProblem('Allow playing in the browser: a release without it can be played nowhere.');
  }
  const byPath = new Map(report.files.map((file) => [file.path, file]));
  const descriptor = (path: string): BlobDescriptor => {
    const file = byPath.get(path)!;
    return { sha256: file.sha256, size: file.size, mediaType: mediaTypeOf(path), url: blobURL(file.sha256) };
  };
  const charts: Chart[] = [];
  const excludedCharts: PreparedManifest['excludedCharts'] = [];
  for (const chart of report.charts) {
    const chartId = input.chartIds.get(chart.path);
    if (chartId === undefined) continue;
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
      features: chart.features,
      requiredCapabilities: chart.requiredCapabilities,
      assetRefs: chart.assetRefs,
      resolutionComplete: chart.resolutionComplete,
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
    const url = rights.originalDownload || chartPaths.has(file.path) ? { url: blobURL(file.sha256) } : {};
    return { path: file.path, role, sha256: file.sha256, size: file.size, mediaType: mediaTypeOf(file.path), ...url };
  });
  const assetPaths = [...new Set(delivered.flatMap((chart) => chart.assetRefs))].sort();
  const profile: Profile = {
    id: rights.originalDownload ? 'native-original' : 'native-web',
    kind: rights.originalDownload ? 'original' : 'optimized',
    chartIds: delivered.map((chart) => chart.chartId),
    requiredCapabilities: [...new Set(delivered.flatMap((chart) => chart.requiredCapabilities))].sort(),
    assets: assetPaths.map((sourcePath) => ({ sourcePath, blob: descriptor(sourcePath) })),
    ...(rights.originalDownload ? {} : { conversion: { ...PASSTHROUGH_RECIPE, parameters: {} } }),
  };
  const readme = sourceFiles.find((file) => file.role === 'readme');
  const manifest: BMSPackageManifestV1 = {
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
    profiles: [profile],
    ...(input.bemuse === undefined || input.bemuse.chartIds.length === 0
      ? {}
      : { distributions: { bemuse: { manifestURL: input.bemuse.manifestURL, chartIds: input.bemuse.chartIds } } }),
    ...(readme === undefined ? {} : { presentation: { readmePath: readme.path } }),
  };
  const result = validateBMSPackageManifest(manifest);
  if (!result.ok) {
    throw new ManifestProblem(
      'The prepared manifest does not validate.',
      result.issues.map((issue) => `${issue.path} ${issue.message}`),
    );
  }
  return { manifest, excludedCharts };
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
