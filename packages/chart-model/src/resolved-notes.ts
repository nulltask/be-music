import {
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  normalizeObjectKey,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import { resolveBMSLongNotes, resolveLNOBJLongNotes, type BeatResolver, type ChartPlayVariant } from './index.ts';
import { compareLineOrders } from './beats.ts';
import { classifyExtensionChannel } from './extension-channels.ts';
import { selectLaneNote } from './lane-pairs.ts';
import { createLaneRoleReader } from './long-notes.ts';
import {
  DEFAULT_LONG_NOTE_MODE,
  isLongNoteMode,
  resolveBmsonChartLongNoteMode,
  resolveChartLongNoteMode,
  resolveObjectLongNoteMode,
  resolveLandmineDamage,
  resolveLandmineDamageBase,
  type LongNoteMode,
} from './note-rules.ts';
import type { TimingResolver } from './timing.ts';

/**
 * What a resolved note is: a judged tap, a judged long note, a landmine, an invisible (keysound-only) object, or a
 * KaleidBeat potion (the opposite of a mine).
 */
export type ResolvedNoteKind = 'tap' | 'ln' | 'mine' | 'invisible' | 'potion';

/**
 * One note of a resolved chart, with every format rule already applied: the lane is the playable `1x` / `2x` channel
 * (invisible `3x` / `4x`, `#LNTYPE` `5x` / `6x` and mine `Dx` / `Ex` objects are mapped onto it), times are in beats and
 * seconds after BPM / STOP / `#STP`, and a long note carries its end and its LN / CN / HCN mode.
 */
export interface ResolvedNote {
  readonly kind: ResolvedNoteKind;
  /** The playable lane channel (`11`..`1Z`, `21`..`2Z`), normalized. */
  readonly channel: string;
  readonly beat: number;
  readonly seconds: number;
  /** `ln` only: where the long note ends. */
  readonly endBeat?: number;
  readonly endSeconds?: number;
  /** `ln` only: the long-note mode (bmson per-note `t` > `info.ln_type` > `#LNMODE` > LN). */
  readonly lnMode?: LongNoteMode;
  /** `ln` only: the note sits on a FREE ZONE column (`17` / `27` in the That-Which-Must-Not-Be-Named families), which has a fixed one-beat tail. */
  readonly freeZone?: true;
  /**
   * `ln` only: a judged FREE ZONE (KaleidBeat's `SF`-`SI` objects) on the FREE ZONE column `17` / `27`, from `beat` to
   * `endBeat`. The whole zone is one judged note of the scratch lane beside it (`16` / `26`).
   */
  readonly judgedZone?: true;
  /**
   * A {@link freeZone} or {@link judgedZone} only: it took the place of a note of its column, which still leaves none for
   * a mine up to this beat.
   */
  readonly replacedUntilBeat?: number;
  /**
   * `tap` only: the note lies inside a {@link judgedZone} of its lane. Hitting it counts towards the zone's judgment;
   * it has none of its own and is not counted as a note.
   */
  readonly zoneInner?: true;
  /** The keysound slot (the object value normalized under the chart's `#BASE`). For a mine, its object value. */
  readonly sampleKey: string;
  /** `mine` only: the gauge damage in percent (`resolveLandmineDamage`). */
  readonly damage?: number;
  /** `potion` only: the gauge recovery in percent (`resolvePotionRecovery`). */
  readonly recovery?: number;
  /** A KaleidBeat dummy note (`ResolvedChart.dummyNotes`): drawn like its `kind` and never judged. */
  readonly dummy?: true;
  /** The source event the note was resolved from, for keysound lookup and diagnostics. */
  readonly event: BeMusicEvent;
  /** bmson layered note: every constituent source event, including `event`, triggered by one press. */
  readonly soundEvents?: readonly BeMusicEvent[];
  /** bmson `up`: source slice played when this long note's tail is resolved. */
  readonly endSoundEvent?: BeMusicEvent;
  /** LRX chain notes that follow this note: played after a press that sounds it (see {@link ResolvedChainSound}). */
  readonly chainSounds?: readonly ResolvedChainSound[];
}

/**
 * An LRX chain note (`cn="1"`) tied to the judged note before it on its lane. plugout plays it whenever a press sounds
 * that note, `delaySeconds` after the press: as far after the note as it is in the chart. Its event stays in the background channel for players that do not judge.
 */
export interface ResolvedChainSound {
  readonly event: BeMusicEvent;
  /** Chart seconds from the note it follows to the chain note, ≥ 0. */
  readonly delaySeconds: number;
}

export interface ResolvedNoteLists {
  /** Judged notes (`tap` / `ln`): at most one per lane and position, sorted by beat, then lane, then object value. */
  notes: ResolvedNote[];
  /**
   * Notes that lost their lane and position to a note in `notes` and carry a different keysound: not judged or drawn,
   * but their keysound still belongs to the chart. BMS hosts sound them as background audio; bmson keeps
   * them on the judged note in `soundEvents`.
   */
  shadowedNotes: ResolvedNote[];
  /** The bmson notes a long note of their lane covers ({@link takeCoveredBmsonNotes}): background sounds, not notes. */
  coveredBmsonEvents?: ReadonlySet<BeMusicEvent>;
}

export interface ResolvedNoteContext {
  json: BeMusicJSON;
  timing: TimingResolver;
  beatResolver: BeatResolver;
  sortedEvents: ReadonlyArray<BeMusicEvent>;
  idBase: 36 | 62;
  /** The play variant (only judged notes need it, for FREE ZONE), resolved on demand. */
  resolvePlayVariant: () => ChartPlayVariant;
  inferBmsLNTypeWhenMissing: boolean;
  /**
   * Overrides whether `17` / `27` are FREE ZONE instead of reading it from the play variant. The chart fingerprint
   * resolves with `false` and applies FREE ZONE itself once an outcome's lane mode is known.
   */
  freeZone?: boolean;
}

/**
 * Where a judged long note's tail comes from, exactly: the `#LNOBJ` end object or the closing `#LNTYPE 1` object
 * (`event`), one cell after the last object of an `#LNTYPE 2` run (`after-event`), a bmson length in pulses or an LRX
 * length in ticks (`pulses`), the fixed one-beat FREE ZONE tail (`free-zone`), or one beat after the last object of a
 * judged zone (`beat-after-event`).
 */
export type JudgedNoteTail =
  | { readonly kind: 'event'; readonly event: BeMusicEvent }
  | { readonly kind: 'after-event'; readonly event: BeMusicEvent }
  | { readonly kind: 'pulses'; readonly pulses: number }
  | { readonly kind: 'free-zone' }
  | { readonly kind: 'beat-after-event'; readonly event: BeMusicEvent };

/** A judged note before freezing: what {@link resolveJudgedNotes} keeps, plus the exact source of its tail. */
export interface JudgedNoteEntry {
  readonly event: BeMusicEvent;
  readonly channel: string;
  readonly beat: number;
  readonly lnMode?: LongNoteMode;
  /** A FREE ZONE note (`17` / `27` under a variant that has FREE ZONE): judged by nobody, so not scored. */
  readonly freeZone?: true;
  /** A judged FREE ZONE (see `ResolvedNote.judgedZone`). */
  readonly judgedZone?: true;
  /** A tap inside a judged FREE ZONE of its lane (see `ResolvedNote.zoneInner`). */
  readonly zoneInner?: true;
  /** Set exactly when the note is a long note. */
  readonly tail?: JudgedNoteTail;
}

/** plugout counts and judges an LRX long note's end, which Be-Music calls a CN. */
const LRX_LONG_NOTE_MODE: LongNoteMode = 2;

/** A FREE ZONE note's fixed tail, in beats. */
const FREE_ZONE_BEAT_LENGTH = 1;

interface MutableNote {
  event: BeMusicEvent;
  channel: string;
  beat: number;
  seconds: number;
  endBeat?: number;
  endSeconds?: number;
  lnMode?: LongNoteMode;
  freeZone?: true;
  judgedZone?: true;
  replacedUntilBeat?: number;
  zoneInner?: true;
  tail?: JudgedNoteTail;
  soundEvents?: BeMusicEvent[];
  endSoundEvent?: BeMusicEvent;
  chainSounds?: ResolvedChainSound[];
}

/**
 * Resolves the judged notes.
 *
 * Each lane and position holds at most one judged note, as in beatoraja, whose timeline keeps one note per lane: a
 * later BMS normal-channel object replaces an earlier one before long-note pairing. Dedicated long notes take
 * precedence over taps at their start. bmson layers notes from different sound channels.
 *
 * A note inside a long note of its lane or at its end is none ({@link dropCoveredBMSNotes},
 * {@link takeCoveredBmsonNotes}): the lane is held there. LRX keeps such notes.
 */
export function resolveJudgedNotes(
  context: ResolvedNoteContext,
  droppedStackedNotes?: BeMusicEvent[],
): ResolvedNoteLists {
  const { notes, shadowed, covered } = resolveMutableJudgedNotes(context, droppedStackedNotes);
  return {
    ...(covered.length > 0 ? { coveredBmsonEvents: new Set(covered.map(({ event }) => event)) } : {}),
    notes: notes.map((note) => freezeJudgedNote(note, context.idBase, context.json.sourceFormat === 'bmson')),
    shadowedNotes: shadowed.map((note) =>
      freezeJudgedNote(note, context.idBase, context.json.sourceFormat === 'bmson'),
    ),
  };
}

/**
 * {@link resolveJudgedNotes} before freezing: the judged and shadowed notes with the exact source of each long note's
 * tail. Not part of the package API; the chart fingerprint reads exact positions from it.
 */
export function resolveJudgedNoteEntries(context: ResolvedNoteContext): {
  notes: JudgedNoteEntry[];
  shadowed: JudgedNoteEntry[];
} {
  return resolveMutableJudgedNotes(context);
}

function resolveMutableJudgedNotes(
  context: ResolvedNoteContext,
  droppedStackedNotes?: BeMusicEvent[],
): { notes: MutableNote[]; shadowed: MutableNote[]; covered: MutableNote[] } {
  const { json, timing, beatResolver } = context;
  const freeZoneActive = context.freeZone ?? variantUsesFreeZone(context.resolvePlayVariant());
  const bmsonResolution = json.sourceFormat === 'bmson' ? Math.max(1, json.bmson.info.resolution || 240) : undefined;
  const pulsesPerBeat = json.sourceFormat === 'lrx' ? LRX_TICKS_PER_BEAT : bmsonResolution;
  const beatAfter =
    pulsesPerBeat === undefined ? undefined : createPulseOffsetResolver(json, beatResolver, pulsesPerBeat);
  const chartLongNoteMode = resolveBmsonChartLongNoteMode(json);
  const notes: MutableNote[] = [];

  // KaleidBeat's FREE ZONE objects, in chart order: `SF` / `SH` objects by lane, and `SG` / `SI` objects by lane.
  let zoneObjects: Map<string, ZoneObject[]> | undefined;
  for (const event of context.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    if (channel.charCodeAt(0) === 0x53) {
      // Only where `17` / `27` are FREE ZONE columns, as for the objects written there. A bmson chart has them from
      // KaleidBeat's `free_zone_channels`.
      const zone =
        freeZoneActive && (json.sourceFormat === 'bms' || json.sourceFormat === 'bmson')
          ? classifyExtensionChannel(channel)
          : undefined;
      if (zone?.kind !== 'free-zone' && zone?.kind !== 'free-zone-long') continue;
      const value = event.value.toUpperCase();
      if (value === '' || value === '00') continue;
      const key = `${zone.kind}:${zone.lane}`;
      const object = { event, lane: zone.lane, beat: beatResolver.eventToBeat(event) };
      const list = (zoneObjects ??= new Map()).get(key);
      if (list) list.push(object);
      else zoneObjects.set(key, [object]);
      continue;
    }
    if (!isLaneChannel(channel) || (channel.charCodeAt(0) !== 0x31 && channel.charCodeAt(0) !== 0x32)) {
      continue;
    }
    if (json.sourceFormat === 'bmson' && event.bmson?.up === true) continue;
    const beat = beatResolver.eventToBeat(event);
    const note: MutableNote = { event, channel, beat, seconds: timing.beatToSeconds(beat) };
    if (freeZoneActive && (channel === '17' || channel === '27')) {
      note.endBeat = beat + FREE_ZONE_BEAT_LENGTH;
      note.freeZone = true;
      note.tail = { kind: 'free-zone' };
    } else if (event.bmson?.l && event.bmson.l > 0 && bmsonResolution !== undefined) {
      note.endBeat = beatAfter!(event, event.bmson.l);
      note.tail = { kind: 'pulses', pulses: event.bmson.l };
    } else if (json.sourceFormat === 'lrx' && event.lrx?.length && event.lrx.length > 0) {
      note.endBeat = beatAfter!(event, event.lrx.length);
      note.tail = { kind: 'pulses', pulses: event.lrx.length };
    }
    if (note.endBeat !== undefined) {
      note.endSeconds = timing.beatToSeconds(note.endBeat);
      // plugout judges an LRX long note's end as a note of its own: a CN.
      note.lnMode =
        json.sourceFormat === 'lrx' ? LRX_LONG_NOTE_MODE : resolveBmsonLongNoteMode(event, chartLongNoteMode);
    }
    notes.push(note);
  }

  if (zoneObjects !== undefined) {
    const endObject = resolveZoneEndObject(json, context.idBase);
    for (const [key, objects] of zoneObjects) {
      const zones = key.startsWith('free-zone-long')
        ? pairJudgedZones(objects)
        : mergeJudgedZones(objects, endObject, context.idBase);
      for (const zone of zones) {
        notes.push({
          event: zone.start.event,
          channel: zone.start.lane,
          beat: zone.start.beat,
          seconds: timing.beatToSeconds(zone.start.beat),
          endBeat: zone.endBeat,
          endSeconds: timing.beatToSeconds(zone.endBeat),
          lnMode: resolveBmsonLongNoteMode(zone.start.event, chartLongNoteMode),
          judgedZone: true,
          tail: zone.tail,
        });
      }
    }
  }

  const bmsLongNoteMode = resolveBMSLongNoteMode(json);
  const normalObjects = json.sourceFormat === 'bms' ? selectBMSNormalObjects(json, notes) : notes;
  const withLNOBJ = applyLNOBJLongNotes(context, normalObjects, bmsLongNoteMode);
  appendLNTypeLongNotes(context, withLNOBJ, bmsLongNoteMode);
  withLNOBJ.sort(compareNotes);
  const covered = json.sourceFormat === 'bmson' ? takeCoveredBmsonNotes(withLNOBJ) : [];
  const shadowed = collapseSamePositionNotes(withLNOBJ, json.sourceFormat === 'bmson', droppedStackedNotes);
  if (json.sourceFormat === 'bms') dropCoveredBMSNotes(withLNOBJ, shadowed);
  if (json.sourceFormat === 'bmson') {
    const endSounds = new Map<string, BeMusicEvent>();
    const endKey = (channel: string, beat: number): string => `${channel}:${Math.round(beat * bmsonResolution!)}`;
    // Source-channel order is retained by the parser's slot keys: later definitions replace earlier ones.
    for (const event of context.sortedEvents) {
      if (event.bmson?.up === true)
        endSounds.set(endKey(normalizeChannel(event.channel), beatResolver.eventToBeat(event)), event);
    }
    for (const note of withLNOBJ) {
      if (note.endBeat === undefined) continue;
      // A chart stitched for a course has places between two pulses, and its long notes end a trace before their place.
      note.endSoundEvent =
        endSounds.get(endKey(note.channel, note.endBeat)) ??
        endSounds.get(endKey(note.channel, note.endBeat + PULSE_EPSILON / bmsonResolution!));
    }
  }
  if (json.sourceFormat === 'lrx') linkLRXChainSounds(context, withLNOBJ);
  if (zoneObjects !== undefined) markZoneInnerNotes(withLNOBJ);
  return { notes: withLNOBJ, shadowed, covered };
}

/** How far off a whole pulse a position may be and still be one: beats are sums of measure lengths. */
const PULSE_EPSILON = 1e-3;

/**
 * Finds the beat a number of pulses after an event, as the beat of an event there is found: from its measure and its
 * position in that measure. The plain sum of beats can be one rounding step more, which put the end of a long note after
 * a STOP on the same pulse. An end between two pulses keeps the sum.
 */
function createPulseOffsetResolver(
  json: BeMusicJSON,
  { eventToBeat, measureToBeat }: BeatResolver,
  pulsesPerBeat: number,
): (event: BeMusicEvent, pulses: number) => number {
  let definedMeasures = 0;
  for (const { index } of json.measures) definedMeasures = Math.max(definedMeasures, Math.floor(index) + 1);
  return (event, pulses) => {
    const endBeat = eventToBeat(event) + pulses / pulsesPerBeat;
    // The measure that starts on the end pulse holds it, even when the sum falls just short of it.
    const reached = endBeat + PULSE_EPSILON / pulsesPerBeat;
    let measure = Math.max(0, Math.floor(event.measure));
    while (measure < definedMeasures && measureToBeat(measure + 1) <= reached) measure += 1;
    // Past the measures with a length of their own, each is four beats.
    if (measure >= definedMeasures) measure += Math.max(0, Math.floor((reached - measureToBeat(measure)) / 4));
    const start = measureToBeat(measure);
    const position = (endBeat - start) * pulsesPerBeat;
    const length = (measureToBeat(measure + 1) - start) * pulsesPerBeat;
    return isWholePulse(position) && isWholePulse(length)
      ? measureToBeat(measure, Math.round(position) / Math.round(length))
      : endBeat;
  };
}

function isWholePulse(pulse: number): boolean {
  return Math.abs(pulse - Math.round(pulse)) <= PULSE_EPSILON;
}

/** One object of KaleidBeat's FREE ZONE channels (`SF`-`SI`), on the FREE ZONE column `lane` (`17` / `27`). */
interface ZoneObject {
  event: BeMusicEvent;
  lane: string;
  beat: number;
}

interface JudgedZone {
  start: ZoneObject;
  endBeat: number;
  tail: JudgedNoteTail;
}

/** Slack when a zone object sits exactly where the zone before it ends: beats are sums of measure lengths. */
const ZONE_MERGE_EPSILON_BEATS = 1e-9;

/**
 * The object `#LNOBJ` names (the last such header), which ends a zone when it follows the zone's first object. Not part
 * of the package API.
 */
export function resolveZoneEndObject(json: BeMusicJSON, idBase: 36 | 62): string | undefined {
  let last: string | undefined;
  for (const value of json.bms.lnObjs ?? []) {
    if (typeof value === 'string' && value.length > 0) last = value;
  }
  return last === undefined ? undefined : normalizeObjectKey(last, idBase);
}

/**
 * The zones of one lane's `SF` / `SH` objects, as KaleidBeat builds them. A zone starts on an object. When the next
 * object of the lane is the `#LNOBJ` object, the zone ends there. Otherwise it lasts one beat, and every further object
 * that starts no later than the zone ends extends it to one beat after itself.
 */
function mergeJudgedZones(objects: ZoneObject[], endObject: string | undefined, idBase: 36 | 62): JudgedZone[] {
  const zones: JudgedZone[] = [];
  for (let index = 0; index < objects.length;) {
    const start = objects[index]!;
    const next = objects[index + 1];
    if (
      next !== undefined &&
      endObject !== undefined &&
      next.beat > start.beat &&
      normalizeObjectKey(next.event.value, idBase) === endObject
    ) {
      zones.push({ start, endBeat: next.beat, tail: { kind: 'event', event: next.event } });
      index += 2;
      continue;
    }
    let last = start;
    index += 1;
    while (
      index < objects.length &&
      objects[index]!.beat <= last.beat + FREE_ZONE_BEAT_LENGTH + ZONE_MERGE_EPSILON_BEATS
    ) {
      last = objects[index]!;
      index += 1;
    }
    zones.push({
      start,
      endBeat: last.beat + FREE_ZONE_BEAT_LENGTH,
      tail: { kind: 'beat-after-event', event: last.event },
    });
  }
  return zones;
}

/**
 * The zones of one lane's `SG` / `SI` objects: each two objects in a row are the start and the end of a zone. A start
 * nothing ends (or whose end is not after it) makes a zone of one beat.
 */
function pairJudgedZones(objects: ZoneObject[]): JudgedZone[] {
  const zones: JudgedZone[] = [];
  for (let index = 0; index < objects.length; index += 2) {
    const start = objects[index]!;
    const end = objects[index + 1];
    zones.push(
      end !== undefined && end.beat > start.beat
        ? { start, endBeat: end.beat, tail: { kind: 'event', event: end.event } }
        : {
            start,
            endBeat: start.beat + FREE_ZONE_BEAT_LENGTH,
            tail: { kind: 'beat-after-event', event: start.event },
          },
    );
  }
  return zones;
}

/**
 * Marks the taps inside a judged zone: those of the scratch lane beside the zone's column (`16` for `17`, `26` for
 * `27`) from the zone's start to its end, both included. A tap inside two zones belongs to the one that starts first.
 * Long notes keep their own judgment. `notes` is in beat order, so the zones that start by a note are followed along
 * with it, and the latest end among them tells whether one still covers it.
 */
function markZoneInnerNotes(notes: MutableNote[]): void {
  const zonesByLane = new Map<string, { zones: MutableNote[]; next: number; coveredUntil: number }>();
  for (const note of notes) {
    if (note.judgedZone !== true) continue;
    const lane = note.channel === '17' ? '16' : '26';
    const list = zonesByLane.get(lane);
    if (list) list.zones.push(note);
    else zonesByLane.set(lane, { zones: [note], next: 0, coveredUntil: Number.NEGATIVE_INFINITY });
  }
  if (zonesByLane.size === 0) return;
  for (const note of notes) {
    if (note.endBeat !== undefined) continue;
    const lane = zonesByLane.get(note.channel);
    if (lane === undefined) continue;
    for (; lane.next < lane.zones.length && lane.zones[lane.next]!.beat <= note.beat; lane.next += 1)
      lane.coveredUntil = Math.max(lane.coveredUntil, lane.zones[lane.next]!.endBeat!);
    if (note.beat <= lane.coveredUntil + ZONE_MERGE_EPSILON_BEATS) note.zoneInner = true;
  }
}

/**
 * Ties each LRX chain note to the judged note before it on its lane, in chart order, as plugout links a lane's notes: a chain note follows the last note of its lane that is not one, together with the chain notes between
 * them. A chain note with no such note stays a background sound.
 */
function linkLRXChainSounds(context: ResolvedNoteContext, notes: MutableNote[]): void {
  const judged = new Map<BeMusicEvent, MutableNote>();
  for (const note of notes) judged.set(note.event, note);
  const previous = new Map<string, MutableNote>();
  for (const event of context.sortedEvents) {
    const note = judged.get(event);
    if (note !== undefined) {
      previous.set(note.channel, note);
      continue;
    }
    // A hidden chain note is in no lane list in plugout, so it follows nothing.
    const lane = event.lrx?.chain === true && event.lrx.damage !== 0 ? event.lrx.lane : undefined;
    const base = lane === undefined ? undefined : previous.get(lane);
    if (base === undefined) continue;
    const seconds = context.timing.beatToSeconds(context.beatResolver.eventToBeat(event));
    (base.chainSounds ??= []).push({ event, delaySeconds: Math.max(0, seconds - base.seconds) });
  }
}

/**
 * Resolves the landmines (`Dx` / `Ex`), on the lane they sit on, with their gauge damage. Of several mines at one
 * position of a lane one counts, as in LR2. LR2 does not define which; this is the one of the first line, as in
 * beatoraja. The notes of the lane can still take the place of a mine ({@link dropCoveredMines}). With `keepStacked`,
 * every mine of a position counts.
 */
export function resolveMineNotes(context: ResolvedNoteContext, keepStacked = false): ResolvedNote[] {
  const mines: ResolvedNote[] = [];
  /** The index in `mines` of the last mine of each lane. */
  const lastOfLane = new Map<string, number>();
  for (const event of context.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const side = channel.charCodeAt(0);
    if (!isLaneChannel(channel) || (side !== 0x44 && side !== 0x45)) {
      continue;
    }
    const beat = context.beatResolver.eventToBeat(event);
    const lane = `${side === 0x44 ? '1' : '2'}${channel[1]!}`;
    const last = lastOfLane.get(lane);
    const stacked = !keepStacked && last !== undefined && mines[last]!.beat === beat;
    if (stacked && compareLineOrders(mines[last]!.event, event, channel) <= 0) continue;
    const index = stacked ? last : mines.length;
    lastOfLane.set(lane, index);
    mines[index] = {
      kind: 'mine',
      channel: lane,
      beat,
      seconds: context.timing.beatToSeconds(beat),
      sampleKey: normalizeObjectKey(event.value, context.idBase, context.json.sourceFormat === 'bmson'),
      damage: resolveLandmineDamage(
        event,
        context.idBase,
        context.json.sourceFormat,
        resolveLandmineDamageBase(context.json),
      ),
      event,
    };
  }
  return mines;
}

/**
 * The `mines` that no judged note of their lane takes the place of: a note at the same position, or a long note from its
 * start to its end, both included. LR2 sorts the objects of a lane into one list that holds one object at a time, and
 * drops what falls in a long note; beatoraja drops the same mines. Which of a note and a mine at one position LR2 keeps
 * depends on its sort, so this follows beatoraja, where the note always stays.
 *
 * A FREE ZONE note only covers its own position, as its tail is no long note. A judged zone, which sits beside the lanes,
 * covers nothing. A note whose place one of them takes, such as a `5x` / `6x` long note, still covers what it did.
 */
export function dropCoveredMines(mines: ResolvedNote[], notes: readonly ResolvedNote[]): ResolvedNote[] {
  if (mines.length === 0) return mines;
  const spans: MineCover<number>[] = [];
  for (const note of notes) {
    const { channel: lane, beat: from, replacedUntilBeat } = note;
    if (note.judgedZone !== true) spans.push({ lane, from, to: mineCoverEnd(note) });
    if (replacedUntilBeat !== undefined) spans.push({ lane, from, to: replacedUntilBeat });
  }
  const isCovered = createMineCoverTest(spans, (left, right) => left - right);
  return mines.filter(({ channel, beat }) => !isCovered(channel, beat));
}

/** The last beat a note that is no judged zone leaves no place for a mine at. */
function mineCoverEnd({ beat, endBeat, freeZone }: Pick<ResolvedNote, 'beat' | 'endBeat' | 'freeZone'>): number {
  return freeZone === true ? beat : (endBeat ?? beat);
}

/** The stretch of a lane where a judged note leaves no place for a mine, both ends included. */
export interface MineCover<Time> {
  readonly lane: string;
  readonly from: Time;
  readonly to: Time;
}

/** Tells whether one of `covers` holds a place on a lane. The rule of {@link dropCoveredMines}, on any clock. */
export function createMineCoverTest<Time>(
  covers: Iterable<MineCover<Time>>,
  compare: (left: Time, right: Time) => number,
): (lane: string, at: Time) => boolean {
  const lanes = new Map<string, { from: Time; to: Time }[]>();
  for (const { lane, from, to } of covers) {
    const list = lanes.get(lane);
    if (list) list.push({ from, to });
    else lanes.set(lane, [{ from, to }]);
  }
  for (const list of lanes.values()) {
    list.sort((left, right) => compare(left.from, right.from));
    // Each entry then tells how far the lane is covered by the notes up to it.
    for (let index = 1; index < list.length; index += 1) {
      if (compare(list[index - 1]!.to, list[index]!.to) > 0) list[index]!.to = list[index - 1]!.to;
    }
  }
  return (lane, at) => {
    const list = lanes.get(lane);
    if (list === undefined) return false;
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare(list[middle]!.from, at) <= 0) low = middle + 1;
      else high = middle;
    }
    return low > 0 && compare(at, list[low - 1]!.to) <= 0;
  };
}

