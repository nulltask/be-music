import { readBmsonExtraFields, normalizeBmsonExtraFieldMap } from './bmson-extra-fields.ts';
import type {
  BeMusicJSON,
  BeMusicMetadata,
  BeMusicPosition,
  BeMusicTotal,
  BmsonBPMEventEntry,
  BmsonKeyChannelEntry,
  BmsonMineChannelEntry,
  BmsonMineNoteEntry,
  BmsonScrollEventEntry,
  BmsonSoundChannelEntry,
  BmsonSoundNoteEntry,
  BmsonStopEventEntry,
} from '@be-music/chart-source';
import { resolveBmsonModeHintLayout } from '@be-music/chart-model';
import { normalizeSortedUniqueNonNegativeIntegers } from '@be-music/shared-utils/core';

export interface BmsonInfo {
  title?: string;
  subtitle?: string;
  artist?: string;
  genre?: string;
  subartists?: unknown;
  chart_name?: string;
  level?: number;
  init_bpm?: number;
  resolution?: number;
  mode_hint?: string;
  judge_rank?: number;
  total?: number;
  ln_type?: number;
  back_image?: string;
  eyecatch_image?: string;
  title_image?: string;
  banner_image?: string;
  preview_music?: string;
}

interface BmsonLine {
  y: number;
}

export interface BmsonBPMEvent {
  y: number;
  bpm: number;
}

export interface BmsonStopEvent {
  y: number;
  duration: number;
}

/** beatoraja extension — from pulse `y` on, the lane scrolls at `rate` times its normal speed. */
export interface BmsonScrollEvent {
  y: number;
  rate: number;
}

export interface BmsonSoundNote {
  x?: number;
  y: number;
  l?: number;
  c?: boolean;
  up?: boolean;
}

export interface BmsonSoundChannel {
  name: string;
  notes?: BmsonSoundNote[];
}

/**
 * beatoraja's bmson extensions `key_channels` (hidden notes) and `mine_channels` (mines) share one note shape: a lane
 * `x`, a pulse `y` and, read on mines only, a gauge `damage` (0..100). The channel `name` is the sample the note plays
 * — the hidden note's keysound, or the mine's explosion.
 */
export interface BmsonExtensionNote {
  x?: number;
  y: number;
  damage?: number;
}

export interface BmsonExtensionChannel {
  name: string;
  notes?: BmsonExtensionNote[];
}

export interface BmsonDocument {
  version?: string;
  info?: BmsonInfo;
  lines?: Array<number | BmsonLine>;
  resolution?: number;
  bpm_events?: BmsonBPMEvent[];
  stop_events?: BmsonStopEvent[];
  /** beatoraja extension — scroll speed changes, read as BMS `#SCROLLxx` on channel `SC`. */
  scroll_events?: BmsonScrollEvent[];
  sound_channels?: BmsonSoundChannel[];
  /**
   * beatoraja extension — hidden (invisible) note channels. Each note maps onto a BMS invisible channel (`3x` for 1P,
   * `4x` for 2P) using the same `mode_hint` lane convention `sound_channels` uses for playable lanes.
   */
  key_channels?: BmsonExtensionChannel[];
  /**
   * beatoraja extension — mine channels. Each note maps onto a BMS landmine channel (`Dx` for 1P, `Ex` for 2P) the
   * same way, keeping its `damage`.
   */
  mine_channels?: BmsonExtensionChannel[];
  bga?: {
    bga_sequence?: Array<{ id: number; sequence: Array<{ time: number; id?: number }> }>;
    bga_header?: Array<{ id: number; name: string }>;
    bga_events?: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
    layer_events?: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
    poor_events?: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
  };
}

interface MeasurePositionWithFraction {
  measure: number;
  position: BeMusicPosition;
}

