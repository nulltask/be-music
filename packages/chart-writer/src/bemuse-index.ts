import { createTimingBuildContext, createTimingResolver, resolveBMSSubartist } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The music server entries Bemuse reads (`bemuse-types`), computed the way bemuse-indexer computes them for its
 * `index.json`, so a chart the Registry exports is listed as the official tools would list it.
 */
export type BemuseKeys = '5K' | '7K' | '10K' | '14K' | 'empty';

export interface BemuseChartInfo {
  title: string;
  artist: string;
  genre: string;
  subtitles: string[];
  subartists: string[];
  difficulty: number;
  level: number;
}

export interface BemuseChartEntry {
  md5: string;
  info: BemuseChartInfo;
  noteCount: number;
  bpm: { init: number; min: number; median: number; max: number };
  /** Seconds from the start to the last object, as bemuse-indexer's `duration`. */
  duration: number;
  scratch: boolean;
  keys: BemuseKeys;
  /** The chart's path, relative to the song's base URL. */
  file: string;
}

export interface BemuseSongEntry {
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  charts: BemuseChartEntry[];
  readme?: string;
  preview_url?: string;
  video_url?: string;
  video_offset?: number;
  /** Where the packed assets are; omitted, Bemuse reads `assets/metadata.json`. */
  bemusepack_url?: string | null;
}

export interface BemuseServerSong extends BemuseSongEntry {
  id: string;
  /** The song's base URL, with a trailing slash. */
  path: string;
}

/** Channels bemuse-indexer reads keys from: player lanes, long-note lanes folded onto them. */
const laneChannel = (channel: string): number | undefined => {
  if (!/^\d\d$/.test(channel)) return undefined;
  let value = Number(channel);
  if (value >= 50 && value <= 69) value -= 40;
  return value >= 10 && value <= 29 ? value : undefined;
};

/** bemuse-indexer `getKeys`: 14K / 10K when a 2P lane has notes, 7K when lanes 8–9 do. */
export function bemuseKeysOf(chart: BeMusicJSON): BemuseKeys {
  const used = new Set<number>();
  for (const event of chart.events) {
    const channel = laneChannel(event.channel);
    if (channel !== undefined) used.add(channel);
  }
  if (used.size === 0) return 'empty';
  const has = (...channels: number[]) => channels.some((channel) => used.has(channel));
  if ([...used].some((channel) => channel >= 20)) return has(18, 19, 28, 29) ? '14K' : '10K';
  return has(18, 19) ? '7K' : '5K';
}

/**
 * bemuse-indexer `hasScratch`: a scratch note on channel 16 or 26. Its long-note fold subtracts 20 rather than 40, so
 * a chart whose only scratch notes are long notes (56 / 66) reports none; this keeps that, to list charts as Bemuse
 * does.
 */
export function bemuseHasScratch(chart: BeMusicJSON): boolean {
  return chart.events.some((event) => event.channel === '16' || event.channel === '26');
}

/** The objects bemuse's `notes.all()` holds: keysounds on the player lanes and the BGM channel. */
const isNoteObject = (channel: string) => channel === '01' || laneChannel(channel) !== undefined;

/** Long-note channels whose second object of a pair ends the note rather than starting one. */
const isLongNoteChannel = (channel: string) => /^[56]\d$/.test(channel);

/**
 * bemuse-indexer `noteCount`: the notes with a column, a long note counted once. Inferred from its filter
 * (`note.column !== undefined`) and the `bms` library pairing long-note objects; its source was not read.
 */
export function bemuseNoteCount(chart: BeMusicJSON): number {
  const open = new Set<string>();
  let count = 0;
  const context = createTimingBuildContext(chart);
  for (const event of context.sortedEvents) {
    const channel = laneChannel(event.channel);
    if (channel === undefined || event.value === '00') continue;
    if (isLongNoteChannel(event.channel)) {
      if (open.delete(event.channel)) continue;
      open.add(event.channel);
    }
    count += 1;
  }
  return count;
}

/**
 * bemuse-indexer `getBpmInfo` and `getDuration`. The time up to the last object is cut at every tempo and stop event;
 * each piece is weighted by its seconds. `min`, `median` and `max` are the 2nd, 50th and 98th percentiles of that
 * weighting, not the extremes.
 */