/**
 * Resolves the invisible objects (`3x` / `4x`): not judged, but they set the lane's keysound in manual play. An LRX
 * hidden (`dmg="0"`) lane note is one too, on its lane, besides the background sound it plays: plugout makes it the
 * lane's keysound once it plays, and reads BMS invisible objects as such notes.
 */
export function resolveInvisibleNotes(context: ResolvedNoteContext): ResolvedNote[] {
  const invisible: ResolvedNote[] = [];
  for (const event of context.sortedEvents) {
    const hiddenLane = event.lrx?.damage === 0 ? event.lrx.lane : undefined;
    if (hiddenLane !== undefined && context.json.sourceFormat === 'lrx') {
      const beat = context.beatResolver.eventToBeat(event);
      invisible.push({
        kind: 'invisible',
        channel: hiddenLane,
        beat,
        seconds: context.timing.beatToSeconds(beat),
        sampleKey: normalizeObjectKey(event.value, context.idBase, false),
        event,
      });
      continue;
    }
    const channel = normalizeChannel(event.channel);
    const side = channel.charCodeAt(0);
    if (!isLaneChannel(channel) || (side !== 0x33 && side !== 0x34)) {
      continue;
    }
    const beat = context.beatResolver.eventToBeat(event);
    invisible.push({
      kind: 'invisible',
      channel: `${side === 0x33 ? '1' : '2'}${channel[1]!}`,
      beat,
      seconds: context.timing.beatToSeconds(beat),
      sampleKey: normalizeObjectKey(event.value, context.idBase, context.json.sourceFormat === 'bmson'),
      event,
    });
  }
  return invisible;
}

