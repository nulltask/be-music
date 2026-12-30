/**
 * Exact play items of one chart for the Be-Music Fingerprint (`docs/fingerprint-spec.md`, sections 3.3 – 3.5).
 *
 * A chart is turned into **items** (notes, mines, timeline events, measure lengths, header values) grouped in
 * **buckets**: one per lane, one for mines, one per timeline type, one for measure lengths, and one for the header. A
 * bucket's items depend only on the chart events of that bucket and on the definitions it reads, so the chart
 * fingerprint can recompute just the buckets a `#RANDOM` outcome touches. Items keep everything the engine plays;
 * the drops that depend on the state in effect (a BPM change to the BPM already in effect, …) and the FREE ZONE rule
 * (which depends on the lane mode) are applied afterwards by {@link canonicalizeItems}.
 */
import { createBmsonLinePulses, createPulseWalker } from './bmson-bar-lines.ts';
import { classifyExtensionChannel } from './extension-channels.ts';
import { resolvePotionNotes } from './potion-dummy-notes.ts';
import {
  DEFAULT_BPM,
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  normalizeObjectKey,
  resolveIdBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import {
  compareEvents,
  createBeatResolver,
  isLandmineChannel,
  isPlayableChannel,
  isScrollChannel,
  isStopChannel,
  isTempoChannel,
  mapBMSLongNoteChannelToPlayable,
  resolveChartPlayVariant,
  type ChartPlayVariant,
} from './index.ts';
import { compileChartPlayOptions, type ChartPlayOptions } from './chart-play-options.ts';
import {
  collectAuthoredChannels,
  isLRXLaneType,
  isPMSChartPath,
  resolveExtensionLane,
  resolveModeDecidingUnjudgedLane,
} from './play-variant.ts';
import { resolveGenericBmsonKeyCount } from './generic-bmson.ts';
import { resolveKeyboardModeHint, type KeyboardModeHint } from './keyboard-mode-hint.ts';
import {
  collectExRankChanges,
  detectFootPedal,
  hasFootPedalPath,
  readPedalLanes,
  resolveJudgeRankFacts,
  resolveChartTotal,
} from './resolved-chart.ts';
import {
  createMineCoverTest,
  resolveBmsonLongNoteMode,
  resolveJudgedNoteEntries,
  resolveZoneEndObject,
  resolveMineNotes,
  type JudgedNoteEntry,
  type ResolvedNoteContext,
  variantUsesFreeZone,
} from './resolved-notes.ts';
import { collectScrollChanges, collectSpeedChanges } from './timelines.ts';
import { resolveBmsonChartLongNoteMode } from './note-rules.ts';
import {
  collectStopChanges,
  collectTempoChanges,
  createTimingBuildContext,
  parseStpStop,
  resolveInitialBPM,
  type TimingResolver,
} from './timing.ts';
import {
  addRational,
  compareRational,
  createRational,
  divideRational,
  formatRational,
  isRationalEqual,
  parseDecimalRational,
  parseLeadingDecimalRational,
  RATIONAL_ONE,
  RATIONAL_ZERO,
  rationalFromNumber,
  snapMeasureLength,
  snapValue,
  type Rational,
} from './fingerprint-rational.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------------

/** A position: measure `m` and the exact fraction `n / d` of that measure (`0 <= n < d`, lowest terms). */
export interface FpTime {
  m: number;
  n: number;
  d: number;
}

export type FingerprintTimelineType = 'bpm' | 'stop' | 'stp' | 'scroll' | 'speed' | 'exrank';

export interface NoteItem {
  t: FpTime;
  lane: string;
  end?: FpTime;
  /** Long-note mode of a long note: 1 LN, 2 CN, 3 HCN. */
  ln?: number;
  /**
   * Set on a note of lane `17` / `27` that comes from a `1x` / `2x` object or a bmson note: the long-note mode it gets
   * when the lane mode turns that lane into a FREE ZONE (every mode but 9 / 24 / 48 KEY).
   */
  fz?: number;
  /**
   * Set on an object of KaleidBeat's FREE ZONE channels, whose `lane` is that channel (`SF`-`SI`), when its value is
   * the `#LNOBJ` object: it ends the zone the object before it starts.
   */
  zoneEnd?: true;
}

export interface MineItem {
  t: FpTime;
  lane: string;
  damage: Rational;
}

export interface TimelineItem {
  t: FpTime;
  type: FingerprintTimelineType;
  v: Rational;
}

export type JudgeItem = { kind: 'rank' | 'exRank' | 'bmson'; v: Rational };
export type TotalItem = { kind: 'bms'; v: Rational } | { kind: 'bmson'; v: Rational } | null;

export interface HeaderItems {
  bpm: Rational;
  /** `#BASEBPM` as written (`null` when absent); it is dropped when it equals `bpm` at canonicalization. */
  baseBPM: Rational | null;
  judge: JudgeItem;
  total: TotalItem;
  /** `#PLAYER 3`, one of the lane-mode inputs. */
  player3: boolean;
  /** The explicit bmson keyboard or generic hint, one of the lane-mode inputs. */
  modeHint: KeyboardModeHint | `generic-${number}keys` | null;
  /** The LRX `lanetype` when it names a mode, one of the lane-mode inputs. */
  lrxLaneType: number | null;
  /**
   * The lanes KaleidBeat potions and dummy objects use, ascending, one of the lane-mode inputs: they count as notes do
   * (`resolveExtensionLane`), but the dummy objects are no items of their own.
   */
  extensionLanes: readonly string[];
  /**
   * The lanes mines and invisible objects use, ascending, of those where they can change the lane mode
   * (`resolveModeDecidingUnjudgedLane`), one of the lane-mode inputs. The invisible objects are no items of their own.
   */
  unjudgedLanes: readonly string[];
  /** `false` only for a bmson chart with an explicit `lines: []` (no bar lines drawn). */
  barLines: boolean;
  /**
   * The chart-authored gameplay options its initial `#OPTION` declarations compile to (`compileChartPlayOptions`): they
   * change notes and judging, so they are part of the chart (#932). Empty for a chart without any.
   */
  playOptions: ChartPlayOptions;
}

export interface ChartItems {
  /** Notes by lane bucket (`lane:<lane>`). */
  lanes: Map<string, NoteItem[]>;
  mines: MineItem[];
  timeline: Map<FingerprintTimelineType, TimelineItem[]>;
  /** Snapped measure lengths other than 1, by measure. */
  lengths: Map<number, Rational>;
  header: HeaderItems;
}

export const TIMELINE_TYPES: ReadonlyArray<FingerprintTimelineType> = [
  'bpm',
  'stop',
  'stp',
  'scroll',
  'speed',
  'exrank',
];

// ---------------------------------------------------------------------------------------------------------------------
// Times
// ---------------------------------------------------------------------------------------------------------------------

function gcdNumber(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

export function createTime(measure: number, numerator: number, denominator: number): FpTime {
  if (numerator <= 0) {
    return { m: measure, n: 0, d: 1 };
  }
  if (numerator >= denominator) {
    const carry = Math.floor(numerator / denominator);
    return createTime(measure + carry, numerator - carry * denominator, denominator);
  }
  const divisor = gcdNumber(numerator, denominator);
  return { m: measure, n: numerator / divisor, d: denominator / divisor };
}

function normalizePositionDenominator(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : 1;
}

function normalizePositionNumerator(value: number, denominator: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(denominator - 1, Math.floor(value))) : 0;
}

/**
 * Event positions for the fingerprint being computed ({@link withEventTimes}): every outcome of a chart reads the same
 * events again. Kept for one computation only, so a caller that edits its events in place between two fingerprints is
 * never served an old position.
 */
let eventTimes: WeakMap<BeMusicEvent, FpTime> | undefined;

/** Runs `compute` with {@link eventTime} remembering each event's position (nested calls share the outer cache). */
export function withEventTimes<T>(compute: () => T): T {
  const outer = eventTimes;
  eventTimes ??= new WeakMap();
  try {
    return compute();
  } finally {
    eventTimes = outer;
  }
}

/** The exact position an object is written at: cell index / cell count of its measure line (spec 3.3). */
export function eventTime(event: BeMusicEvent): FpTime {
  const cached = eventTimes?.get(event);
  if (cached !== undefined) {
    return cached;
  }
  const measure = Number.isFinite(event.measure) ? Math.max(0, Math.floor(event.measure)) : 0;
  const denominator = normalizePositionDenominator(event.position[1]);
  const time = createTime(measure, normalizePositionNumerator(event.position[0], denominator), denominator);
  eventTimes?.set(event, time);
  return time;
}

export function compareTime(left: FpTime, right: FpTime): number {
  if (left.m !== right.m) {
    return left.m - right.m;
  }
  const a = left.n * right.d;
  const b = right.n * left.d;
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) {
    return a - b;
  }
  const big = BigInt(left.n) * BigInt(right.d) - BigInt(right.n) * BigInt(left.d);
  return big < 0n ? -1 : big > 0n ? 1 : 0;
}

