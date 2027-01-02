import { chartFormatOf, type ChartFormat } from './chart-format.ts';
export { chartFormatOf, type ChartFormat } from './chart-format.ts';
import { fileRoleOf, type ScanFileRole } from './file-role.ts';
export { fileRoleOf, type ScanFileRole } from './file-role.ts';
import type { addOnAssetLookup, InheritedAssets } from './add-on-assets.ts';
import { branchAssetCharts } from './branch-headers.ts';
import { soundFontNoteOf } from './sound-font-notes.ts';
import {
  collectBmsWAVPlaybackModifiers,
  computeChartFingerprint,
  countScoredNotes,
  createBPMTimeline,
  getPlayModeLayouts,
  parseBMDSoundDefinition,
  resolveChart,
  resolveBmsWAVResources,
  resolveChartAssetKey,
  resolveChartAudioKey,
  resolveChartBGAKey,
  resolveChartMIDIFile,
  resolveChartPlayVariant,
  resolveChartVideoFile,
  resolveReferencedBmsWAVResources,
  type ChartAssetLookup,
} from '@be-music/chart-model';
import {
  decodeBMSText,
  decodeUTF8Text,
  parseBMSBytes,
  parseBmson,
  parseN2SBytes,
  resolveUndrawnControlFlow,
} from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';
import { md5HexOfBytes, sha256HexOfBytes } from '@be-music/shared-utils/hash';

/**
 * The scan's analysis of a draft's files (docs/registry-spec.md section 5.2): which files are charts, what each chart
 * is, and which of its assets resolve. It only sees paths, sizes, hashes and chart bytes, so it is deterministic and
 * runs wherever the files are read (the Worker today, the Container later).
 */

/**
 * The shape of a scan report (docs/versioning.md). A stored report of another version is not read: its draft is scanned
 * again when its files are next committed.
 */
export const SCAN_REPORT_VERSION = 0;

/** A chart file larger than this is not parsed in a Worker, whose 128 MB its parsed events could fill. */
export const MAX_CHART_BYTES = 8 * 1024 * 1024;

/** A chart file larger than this is not parsed at all; up to it, the Container analyzes what a Worker does not. */
export const MAX_LARGE_CHART_BYTES = 32 * 1024 * 1024;

/** Charts per distribution (docs/registry-spec.md section 9.3). */
export const MAX_CHARTS = 200;

/** The chart bytes one scan reads at most, all charts together: a Worker holds them in memory while it analyzes. */
export const MAX_SCAN_CHART_BYTES = 48 * 1024 * 1024;

export interface ScanFileInput {
  path: string;
  size: number;
  sha256: string;
  /** When the file last changed (`ModifiedAt`), where its upload recorded it; the ZIPs date the file with it. */
  modifiedAt?: string;
}

export interface ScanIssue {
  severity: 'error' | 'warning';
  code:
    | 'no-charts'
    | 'no-playable-charts'
    | 'too-many-charts'
    | 'chart-too-large'
    | 'chart-unreadable'
    | 'unsupported-chart-format'
    | 'missing-title'
    | 'missing-audio'
    | 'missing-image'
    | 'missing-soundfont'
    | 'missing-midi';
  path: string;
  message: string;
}

export interface ScanChart {
  path: string;
  format: ChartFormat;
  sha256: string;
  md5: string;
  chartFingerprint: string;
  encoding: string;
  mode: string;
  title: string;
  subtitle?: string;
  artist?: string;
  genre?: string;
  bpm: number;
  difficulty?: number;
  level?: number;
  /**
   * What a chart list shows beside the title: the slowest and fastest tempo, the notes the engine scores, and when
   * the last note ends. Absent in a report made before the scan measured them, or for a chart it could not resolve.
   */
  stats?: ChartStats;
  features: string[];
  requiredCapabilities: string[];
  /** The files the chart's sounds and images resolved to, in the order first referenced. */
  assetRefs: string[];
  previewPath?: string;
  bannerPath?: string;
  /**
   * The SoundFont file a chart's `#SOUNDFONT` names, which the synthesizer sounds of a `.bmd` and a `#MIDIFILE` are
   * rendered with; it is in `assetRefs` too. Absent when the chart has neither, names no font, or names one the draft
   * lacks.
   */
  soundFontPath?: string;
  /**
   * What the chart's synthesizer sounds play on `soundFontPath`, each written once (`soundFontNoteOf`), sorted: the
   * prepare job keeps only these parts of the font. Absent with `soundFontPath`. The font is delivered whole when only
   * these are absent: for a chart with a `#MIDIFILE`, which may play any of it, and in a report made before the scan
   * listed them.
   */
  soundFontNotes?: string[];
  /** Sound references that resolved to no file. */
  missingAudio: string[];
  /** Image and BGA references that resolved to no file; a chart without any is fine. */
  missingImages: string[];
  /** Whether every sound resolved. */
  resolutionComplete: boolean;
}