/** Lane codes of a `<side><lane>` BMS channel, left to right: the classic `1..9` columns, then the extended `A..Z`. */
const BMS_LANE_CODES = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * bmson 1.0.0 spec — when a chart omits / blanks `mode_hint`, the default is `beat-7k` ("Default value is 'beat-7k'").
 * Applied centrally in {@link buildBmsonLaneMap} so the default lane routing follows the spec instead of falling
 * through onto the unknown-hint positional fallback (which used to map x=6/7 onto `16` / `17` because those digits came
 * next in numeric order).
 */
const BMSON_DEFAULT_MODE_HINT = 'beat-7k';

/**
 * Resolves the `x` → BMS channel mapping for a chart's playable lanes. Order of resolution:
 *
 * 1. `mode_hint` blank / undefined → spec default `beat-7k` (per bmson 1.0.0).
 * 2. Canonical That-Which-Must-Not-Be-Named / Pop'n / keyboard hint → authoritative table. Unknown hints (BmsONE's single-player
 *    `keyboard-48k` among them, which is NOT the two-player `keyboard-24k-double`) take step 4.
 * 3. `generic-Nkeys` template → left-to-right positional map sized to N keys.
 * 4. Anything else is an unknown hint. When every `x` in use fits the `beat-7k` table, it is read as `beat-7k`, as
 *    beatoraja (with a warning), Qwilight and Bemuse read it. A chart with lanes past that table (BmsONE's
 *    `keyboard-36k` / `48k` / `60k`) would lose them to BGM there, so it keeps the positional map over its `x` values
 *    instead (Be-Music decision, docs/format-compat.md §3.2).
 */
export function buildBmsonLaneMap(soundChannels: BmsonSoundChannel[], modeHint?: string): Map<number, string> {
  const trimmedHint = typeof modeHint === 'string' ? modeHint.trim() : '';
  const effectiveHint = trimmedHint.length > 0 ? trimmedHint : BMSON_DEFAULT_MODE_HINT;
  // The fixed lane tables (the bmson spec's hints and beatoraja's keyboard hints) come from the play-mode table in
  // `@be-music/chart-model`, which the stringifier writes `x` from too.
  const hinted = resolveBmsonModeHintLayout(effectiveHint);
  if (hinted) {
    return new Map(hinted.channelByX);
  }
  const xValues = new Set<number>();
  for (const soundChannel of soundChannels) {
    for (const note of soundChannel.notes ?? []) {
      if (Number.isFinite(note.x)) {
        const lane = Math.floor(note.x!);
        if (lane > 0) {
          xValues.add(lane);
        }
      }
    }
  }

  const beat7k = resolveBmsonModeHintLayout(BMSON_DEFAULT_MODE_HINT)!;
  if ([...xValues].every((x) => beat7k.channelByX.has(x))) {
    return new Map(beat7k.channelByX);
  }

  const sorted = [...xValues].sort((left, right) => left - right);
  const map = new Map<number, string>();
  for (let index = 0; index < sorted.length; index += 1) {
    map.set(sorted[index], laneIndexToChannel(index));
  }
  return map;
}

/**
 * Converts a BMS playable lane channel into its matching BMS landmine channel — `Dx` for 1P (`1X` keys) and `Ex` for 2P
 * (`2X` keys). Used to route bmson `mine_channels` notes through the same lane resolver as playable notes while keeping
 * them tagged as mines downstream.
 */
export function bmsPlayableChannelToLandmineChannel(channel: string): string | undefined {
  if (channel.length !== 2) return undefined;
  const side = channel[0];
  const lane = channel[1];
  if (side === '1') return `D${lane}`;
  if (side === '2') return `E${lane}`;
  return undefined;
}

/**
 * Converts a BMS playable lane channel into its matching BMS invisible channel — `3x` for 1P (`1X` keys) and `4x` for
 * 2P (`2X` keys). Used to route bmson `key_channels` (hidden notes) through the same lane resolver as playable notes.
 */