export function formatPosition(time: FpTime): string {
  return time.n === 0 ? '0' : `${time.n}/${time.d}`;
}

export function parseTime(m: string, p: string): FpTime {
  const slash = p.indexOf('/');
  const measure = Number.parseInt(m, 10);
  return slash < 0
    ? createTime(measure, Number.parseInt(p, 10), 1)
    : createTime(measure, Number.parseInt(p.slice(0, slash), 10), Number.parseInt(p.slice(slash + 1), 10));
}

// ---------------------------------------------------------------------------------------------------------------------
// Buckets
// ---------------------------------------------------------------------------------------------------------------------

export const MINES_BUCKET = 'mines';
export const LENGTHS_BUCKET = 'lengths';
export const HEADER_BUCKET = 'header';
/**
 * KaleidBeat's dummy objects and the invisible objects: they are no items, only lanes the lane mode reads
 * ({@link HeaderItems.extensionLanes}, {@link HeaderItems.unjudgedLanes}).
 */
export const LANES_ONLY_BUCKET = 'lanes-only';

/** Whether the header lists the lane an object of `channel` sits on, as a lane-mode input. */
export function isLaneModeChannel(channel: string): boolean {
  return resolveExtensionLane(channel) !== undefined || resolveModeDecidingUnjudgedLane(channel) !== undefined;
}

/**
 * The bucket an event of the given normalized channel feeds, or `undefined` for channels the fingerprint ignores. The
 * channel families are the chart's own (`isPlayableChannel`, `mapBMSLongNoteChannelToPlayable`, `isLandmineChannel`,
 * …), so the fingerprint reads exactly the objects the Resolved layer plays.
 */
export function bucketOfChannel(channel: string): string | undefined {
  if (isPlayableChannel(channel)) {
    return `lane:${channel}`;
  }
  const longNoteLane = mapBMSLongNoteChannelToPlayable(channel);
  if (longNoteLane !== undefined) {
    return `lane:${longNoteLane}`;
  }
  // A KaleidBeat potion is the opposite of a mine and is listed with them (see `computeMines`).
  if (isLandmineChannel(channel) || classifyExtensionChannel(channel)?.kind === 'potion') {
    return MINES_BUCKET;
  }
  // KaleidBeat's FREE ZONE objects are listed as written, each channel a lane of its own (see `computeLaneNotes`).
  const extension = classifyExtensionChannel(channel)?.kind;
  if (extension === 'free-zone' || extension === 'free-zone-long') {
    return `lane:${channel}`;
  }
  if (isLaneModeChannel(channel)) {
    return LANES_ONLY_BUCKET;
  }
  if (isTempoChannel(channel)) {
    return 'tl:bpm';
  }
  if (isStopChannel(channel)) {
    return 'tl:stop';
  }
  if (isScrollChannel(channel)) {
    return 'tl:scroll';
  }
  if (channel === 'SP') {
    return 'tl:speed';
  }
  return channel === 'A0' ? 'tl:exrank' : undefined;
}

/**
 * `bucketOfChannel` of an event's raw channel, remembered: a chart has a few dozen channels but thousands of events.
 * `null` records a channel the fingerprint ignores. Cleared if odd input ever fills it.
 */
const BUCKET_BY_RAW_CHANNEL = new Map<string, string | null>();
const BUCKET_CACHE_LIMIT = 4096;

function bucketOfEventChannel(channel: string): string | undefined {
  let bucket = BUCKET_BY_RAW_CHANNEL.get(channel);
  if (bucket === undefined) {
    if (BUCKET_BY_RAW_CHANNEL.size >= BUCKET_CACHE_LIMIT) {
      BUCKET_BY_RAW_CHANNEL.clear();
    }
    bucket = bucketOfChannel(normalizeChannel(channel)) ?? null;
    BUCKET_BY_RAW_CHANNEL.set(channel, bucket);
  }
  return bucket ?? undefined;
}

/** Events of a chart grouped by bucket, each bucket in the engine's event order. */
export function bucketEvents(events: ReadonlyArray<BeMusicEvent>): Map<string, BeMusicEvent[]> {
  const buckets = new Map<string, BeMusicEvent[]>();
  for (const event of events) {
    const bucket = bucketOfEventChannel(event.channel);
    if (bucket === undefined) {
      continue;
    }
    const list = buckets.get(bucket);
    if (list) {
      list.push(event);
    } else {
      buckets.set(bucket, [event]);
    }
  }
  for (const list of buckets.values()) {
    sortEventsInPlace(list);
  }
  return buckets;
}

/**
 * The concatenation of `lists` in the engine's event order, as a stable sort of it would give, when each list is in that
 * order already (`bucketEvents` sorts every bucket): adjacent lists merge pairwise, the earlier list first on a tie. The
 * note resolver then finds its events sorted instead of sorting every lane of every outcome again.
 */
export function mergeSortedEvents(lists: ReadonlyArray<ReadonlyArray<BeMusicEvent>>): BeMusicEvent[] {
  let runs = lists.filter((list) => list.length > 0);
  if (runs.length === 0) return [];
  while (runs.length > 1) {
    const next: Array<ReadonlyArray<BeMusicEvent>> = [];
    for (let index = 0; index < runs.length; index += 2) {
      next.push(index + 1 < runs.length ? mergeTwo(runs[index]!, runs[index + 1]!) : runs[index]!);
    }
    runs = next;
  }
  return [...runs[0]!];
}

function mergeTwo(left: ReadonlyArray<BeMusicEvent>, right: ReadonlyArray<BeMusicEvent>): BeMusicEvent[] {
  const merged: BeMusicEvent[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    // `<=` keeps the left (earlier) list's event first on a tie, as a stable sort of the concatenation does.
    if (compareEvents(left[i]!, right[j]!) <= 0) merged.push(left[i++]!);
    else merged.push(right[j++]!);
  }
  while (i < left.length) merged.push(left[i++]!);
  while (j < right.length) merged.push(right[j++]!);
  return merged;
}