export interface ChartStats {
  bpmMin: number;
  bpmMax: number;
  notes: number;
  durationSeconds: number;
  /** The algorithm that counted `notes`, as a manifest names it. */
  noteCountAlgorithm: string;
}

/**
 * What {@link chartStatsOf} counts (docs/registry-spec.md section 3.6). Version 0 is unstable: once it is stable, rename
 * it whenever a chart's count changes.
 */
const NOTE_COUNT_ALGORITHM = 'be-music-unconditional-v0';

/**
 * A chart's tempo range, scored notes and length, as a song list sees it before any `#RANDOM` draw: from its
 * unconditional content and the `#DEFAULT` branches of its `#CONDITIONAL` blocks. `undefined` when the chart cannot be
 * resolved: the scan still reports the chart, without these.
 */
export function chartStatsOf(source: BeMusicJSON, path: string): ChartStats | undefined {
  try {
    const chart = resolveUndrawnControlFlow(source);
    const resolved = resolveChart(chart, { chartPath: path });
    const tempos = createBPMTimeline(chart, resolved.timing)
      .map((point) => Math.abs(point.bpm))
      .filter((bpm) => Number.isFinite(bpm) && bpm > 0);
    if (tempos.length === 0) tempos.push(chart.metadata.bpm);
    return {
      bpmMin: Math.min(...tempos),
      bpmMax: Math.max(...tempos),
      notes: countScoredNotes(chart, { chartPath: path }).notes,
      durationSeconds: Math.max(0, resolved.lastNoteSeconds),
      noteCountAlgorithm: NOTE_COUNT_ALGORITHM,
    };
  } catch {
    return undefined;
  }
}

export interface ScanReport {
  version: typeof SCAN_REPORT_VERSION;
  generation: number;
  files: (ScanFileInput & { role: ScanFileRole })[];
  charts: ScanChart[];
  inherited?: InheritedAssets;
  issues: ScanIssue[];
  summary: { files: number; bytes: number; charts: number; errors: number; warnings: number };
}

/** A case-insensitive lookup over the draft's paths, as the player's collection resolves a dropped folder. */
export function caseInsensitiveLookup(paths: Iterable<string>): ChartAssetLookup {
  const byKey = new Map<string, string>();
  for (const path of paths) {
    const key = path.normalize('NFC').toLowerCase();
    if (!byKey.has(key)) byKey.set(key, path);
  }
  return (candidate) => byKey.get(candidate.replaceAll('\\', '/').normalize('NFC').toLowerCase());
}

/** Parses a chart file's bytes in its format, with the encoding a BMS was read in. */
export function parseChartBytes(format: ChartFormat, bytes: Uint8Array): { chart: BeMusicJSON; encoding: string } {
  if (format === 'bmson') return { chart: parseBmson(decodeUTF8Text(bytes)), encoding: 'utf-8' };
  if (format === 'n2s') return { chart: parseN2SBytes(bytes), encoding: 'n2s' };
  // A `.bmd` reads its object IDs in base 62 and its `#WAVxx` as synthesizer definitions, as the player reads it.
  return { chart: parseBMSBytes(bytes, { bmd: format === 'bmd' }), encoding: decodeBMSText(bytes).encoding };
}

/**
 * The play mode layout ID (`PlayModeLayoutId`) of a chart, from the lanes the content {@link chartStatsOf} counts is on:
 * `'9'` splits into PMS and BME by extension.
 */
export function chartModeOf(chart: BeMusicJSON, path: string): string {
  const variant = resolveChartPlayVariant({ ...resolveUndrawnControlFlow(chart), chartPath: path });
  if (variant === '9') return chartFormatOf(path) === 'pms' || chartFormatOf(path) === 'n2s' ? '9-pms' : '9-bme';
  return getPlayModeLayouts(variant)[0]?.id ?? variant;
}