export function bemuseTiming(chart: BeMusicJSON): { bpm: BemuseChartEntry['bpm']; duration: number } {
  const context = createTimingBuildContext(chart);
  const timing = createTimingResolver(chart);
  let maxBeat = 0;
  for (const event of context.sortedEvents) {
    if (isNoteObject(event.channel)) maxBeat = Math.max(maxBeat, context.beatResolver.eventToBeat(event));
  }
  const init = timing.bpmAtBeat(0);
  const beats = [
    ...new Set([0, maxBeat, ...timing.tempoPoints.map((p) => p.beat), ...timing.stopPoints.map((p) => p.beat)]),
  ]
    .filter((beat) => beat <= maxBeat)
    .sort((a, b) => a - b);
  const pieces: { bpm: number; seconds: number }[] = [];
  for (let index = 0; index + 1 < beats.length; index += 1) {
    const start = beats[index]!;
    const end = beats[index + 1]!;
    pieces.push({ bpm: timing.bpmAtBeat(start), seconds: timing.beatToSeconds(end) - timing.beatToSeconds(start) });
  }
  pieces.sort((a, b) => a.bpm - b.bpm);
  const total = pieces.reduce((sum, piece) => sum + piece.seconds, 0);
  const percentile = (p: number) => {
    let elapsed = 0;
    for (const piece of pieces) {
      elapsed += piece.seconds;
      if (elapsed / total >= p / 100) return piece.bpm;
    }
    return 0;
  };
  return {
    bpm: { init, min: percentile(2), median: percentile(50), max: percentile(98) },
    duration: timing.beatToSeconds(maxBeat),
  };
}

/** A trailing `[…]`, `(…)`, `-…-` or `"…"` of a title, the subtitle forms Bemuse lists apart (inferred). */
const TITLE_SUBTITLE = /^(.*?)\s*(\[[^\]]*\]|\([^)]*\)|-[^-]+-|"[^"]*")$/;

/** The chart's names, its difficulty (`#DIFFICULTY`) and level (`#PLAYLEVEL`, 0 when it is not a number). */
export function bemuseChartInfo(chart: BeMusicJSON): BemuseChartInfo {
  const metadata = chart.metadata;
  let title = metadata.title ?? '';
  const subtitles: string[] = [];
  if (metadata.subtitle !== undefined && metadata.subtitle !== '') {
    subtitles.push(metadata.subtitle);
  } else {
    const match = TITLE_SUBTITLE.exec(title);
    if (match !== null && match[1]!.trim() !== '') {
      title = match[1]!.trim();
      subtitles.push(match[2]!);
    }
  }
  const level = Number(metadata.playLevel);
  const subartist = resolveBMSSubartist(chart);
  return {
    title,
    artist: metadata.artist ?? '',
    genre: metadata.genre ?? '',
    subtitles,
    subartists: chart.bmson?.info?.subartists ?? (subartist === undefined ? [] : [subartist]),
    difficulty: metadata.difficulty ?? 0,
    level: Number.isFinite(level) ? level : 0,
  };
}

/** One chart's entry in `bemuse-song.json` / `index.json`. */
export function bemuseChartEntry(chart: BeMusicJSON, input: { md5: string; file: string }): BemuseChartEntry {
  const { bpm, duration } = bemuseTiming(chart);
  return {
    md5: input.md5,
    info: bemuseChartInfo(chart),
    noteCount: bemuseNoteCount(chart),
    bpm,
    duration,
    scratch: bemuseHasScratch(chart),
    keys: bemuseKeysOf(chart),
    file: input.file,
  };
}

/** The longest common prefix of the charts' values, trimmed, or the first chart's value (Bemuse's `common`). */
const common = (values: readonly string[]) => {
  if (values.length === 0) return '';
  let prefix = values[0]!;
  for (const value of values.slice(1)) {
    let length = 0;
    while (length < prefix.length && length < value.length && prefix[length] === value[length]) length += 1;
    prefix = prefix.slice(0, length);
  }
  return prefix.trim() || values[0]!;
};

/**
 * A song's metadata from its charts: what the charts share of the title, artist and genre, and the median of the
 * charts' median BPMs (the upper middle for an even count, as bemuse-indexer takes it).
 */
export function bemuseSongEntry(
  charts: readonly BemuseChartEntry[],
  extra: Omit<BemuseSongEntry, 'title' | 'artist' | 'genre' | 'bpm' | 'charts'> = {},
): BemuseSongEntry {
  const medians = charts.map((chart) => chart.bpm.median).sort((a, b) => a - b);
  return {
    title: common(charts.map((chart) => chart.info.title)),
    artist: common(charts.map((chart) => chart.info.artist)),
    genre: common(charts.map((chart) => chart.info.genre)),
    bpm: medians.length === 0 ? 0 : medians[Math.floor(medians.length / 2)]!,
    charts: [...charts],
    ...extra,
  };
}

export type BemuseExportRefusal = 'not-bms' | 'unsupported-keys' | 'empty';

/**
 * Whether Bemuse can play a chart the Registry exports (docs/registry-spec.md section 6.1): BMS family charts in 5K or
 * 7K only. PMS, DP, bmson and LRX stay out until they are checked on the real Bemuse.
 */
export function bemuseExportSupport(
  chart: BeMusicJSON,
  path: string,
): { supported: true; keys: '5K' | '7K' } | { supported: false; reason: BemuseExportRefusal } {
  if (chart.sourceFormat !== 'bms' || !/\.(bms|bme|bml)$/i.test(path)) return { supported: false, reason: 'not-bms' };
  const keys = bemuseKeysOf(chart);
  if (keys === 'empty') return { supported: false, reason: 'empty' };
  if (keys !== '5K' && keys !== '7K') return { supported: false, reason: 'unsupported-keys' };
  return { supported: true, keys };
}