/**
 * Are channels `17` / `27` FREE ZONE under this variant?
 *
 * They're real key columns in POPN-9 (lane 7 of the nine-column bank) and in the 24-key keyboard modes (lane 7 of the
 * 24-column bank), where stamping the FREE ZONE one-beat tail would turn an ordinary tap into a phantom long note — and
 * would shadow a genuine `#LNOBJ` tail authored on the same channel. Every That-Which-Must-Not-Be-Named family keeps them as FREE ZONE.
 */
export function variantUsesFreeZone(variant: ChartPlayVariant): boolean {
  return ['5', '7', '10', '14'].includes(variant);
}

/**
 * Whether `channel` is a FREE ZONE column under `variant` (`17` / `27`, see {@link variantUsesFreeZone}): its notes have
 * a fixed one-beat tail but are judged by nobody, so they are not long notes.
 */
export function isFreeZoneChannel(channel: string, variant: ChartPlayVariant): boolean {
  return (channel === '17' || channel === '27') && variantUsesFreeZone(variant);
}

/**
 * Whether a resolved note is a long note a player holds: an `ln` note with a tail, not a FREE ZONE note or a judged
 * zone, whose tail only marks the zone. What a chart lists as its long notes (the LN tag, the LN feature) counts these.
 */
export function isHeldLongNote(
  note: Pick<ResolvedNote, 'kind' | 'endBeat' | 'freeZone'> & Pick<Partial<ResolvedNote>, 'judgedZone'>,
): boolean {
  return note.kind === 'ln' && note.endBeat !== undefined && note.freeZone !== true && note.judgedZone !== true;
}