/** The feature of a chart with an `#EXWAV` frequency (`f`). */
export const EXWAV_FREQUENCY_FEATURE = 'exwav-frequency';

const LONG_NOTE_CHANNEL = /^[56][1-9]$/i;

function chartFeatures(chart: BeMusicJSON, mode: string): { features: string[]; capabilities: string[] } {
  const features: string[] = [];
  const capabilities = [chart.sourceFormat === 'bmson' ? 'bmson' : 'bms'];
  if (chart.bms.controlFlow.length > 0) {
    features.push('random');
    capabilities.push('random');
  }
  const listed = resolveUndrawnControlFlow(chart);
  if (
    listed.events.some((event) => LONG_NOTE_CHANNEL.test(event.channel) || (event.bmson?.l ?? 0) > 0) ||
    (listed.bms.lnObjs?.length ?? 0) > 0
  ) {
    features.push('long-notes');
  }
  const sources = [chart, ...branchAssetCharts(chart)];
  if (sources.some((source) => Object.keys(source.resources.bmp).length > 0)) {
    features.push('bga');
    capabilities.push('event-bga');
  } else if (sources.some((source) => resolveChartVideoFile(source) !== undefined)) {
    features.push('bga');
  }
  if (mode === '10' || mode === '14' || mode === '48') {
    features.push('double-play');
    capabilities.push('dp');
  }
  // A sound played at a frequency of its own is pitched against its file's sample rate, which a conversion may change.
  if (
    sources.some((source) =>
      [...collectBmsWAVPlaybackModifiers(source).values()].some((modifiers) => modifiers.frequencyHz !== undefined),
    )
  ) {
    features.push(EXWAV_FREQUENCY_FEATURE);
  }
  return { features, capabilities };
}

interface ChartAssets {
  assetRefs: string[];
  previewPath?: string;
  bannerPath?: string;
  soundFontPath?: string;
  soundFontNotes?: string[];
  missingAudio: string[];
  missingImages: string[];
  /** The `#SOUNDFONT` a chart plays sounds with when no file of the draft is it. */
  missingSoundFont?: string;
  /** The chart's `#MIDIFILE` when no file of the draft is it. */
  missingMIDIFile?: string;
}

/** Whether missing sounds are all that keeps charts of the scan from being delivered. */
export function onlyMissesSounds(report: Pick<ScanReport, 'charts' | 'issues'>): boolean {
  return (
    report.charts.some((chart) => !chart.resolutionComplete) &&
    report.issues.every((issue) => issue.severity !== 'error' || issue.code === 'no-playable-charts')
  );
}

/**
 * The slots whose sound some object of the chart plays, in any branch of its control flow. `sources` holds the chart and
 * what its branches define (`branchAssetCharts`).
 */
export function playedSoundSlots(chart: BeMusicJSON, sources: readonly BeMusicJSON[]): Set<string> {
  const branchEvents = chart.bms.controlFlow.flatMap((entry) => (entry.kind === 'object' ? entry.events : []));
  const wav: Record<string, string> = Object.assign({}, ...sources.map((source) => source.resources.wav));
  const exWAV: Record<string, string> = Object.assign({}, ...sources.map((source) => source.bms.exWAV));
  return new Set(
    Object.keys(
      resolveReferencedBmsWAVResources({
        ...chart,
        events: [...chart.events, ...branchEvents],
        resources: { ...chart.resources, wav },
        bms: { ...chart.bms, exWAV },
      }),
    ),
  );
}

/**
 * Resolves a chart's sounds, preview, BGA and header images with the player's rules (`@be-music/chart-model`). The
 * sounds are the ones the player loads: a valid `#EXWAV` names its slot's file instead of the slot's `#WAV`. The preview
 * is the `#PREVIEW` file (bmson `preview_music`); one that resolves to no file is left out, as the player then plays
 * the chart itself. A sound that resolves to no file is missing only when an object plays it: authors often leave the
 * definitions of sounds they removed from the chart. The sounds and images that only a `#RANDOM` or `#SWITCH` branch names
 * count like the others, since any play may draw that branch.
 */
