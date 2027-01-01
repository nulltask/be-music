import {
  resolveChart,
  type ChartPlayVariant,
  type LongNoteMode,
  type ResolvedChainSound,
  type ResolvedNote,
} from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';

/**
 * A judged (or invisible) note as the engine plays it: a {@link ResolvedNote} from `resolveChart` (`@be-music/chart-model`)
 * plus the per-play state the engine mutates (`judged`, and `channel` under lane options).
 */
export interface TimedPlayableNote {
  event: BeMusicEvent;
  /** Constituent bmson source events, including `event`, sounded by the same input. */
  soundEvents?: readonly BeMusicEvent[];
  /** bmson up source slice attached to the long-note tail. */
  endSoundEvent?: BeMusicEvent;
  /** LRX chain notes a press that sounds this note plays after it (`ResolvedNote.chainSounds`). */
  chainSounds?: readonly ResolvedChainSound[];
  channel: string;
  beat: number;
  endBeat?: number;
  endSeconds?: number;
  longNoteMode?: LongNoteMode;
  /** The mode the note had before the Long Note Override changed it to {@link longNoteMode}; absent when it did not. */
  sourceLongNoteMode?: LongNoteMode;
  /** Added by the source long-note modifier; its effective endpoint is recorded for replay. */
  generatedLongNote?: true;
  /** A long note whose tail the long-note modifier took: it is played as a tap, and a replay records that it was not. */
  tailRemoved?: true;
  /** A copy that NOTES DOUBLE made (`doubleNanasiChartNotes`): a replay tells it from the note it shares a lane with. */
  doubled?: true;
  /**
   * Which note this is of those at one microsecond on one lane of the chart, with the same `#CONDITIONAL` tag or none, on
   * all but the first (`numberAlternates`): a lane option can part them, and a replay tells them apart by it.
   */
  alternate?: number;
  visibleUntilBeat?: number;
  seconds: number;
  judged: boolean;
  /**
   * How late (ms, < 0 early) the press was that drew the note's one miss (`RulesetConfig.oneMissPerNote`): the note then
   * waits on the lane, or went by. Absent once a press took the note.
   */
  missDeltaMs?: number;
  /** That miss was a BAD, which judged the note, and not an empty POOR. */
  missIsBad?: true;
  invisible?: true;
  /** A KaleidBeat dummy note: drawn like a tap or a long note, never judged and never sounded. */
  dummy?: true;
  /** The note is an object of the FREE ZONE channels (`17` / `27`): drawn as a zone, never judged (`ResolvedNote.freeZone`). */
  freeZone?: true;
  /** The note is a judged FREE ZONE drawn on its column (`ResolvedNote.judgedZone`); {@link zone} is what is judged. */
  judgedZone?: true;
  /** The note was resolved inside a judged FREE ZONE (`ResolvedNote.zoneInner`). */
  zoneInner?: true;
  /**
   * Set on the note a judged FREE ZONE is judged as (`linkJudgedZones`): a note of the scratch lane at the zone's end,
   * in `scorableNotes` only. It makes no sound.
   */
  zone?: JudgedZoneLink;
  /**
   * A note of a KaleidBeat `#CONDITIONAL` branch that is not in play: a branch its block has not taken (yet), or a
   * `#DEFAULT` note another branch replaced. It is drawn nowhere (`conditional-play.ts`).
   */
  conditionalHidden?: true;
}

/** What the note of a judged FREE ZONE stands for. */
export interface JudgedZoneLink {
  /** The note the zone is drawn as, on the FREE ZONE column, from the zone's start to its end. */
  column: TimedPlayableNote;
  /** The taps inside the zone, by time: a press that hits one counts towards the zone and is not judged itself. */
  inner: TimedPlayableNote[];
  /**
   * Taps of the zone's lane that a `#CONDITIONAL` branch not in play yet puts in a zone, where none is so far: only the
   * branches of several blocks together make it. They are in no zone until then, this one included.
   */
  waiting?: TimedPlayableNote[];
}