export function bmsPlayableChannelToInvisibleChannel(channel: string): string | undefined {
  if (channel.length !== 2) return undefined;
  const side = channel[0];
  const lane = channel[1];
  if (side === '1') return `3${lane}`;
  if (side === '2') return `4${lane}`;
  return undefined;
}

export function resolveBmsonResolution(document: BmsonDocument): number {
  // `info.resolution`, else the root-level `resolution` older writers emit, else the spec default 240.
  return normalizeBmsonResolution(document.info?.resolution) ?? normalizeBmsonResolution(document.resolution) ?? 240;
}

/**
 * Per the bmson 1.0.0 spec, 0 / `null` / missing means the default (`undefined` here) and a negative resolution is read
 * as its absolute value (beatoraja uses 240 for any value <= 0 instead).
 */
function normalizeBmsonResolution(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  const resolution = Math.floor(Math.abs(value));
  return resolution > 0 ? resolution : undefined;
}

export function normalizeBmsonLines(lines: unknown): number[] {
  if (!Array.isArray(lines)) {
    return [];
  }

  const values: number[] = [];
  for (const line of lines) {
    if (typeof line === 'number' && Number.isFinite(line)) {
      values.push(Math.max(0, Math.floor(line)));
      continue;
    }
    if (!line || typeof line !== 'object') {
      continue;
    }
    const y = (line as Record<string, unknown>).y;
    if (typeof y === 'number' && Number.isFinite(y)) {
      values.push(Math.max(0, Math.floor(y)));
    }
  }

  const sorted = normalizeSortedUniqueNonNegativeIntegers(values);
  if (sorted.length === 0) {
    return [];
  }
  if (sorted[0] !== 0) {
    sorted.unshift(0);
  }
  return sorted;
}

export function normalizeBmsonBPMEvents(input: unknown, fromIR = false): BmsonBPMEventEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const events: BmsonBPMEventEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (
      typeof raw.y !== 'number' ||
      !Number.isFinite(raw.y) ||
      typeof raw.bpm !== 'number' ||
      !Number.isFinite(raw.bpm)
    ) {
      continue;
    }
    if (raw.bpm <= 0) {
      continue;
    }
    events.push({
      y: Math.max(0, Math.round(raw.y)),
      bpm: raw.bpm,
      ...readBmsonExtraFields(raw, 'bpm', fromIR),
    });
  }
  return events;
}

export function normalizeBmsonStopEvents(input: unknown, fromIR = false): BmsonStopEventEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const events: BmsonStopEventEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (
      typeof raw.y !== 'number' ||
      !Number.isFinite(raw.y) ||
      typeof raw.duration !== 'number' ||
      !Number.isFinite(raw.duration)
    ) {
      continue;
    }
    if (raw.duration <= 0) {
      continue;
    }
    events.push({
      y: Math.max(0, Math.round(raw.y)),
      duration: raw.duration,
      ...readBmsonExtraFields(raw, 'stop', fromIR),
    });
  }
  return events;
}

/**
 * beatoraja extension `scroll_events`. jbms-parser accepts any `rate` (a zero rate stops the lane, a negative one
 * reverses it), so only entries without a finite `y` or `rate` are dropped.
 */
export function normalizeBmsonScrollEvents(input: unknown, fromIR = false): BmsonScrollEventEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const events: BmsonScrollEventEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (
      typeof raw.y !== 'number' ||
      !Number.isFinite(raw.y) ||
      typeof raw.rate !== 'number' ||
      !Number.isFinite(raw.rate)
    ) {
      continue;
    }
    events.push({
      y: Math.max(0, Math.round(raw.y)),
      rate: raw.rate,
      ...readBmsonExtraFields(raw, 'scroll', fromIR),
    });
  }
  return events;
}

export function normalizeBmsonSoundChannels(input: unknown, fromIR = false): BmsonSoundChannelEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const channels: BmsonSoundChannelEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.name !== 'string') {
      continue;
    }
    channels.push({
      name: raw.name,
      notes: normalizeBmsonSoundNotes(raw.notes, fromIR),
      ...readBmsonExtraFields(raw, 'channel', fromIR),
    });
  }
  return channels;
}