/**
 * Whether a judged note counts as one note of the chart: not a FREE ZONE note of `17` / `27`, which nobody judges,
 * and not a tap inside a judged FREE ZONE, which counts as one note itself.
 */
export function isCountedNote(note: Pick<ResolvedNote, 'freeZone' | 'zoneInner'>): boolean {
  return note.freeZone !== true && note.zoneInner !== true;
}

/**
 * Whether `channel` places an invisible object (`3x` / `4x`) on a lane: one that sets the lane's keysound in manual
 * play but is neither judged nor sounded by auto play.
 */
export function isInvisibleNoteChannel(channel: string): boolean {
  const normalized = normalizeChannel(channel);
  const side = normalized.charCodeAt(0);
  return isLaneChannel(normalized) && (side === 0x33 || side === 0x34);
}

/**
 * Lane codes span the classic `1`-`9` columns plus the extended `A`-`Z` columns the 24-key (Keyboardmania) modes author
 * lanes 10..24 on — `1A..1O` / `2A..2O` for playable notes, and the matching `3X` / `4X`, `DX` / `EX` families for
 * invisible objects and landmines.
 */
function isLaneChannel(normalizedChannel: string): boolean {
  if (normalizedChannel.length !== 2) {
    return false;
  }
  const laneCode = normalizedChannel.charCodeAt(1);
  return (laneCode >= 0x31 && laneCode <= 0x39) || (laneCode >= 0x41 && laneCode <= 0x5a);
}