function sortEventsInPlace(events: BeMusicEvent[]): void {
  for (let index = 1; index < events.length; index += 1) {
    if (compareEvents(events[index - 1]!, events[index]!) > 0) {
      events.sort(compareEvents);
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Item computation
// ---------------------------------------------------------------------------------------------------------------------
//
// The items are read with the resolvers the Resolved layer (`resolveChart`) is built from, so the fingerprint follows
// Be-Music's interpretation instead of repeating it: judged notes, long-note pairing, FREE ZONE and one note per lane
// and position (`resolved-notes.ts`), mine damage (`note-rules.ts`), BPM / STOP / `#STP` (`timing.ts`), SCROLL / SPEED
// (`timelines.ts`), and the judge-rank / TOTAL facts (`resolved-chart.ts`). Only the coordinates are the
// fingerprint's own: positions are read exactly from the source events instead of as beats.

const DEFAULT_LONG_NOTE_TYPE = 1;
const STOP_UNITS_PER_BEAT: Rational = { n: 48n, d: 1n };

/** Context shared by every bucket of one chart. */
interface ItemContext {
  json: BeMusicJSON;
  base: 36 | 62;
  /** `#LNTYPE` as Be-Music resolves it for the whole chart (explicit, else inferred from the `5x` / `6x` objects). */
  lnType: 1 | 2;
  bmson?: BmsonGeometry;
}

interface BmsonGeometry {
  resolution: number;
  ticksPerMeasure: number;
  lines: ReadonlyArray<number>;
  /** Without `lines`: where a long note ends. */
  walk?: ReturnType<typeof createPulseWalker>;
}

/**
 * Computes the items of `json`. With `only`, just those buckets are computed and every other bucket is taken from
 * `reuse` (which must be the items of a chart that differs from `json` only in those buckets).
 */
export function computeChartItems(
  json: BeMusicJSON,
  bucketed: Map<string, BeMusicEvent[]>,
  only?: ReadonlySet<string>,
  reuse?: ChartItems,
  laneCache?: LaneNotesCache,
): ChartItems {
  const wants = (bucket: string): boolean => only === undefined || only.has(bucket);
  const context = createItemContext(json);

  // Lanes are independent once `#LNTYPE` is fixed for the whole chart, so the requested lanes resolve together.
  const lanes = new Map<string, NoteItem[]>(only === undefined ? [] : reuse!.lanes);
  let laneBuckets = [...(only ?? bucketed.keys())].filter((bucket) => bucket.startsWith('lane:'));
  for (const bucket of laneBuckets) {
    lanes.delete(bucket);
  }
  if (laneCache !== undefined) {
    // A lane whose events (and the chart's `#LNTYPE`) another outcome already resolved takes that result.
    for (const bucket of laneBuckets) {
      const events = bucketed.get(bucket) ?? [];
      const key = `${context.lnType}|${bucket}|${hashLaneEvents(events)}`;
      let notes = lookupLaneNotes(laneCache, key, events);
      if (notes === undefined) {
        notes = computeLaneNotes(context, events).get(bucket) ?? [];
        const entries = laneCache.get(key);
        if (entries === undefined) laneCache.set(key, [{ events, notes }]);
        else entries.push({ events, notes });
      }
      if (notes.length > 0) lanes.set(bucket, notes);
    }
    laneBuckets = [];
  }
  for (const [bucket, notes] of computeLaneNotes(
    context,
    mergeSortedEvents(laneBuckets.map((bucket) => bucketed.get(bucket) ?? [])),
  )) {
    lanes.set(bucket, notes);
  }

  const timeline = new Map<FingerprintTimelineType, TimelineItem[]>(only === undefined ? [] : reuse!.timeline);
  for (const type of TIMELINE_TYPES) {
    if (wants(`tl:${type}`)) {
      timeline.set(type, computeTimeline(context, type, bucketed.get(`tl:${type}`) ?? []));
    }
  }

  return {
    lanes,
    mines: wants(MINES_BUCKET) ? computeMines(context, bucketed.get(MINES_BUCKET) ?? []) : reuse!.mines,
    timeline,
    lengths: wants(LENGTHS_BUCKET) ? computeLengths(context) : reuse!.lengths,
    header: wants(HEADER_BUCKET) ? computeHeader(json, bucketed) : reuse!.header,
  };
}

/**
 * Resolved notes of lanes, by `#LNTYPE`, lane and a hash of the lane's events (each entry keeps its events, which a hit
 * compares field by field): what `computeDelta` reuses across the outcomes of a chart's factors, which mostly leave a
 * lane in one of a few states. Valid only among outcomes whose chart differs from the top-level one in its events alone
 * (no header, no measure length), as a lane's notes then depend on nothing else.
 */
export type LaneNotesCache = Map<string, Array<{ events: ReadonlyArray<BeMusicEvent>; notes: NoteItem[] }>>;

/** {@link hashLaneEvents} per events array: the top-level lanes come back unchanged in many outcomes. */
const LANE_EVENTS_HASHES = new WeakMap<ReadonlyArray<BeMusicEvent>, number>();

/** FNV-1a over a lane's events: only narrows the cache lookup, which compares the events themselves. */
function hashLaneEvents(events: ReadonlyArray<BeMusicEvent>): number {
  let hash = LANE_EVENTS_HASHES.get(events);
  if (hash !== undefined) return hash;
  hash = 0x811c9dc5;
  const mix = (text: string): void => {
    for (let index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash! ^ text.charCodeAt(index), 0x01000193);
    }
    hash = Math.imul(hash! ^ 0x1f, 0x01000193);
  };
  for (const event of events) {
    hash = Math.imul(hash ^ (event.measure | 0), 0x01000193);
    mix(event.channel);
    mix(event.value);
    hash = Math.imul(hash ^ (event.position[0] | 0), 0x01000193);
    hash = Math.imul(hash ^ (event.position[1] | 0), 0x01000193);
  }
  LANE_EVENTS_HASHES.set(events, hash);
  return hash;
}

function sameLaneEvents(left: ReadonlyArray<BeMusicEvent>, right: ReadonlyArray<BeMusicEvent>): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    if (a === b) continue;
    if (
      a.measure !== b.measure ||
      a.channel !== b.channel ||
      a.value !== b.value ||
      a.bmsLineOrder !== b.bmsLineOrder ||
      a.position.length !== b.position.length ||
      a.position.some((part, at) => part !== b.position[at]) ||
      (a.bmson === undefined) !== (b.bmson === undefined) ||
      (a.bmson !== undefined && JSON.stringify(a.bmson) !== JSON.stringify(b.bmson))
    ) {
      return false;
    }
  }
  return true;
}

function lookupLaneNotes(
  cache: LaneNotesCache,
  key: string,
  events: ReadonlyArray<BeMusicEvent>,
): NoteItem[] | undefined {
  for (const entry of cache.get(key) ?? []) {
    if (sameLaneEvents(entry.events, events)) return entry.notes;
  }
  return undefined;
}

function createItemContext(json: BeMusicJSON): ItemContext {
  let bmson: BmsonGeometry | undefined;
  if (json.sourceFormat === 'bmson') {
    const resolution = Math.max(1, json.bmson.info.resolution || 240);
    bmson = {
      resolution,
      ticksPerMeasure: Math.max(1, Math.floor(resolution * 4)),
      lines: createBmsonLinePulses(json, resolution),
    };
  } else if (json.sourceFormat === 'lrx') {
    // An LRX long note's length is in ticks over measures that start at the chart's measure ticks, as bmson pulses are.
    bmson = {
      resolution: LRX_TICKS_PER_BEAT,
      ticksPerMeasure: LRX_TICKS_PER_BEAT * 4,
      lines: json.lrx?.barTicks ?? [],
    };
  }
  return { json, base: resolveIdBase(json), lnType: json.bms.lnType === 2 ? 2 : DEFAULT_LONG_NOTE_TYPE, bmson };
}