export function normalizeBmsonKeyChannels(input: unknown): BmsonKeyChannelEntry[] {
  return normalizeBmsonExtensionChannels(input, false);
}

export function normalizeBmsonMineChannels(input: unknown): BmsonMineChannelEntry[] {
  return normalizeBmsonExtensionChannels(input, true);
}

function normalizeBmsonExtensionChannels(input: unknown, keepDamage: boolean): BmsonMineChannelEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const channels: BmsonMineChannelEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.name !== 'string') {
      continue;
    }
    channels.push({
      name: raw.name,
      notes: normalizeBmsonExtensionNotes(raw.notes, keepDamage),
      ...readBmsonExtraFields(raw, 'channel'),
    });
  }
  return channels;
}

export function createMeasureLengthsFromBmsonLines(
  lines: number[],
  resolution: number,
): Array<{ index: number; length: number }> {
  if (lines.length < 2) {
    return [];
  }

  const ticksPerMeasure = Math.max(1, Math.floor(resolution * 4));
  const measures: Array<{ index: number; length: number }> = [];
  for (let index = 0; index + 1 < lines.length; index += 1) {
    const ticks = Math.max(1, lines[index + 1] - lines[index]);
    const length = ticks / ticksPerMeasure;
    if (Math.abs(length - 1) < 1e-9) {
      continue;
    }
    measures.push({
      index,
      length,
    });
  }
  return measures;
}

export function createBmsonPositionResolver(
  resolution: number,
  lines: number[],
): (y: number) => MeasurePositionWithFraction {
  const ticksPerMeasure = Math.max(1, Math.floor(resolution * 4));
  let lastLineIndex = 0;
  return (y: number) => {
    const normalizedY = Math.max(0, Math.round(y));
    if (lines.length < 2) {
      const measure = Math.max(0, Math.floor(normalizedY / ticksPerMeasure));
      const positionNumerator = normalizedY % ticksPerMeasure;
      return {
        measure,
        position: [positionNumerator, ticksPerMeasure],
      };
    }

    const lastIndex = lines.length - 1;
    // A channel lists its notes in time order, so most lookups land on the line of the one before or the next: the
    // binary search runs only when the remembered line does not hold `y`.
    let lineIndex = lastLineIndex;
    if (!(lines[lineIndex]! <= normalizedY && (lineIndex === lastIndex || normalizedY < lines[lineIndex + 1]!))) {
      lineIndex =
        lineIndex < lastIndex &&
        lines[lineIndex + 1]! <= normalizedY &&
        (lineIndex + 1 === lastIndex || normalizedY < lines[lineIndex + 2]!)
          ? lineIndex + 1
          : findLastLineIndex(lines, normalizedY);
      lastLineIndex = lineIndex;
    }
    if (lineIndex < lastIndex) {
      const start = lines[lineIndex];
      const end = lines[lineIndex + 1];
      const denominator = Math.max(1, end - start);
      const numerator = Math.max(0, Math.min(denominator - 1, normalizedY - start));
      return {
        measure: lineIndex,
        position: [numerator, denominator],
      };
    }

    const start = lines[lastIndex];
    const offset = normalizedY - start;
    const measureOffset = Math.floor(offset / ticksPerMeasure);
    const numerator = offset % ticksPerMeasure;
    return {
      measure: lastIndex + measureOffset,
      position: [numerator, ticksPerMeasure],
    };
  };
}

/**
 * beatoraja bmson extension — long-note type values are `1` (LN), `2` (CN), `3` (HCN). Anything else (including the
 * spec-absent `0`) is treated as "unspecified" so the consumer falls back to the chart-level / player default.
 */
function normalizeBmsonLongNoteType(value: unknown): 1 | 2 | 3 | 4 | undefined {
  if (value === 1 || value === 2 || value === 3 || value === 4) {
    return value;
  }
  return undefined;
}