function freezeJudgedNote(note: MutableNote, idBase: 36 | 62, allowLongKeys: boolean): ResolvedNote {
  const sampleKey = normalizeObjectKey(note.event.value, idBase, allowLongKeys);
  if (note.endBeat === undefined) {
    return {
      kind: 'tap',
      channel: note.channel,
      beat: note.beat,
      seconds: note.seconds,
      ...(note.zoneInner ? { zoneInner: true as const } : {}),
      sampleKey,
      event: note.event,
      ...(note.soundEvents ? { soundEvents: note.soundEvents } : {}),
      ...(note.chainSounds ? { chainSounds: note.chainSounds } : {}),
    };
  }
  const resolved: {
    -readonly [K in keyof ResolvedNote]: ResolvedNote[K];
  } = {
    kind: 'ln',
    channel: note.channel,
    beat: note.beat,
    seconds: note.seconds,
    endBeat: note.endBeat,
    endSeconds: note.endSeconds,
    lnMode: note.lnMode,
    ...(note.endSoundEvent ? { endSoundEvent: note.endSoundEvent } : {}),
    sampleKey,
    event: note.event,
    ...(note.soundEvents ? { soundEvents: note.soundEvents } : {}),
    ...(note.chainSounds ? { chainSounds: note.chainSounds } : {}),
  };
  if (note.freeZone) {
    resolved.freeZone = true;
  }
  if (note.judgedZone) {
    resolved.judgedZone = true;
  }
  if (note.replacedUntilBeat !== undefined) resolved.replacedUntilBeat = note.replacedUntilBeat;
  return resolved;
}