/** `json` reduced to `events`, sharing everything else (the resolvers only read it). */
function withEvents(context: ItemContext, events: BeMusicEvent[]): BeMusicJSON {
  const { json } = context;
  return { ...json, events, bms: { ...json.bms, lnType: context.lnType } };
}

/**
 * The note resolver stamps each note with its time in seconds; the fingerprint reads positions only and never a time,
 * so it hands the resolver this stand-in instead of building a BPM / STOP timing resolver for every lane set of every
 * outcome.
 */
const NO_SECONDS = { beatToSeconds: () => 0 } as unknown as TimingResolver;

function noteContext(json: BeMusicJSON, freeZone: boolean): ResolvedNoteContext {
  const timingContext = createTimingBuildContext(json);
  return {
    json,
    timing: NO_SECONDS,
    beatResolver: timingContext.beatResolver,
    sortedEvents: timingContext.sortedEvents,
    idBase: resolveIdBase(json),
    // FREE ZONE depends on the lane mode, which a chart document only knows per outcome: the notes are read without
    // it and `canonicalizeItems` applies it (see `NoteItem.fz`).
    resolvePlayVariant: () => '9',
    freeZone,
    inferBmsLNTypeWhenMissing: false,
  };
}

/** The cell right after an object: where an `#LNTYPE 2` run that ends on it stops. */
function nextCellTime(event: BeMusicEvent): FpTime {
  const measure = Math.max(0, Math.floor(event.measure));
  const denominator = normalizePositionDenominator(event.position[1]);
  const numerator = normalizePositionNumerator(event.position[0], denominator);
  return createTime(measure, numerator + 1, denominator);
}

/**
 * The judged notes of the given lane events, by lane bucket: `resolveJudgedNoteEntries` (the Resolved layer's notes)
 * without FREE ZONE, with exact start and end positions.
 */