/** Reads the bmson `info` fields that no other format has; `applyBmsonInfoMetadata` reads the others. */
export function normalizeBmsonInfoForIR(info: BmsonInfo, resolution: number): BeMusicJSON['bmson']['info'] {
  const normalized: BeMusicJSON['bmson']['info'] = { ...readBmsonExtraFields(info, 'info') };
  copyIfString(normalized, 'chartName', info.chart_name);
  copyIfString(normalized, 'modeHint', info.mode_hint);

  const subartists = normalizeBmsonSubartists(info.subartists);
  if (subartists !== undefined) {
    normalized.subartists = subartists;
  }

  // beatoraja bmson extension — `info.ln_type` picks the chart-wide long-note type (1: LN, 2: CN, 3: HCN; KaleidBeat
  // adds 4: HLN). Per-note `t` entries override it downstream.
  const lnType = normalizeBmsonLongNoteType(info.ln_type);
  if (lnType !== undefined) {
    normalized.lnType = lnType;
  }

  if (resolution > 0) {
    normalized.resolution = resolution;
  }

  return normalized;
}

/**
 * Reads the bmson `info` fields that every format has into `metadata`. A field that is absent or invalid stays absent,
 * except `init_bpm`, without which the document is rejected.
 */
export function applyBmsonInfoMetadata(
  metadata: BeMusicMetadata,
  info: BmsonInfo,
  totalUnit: BeMusicTotal['unit'],
): void {
  // bmson 1.0.0 spec — "It is a fatal error if `info.init_bpm` is unspecified." A chart that omits / zeroes / negates
  // `init_bpm` has no anchor for tempo-driven timing, so every downstream calculation (note seconds, BGA cues, gauge
  // timing) would silently run at the `DEFAULT_BPM = 130` placeholder of an empty chart. Surface the violation as a parse
  // error so the loader shows a clear "broken chart" diagnostic rather than playing the chart back at the wrong tempo.
  if (typeof info.init_bpm !== 'number' || !Number.isFinite(info.init_bpm) || info.init_bpm <= 0) {
    throw new Error('bmson: info.init_bpm is required (spec: "It is a fatal error if info.init_bpm is unspecified")');
  }
  metadata.bpm = info.init_bpm;

  copyIfString(metadata, 'title', info.title);
  copyIfString(metadata, 'subtitle', info.subtitle);
  copyIfString(metadata, 'artist', info.artist);
  copyIfString(metadata, 'genre', info.genre);
  copyIfString(metadata, 'backBMP', info.back_image);
  copyIfString(metadata, 'stageFile', info.eyecatch_image);
  copyIfString(metadata, 'titleImage', info.title_image);
  copyIfString(metadata, 'banner', info.banner_image);
  copyIfString(metadata, 'preview', info.preview_music);

  // bmson 1.0.0 spec — `level` is an `unsigned long` and "must be ≥ 0. Negative values may be regarded as invalid by a
  // player." We treat the negative case as "invalid → drop the field" rather than silently coerce, so the missing-level
  // fallback (`undefined` → no displayed level) is what the chart's level shows in the UI. Non-integer inputs are
  // floored to honor the spec's `unsigned long` type.
  const level = normalizePositiveInteger(info.level);
  if (level !== undefined) metadata.playLevel = level;
  const rank = normalizeBmsonJudgeRank(info.judge_rank);
  if (rank !== undefined) metadata.rank = { value: rank, unit: 'percent' };
  const total = normalizeBmsonTotal(info.total);
  if (total !== undefined) metadata.total = { value: total, unit: totalUnit };
}

/**
 * bmson 1.0.0 spec — `judge_rank` describes "the width of judgment window" with the spec text only making sense for
 * positive values ("smaller than 100" / "larger than 100" are framed relative to the player's default; 0 / negative
 * would mean a zero-or-inverted window). A non-positive one is no value, so the consumer takes the spec default of 100
 * rather than a nonsensical judge window.
 */