/**
 * Keeps one note per lane and position in `notes` (sorted by {@link compareNotes}) and returns the dropped notes whose
 * keysound differs from every note kept or returned before them at that position.
 *
 * Long notes are resolved first, so a `5x` / `6x` or `#LNOBJ` long note and a tap on its start compete here and the
 * long note wins — beatoraja also replaces a tap at a `5x` start with the long note. bmson keeps the first sound
 * channel's note whatever its length and layers only notes of the same length onto it. Between notes of the same kind the
 * first in sort order wins. For BMS normal-channel objects with recorded line order, replacements were already
 * applied before pairing. For bmson the first sound channel is the note beatoraja judges.
 */
function collapseSamePositionNotes(
  notes: MutableNote[],
  layered: boolean,
  droppedStackedNotes?: BeMusicEvent[],
): MutableNote[] {
  const shadowed: MutableNote[] = [];
  let writeIndex = 0;
  let groupStart = 0;
  while (groupStart < notes.length) {
    const first = notes[groupStart]!;
    let groupEnd = groupStart + 1;
    while (
      groupEnd < notes.length &&
      notes[groupEnd]!.beat === first.beat &&
      notes[groupEnd]!.channel === first.channel
    ) {
      groupEnd += 1;
    }
    if (groupEnd - groupStart === 1) {
      notes[writeIndex] = first;
      writeIndex += 1;
      groupStart = groupEnd;
      continue;
    }
    let keptIndex = groupStart;
    // bmson keeps the first sound channel's note, as beatoraja does; BMS prefers a long note over a tap.
    for (let index = groupStart; !layered && index < groupEnd; index += 1) {
      if (notes[index]!.endBeat !== undefined) {
        keptIndex = index;
        break;
      }
    }
    const kept = notes[keptIndex]!;
    for (let index = groupStart; (kept.judgedZone ?? kept.freeZone) === true && index < groupEnd; index += 1) {
      const note = notes[index]!;
      if (index === keptIndex || note.judgedZone === true) continue;
      kept.replacedUntilBeat = Math.max(kept.replacedUntilBeat ?? note.beat, mineCoverEnd(note));
    }
    if (layered) {
      // Only notes of the kept length layer onto it. beatoraja warns about and drops a note of another length, sound
      // included (BMSONDecoder); it stays in `shadowed`, which bmson hosts never schedule.
      const events = new Map<string, BeMusicEvent>();
      for (let index = groupStart; index < groupEnd; index += 1) {
        const note = notes[index]!;
        if (note.endBeat !== kept.endBeat) droppedStackedNotes?.push(note.event);
        else if (!events.has(note.event.value)) events.set(note.event.value, note.event);
      }
      kept.soundEvents = [...events.values()];
    }
    const soundedValues = new Set<string>([kept.event.value]);
    for (let index = groupStart; index < groupEnd; index += 1) {
      const note = notes[index]!;
      if (index === keptIndex || soundedValues.has(note.event.value)) {
        continue;
      }
      soundedValues.add(note.event.value);
      shadowed.push(note);
    }
    notes[writeIndex] = kept;
    writeIndex += 1;
    groupStart = groupEnd;
  }
  notes.length = writeIndex;
  return shadowed;
}