export function resolveChartAssets(chart: BeMusicJSON, path: string, lookup: ChartAssetLookup): ChartAssets {
  const assetRefs = new Set<string>();
  const missingAudio = new Set<string>();
  const missingImages = new Set<string>();
  const pathPrefix = chart.bms.pathWAV;
  const audioOptions = pathPrefix === undefined ? {} : { pathPrefix };
  const soundFontNotes = new Set<string>();
  const sources = [chart, ...branchAssetCharts(chart)];
  const playedSlots = playedSoundSlots(chart, sources);
  for (const [slot, sample] of sources.flatMap((source) => Object.entries(resolveBmsWAVResources(source)))) {
    // A `.bmd` `#WAVxx` that defines a synthesizer sound names no file: the player renders it (`planBMDSynthesis`).
    const definition = chart.bms.bmd === true ? parseBMDSoundDefinition(sample) : undefined;
    if (definition !== undefined) {
      soundFontNotes.add(soundFontNoteOf(definition));
      continue;
    }
    const key = resolveChartAudioKey(path, sample, lookup, audioOptions);
    if (key !== undefined) assetRefs.add(key);
    else if (playedSlots.has(slot)) missingAudio.add(sample);
  }
  const { preview } = chart.metadata;
  const previewPath = preview ? resolveChartAudioKey(path, preview, lookup, audioOptions) : undefined;
  if (previewPath !== undefined) assetRefs.add(previewPath);
  const bgaFiles = sources.flatMap((source) => {
    const videoFile = resolveChartVideoFile(source)?.path;
    return [...Object.values(source.resources.bmp), ...(videoFile === undefined ? [] : [videoFile])];
  });
  for (const image of bgaFiles) {
    const resolved = resolveChartBGAKey(path, image, lookup);
    if (resolved === undefined) missingImages.add(image);
    else assetRefs.add(resolved.key);
  }
  const { banner } = chart.metadata;
  const headerImages = sources.flatMap(({ metadata }) => [
    metadata.stageFile,
    metadata.titleImage,
    metadata.backBMP,
    metadata.banner,
  ]);
  let bannerPath: string | undefined;
  for (const image of headerImages) {
    if (image === undefined || image.trim() === '') continue;
    const key = resolveChartAssetKey(path, image, lookup) ?? resolveChartBGAKey(path, image, lookup)?.key;
    if (key === undefined) missingImages.add(image);
    else {
      assetRefs.add(key);
      if (image === banner) bannerPath = key;
    }
  }
  // The player plays the chart without a MIDI file it does not find.
  const midiFile = resolveChartMIDIFile(chart)?.path;
  const midiFilePath = midiFile === undefined ? undefined : resolveChartAssetKey(path, midiFile, lookup);
  if (midiFilePath !== undefined) assetRefs.add(midiFilePath);
  // The player looks for the font in the chart's folder and falls back to its default one, so a missing font leaves
  // the chart playable.
  const soundFont =
    soundFontNotes.size > 0 || midiFilePath !== undefined ? chart.bms.soundFont?.trim() || undefined : undefined;
  const soundFontPath = soundFont ? resolveChartAssetKey(path, soundFont, lookup) : undefined;
  if (soundFontPath !== undefined) assetRefs.add(soundFontPath);
  return {
    ...(previewPath === undefined ? {} : { previewPath }),
    ...(bannerPath === undefined ? {} : { bannerPath }),
    ...(soundFontPath === undefined ? {} : { soundFontPath }),
    ...(soundFontPath === undefined || midiFilePath !== undefined
      ? {}
      : { soundFontNotes: [...soundFontNotes].sort() }),
    assetRefs: [...assetRefs],
    missingAudio: [...missingAudio],
    missingImages: [...missingImages],
    ...(soundFont && soundFontPath === undefined ? { missingSoundFont: soundFont } : {}),
    ...(midiFile !== undefined && midiFilePath === undefined ? { missingMIDIFile: midiFile } : {}),
  };
}

/** What the scan makes of one chart: the chart, unless it cannot be read, and the issues found in it. */
export interface ChartAnalysis {
  chart?: ScanChart;
  issues: ScanIssue[];
}

/** Analyzes one chart file, its sounds and images resolved with `lookup`. */
export function analyzeChartFile(
  file: ScanFileInput,
  format: ChartFormat,
  bytes: Uint8Array,
  lookup: ChartAssetLookup,
): ChartAnalysis {
  const issues: ScanIssue[] = [];
  const chart = analyzeChart(file, format, bytes, lookup, issues);
  return { ...(chart === undefined ? {} : { chart }), issues };
}