export function normalizeBmsonJudgeRank(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * bmson 1.0.0 spec — `total` "must be ≥ 0. If negative, take the absolute value." Normalizing at parse time keeps the
 * gauge formula (`+TOTAL/N`) on the positive branch and means every downstream consumer (gauge, stringifier, round-trip
 * re-parse) sees the canonical value. `total: 0` is kept as written; the spec says the lifebar then doesn't increase, but
 * the player's rulesets follow beatoraja and treat `total <= 0` as 100 % of their default TOTAL.
 */
export function normalizeBmsonTotal(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.abs(value) : undefined;
}

export function normalizeBmsonBGAForIR(input: BmsonDocument['bga'] | undefined): BeMusicJSON['bmson']['bga'] {
  if (!input || typeof input !== 'object') {
    return {
      header: [],
      events: [],
      layerEvents: [],
      poorEvents: [],
    };
  }
  return {
    ...readBmsonExtraFields(input, 'bga'),
    ...(input.bga_sequence !== undefined ? { sequences: normalizeBmsonBGASequences(input.bga_sequence) } : {}),
    header: normalizeBmsonBGAHeaderEntries(input.bga_header),
    events: normalizeBmsonBGAEventEntries(input.bga_events),
    layerEvents: normalizeBmsonBGAEventEntries(input.layer_events),
    poorEvents: normalizeBmsonBGAEventEntries(input.poor_events),
  };
}

export function normalizeBmsonExtensions(input: unknown): BeMusicJSON['bmson'] {
  const normalized: BeMusicJSON['bmson'] = {
    info: {},
    bga: {
      header: [],
      events: [],
      layerEvents: [],
      poorEvents: [],
    },
  };
  if (!input || typeof input !== 'object') {
    return normalized;
  }

  const raw = input as Record<string, unknown>;
  if (typeof raw.version === 'string' && raw.version.length > 0) {
    normalized.version = raw.version;
  }

  Object.assign(normalized, readBmsonExtraFields(raw, 'root', true));
  const channelExtraFields = normalizeBmsonExtraFieldMap(raw.channelExtraFields);
  const lineExtraFields = normalizeBmsonExtraFieldMap(raw.lineExtraFields);
  if (channelExtraFields) normalized.channelExtraFields = channelExtraFields;
  if (raw.channelKinds && typeof raw.channelKinds === 'object') {
    const entries = Object.entries(raw.channelKinds).filter((entry): entry is [string, 'sound' | 'key' | 'mine'] =>
      ['sound', 'key', 'mine'].includes(entry[1] as string),
    );
    if (entries.length) normalized.channelKinds = Object.fromEntries(entries);
  }
  if (lineExtraFields) normalized.lineExtraFields = lineExtraFields;
  normalized.info = normalizeBmsonInfoFromIR(raw.info);
  normalized.bga = normalizeBmsonBGAFromIR(raw.bga);
  if (raw.barlinesSuppressed === true) {
    normalized.barlinesSuppressed = true;
  }

  return normalized;
}

function laneIndexToChannel(index: number): string {
  const first = BMS_LANE_CODES[Math.floor(index / BMS_LANE_CODES.length)] ?? '1';
  const second = BMS_LANE_CODES[index % BMS_LANE_CODES.length];
  return `${first}${second}`;
}

function normalizeBmsonBGAHeaderEntries(input: unknown, fromIR = false): BeMusicJSON['bmson']['bga']['header'] {
  if (!Array.isArray(input)) {
    return [];
  }
  const entries: BeMusicJSON['bmson']['bga']['header'] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    const id = normalizePositiveInteger(raw.id);
    if (id === undefined || typeof raw.name !== 'string') {
      continue;
    }
    entries.push({
      id,
      name: raw.name,
      ...readBmsonExtraFields(raw, 'bgaHeader', fromIR),
    });
  }
  return entries;
}