/** Whether a player holds `note`: the tail of a FREE ZONE only marks the zone. */
function isHeld(note: MutableNote): boolean {
  return note.endBeat !== undefined && note.freeZone !== true && note.judgedZone !== true;
}

/**
 * Takes the notes that start after a long note of their lane and no later than its end out of `notes` (sorted, one per
 * lane and position) and `shadowed`, sound included, as LR2 does: a lane takes the next object only once the long note
 * has ended. A long note taken out so covers nothing itself.
 *
 * An `#LNTYPE 2` run ends one cell after its last object, where the next note can stand: neither LR2 nor beatoraja reads
 * such runs, and the run itself has no object there.
 */
function dropCoveredBMSNotes(notes: MutableNote[], shadowed: MutableNote[]): void {
  const held = new Map<string, MutableNote>();
  const dropped = new Set<string>();
  const placeOf = ({ channel, beat }: MutableNote): string => `${channel}:${beat}`;
  let kept = 0;
  for (const note of notes) {
    const before = held.get(note.channel);
    if (
      before !== undefined &&
      note.judgedZone !== true &&
      (note.beat < before.endBeat! || (note.beat === before.endBeat && before.tail?.kind !== 'after-event'))
    ) {
      dropped.add(placeOf(note));
      continue;
    }
    if (isHeld(note)) held.set(note.channel, note);
    notes[kept] = note;
    kept += 1;
  }
  notes.length = kept;
  if (dropped.size === 0) return;
  kept = 0;
  for (const note of shadowed) {
    if (dropped.has(placeOf(note))) continue;
    shadowed[kept] = note;
    kept += 1;
  }
  shadowed.length = kept;
}

/**
 * Takes the bmson notes a long note of their lane leaves no place for out of `notes` (sorted) and returns them. LR2 has
 * no bmson, so this follows beatoraja, which goes through the sound channels in order: a note after the start of a long
 * note and no later than its end is not judged, nor is a long note that would run over a note placed before it. Both
 * sound in the background instead.
 */
function takeCoveredBmsonNotes(notes: MutableNote[]): MutableNote[] {
  const lanes = new Map<string, MutableNote[]>();
  /** How far the long notes of each lane reach, and the lanes where a note starts within that. */
  const reach = new Map<string, number>();
  const contested = new Set<string>();
  for (const note of notes) {
    if (note.freeZone === true || note.judgedZone === true) continue;
    const lane = lanes.get(note.channel);
    if (lane) lane.push(note);
    else lanes.set(note.channel, [note]);
    const reached = reach.get(note.channel);
    if (reached !== undefined && note.beat <= reached) contested.add(note.channel);
    if (note.endBeat !== undefined) reach.set(note.channel, Math.max(reached ?? note.endBeat, note.endBeat));
  }
  const covered = new Set<MutableNote>();
  for (const channel of contested) {
    /** The notes placed so far, by start. None reaches the next one. */
    const placed: MutableNote[] = [];
    // `notes` is in beat order, and so stay the notes of one sound channel.
    const inChannelOrder = lanes
      .get(channel)!
      .sort((left, right) => compareSampleKeys(left.event.value, right.event.value));
    for (const note of inChannelOrder) {
      let low = 0;
      let high = placed.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (placed[middle]!.beat < note.beat) low = middle + 1;
        else high = middle;
      }
      const before = placed[low - 1];
      const next = placed[low];
      if (before?.endBeat !== undefined && note.beat <= before.endBeat) {
        covered.add(note);
        continue;
      }
      // Notes of one position share it or give way to the first (`collapseSamePositionNotes`).
      if (next?.beat === note.beat) continue;
      if (next !== undefined && note.endBeat !== undefined && next.beat <= note.endBeat) covered.add(note);
      else placed.splice(low, 0, note);
    }
  }
  if (covered.size === 0) return [];
  let kept = 0;
  for (const note of notes) {
    if (covered.has(note)) continue;
    notes[kept] = note;
    kept += 1;
  }
  notes.length = kept;
  return [...covered];
}