function analyzeChart(
  file: ScanFileInput,
  format: ChartFormat,
  bytes: Uint8Array,
  lookup: ChartAssetLookup,
  issues: ScanIssue[],
): ScanChart | undefined {
  let parsed: { chart: BeMusicJSON; encoding: string };
  try {
    parsed = parseChartBytes(format, bytes);
  } catch (error) {
    issues.push({
      severity: 'error',
      code: 'chart-unreadable',
      path: file.path,
      message: error instanceof Error ? error.message.slice(0, 500) : 'The chart could not be read.',
    });
    return undefined;
  }
  const { chart, encoding } = parsed;
  const mode = chartModeOf(chart, file.path);
  const { features, capabilities } = chartFeatures(chart, mode);
  const assets = resolveChartAssets(chart, file.path, lookup);
  const stats = chartStatsOf(chart, file.path);
  const title = chart.metadata.title?.trim() ?? '';
  if (title === '') {
    issues.push({ severity: 'warning', code: 'missing-title', path: file.path, message: 'The chart has no title.' });
  }
  if (assets.missingAudio.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'missing-audio',
      path: file.path,
      message: `${assets.missingAudio.length} sound(s) resolve to no file: ${assets.missingAudio.slice(0, 5).join(', ')}`,
    });
  }
  if (assets.missingImages.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'missing-image',
      path: file.path,
      message: `${assets.missingImages.length} image(s) resolve to no file: ${assets.missingImages.slice(0, 5).join(', ')}`,
    });
  }
  if (assets.missingSoundFont !== undefined) {
    issues.push({
      severity: 'warning',
      code: 'missing-soundfont',
      path: file.path,
      message: `The SoundFont resolves to no file, so the player's default one is used: ${assets.missingSoundFont}`,
    });
  }
  if (assets.missingMIDIFile !== undefined) {
    issues.push({
      severity: 'warning',
      code: 'missing-midi',
      path: file.path,
      message: `The MIDI file resolves to no file, so the chart plays without it: ${assets.missingMIDIFile}`,
    });
  }
  const { missingSoundFont: _missingSoundFont, missingMIDIFile: _missingMIDIFile, ...chartAssets } = assets;
  return {
    path: file.path,
    format,
    sha256: file.sha256,
    md5: md5HexOfBytes(bytes),
    chartFingerprint: computeChartFingerprint(chart, { chartPath: file.path }),
    encoding,
    mode,
    title: title === '' ? file.path.slice(file.path.lastIndexOf('/') + 1) : title,
    ...(chart.metadata.subtitle ? { subtitle: chart.metadata.subtitle } : {}),
    ...(chart.metadata.artist ? { artist: chart.metadata.artist } : {}),
    ...(chart.metadata.genre ? { genre: chart.metadata.genre } : {}),
    bpm: chart.metadata.bpm,
    ...(Number.isFinite(chart.metadata.difficulty) ? { difficulty: chart.metadata.difficulty } : {}),
    ...(typeof chart.metadata.playLevel === 'number' &&
    Number.isFinite(chart.metadata.playLevel) &&
    chart.metadata.playLevel >= 0
      ? { level: chart.metadata.playLevel }
      : {}),
    ...(stats === undefined ? {} : { stats }),
    features,
    requiredCapabilities: capabilities,
    ...chartAssets,
    resolutionComplete: assets.missingAudio.length === 0,
  };
}

const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The chart files whose bytes a scan reads: the first `MAX_CHARTS` in the order the analysis walks them, each at most
 * `MAX_CHART_BYTES`, until `MAX_SCAN_CHART_BYTES` together. The scan holds these bytes in memory at once, so the
 * choice is made from paths and sizes before any file is read.
 */
export function chartPathsToRead(files: readonly { path: string; size: number }[]): Set<string> {
  const paths = new Set<string>();
  let total = 0;
  const charts = files.filter((file) => fileRoleOf(file.path) === 'chart').sort(byPath);
  for (const file of charts.slice(0, MAX_CHARTS)) {
    if (file.size > MAX_CHART_BYTES || total + file.size > MAX_SCAN_CHART_BYTES) continue;
    total += file.size;
    paths.add(file.path);
  }
  return paths;
}

/**
 * The chart files the Container analyzes, sorted: those of the first `MAX_CHARTS` the scan does not read itself
 * (`readable`, from `chartPathsToRead`), each at most `MAX_LARGE_CHART_BYTES`.
 */