function normalizeBmsonBGAEventEntries(input: unknown, fromIR = false): BeMusicJSON['bmson']['bga']['events'] {
  if (!Array.isArray(input)) return [];
  const entries: BeMusicJSON['bmson']['bga']['events'] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = normalizePositiveInteger(raw.id);
    const rawIdSet = fromIR ? raw.idSet : raw.id_set;
    const idSet = Array.isArray(rawIdSet)
      ? rawIdSet.map(normalizePositiveInteger).filter((value): value is number => value !== undefined)
      : undefined;
    const y = normalizePositiveInteger(raw.y);
    if (y === undefined || (id === undefined && idSet === undefined)) continue;
    const interval = normalizePositiveInteger(raw.interval);
    entries.push({
      y,
      ...(id !== undefined ? { id } : {}),
      ...readBmsonExtraFields(raw, 'bgaEvent', fromIR),
      ...(idSet !== undefined ? { idSet } : {}),
      ...(typeof raw.condition === 'string' ? { condition: raw.condition } : {}),
      ...(interval !== undefined ? { interval } : {}),
    });
  }
  return entries;
}

function normalizeBmsonBGASequences(
  input: unknown,
  fromIR = false,
): NonNullable<BeMusicJSON['bmson']['bga']['sequences']> {
  if (!Array.isArray(input)) return [];
  const entries: NonNullable<BeMusicJSON['bmson']['bga']['sequences']> = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = normalizePositiveInteger(raw.id);
    if (id === undefined || !Array.isArray(raw.sequence)) continue;
    const sequence: (typeof entries)[number]['sequence'] = [];
    for (const item of raw.sequence) {
      if (!item || typeof item !== 'object') continue;
      const frame = item as Record<string, unknown>;
      const time = normalizePositiveInteger(frame.time);
      if (time === undefined) continue;
      if (frame.id === undefined || frame.id === -2147483648) {
        sequence.push({
          time,
          ...readBmsonExtraFields(frame, 'bgaFrame', fromIR),
          ...(frame.id === -2147483648 ? { id: -2147483648 } : {}),
        });
      } else {
        const id = normalizePositiveInteger(frame.id);
        if (id !== undefined) sequence.push({ time, id, ...readBmsonExtraFields(frame, 'bgaFrame', fromIR) });
      }
    }
    entries.push({ id, sequence, ...readBmsonExtraFields(raw, 'bgaSequence', fromIR) });
  }
  return entries;
}

function normalizeBmsonSubartists(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }

  const names: string[] = [];
  for (const item of input) {
    if (typeof item === 'string') {
      names.push(canonicalizeSubartistEntry(item));
      continue;
    }
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.name === 'string') {
      names.push(canonicalizeSubartistEntry(raw.name));
    }
  }
  return names;
}

/**
 * bmson 1.0.0 spec SHOULD — "Implementers should trim the spaces before and after `key` and `value` in subartists."
 *
 * Trims each half of the `role:name` form (or just the name when the entry doesn't carry a role) and rejoins so the
 * stored array contains canonicalized strings. Role case is preserved — the consumer-facing helper {@link
 * parseBmsonSubartist} is the one that lower-cases for grouping; we don't want to lose the author's intended
 * capitalization in the IR.
 */
function canonicalizeSubartistEntry(entry: string): string {
  const colon = entry.indexOf(':');
  if (colon < 0) {
    return entry.trim();
  }
  const role = entry.slice(0, colon).trim();
  const name = entry.slice(colon + 1).trim();
  if (role.length === 0) {
    return name;
  }
  return `${role}:${name}`;
}