/** The order of the sound channels of a bmson chart, which the parser numbers: past two digits a key is longer. */
function compareSampleKeys(left: string, right: string): number {
  if (left.length !== right.length) return left.length - right.length;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareNotes(left: MutableNote, right: MutableNote): number {
  if (left.beat !== right.beat) {
    return left.beat - right.beat;
  }
  if (left.channel !== right.channel) {
    return left.channel < right.channel ? -1 : 1;
  }
  return compareSampleKeys(left.event.value, right.event.value);
}

/**
 * Keeps one normal-channel object at each place of a lane, see {@link selectLaneNote}. Older IR without line order keeps
 * its legacy behavior.
 */
function selectBMSNormalObjects(json: BeMusicJSON, notes: MutableNote[]): MutableNote[] {
  if (!notes.some((note) => note.event.bmsLineOrder !== undefined)) return notes;
  const readRole = createLaneRoleReader(json);
  const selected: MutableNote[] = [];
  for (let from = 0, to = 0; from < notes.length; from = to) {
    const first = notes[from]!;
    to = from + 1;
    while (to < notes.length && notes[to]!.beat === first.beat && notes[to]!.channel === first.channel) to += 1;
    if (to - from === 1) {
      selected.push(first);
      continue;
    }
    const place = notes.slice(from, to);
    const winner = selectLaneNote(
      place.map((note) => ({ at: note.beat, role: readRole(note.event), order: note.event.bmsLineOrder, note })),
    );
    if (winner !== undefined) selected.push(winner.note);
    else selected.push(...place);
  }
  return selected;
}

/** Turns `#LNOBJ` starts into long notes and drops their end objects. Returns the kept notes. */
function applyLNOBJLongNotes(
  { json, timing, inferBmsLNTypeWhenMissing }: ResolvedNoteContext,
  notes: MutableNote[],
  longNoteMode: LongNoteMode,
): MutableNote[] {
  if (json.sourceFormat !== 'bms') {
    return notes;
  }
  const resolved = resolveLNOBJLongNotes(json, { inferLNTypeWhenMissing: inferBmsLNTypeWhenMissing });
  if (resolved.endEvents.size === 0) {
    return notes;
  }
  const kept: MutableNote[] = [];
  for (const note of notes) {
    if (resolved.endEvents.has(note.event) || resolved.endSoundEvents.has(note.event)) {
      continue;
    }
    if (typeof note.endBeat === 'number' && Number.isFinite(note.endBeat) && note.endBeat > note.beat) {
      kept.push(note);
      continue;
    }
    const endBeat = resolved.startToEndBeat.get(note.event);
    const endEvent = resolved.startToEndEvent.get(note.event);
    if (typeof endBeat === 'number' && Number.isFinite(endBeat) && endBeat > note.beat && endEvent !== undefined) {
      note.endBeat = endBeat;
      note.endSeconds = timing.beatToSeconds(endBeat);
      // A KaleidBeat `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` end names the note's mode; `#LNOBJ` leaves it to the chart.
      note.lnMode = resolved.startToMode.get(note.event) ?? longNoteMode;
      note.tail = { kind: 'event', event: endEvent };
      const endSound = resolved.startToEndSoundEvent.get(note.event);
      if (endSound !== undefined) note.endSoundEvent = endSound;
    }
    kept.push(note);
  }
  return kept;
}

/** Appends the `#LNTYPE` long notes authored on `5x` / `6x`. */
function appendLNTypeLongNotes(context: ResolvedNoteContext, notes: MutableNote[], longNoteMode: LongNoteMode): void {
  const { json, timing } = context;
  if (json.sourceFormat !== 'bms') {
    return;
  }
  const resolved = resolveBMSLongNotes(json, { inferLNTypeWhenMissing: context.inferBmsLNTypeWhenMissing });
  for (const longNote of resolved.notes) {
    const endBeat =
      typeof longNote.endBeat === 'number' && longNote.endBeat > longNote.beat && longNote.endEvent !== undefined
        ? longNote.endBeat
        : undefined;
    notes.push({
      event: longNote.event,
      channel: longNote.channel,
      beat: longNote.beat,
      seconds: timing.beatToSeconds(longNote.beat),
      endBeat,
      endSeconds: endBeat !== undefined ? timing.beatToSeconds(endBeat) : undefined,
      lnMode: endBeat !== undefined ? resolveObjectLongNoteMode(longNote.event, longNoteMode) : undefined,
      tail:
        endBeat !== undefined
          ? { kind: resolved.lnType === 2 ? 'after-event' : 'event', event: longNote.endEvent! }
          : undefined,
    });
  }
}

/** BMS #LNOBJ / #LNTYPE use the same chart-level LNMODE / HDX LONGMODE precedence. */
function resolveBMSLongNoteMode(json: BeMusicJSON): LongNoteMode {
  return json.sourceFormat === 'bms' ? resolveChartLongNoteMode(json) : DEFAULT_LONG_NOTE_MODE;
}

/**
 * Long-note mode for a bmson-style long note (and a FREE ZONE tail), per the beatoraja bmson extension precedence:
 * per-note `t` > chart-level `info.ln_type` > default (LN).
 */
export function resolveBmsonLongNoteMode(
  event: BeMusicEvent,
  chartLongNoteMode: LongNoteMode | undefined,
): LongNoteMode {
  const noteType = event.bmson?.t;
  if (isLongNoteMode(noteType)) {
    return noteType;
  }
  return chartLongNoteMode ?? DEFAULT_LONG_NOTE_MODE;
}