function computeLaneNotes(context: ItemContext, events: BeMusicEvent[]): Map<string, NoteItem[]> {
  const lanes = new Map<string, NoteItem[]>();
  if (events.length === 0) {
    return lanes;
  }
  const json = withEvents(context, events);
  const chartLongNoteMode = resolveBmsonChartLongNoteMode(json);
  if (json.sourceFormat === 'bms' || json.sourceFormat === 'bmson') {
    // KaleidBeat's FREE ZONE objects (`SF`-`SI`, from bmson's `free_zone_channels` in a bmson chart): one item per object, on the lane named after its channel. The zones
    // they build and the notes inside them follow from these, the notes and the measure lengths.
    let endObject: string | undefined | null = null;
    const seen = new Set<string>();
    for (const event of events) {
      const channel = normalizeChannel(event.channel);
      if (channel !== 'SF' && channel !== 'SG' && channel !== 'SH' && channel !== 'SI') continue;
      const value = event.value.toUpperCase();
      if (value === '' || value === '00') continue;
      if (endObject === null) endObject = resolveZoneEndObject(json, context.base);
      const time = eventTime(event);
      const note: NoteItem = { t: time, lane: channel };
      // Only an `SF` / `SH` object can be the `#LNOBJ` end of a zone; `SG` / `SI` objects pair up by order.
      if (
        endObject !== undefined &&
        (channel === 'SF' || channel === 'SH') &&
        normalizeObjectKey(event.value, context.base) === endObject
      ) {
        note.zoneEnd = true;
      }
      const key = `${channel}|${time.m}|${time.n}/${time.d}|${note.zoneEnd === true ? 1 : 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const bucket = `lane:${channel}`;
      const list = lanes.get(bucket);
      if (list) {
        list.push(note);
      } else {
        lanes.set(bucket, [note]);
      }
    }
  }
  for (const entry of resolveJudgedNoteEntries(noteContext(json, false)).notes) {
    const time = eventTime(entry.event);
    const note: NoteItem = { t: time, lane: entry.channel };
    const sourceChannel = normalizeChannel(entry.event.channel);
    if (sourceChannel === '17' || sourceChannel === '27') {
      note.fz = resolveBmsonLongNoteMode(entry.event, chartLongNoteMode);
    }
    const end = resolveTailTime(context, entry);
    if (end !== undefined && entry.lnMode !== undefined && compareTime(end, time) > 0) {
      note.end = end;
      note.ln = entry.lnMode;
    }
    const bucket = `lane:${entry.channel}`;
    const list = lanes.get(bucket);
    if (list) {
      list.push(note);
    } else {
      lanes.set(bucket, [note]);
    }
  }
  return lanes;
}

function resolveTailTime(context: ItemContext, entry: JudgedNoteEntry): FpTime | undefined {
  const tail = entry.tail;
  switch (tail?.kind) {
    case 'event':
      return eventTime(tail.event);
    case 'after-event':
      return nextCellTime(tail.event);
    case 'pulses': {
      const { bmson } = context;
      if (bmson === undefined) return undefined;
      if (bmson.lines.length >= 2)
        return bmsonPulseToTime(bmson, bmsonEventPulse(bmson, entry.event) + Math.round(tail.pulses));
      bmson.walk ??= createPulseWalker(context.json.measures, bmson.ticksPerMeasure);
      const end = bmson.walk(entry.event, tail.pulses);
      return createTime(end.measure, end.numerator, end.denominator);
    }
    // A tail measured from the head by the source's own clock has no exact place, and a FREE ZONE's is found later.
    case 'beat-after-event':
    case 'free-zone':
    case undefined:
      return undefined;
  }
}

function bmsonEventPulse(geometry: BmsonGeometry, event: BeMusicEvent): number {
  const measure = Math.max(0, Math.floor(event.measure));
  const denominator = normalizePositionDenominator(event.position[1]);
  const numerator = normalizePositionNumerator(event.position[0], denominator);
  const { lines, ticksPerMeasure } = geometry;
  const last = lines.length - 1;
  if (measure < last) {
    return lines[measure]! + numerator;
  }
  return lines[last]! + (measure - last) * ticksPerMeasure + numerator;
}

/** Exact inverse of the parser's bmson position mapping: pulse `y` to (measure, position) through `lines`. */
function bmsonPulseToTime(geometry: BmsonGeometry, pulse: number): FpTime {
  const y = Math.max(0, Math.round(pulse));
  const { lines, ticksPerMeasure } = geometry;
  let low = 0;
  let high = lines.length - 1;
  let index = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle]! <= y) {
      index = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const last = lines.length - 1;
  if (index < last) {
    const start = lines[index]!;
    const span = Math.max(1, lines[index + 1]! - start);
    return createTime(index, Math.min(span - 1, y - start), span);
  }
  const offset = y - lines[last]!;
  const measureOffset = Math.floor(offset / ticksPerMeasure);
  return createTime(last + measureOffset, offset - measureOffset * ticksPerMeasure, ticksPerMeasure);
}

/**
 * Mines with their damage (`resolveMineNotes`: bmson `damage`, else the BMS value in base 36, else 4), those a note takes
 * the place of included: which these are is only known once an outcome's notes are ({@link dropCoveredMineItems}).
 */
function computeMines(context: ItemContext, events: BeMusicEvent[]): MineItem[] {
  if (events.length === 0) {
    return [];
  }
  const resolveContext = noteContext(withEvents(context, events), false);
  const mines = resolveMineNotes(resolveContext).map((mine) => ({
    t: eventTime(mine.event),
    lane: mine.channel,
    damage: snapValue(rationalFromNumber(mine.damage ?? 0) ?? RATIONAL_ZERO),
  }));
  // A potion refills the gauge where a mine drains it: its recovery is listed as a negative damage.
  for (const potion of resolvePotionNotes(resolveContext)) {
    mines.push({
      t: eventTime(potion.event),
      lane: potion.channel,
      damage: snapValue(rationalFromNumber(-(potion.recovery ?? 0)) ?? RATIONAL_ZERO),
    });
  }
  return mines;
}

function computeTimeline(context: ItemContext, type: FingerprintTimelineType, events: BeMusicEvent[]): TimelineItem[] {
  const { json } = context;
  switch (type) {
    case 'stp':
      return computeStp(json);
    case 'stop':
      return computeStops(context, events);
    case 'bpm':
      return lastChangePerTime(
        type,
        collectTempoChanges(json, events).map((change) => ({ event: change.event, value: change.bpm })),
      );
    case 'scroll':
      return lastChangePerTime(type, collectScrollChanges(json, events));
    case 'speed':
      return lastChangePerTime(type, collectSpeedChanges(json, events));
    case 'exrank':
      return lastChangePerTime(
        type,
        collectExRankChanges(json, events, context.base).map((change) => ({
          event: change.event,
          value: parseLeadingDecimalRational(change.raw),
        })),
      );
    default:
      return [];
  }
}

/** Changes of one type in chart order; of several at one time the last one is the one Be-Music applies. */
function lastChangePerTime(
  type: FingerprintTimelineType,
  changes: ReadonlyArray<{ event: BeMusicEvent; value: number | Rational | undefined }>,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  for (const change of changes) {
    const exact = typeof change.value === 'number' ? rationalFromNumber(change.value) : change.value;
    if (exact === undefined) {
      continue;
    }
    const value = snapValue(exact);
    const time = eventTime(change.event);
    const last = items[items.length - 1];
    if (last && compareTime(last.t, time) === 0) {
      last.v = value;
    } else {
      items.push({ t: time, type, v: value });
    }
  }
  return items;
}

/**
 * STOPs in beats (`collectStopChanges`: of several BMS `#STOPxx` at one position the last wins, bmson stops on one pulse
 * add up). A bmson stop's length is the exact one of its `duration` in pulses ({@link bmsonStopPulses}). A negative BMS
 * `#STOPxx` is the `-1/48` beat LR2 plays for it.
 */
function computeStops(context: ItemContext, events: BeMusicEvent[]): TimelineItem[] {
  const { json, bmson } = context;
  const items: TimelineItem[] = [];
  const beatResolver = createBeatResolver(json);
  for (const stop of collectStopChanges(json, events, beatResolver)) {
    let beats: Rational | undefined;
    const pulses =
      bmson && json.sourceFormat === 'bmson' ? bmsonStopPulses(stop.duration, bmson.resolution) : undefined;
    if (bmson && pulses !== undefined) {
      beats = divideRational(snapValue(createRational(BigInt(pulses))), createRational(BigInt(bmson.resolution)));
    } else {
      const units = rationalFromNumber(stop.duration);
      beats = units && divideRational(snapValue(units), STOP_UNITS_PER_BEAT);
    }
    if (beats === undefined || beats.n === 0n) {
      continue;
    }
    const time = eventTime(stop.event);
    const last = items[items.length - 1];
    if (last && compareTime(last.t, time) === 0) {
      last.v = addRational(last.v, beats);
    } else {
      items.push({ t: time, type: 'stop', v: beats });
    }
  }
  return items;
}

/**
 * The `duration` in pulses of a bmson stop, whose length the chart has in the 1/48 beats of a `#STOPxx`. bmson defines
 * whole pulses, and dividing by the resolution loses none of them; `undefined` for a length that is not one.
 */
function bmsonStopPulses(units: number, resolution: number): number | undefined {
  const pulses = Math.round((units * resolution) / 48);
  return pulses > 0 && (pulses * 48) / resolution === units ? pulses : undefined;
}

/** `#STP xxx.yyy ms` (`parseStpStop`): at position yyy/1000 of measure xxx, in milliseconds; several at one time add up. */
function computeStp(json: BeMusicJSON): TimelineItem[] {
  const byTime = new Map<string, TimelineItem>();
  for (const raw of json.bms.stp) {
    const stop = parseStpStop(raw);
    const duration = stop && parseDecimalRational(stop.durationText);
    if (stop === undefined || duration === undefined) {
      continue;
    }
    const time = createTime(stop.measure, stop.position, 1000);
    const key = `${time.m}:${time.n}/${time.d}`;
    const existing = byTime.get(key);
    if (existing) {
      existing.v = addRational(existing.v, snapValue(duration));
    } else {
      byTime.set(key, { t: time, type: 'stp', v: snapValue(duration) });
    }
  }
  return [...byTime.values()].sort((left, right) => compareTime(left.t, right.t));
}

function computeLengths(context: ItemContext): Map<number, Rational> {
  const lengths = new Map<number, Rational>();
  const { json, bmson } = context;
  if (bmson && bmson.lines.length >= 2) {
    // Exact lengths from the integer pulses of `lines`.
    for (let index = 0; index + 1 < bmson.lines.length; index += 1) {
      const ticks = Math.max(1, bmson.lines[index + 1]! - bmson.lines[index]!);
      const length = snapMeasureLength(createRational(BigInt(ticks), BigInt(bmson.ticksPerMeasure)));
      if (!isRationalEqual(length, RATIONAL_ONE)) {
        lengths.set(index, length);
      }
    }
    return lengths;
  }
  for (const measure of json.measures) {
    if (!(measure.length > 0)) {
      continue;
    }
    const exact = rationalFromNumber(measure.length);
    if (exact === undefined) {
      continue;
    }
    const index = Math.max(0, Math.floor(measure.index));
    const length = snapMeasureLength(exact);
    if (isRationalEqual(length, RATIONAL_ONE)) {
      lengths.delete(index);
    } else {
      lengths.set(index, length);
    }
  }
  return lengths;
}

function optionalSnapped(value: number | undefined): Rational | undefined {
  if (typeof value !== 'number') {
    return undefined;
  }
  const rational = rationalFromNumber(value);
  return rational === undefined ? undefined : snapValue(rational);
}

/** Header values, from the same chart facts the Resolved layer exposes (`judgeRank`, `total`, `barLinesSuppressed`). */
function computeHeader(json: BeMusicJSON, bucketed: ReadonlyMap<string, readonly BeMusicEvent[]>): HeaderItems {
  const bpm = optionalSnapped(resolveInitialBPM(json));
  const genericKeys = json.bms.keyMode ?? resolveGenericBmsonKeyCount(json.bmson?.info?.modeHint);
  return {
    bpm: bpm !== undefined && bpm.n !== 0n ? bpm : createRational(BigInt(DEFAULT_BPM)),
    baseBPM:
      (typeof json.bms.baseBPM === 'number' && json.bms.baseBPM > 0 && optionalSnapped(json.bms.baseBPM)) || null,
    judge: resolveJudge(json),
    total: resolveTotal(json),
    player3: json.bms.player === 3,
    modeHint:
      genericKeys !== undefined
        ? `generic-${genericKeys}keys`
        : (resolveKeyboardModeHint(json.bmson?.info?.modeHint) ?? null),
    lrxLaneType: json.sourceFormat === 'lrx' && isLRXLaneType(json.lrx?.laneType) ? json.lrx.laneType : null,
    extensionLanes: collectLanes(bucketed, resolveExtensionLane),
    unjudgedLanes: collectLanes(bucketed, resolveModeDecidingUnjudgedLane),
    barLines: json.bmson.barLines !== 0,
    playOptions: compileChartPlayOptions({ initial: json.bms.options ?? [] }).options,
  };
}

/** The lanes `resolveLane` finds for the objects that are no notes, ascending. */
function collectLanes(
  bucketed: ReadonlyMap<string, readonly BeMusicEvent[]>,
  resolveLane: (channel: string) => string | undefined,
): string[] {
  const lanes = new Set<string>();
  for (const bucket of [MINES_BUCKET, LANES_ONLY_BUCKET]) {
    for (const event of bucketed.get(bucket) ?? []) {
      const lane = resolveLane(normalizeChannel(event.channel));
      if (lane !== undefined) lanes.add(lane);
    }
  }
  return [...lanes].sort();
}

/**
 * The judge axis: bmson `judge_rank` (100 when absent or not positive); otherwise a positive `#DEFEXRANK`; otherwise
 * `#RANK` (NORMAL when absent), from `resolveJudgeRankFacts`. The rulesets read each through a table of its own.
 */
function resolveJudge(json: BeMusicJSON): JudgeItem {
  const { rank, exRank } = resolveJudgeRankFacts(json);
  const positiveExRank = exRank !== undefined && exRank > 0 ? optionalSnapped(exRank) : undefined;
  if (json.sourceFormat === 'bmson') {
    return { kind: 'bmson', v: positiveExRank ?? createRational(100n) };
  }
  if (positiveExRank !== undefined) {
    return { kind: 'exRank', v: positiveExRank };
  }
  const snappedRank = optionalSnapped(rank);
  return { kind: 'rank', v: snappedRank === undefined ? createRational(2n) : normalizeRank(snappedRank) };
}

/**
 * `#RANK` values every ruleset reads as NORMAL become `2`: LR2 truncates and maps anything outside 0..4 (and 4) to
 * NORMAL; beatoraja maps anything but the integers 0..4 to NORMAL. Values the rulesets disagree on stay as written.
 */
export function normalizeRank(rank: Rational): Rational {
  const isInteger = rank.d === 1n;
  if (isInteger) {
    return rank.n >= 0n && rank.n <= 4n ? rank : createRational(2n);
  }
  const two = createRational(2n);
  const three = createRational(3n);
  const four = createRational(4n);
  const minusOne = createRational(-1n);
  const between = (low: Rational, high: Rational): boolean =>
    compareRational(rank, low) > 0 && compareRational(rank, high) < 0;
  if (compareRational(rank, minusOne) <= 0 || between(two, three) || compareRational(rank, four) > 0) {
    return two;
  }
  return rank;
}

/**
 * TOTAL from `resolveChartTotal`, on its own axis: a positive `#TOTAL` (absolute), or a positive bmson `total` other
 * than 100 (a percentage of the ruleset's default). Everything the rulesets read as their default TOTAL is `null`: a
 * BMS chart without a positive `#TOTAL`, and a bmson chart whose `total` is absent, 0 or below, or 100 (100 %).
 */
function resolveTotal(json: BeMusicJSON): TotalItem {
  const { value, unit } = resolveChartTotal(json);
  const snapped = optionalSnapped(value);
  if (snapped === undefined || snapped.n <= 0n) {
    return null;
  }
  if (unit === 'percent') {
    return isRationalEqual(snapped, createRational(100n)) ? null : { kind: 'bmson', v: snapped };
  }
  return { kind: 'bms', v: snapped };
}

// ---------------------------------------------------------------------------------------------------------------------
// Formatted (document) items
// ---------------------------------------------------------------------------------------------------------------------

export interface FingerprintTime {
  m: string;
  p: string;
}

export interface FingerprintNote {
  m: string;
  p: string;
  lane: string;
  end?: FingerprintTime;
  /** Long-note mode: `"1"` LN, `"2"` CN, `"3"` HCN. On long notes and FREE ZONE notes. */
  ln?: string;
  /**
   * FREE ZONE. In a play document: `true` on a note the engine plays as a FREE ZONE note (a long note one beat long
   * with mode `ln`). In a chart document with `random` nodes: the mode such a note of lane `17` / `27` gets if the lane
   * mode of the outcome uses FREE ZONE.
   */
  fz?: true | string;
  /**
   * On an object of KaleidBeat's FREE ZONE channels (`lane` is `SF`-`SI`): its value is the `#LNOBJ` object, which
   * ends the zone the object before it starts.
   */
  zoneEnd?: true;
}

export interface FingerprintMine {
  m: string;
  p: string;
  lane: string;
  damage: string;
}

export interface FingerprintTimelineEvent {
  m: string;
  p: string;
  type: FingerprintTimelineType;
  v: string;
}

export type FingerprintLength = [measure: string, length: string];

export type FingerprintJudge = { rank: string } | { exRank: string } | { bmson: string };

export type FingerprintTotal = { bms: string } | { bmson: string } | null;

export function formatNote(note: NoteItem, freeZone: 'raw' | 'apply' | 'drop'): FingerprintNote {
  const formatted: FingerprintNote = { m: String(note.t.m), p: formatPosition(note.t), lane: note.lane };
  if (note.fz !== undefined && freeZone === 'apply') {
    formatted.ln = String(note.fz);
    formatted.fz = true;
    return formatted;
  }
  if (note.end !== undefined && note.ln !== undefined) {
    formatted.end = { m: String(note.end.m), p: formatPosition(note.end) };
    formatted.ln = String(note.ln);
  }
  if (note.fz !== undefined && freeZone === 'raw') {
    formatted.fz = String(note.fz);
  }
  if (note.zoneEnd === true) {
    formatted.zoneEnd = true;
  }
  return formatted;
}

export function formatMine(mine: MineItem): FingerprintMine {
  return { m: String(mine.t.m), p: formatPosition(mine.t), lane: mine.lane, damage: formatRational(mine.damage) };
}

export function formatTimeline(item: TimelineItem): FingerprintTimelineEvent {
  return { m: String(item.t.m), p: formatPosition(item.t), type: item.type, v: formatRational(item.v) };
}

export function formatJudge(judge: JudgeItem): FingerprintJudge {
  const v = formatRational(judge.v);
  return judge.kind === 'rank' ? { rank: v } : judge.kind === 'bmson' ? { bmson: v } : { exRank: v };
}

export function formatTotal(total: TotalItem): FingerprintTotal {
  if (total === null) {
    return null;
  }
  return total.kind === 'bms' ? { bms: formatRational(total.v) } : { bmson: formatRational(total.v) };
}

function parseRationalText(text: string): Rational {
  const slash = text.indexOf('/');
  return slash < 0
    ? createRational(BigInt(text))
    : createRational(BigInt(text.slice(0, slash)), BigInt(text.slice(slash + 1)));
}

/** Reads a note of a chart document (raw FREE ZONE form) back into an item. */
export function parseNote(note: FingerprintNote): NoteItem {
  const item: NoteItem = { t: parseTime(note.m, note.p), lane: note.lane };
  if (note.end !== undefined && note.ln !== undefined) {
    item.end = parseTime(note.end.m, note.end.p);
    item.ln = Number.parseInt(note.ln, 10);
  }
  if (typeof note.fz === 'string') {
    item.fz = Number.parseInt(note.fz, 10);
  }
  if (note.zoneEnd === true) {
    item.zoneEnd = true;
  }
  return item;
}

export function parseMine(mine: FingerprintMine): MineItem {
  return { t: parseTime(mine.m, mine.p), lane: mine.lane, damage: parseRationalText(mine.damage) };
}

export function parseTimeline(item: FingerprintTimelineEvent): TimelineItem {
  return { t: parseTime(item.m, item.p), type: item.type, v: parseRationalText(item.v) };
}

export function parseJudge(judge: FingerprintJudge): JudgeItem {
  if ('rank' in judge) return { kind: 'rank', v: parseRationalText(judge.rank) };
  if ('bmson' in judge) return { kind: 'bmson', v: parseRationalText(judge.bmson) };
  return { kind: 'exRank', v: parseRationalText(judge.exRank) };
}

export function parseTotal(total: FingerprintTotal): TotalItem {
  if (total === null) {
    return null;
  }
  return 'bms' in total
    ? { kind: 'bms', v: parseRationalText(total.bms) }
    : { kind: 'bmson', v: parseRationalText(total.bmson) };
}

export function parseRational(text: string): Rational {
  return parseRationalText(text);
}

// ---------------------------------------------------------------------------------------------------------------------
// Sorting and canonical lists
// ---------------------------------------------------------------------------------------------------------------------

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareNoteItems(left: NoteItem, right: NoteItem): number {
  const byTime = compareTime(left.t, right.t);
  if (byTime !== 0) {
    return byTime;
  }
  const byLane = compareStrings(left.lane, right.lane);
  if (byLane !== 0) {
    return byLane;
  }
  if (left.end === undefined || right.end === undefined) {
    const byEnd = (left.end === undefined ? 0 : 1) - (right.end === undefined ? 0 : 1);
    if (byEnd !== 0) {
      return byEnd;
    }
  } else {
    const byEnd = compareTime(left.end, right.end);
    if (byEnd !== 0) {
      return byEnd;
    }
  }
  return (
    (left.ln ?? 0) - (right.ln ?? 0) ||
    (left.fz ?? 0) - (right.fz ?? 0) ||
    (left.zoneEnd === true ? 1 : 0) - (right.zoneEnd === true ? 1 : 0)
  );
}

export function compareMineItems(left: MineItem, right: MineItem): number {
  return (
    compareTime(left.t, right.t) || compareStrings(left.lane, right.lane) || compareRational(left.damage, right.damage)
  );
}

export function compareTimelineItems(left: TimelineItem, right: TimelineItem): number {
  return compareTime(left.t, right.t) || compareStrings(left.type, right.type) || compareRational(left.v, right.v);
}

/** Items of a whole chart (or a composed outcome), flattened out of their buckets. */
export interface FlatItems {
  notes: NoteItem[];
  mines: MineItem[];
  timeline: TimelineItem[];
  lengths: Map<number, Rational>;
  header: HeaderItems;
}

export function flattenItems(items: ChartItems): FlatItems {
  const notes: NoteItem[] = [];
  for (const list of items.lanes.values()) {
    // One by one: a call takes only so many arguments, and a lane can hold more notes than that.
    for (const note of list) notes.push(note);
  }
  const timeline: TimelineItem[] = [];
  for (const list of items.timeline.values()) {
    for (const item of list) timeline.push(item);
  }
  return { notes, mines: [...items.mines], timeline, lengths: items.lengths, header: items.header };
}

/** The chart-file extension the lane mode reads (spec 3.5, `.n2s` reads as `.pms`); any other counts as none. */
export type LaneModeExtension = '.pms' | null;

export type FootPedalChannel = '17' | '26';

/** The lane-mode inputs that come from outside the notes and headers of an outcome (spec 3.5). */
export interface LaneModeSource {
  extension: LaneModeExtension;
  /**
   * The channels that are the foot pedal in an outcome whose lanes allow it; absent when no outcome has a pedal. Which
   * lanes an outcome uses is only known per outcome, so a chart document keeps this input rather than the answer.
   */
  footPedal?: readonly FootPedalChannel[];
}

/**
 * The lane-mode extension of a chart path or bare extension: only the last path segment counts, as in
 * `resolveChartPlayVariant`. A Nanasi Groove 2 `.n2s` chart holds a `.pms` file and reads as `.pms`.
 */
export function resolveLaneModeExtension(chartPath: string | undefined): LaneModeExtension {
  return isPMSChartPath(chartPath) ? '.pms' : null;
}

/** The {@link LaneModeSource} of a chart, whose control flow may be unresolved. */
export function resolveLaneModeSource(chartPath: string | undefined, json: BeMusicJSON): LaneModeSource {
  const extension = resolveLaneModeExtension(chartPath);
  const footPedal = extension === null ? resolveFootPedalCandidates(chartPath, json) : [];
  return footPedal.length > 0 ? { extension, footPedal } : { extension };
}

/**
 * The channels `detectFootPedal` can answer for some outcome of a chart: an object of the channel is outside control flow
 * or on one of its lines, and nothing outside control flow, which every outcome holds, rules the pedal out.
 */
function resolveFootPedalCandidates(chartPath: string | undefined, json: BeMusicJSON): FootPedalChannel[] {
  const bms = json.sourceFormat === 'bms';
  if (!bms && json.prepared?.channel26Role !== 'pedal') return [];
  const channels = collectAuthoredChannels(json.events);
  const always = readPedalLanes(channels);
  // A 2P key or a 2P FREE ZONE outside control flow makes every outcome a double-play chart.
  if (always.secondKey || always.secondZone) return [];
  const possibleChannels = new Set(channels);
  for (const entry of json.bms.controlFlow) {
    if (entry.kind === 'object' && entry.events.length > 0) possibleChannels.add(entry.channel);
  }
  const possible = possibleChannels.size === channels.size ? always : readPedalLanes(possibleChannels);
  const candidates: FootPedalChannel[] = [];
  if (bms && possible.zone && !always.secondScratch && hasFootPedalPath(chartPath)) candidates.push('17');
  if (json.prepared?.channel26Role !== 'scratch' && possible.secondScratch && possible.key) candidates.push('26');
  return candidates;
}

/** The foot pedal of one outcome, from the lanes that hold notes in it and the chart's candidates. */
function resolveFingerprintFootPedal(
  notes: ReadonlyArray<NoteItem>,
  laneMode: ChartPlayVariant,
  candidates: readonly FootPedalChannel[] | undefined,
): FootPedalChannel | undefined {
  if (candidates === undefined || candidates.length === 0) return undefined;
  const lanes = new Set<string>();
  for (const note of notes) lanes.add(note.lane);
  return detectFootPedal(
    {
      sourceFormat: 'bms',
      prepared: candidates.includes('26') ? {} : { channel26Role: 'scratch' },
      events: [...lanes].map((channel) => ({ channel })),
    },
    laneMode,
    candidates.includes('17') ? 'FP' : undefined,
  );
}

/**
 * Lane mode from the lane-mode inputs: the lanes that hold notes, the extension, `#PLAYER 3`, the bmson keyboard
 * `mode_hint`, the LRX `lanetype`, the lanes of KaleidBeat's potions and dummy objects and those of the mines and
 * invisible objects (spec 3.5).
 */
export function resolveFingerprintLaneMode(
  notes: ReadonlyArray<NoteItem>,
  extension: LaneModeExtension,
  player3: boolean,
  modeHint: KeyboardModeHint | `generic-${number}keys` | null,
  lrxLaneType: number | null = null,
  extensionLanes: readonly string[] = [],
  unjudgedLanes: readonly string[] = [],
): ChartPlayVariant {
  const lanes = new Set<string>(extensionLanes);
  // As invisible objects (`3x` / `4x`), which count for the mode just as mines do.
  for (const lane of unjudgedLanes) lanes.add(`${lane[0] === '1' ? '3' : '4'}${lane[1]!}`);
  for (const note of notes) {
    lanes.add(note.lane);
  }
  return resolveChartPlayVariant({
    chartPath: extension ?? undefined,
    events: [...lanes].map((channel) => ({ channel })),
    bms: { player: player3 ? 3 : 1 },
    ...(modeHint !== null ? { bmson: { info: { modeHint } } } : {}),
    ...(lrxLaneType !== null ? { lrx: { laneType: lrxLaneType } } : {}),
  });
}

/**
 * Applies the drops that depend on the state in effect (spec 3.4) to one timeline type, in time order: a BPM change to
 * the BPM in effect, a SCROLL change to the SCROLL in effect, an `#EXRANK` change to the previous `#EXRANK`, and the
 * SPEED keyframes whose removal leaves the speed curve unchanged.
 */
export function dropNoOpChanges(
  type: FingerprintTimelineType,
  items: ReadonlyArray<TimelineItem>,
  initialBPM: Rational,
): TimelineItem[] {
  const sorted = [...items].sort((left, right) => compareTime(left.t, right.t));
  if (type === 'speed') {
    return dropRedundantSpeedKeyframes(sorted);
  }
  if (type !== 'bpm' && type !== 'scroll' && type !== 'exrank') {
    return sorted;
  }
  let current: Rational | undefined = type === 'bpm' ? initialBPM : type === 'scroll' ? RATIONAL_ONE : undefined;
  const kept: TimelineItem[] = [];
  for (const item of sorted) {
    if (current !== undefined && isRationalEqual(current, item.v)) {
      continue;
    }
    current = item.v;
    kept.push(item);
  }
  return kept;
}

/**
 * SPEED is interpolated linearly (in beats) between keyframes, and holds the first one's value before it and the last
 * one's after it, as in Bemuse and beatoraja 0.9.0. So the curve runs through a head keyframe of the first value at
 * measure 0, position 0, whether the chart has one there or not. Within each maximal run of equal consecutive values
 * (head included) only the run's first and last keyframes matter, and the trailing run only its first. The head is
 * written only when its value is not 1, so a curve that is 1 throughout has no keyframes.
 */
function dropRedundantSpeedKeyframes(sorted: ReadonlyArray<TimelineItem>): TimelineItem[] {
  const opening = sorted[0];
  if (opening === undefined) return [];
  const origin: FpTime = { m: 0, n: 0, d: 1 };
  const explicitHead = compareTime(opening.t, origin) === 0;
  const head: TimelineItem = explicitHead ? opening : { t: origin, type: 'speed', v: opening.v };
  const points = explicitHead ? sorted : [head, ...sorted];
  const runs: Array<{ first: TimelineItem; last: TimelineItem }> = [];
  for (const item of points) {
    const run = runs[runs.length - 1];
    if (run && isRationalEqual(run.last.v, item.v)) {
      run.last = item;
    } else {
      runs.push({ first: item, last: item });
    }
  }
  const kept: TimelineItem[] = [];
  runs.forEach((run, index) => {
    kept.push(run.first);
    if (index < runs.length - 1 && run.last !== run.first) {
      kept.push(run.last);
    }
  });
  return isRationalEqual(head.v, RATIONAL_ONE) ? kept.filter((item) => item !== head) : kept;
}

export interface CanonicalLists {
  laneMode: ChartPlayVariant;
  footPedalChannel: FootPedalChannel | undefined;
  notes: FingerprintNote[];
  mines: FingerprintMine[];
  timeline: FingerprintTimelineEvent[];
  /** Last measure holding an included event, `-1` when there is none. */
  maxMeasure: number;
}

/**
 * The mines the Resolved layer plays among `notes` (`dropCoveredMines`). Potions, listed as mines of negative damage, all
 * stay. With `freeZone`, the notes of a FREE ZONE cover only their own position.
 */
export function dropCoveredMineItems(
  mines: readonly MineItem[],
  notes: readonly NoteItem[],
  freeZone: boolean,
): MineItem[] {
  if (mines.length === 0) return [];
  const isCovered = createMineCoverTest(
    notes.map(({ lane, t, end, fz }) => ({ lane, from: t, to: freeZone && fz !== undefined ? t : (end ?? t) })),
    compareTime,
  );
  return mines.filter(({ lane, t, damage }) => damage.n < 0n || !isCovered(lane, t));
}

/**
 * Canonical play lists of a fully resolved outcome: lane mode, FREE ZONE, the mines notes take the place of, the
 * state-dependent drops, and sorting.
 */
export function canonicalizeItems(items: FlatItems, source: LaneModeSource): CanonicalLists {
  const laneMode = resolveFingerprintLaneMode(
    items.notes,
    source.extension,
    items.header.player3,
    items.header.modeHint,
    items.header.lrxLaneType,
    items.header.extensionLanes,
    items.header.unjudgedLanes,
  );
  const footPedalChannel = resolveFingerprintFootPedal(items.notes, laneMode, source.footPedal);
  const freeZone = footPedalChannel !== '17' && variantUsesFreeZone(laneMode) ? 'apply' : 'drop';
  const notes = [...items.notes].sort(compareNoteItems);
  const mines = dropCoveredMineItems(items.mines, items.notes, freeZone === 'apply').sort(compareMineItems);
  const byType = new Map<FingerprintTimelineType, TimelineItem[]>();
  for (const item of items.timeline) {
    const list = byType.get(item.type);
    if (list) {
      list.push(item);
    } else {
      byType.set(item.type, [item]);
    }
  }
  const timeline: TimelineItem[] = [];
  for (const [type, list] of byType) {
    for (const item of dropNoOpChanges(type, list, items.header.bpm)) timeline.push(item);
  }
  timeline.sort(compareTimelineItems);
  let maxMeasure = -1;
  for (const note of notes) {
    maxMeasure = Math.max(
      maxMeasure,
      note.t.m,
      freeZone === 'apply' && note.fz !== undefined ? -1 : (note.end?.m ?? -1),
    );
  }
  for (const item of mines) {
    maxMeasure = Math.max(maxMeasure, item.t.m);
  }
  for (const item of timeline) {
    maxMeasure = Math.max(maxMeasure, item.t.m);
  }
  return {
    laneMode,
    footPedalChannel,
    notes: notes.map((note) => formatNote(note, freeZone)),
    mines: mines.map(formatMine),
    timeline: timeline.map(formatTimeline),
    maxMeasure,
  };
}

export function formatLengths(lengths: Map<number, Rational>, count: number): FingerprintLength[] {
  return [...lengths.entries()]
    .filter(([measure, length]) => measure < count && !isRationalEqual(length, RATIONAL_ONE))
    .sort((left, right) => left[0] - right[0])
    .map(([measure, length]): FingerprintLength => [String(measure), formatRational(length)]);
}