export interface TimedLandmineNote {
  event: BeMusicEvent;
  channel: string;
  beat: number;
  seconds: number;
  judged: boolean;
  mine: true;
  /** Generated beatoraja mines have no explosion sample (source WAV index -1). */
  silent?: true;
  /**
   * A KaleidBeat potion: the opposite of a mine. Held through, it refills the gauge by its recovery
   * (`resolvePotionRecovery`) and changes nothing else; a press ahead of it does nothing.
   */
  potion?: true;
  /** `potion` only: the gauge recovery in percent, as the chart resolved it. */
  recovery?: number;
  /** A mine of a replay: its gauge damage in percent, which the replay holds resolved. Else {@link event} tells it. */
  damage?: number;
  /** A KaleidBeat dummy mine or dummy potion: drawn with the mines, with no effect. */
  dummy?: true;
  /** A mine the mine option added on a row that its microsecond does not tell: a replay records its beat. */
  recordsBeat?: true;
  /** See {@link TimedPlayableNote.alternate}. */
  alternate?: number;
  /** See {@link TimedPlayableNote.conditionalHidden}. */
  conditionalHidden?: true;
}

export interface ExtractTimedNotesOptions {
  includeLandmine?: boolean;
  includeInvisible?: boolean;
  inferBmsLNTypeWhenMissing?: boolean;
  /**
   * Host-resolved play variant. Only consulted to decide whether channels `17` / `27` are FREE ZONE — they're real key
   * columns under POPN-9 and the 24-key keyboard modes. Omit it and the chart is classified from its lanes.
   */
  playVariant?: ChartPlayVariant;
}

export interface ExtractTimedNotesResult {
  playableNotes: TimedPlayableNote[];
  landmineNotes: TimedLandmineNote[];
  invisibleNotes: TimedPlayableNote[];
  /**
   * Playable notes that start on the same lane and position as a note in `playableNotes`, with a different keysound.
   * Only one note per lane and position is judged (see {@link extractTimedNotes}); these are not judged or drawn, but
   * their keysound still belongs to the chart: BMS plays it as background audio, while bmson binds it to the
   * judged note through `soundEvents`.
   */
  shadowedNotes: TimedPlayableNote[];
}

export interface ExtractPlayableNotesOptions {
  inferBmsLNTypeWhenMissing?: boolean;
  /** See {@link ExtractTimedNotesOptions.playVariant}. */
  playVariant?: ChartPlayVariant;
}

/**
 * Extracts the chart's timed notes as fresh, mutable play notes. The notes come from `resolveChart`
 * (`@be-music/chart-model`), which owns every rule: each lane and position holds at most one judged note (a long note wins
 * over a tap, otherwise the lowest object ID / first bmson sound channel), the others are returned in `shadowedNotes`
 * when their keysound differs, and landmines and invisible objects are not collapsed.
 */
export function extractTimedNotes(json: BeMusicJSON, options: ExtractTimedNotesOptions = {}): ExtractTimedNotesResult {
  const resolved = resolveChart(json, {
    playVariant: options.playVariant,
    inferBmsLNTypeWhenMissing: options.inferBmsLNTypeWhenMissing,
  });
  return {
    playableNotes: resolved.notes.map(toTimedPlayableNote),
    landmineNotes: options.includeLandmine !== false ? resolved.mines.map(toTimedLandmineNote) : [],
    invisibleNotes: options.includeInvisible ? resolved.invisibleNotes.map(toTimedInvisibleNote) : [],
    shadowedNotes: resolved.shadowedNotes.map(toTimedPlayableNote),
  };
}

export function extractPlayableNotes(
  json: BeMusicJSON,
  options: ExtractPlayableNotesOptions = {},
): TimedPlayableNote[] {
  return resolveChart(json, options).notes.map(toTimedPlayableNote);
}