export function chartPathsForContainer(
  files: readonly { path: string; size: number }[],
  readable: ReadonlySet<string>,
): string[] {
  const charts = files.filter((file) => fileRoleOf(file.path) === 'chart').sort(byPath);
  return charts
    .slice(0, MAX_CHARTS)
    .filter(({ path, size }) => size <= MAX_LARGE_CHART_BYTES && !readable.has(path) && chartFormatOf(path))
    .map(({ path }) => path);
}

/**
 * Analyzes a draft generation's files. `chartBytes` holds the bytes of each chart file the scan read (by path), and
 * `analyzed` what the Container made of the others (`chartPathsForContainer`); a chart in neither is reported as too
 * large. A chart's SHA-256 is checked against its bytes.
 */
export function analyzeDraftFiles(input: {
  generation: number;
  files: readonly ScanFileInput[];
  chartBytes: ReadonlyMap<string, Uint8Array>;
  analyzed?: ReadonlyMap<string, ChartAnalysis>;
  baseAssets?: ReturnType<typeof addOnAssetLookup>;
}): ScanReport {
  const issues: ScanIssue[] = [];
  const files = input.files.map((file) => ({ ...file, role: fileRoleOf(file.path) })).sort(byPath);
  const own = caseInsensitiveLookup(files.map((file) => file.path));
  const lookup = (path: string) => own(path) ?? input.baseAssets?.lookup(path);
  const charts: ScanChart[] = [];
  const chartFiles = files.filter((file) => file.role === 'chart');
  if (chartFiles.length > MAX_CHARTS) {
    issues.push({
      severity: 'error',
      code: 'too-many-charts',
      path: '',
      message: `A distribution holds at most ${MAX_CHARTS} charts, not ${chartFiles.length}.`,
    });
  }
  for (const file of chartFiles.slice(0, MAX_CHARTS)) {
    const format = chartFormatOf(file.path);
    if (format === undefined) {
      issues.push({
        severity: 'warning',
        code: 'unsupported-chart-format',
        path: file.path,
        message: 'LRX charts are not scanned yet; the file is kept as it is.',
      });
      continue;
    }
    const analyzed = input.analyzed?.get(file.path);
    if (analyzed !== undefined) {
      issues.push(...analyzed.issues);
      if (analyzed.chart !== undefined) {
        charts.push(analyzed.chart);
        // The Container resolved these with a lookup of its own: `baseAssets` notes the main BMS's files it is asked for.
        for (const path of analyzed.chart.assetRefs) lookup(path);
      }
      continue;
    }
    const bytes = input.chartBytes.get(file.path);
    if (file.size > MAX_CHART_BYTES || bytes === undefined) {
      issues.push({
        severity: 'error',
        code: 'chart-too-large',
        path: file.path,
        message:
          file.size > MAX_CHART_BYTES
            ? `A chart file is at most ${input.analyzed === undefined ? MAX_CHART_BYTES : MAX_LARGE_CHART_BYTES} bytes.`
            : `The chart files together are at most ${MAX_SCAN_CHART_BYTES} bytes.`,
      });
      continue;
    }
    if (sha256HexOfBytes(bytes) !== file.sha256) {
      throw new Error(`The bytes read for ${file.path} do not match its SHA-256.`);
    }
    const chart = analyzeChart(file, format, bytes, lookup, issues);
    if (chart !== undefined) charts.push(chart);
  }
  if (chartFiles.length === 0) {
    issues.push({ severity: 'error', code: 'no-charts', path: '', message: 'The files hold no chart.' });
  }
  // A release leaves out a chart that misses a sound, so one without any other chart could only fail to prepare.
  if (charts.length > 0 && charts.every((chart) => !chart.resolutionComplete)) {
    issues.push({
      severity: 'error',
      code: 'no-playable-charts',
      path: '',
      message: 'No chart has all of its sounds.',
    });
  }
  const borrowed = input.baseAssets?.selected(new Set(charts.flatMap(({ assetRefs }) => assetRefs)));
  if (borrowed !== undefined) files.push(...borrowed.files.map((file) => ({ ...file, role: fileRoleOf(file.path) })));
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  return {
    version: SCAN_REPORT_VERSION,
    generation: input.generation,
    files,
    charts,
    ...(borrowed === undefined ? {} : { inherited: borrowed.inherited }),
    issues,
    summary: {
      files: files.length,
      bytes: files.reduce((total, file) => total + file.size, 0),
      charts: charts.length,
      errors,
      warnings: issues.length - errors,
    },
  };
}