function normalizeBmsonSoundNotes(input: unknown, fromIR = false): BmsonSoundNoteEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const notes: BmsonSoundNoteEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.y !== 'number' || !Number.isFinite(raw.y)) {
      continue;
    }

    const note: BmsonSoundNoteEntry = {
      ...readBmsonExtraFields(raw, 'note', fromIR),
      y: Math.max(0, Math.round(raw.y)),
    };
    if (typeof raw.x === 'number' && Number.isFinite(raw.x)) {
      note.x = Math.floor(raw.x);
    }
    if (typeof raw.l === 'number' && Number.isFinite(raw.l) && raw.l >= 0) {
      note.l = Math.floor(raw.l);
    }
    if (typeof raw.c === 'boolean') {
      note.c = raw.c;
    }
    if (typeof raw.up === 'boolean') note.up = raw.up;
    const noteType = normalizeBmsonLongNoteType(raw.t);
    if (noteType !== undefined) {
      note.t = noteType;
    }
    notes.push(note);
  }
  return notes;
}

function normalizeBmsonExtensionNotes(input: unknown, keepDamage: boolean): BmsonMineNoteEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const notes: BmsonMineNoteEntry[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const raw = item as Record<string, unknown>;
    if (typeof raw.y !== 'number' || !Number.isFinite(raw.y)) {
      continue;
    }

    const note: BmsonMineNoteEntry = {
      ...readBmsonExtraFields(raw, keepDamage ? 'mineNote' : 'keyNote'),
      y: Math.max(0, Math.round(raw.y)),
    };
    if (typeof raw.x === 'number' && Number.isFinite(raw.x)) {
      note.x = Math.floor(raw.x);
    }
    if (keepDamage && typeof raw.damage === 'number' && Number.isFinite(raw.damage) && raw.damage >= 0) {
      note.damage = raw.damage;
    }
    notes.push(note);
  }
  return notes;
}

function copyIfString<T extends object>(target: T, key: keyof T & string, value: unknown): void {
  if (typeof value === 'string') {
    (target as Record<string, unknown>)[key] = value;
  }
}

function normalizePositiveInteger(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  const normalized = Math.floor(value);
  if (normalized < 0) {
    return undefined;
  }
  return normalized;
}

function normalizeBmsonInfoFromIR(input: unknown): BeMusicJSON['bmson']['info'] {
  const info: BeMusicJSON['bmson']['info'] = {};
  if (!input || typeof input !== 'object') {
    return info;
  }

  const raw = input as Record<string, unknown>;
  Object.assign(info, readBmsonExtraFields(raw, 'info', true));
  copyIfString(info, 'chartName', raw.chartName);
  copyIfString(info, 'modeHint', raw.modeHint);

  const subartists = normalizeBmsonSubartists(raw.subartists);
  if (subartists !== undefined) {
    info.subartists = subartists;
  }

  const lnType = normalizeBmsonLongNoteType(raw.lnType);
  if (lnType !== undefined) {
    info.lnType = lnType;
  }

  const resolution = normalizePositiveInteger(raw.resolution);
  if (resolution !== undefined && resolution > 0) {
    info.resolution = resolution;
  }

  return info;
}

function normalizeBmsonBGAFromIR(input: unknown): BeMusicJSON['bmson']['bga'] {
  if (!input || typeof input !== 'object') {
    return {
      header: [],
      events: [],
      layerEvents: [],
      poorEvents: [],
    };
  }
  const raw = input as Record<string, unknown>;
  return {
    ...readBmsonExtraFields(raw, 'bga', true),
    ...(raw.sequences !== undefined ? { sequences: normalizeBmsonBGASequences(raw.sequences, true) } : {}),
    header: normalizeBmsonBGAHeaderEntries(raw.header, true),
    events: normalizeBmsonBGAEventEntries(raw.events, true),
    layerEvents: normalizeBmsonBGAEventEntries(raw.layerEvents, true),
    poorEvents: normalizeBmsonBGAEventEntries(raw.poorEvents, true),
  };
}

function findLastLineIndex(lines: number[], y: number): number {
  let low = 0;
  let high = lines.length - 1;
  let answer = 0;

  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (lines[mid]! <= y) {
      answer = mid;
      low = mid + 1;
      continue;
    }
    high = mid - 1;
  }

  return answer;
}