export function extractLandmineNotes(json: BeMusicJSON): TimedLandmineNote[] {
  return resolveChart(json).mines.map(toTimedLandmineNote);
}

export function extractInvisiblePlayableNotes(json: BeMusicJSON): TimedPlayableNote[] {
  return resolveChart(json).invisibleNotes.map(toTimedInvisibleNote);
}

/**
 * Every play note carries every field from creation, in one order, with `undefined` for an absent one: notes then share
 * one V8 hidden class, so the judge loop's property reads stay monomorphic. Clear a field by assigning `undefined`, never
 * `delete` (that drops the object into dictionary mode). JSON drops the `undefined` keys.
 */
function createTimedPlayableNote(
  note: ResolvedNote,
  invisible: true | undefined,
  soundEvents: readonly BeMusicEvent[] | undefined,
  endSoundEvent: BeMusicEvent | undefined,
  endBeat: number | undefined,
  endSeconds: number | undefined,
  longNoteMode: LongNoteMode | undefined,
): TimedPlayableNote {
  return {
    event: note.event,
    soundEvents,
    endSoundEvent,
    chainSounds: note.chainSounds,
    channel: note.channel,
    beat: note.beat,
    endBeat,
    endSeconds,
    longNoteMode,
    sourceLongNoteMode: undefined,
    generatedLongNote: undefined,
    tailRemoved: undefined,
    doubled: undefined,
    visibleUntilBeat: undefined,
    seconds: note.seconds,
    judged: false,
    invisible,
  };
}

/** A fresh play note for a resolved judged (`tap` / `ln`) note. */
export function toTimedPlayableNote(note: ResolvedNote): TimedPlayableNote {
  const timed = createTimedPlayableNote(
    note,
    undefined,
    note.soundEvents,
    note.endSoundEvent,
    note.endBeat,
    note.endSeconds,
    note.lnMode,
  );
  // Only the notes of a chart with FREE ZONEs carry these keys.
  if (note.freeZone === true) timed.freeZone = true;
  if (note.judgedZone === true) timed.judgedZone = true;
  if (note.zoneInner === true) timed.zoneInner = true;
  return timed;
}

/** A fresh play note for a resolved invisible object. */
export function toTimedInvisibleNote(note: ResolvedNote): TimedPlayableNote {
  return createTimedPlayableNote(note, true, undefined, undefined, undefined, undefined, undefined);
}

/** A fresh play mine, every field present in one order (see {@link createTimedPlayableNote}). */
export function createTimedLandmineNote(
  event: BeMusicEvent,
  channel: string,
  beat: number,
  seconds: number,
  silent: true | undefined,
): TimedLandmineNote {
  return { event, channel, beat, seconds, judged: false, mine: true, silent };
}

/** A fresh play note for a resolved mine. */
export function toTimedLandmineNote(note: ResolvedNote): TimedLandmineNote {
  return createTimedLandmineNote(note.event, note.channel, note.beat, note.seconds, undefined);
}

/**
 * A fresh play note for a resolved KaleidBeat potion, or for a dummy mine or dummy potion: they travel with the mines
 * (lane options, drawing) and make no sound.
 */
export function toTimedPotionNote(note: ResolvedNote): TimedLandmineNote {
  const timed = createTimedLandmineNote(note.event, note.channel, note.beat, note.seconds, true);
  if (note.kind === 'potion') {
    timed.potion = true;
    if (note.recovery !== undefined) timed.recovery = note.recovery;
  }
  if (note.dummy === true) timed.dummy = true;
  return timed;
}

/** A fresh play note for a resolved KaleidBeat dummy tap or dummy long note: drawn, never judged. */
export function toTimedDummyNote(note: ResolvedNote): TimedPlayableNote {
  const timed = createTimedPlayableNote(
    note,
    undefined,
    undefined,
    undefined,
    note.endBeat,
    note.endSeconds,
    note.endBeat === undefined ? undefined : note.lnMode,
  );
  timed.dummy = true;
  return timed;
}
