import { cloneEditorFields, cloneJSONFields, type JSONFields } from './bmson-extra-fields.ts';
export {
  cloneEditorFields,
  cloneJSONFields,
  collectBmsonExtraFields,
  type JSONValue,
  type JSONFields,
  type BmsonFieldScope,
} from './bmson-extra-fields.ts';

/** Opaque source annotations, excluded from playback and fingerprints. */
export interface BmsonExtraFields {
  extraFields?: JSONFields;
}

import { normalizeASCIIBase36Code, normalizeASCIIBase62Code } from '@be-music/shared-utils/core';
import type { LRXEventExtensions, LRXExtensions } from './lrx.ts';

export { LRX_TICKS_PER_BEAT, type LRXBGACue, type LRXEventExtensions, type LRXExtensions } from './lrx.ts';

/** The `format` of Be-Music JSON: its version is `0.0.0` until the format is stable (docs/versioning.md). */
export const BMS_JSON_FORMAT = 'be-music-json/0.0.0' as const;

/**
 * The format whose rules a chart plays by, which is the format of the file it was read from. A chart written as Be-Music
 * JSON has BMS channels and plays by the BMS rules, so it is `bms` too.
 */
export type BeMusicSourceFormat = 'bms' | 'bmson' | 'lrx';

export type BeMusicPlayLevel = number | string;

/**
 * A chart's judge rank. `index` is `#RANK` (LRX `rank` too): 0 is VERY HARD, 2 NORMAL, 4 VERY EASY. `percent` is a width
 * where 100 is NORMAL: bmson `info.judge_rank`.
 */
export interface BeMusicRank {
  value: number;
  unit: 'index' | 'percent';
}

/**
 * A chart's gauge TOTAL. `absolute` is `#TOTAL` (LRX `total` and a v0.21 bmson `total` too); `percent` is a percentage of
 * the ruleset's own default: bmson `info.total`.
 */
export interface BeMusicTotal {
  value: number;
  unit: 'absolute' | 'percent';
}

export interface BeMusicMetadata {
  title?: string;
  subtitle?: string;
  artist?: string;
  genre?: string;
  comment?: string;
  /** `#STAGEFILE` / bmson `info.eyecatch_image`: full-size loading screen image. */
  stageFile?: string;
  /** bmson `info.title_image`: title artwork shown before play, distinct from the loading image. */
  titleImage?: string;
  /** `#BACKBMP` / bmson `info.back_image`: select-screen banner / preview image (typically 256×256). */
  backBMP?: string;
  /** `#BANNER` / bmson `info.banner_image`: small banner image (typically 300×80). */
  banner?: string;
  /** `#PREVIEW` / bmson `info.preview_music`: the audio file the select screen plays, a path relative to the chart. */
  preview?: string;
  playLevel?: BeMusicPlayLevel;
  /** Absent when the chart sets none, and then the format's default applies. */
  rank?: BeMusicRank;
  /** Absent when the chart sets none, and then the format's default applies. */
  total?: BeMusicTotal;
  /**
   * The kind of the chart's long notes: `1` = LN, `2` = CN, `3` = HCN, `4` = HLN (`#LNMODE`, bmson `info.ln_type`). Absent
   * when the chart sets none, and then the player's own mode applies. A long note with a kind of its own keeps that
   * ({@link BmsonEventExtensions.t}).
   */
  lnMode?: number;
  difficulty?: number;
  bpm: number;
  extras: Record<string, string>;
}

/** The synthesizer sound one WAV slot plays ({@link PreparedChart.wavSynthesis}). */
export interface WAVSlotSynthesis {
  /** The sound definition, as the `#WAVxx` line of its chart has it. */
  definition: string;
  /** The BPM that turns the definition's ticks into time. */
  bpm: number;
  /** How long the gate lasts, in milliseconds. Absent for a sound without one. */
  gateMs?: number;
  /** The voice the slot plays in: a later sound of the same voice cuts an earlier one. */
  voice: string;
  /** The SoundFont file its chart asks for. */
  soundFont?: string;
  /** How many times as fast as its own tempo the chart plays the sound (a NONSTOP FIT stage). Absent for 1. */
  rate?: number;
}

export interface BMSResources {
  wav: Record<string, string>;
  bmp: Record<string, string>;
  bpm: Record<string, number>;
  stop: Record<string, number>;
  /** How many times its normal speed the lane scrolls from an object on: `#SCROLLxx`, bmson's `scroll_events`. */
  scroll: Record<string, number>;
  /** How far apart the notes are drawn at an object: `#SPEEDxx`. */
  speed: Record<string, number>;
  /** The judge rank from an object on, as written: `#EXRANKxx`. */
  exRank: Record<string, string>;
  text: Record<string, string>;
}

export interface BeMusicMeasure {
  index: number;
  length: number;
  /**
   * The order of the line in a BMS file that sets the length. Set when the file has several such lines (`02`) for the
   * measure, one of them inside control flow: the later line wins.
   */
  bmsLineOrder?: number;
}

export type BeMusicPosition = readonly [numerator: number, denominator: number];

export interface BmsonEventExtensions extends BmsonExtraFields {
  /** beatoraja extension: the source slice belongs to the LN ending on this lane and pulse. */
  up?: boolean;
  l?: number;
  c?: boolean;
  /**
   * Per-note long-note type (beatoraja bmson extension `notes[].t`): `1` = LN, `2` = CN, `3` = HCN, and KaleidBeat's
   * `4` = HLN. Only meaningful on long notes (`l > 0`) and takes precedence over the chart-level `info.ln_type`.
   */
  t?: number;
  /**
   * Per-mine gauge damage in 0..100, sourced from a bmson `mine_channels[].notes[].damage` entry (beatoraja
   * extension). Only set on mine events emitted from `mine_channels`; absent on every other event. A bmson mine without
   * it deals no damage, as in beatoraja: its object value is the parser-assigned WAV slot, so the BMS-side rule (the
   * object value read in base 36 is the damage) does not apply to it.
   */
  damage?: number;
  /**
   * The gauge recovery (a percentage) of a KaleidBeat potion read from a bmson `potion_notes[].recovery`, which may
   * have a fraction the object value cannot hold. Only set on potion events; it wins over the object value.
   */
  recovery?: number;
  /**
   * The KaleidBeat `conditional_blocks` branch the object comes from. The objects of each block's `default` branch play
   * like the chart's own until a resolution keeps every branch ({@link BmsonExtensions.conditional}).
   */
  conditional?: BeMusicConditionalTag;
  /**
   * Set on the BGM object a KaleidBeat bmson `free_zone_channels[].name` plays at the start of each of its zones, so the
   * bmson writer leaves it to the document's `free_zone_channels` rather than writing it as a sound channel's note.
   */
  freeZoneSound?: true;
}

export interface BeMusicEvent {
  measure: number;
  channel: string;
  position: BeMusicPosition;
  value: string;
  /**
   * The order of the object's line in a BMS file. Set on note (`1x` / `2x`), mine (`Dx` / `Ex`), BPM, STOP, SCROLL and
   * SPEED objects when the file has several lines of their measure and channel, inside control flow or not: the later
   * line wins a position, among mines the earlier one.
   */
  bmsLineOrder?: number;
  /**
   * The order of the object's line in a BMS file, on the two objects that tell LR2's first note: a visible note, and an
   * object before the first visible note whose line comes below that note's. LR2 takes the latter for the first note.
   * It says nothing of which object wins a position.
   */
  lr2LineOrder?: number;
  bmson?: BmsonEventExtensions;
  /** LRX note values (sound parameters, long-note length, chain notes); only on events of an LRX chart. */
  lrx?: LRXEventExtensions;
  /** What preparing the chart for play worked out for this object. Never in a file. */
  prepared?: PreparedEvent;
}

/** The part of a {@link PreparedChart} that belongs to one object. */
export interface PreparedEvent {
  /**
   * The KaleidBeat `#CONDITIONAL` branch the object belongs to: `block` indexes {@link PreparedChart.conditionalBlocks},
   * `branch` that block's `branches`. Only set on a chart resolved with every branch kept.
   */
  conditional?: BeMusicConditionalTag;
  /** Where in its sound the object starts, in a stitched NONSTOP chart: the stage's own time, whatever the FIT speed. */
  sampleOffsetSeconds?: number;
  /** How much of its sound the object plays from there. Absent for all of the rest. */
  sampleDurationSeconds?: number;
  /**
   * On the first object of a long note in a NONSTOP chart stitched as BMS: the mode the stage's chart or the course gives
   * the note (as `metadata.lnMode`), where the long notes of the course differ in it. One without a mode takes the
   * player's LN MODE. It wins over the mode of the chart.
   */
  lnMode?: number;
}

export interface BeMusicConditionalTag {
  block: number;
  branch: number;
}

/**
 * A bmson chart's KaleidBeat `conditional_blocks`: the objects of the branches other than each block's `default`,
 * which a resolution that keeps every branch adds (each has its branch in `event.bmson.conditional`), and the WAV
 * keys only they use. The field itself stays in the document's unknown fields, which is how the bmson writer puts it
 * back.
 */
export interface BmsonConditionalBranches {
  blocks: BMSConditionalBlock[];
  events: BeMusicEvent[];
  wavKeys: string[];
}

export interface ConditionalReversalPath {
  blocks: Array<{ branch: number; defaultBranch: number; timeUs: number }>;
  reversalTimeUs: number | null;
}

/** A KaleidBeat `#CONDITIONAL` block of a resolved chart. */
export interface BMSConditionalBlock {
  /** Only evaluate this block when the enclosing block chose this branch. */
  parent?: BeMusicConditionalTag;
  measureLengths?: Array<BeMusicMeasure & { branch: number }>;
  /** Where the block is evaluated, in measures: the integer part is the measure, the fraction the position in it. */
  measure: number;
  /** `#WHEN` / `#ELSEWHEN` branches carry their condition as written; the `#DEFAULT` branch carries `default`. */
  branches: Array<{ when?: string; default?: true }>;
}

/** The bmson `info` fields that no other format has. The others are in `metadata`. */
export interface BmsonInfoExtensions extends BmsonExtraFields {
  /**
   * Contributor list per the bmson 1.0.0 spec — entries are authored as `"key:value"` strings (e.g. `"illust:foo"`,
   * `"obj:bar"`). Stored verbatim; consumers that want the structured `{ role, name }` form can run each entry through
   * {@link parseBmsonSubartist}.
   */
  subartists?: string[];
  chartName?: string;
  resolution?: number;
  modeHint?: string;
}

export interface BmsonBGAHeaderEntry extends BmsonExtraFields {
  id: number;
  name: string;
}

export interface BmsonBGAEvent extends BmsonExtraFields {
  y: number;
  /** Absent when the source omits it, as an `id_set`-only layer event may; beatoraja then reads Java's default 0. */
  id?: number;
  /** beatoraja layer-event alternatives, in authored order; overrides id for layer_events when present. */
  idSet?: number[];
  condition?: string;
  interval?: number;
}

export interface BmsonBGASequenceFrame extends BmsonExtraFields {
  /** Elapsed milliseconds from the sequence trigger, independent of pulse resolution. */
  time: number;
  /** Zero-based bga_header array index, as in beatoraja. Missing id (or -2147483648) ends the sequence. */
  id?: number;
}

export interface BmsonBGASequence extends BmsonExtraFields {
  id: number;
  sequence: BmsonBGASequenceFrame[];
}

export interface BmsonBGAExtensions extends BmsonExtraFields {
  sequences?: BmsonBGASequence[];
  header: BmsonBGAHeaderEntry[];
  events: BmsonBGAEvent[];
  layerEvents: BmsonBGAEvent[];
  poorEvents: BmsonBGAEvent[];
}

export interface BmsonBPMEventEntry extends BmsonExtraFields {
  y: number;
  bpm: number;
}

export interface BmsonStopEventEntry extends BmsonExtraFields {
  y: number;
  duration: number;
}

/**
 * beatoraja extension — `scroll_events[]` shape. From pulse `y` on, the lane scrolls at `rate` times its normal speed
 * (BMS `#SCROLLxx`), until the next scroll event.
 */
export interface BmsonScrollEventEntry extends BmsonExtraFields {
  y: number;
  rate: number;
}

export interface BmsonSoundNoteEntry extends BmsonExtraFields {
  x?: number;
  y: number;
  l?: number;
  c?: boolean;
  /** beatoraja extension: attach this source slice to an LN end instead of creating a tap. */
  up?: boolean;
  /** beatoraja bmson extension — per-note long-note type (`1` = LN, `2` = CN, `3` = HCN) for notes with `l > 0`. */
  t?: number;
}

export interface BmsonSoundChannelEntry extends BmsonExtraFields {
  name: string;
  notes: BmsonSoundNoteEntry[];
}

/**
 * beatoraja extension — `key_channels[].notes[]` shape. `key_channels` hold hidden (invisible) notes: keysounds placed
 * on a lane that are never judged, which the parser turns into BMS invisible objects (`3x` / `4x`). beatoraja reads
 * only `x` and `y` from them.
 */
export interface BmsonKeyNoteEntry extends BmsonExtraFields {
  x?: number;
  y: number;
  /** @deprecated Not read: hidden notes have no length. Kept so older IR producers still type-check. */
  l?: number;
  /** @deprecated Not read: hidden notes do not slice their sample. Kept so older IR producers still type-check. */
  c?: boolean;
  /**
   * @deprecated Not read: `key_channels` are hidden notes, not mines. Mine damage lives on
   * {@link BmsonMineNoteEntry.damage}.
   */
  damage?: number;
}

export interface BmsonKeyChannelEntry extends BmsonExtraFields {
  name: string;
  notes: BmsonKeyNoteEntry[];
}

/**
 * beatoraja extension — `mine_channels[].notes[]` shape. Each note is a mine on lane `x` at pulse `y`, with a gauge
 * `damage` (0..100 percent). The channel `name` is the sample played when the mine explodes.
 */
export interface BmsonMineNoteEntry extends BmsonExtraFields {
  x?: number;
  y: number;
  damage?: number;
}

export interface BmsonMineChannelEntry extends BmsonExtraFields {
  name: string;
  notes: BmsonMineNoteEntry[];
}

export interface BmsonExtensions extends BmsonExtraFields {
  /** Opaque channel annotations keyed by the parser-assigned WAV slot. */
  channelExtraFields?: Record<string, JSONFields>;
  channelKinds?: Record<string, 'sound' | 'key' | 'mine'>;
  /** Barline annotations keyed by normalized pulse. */
  lineExtraFields?: Record<string, JSONFields>;
  version?: string;
  info: BmsonInfoExtensions;
  bga: BmsonBGAExtensions;
  /**
   * How many bar lines the chart writes in `lines`. They are at the starts of the measures from 0 on, whose lengths are in
   * {@link BeMusicJSON.measures}, so the number is all that is left to say. `0` is `lines: []`, a chart that shows no bar
   * line. Absent when the chart has no `lines`: it then has one at the start of every measure.
   */
  barLines?: number;
  /** KaleidBeat `conditional_blocks`, see {@link BmsonConditionalBranches}. */
  conditional?: BmsonConditionalBranches;
}

export type BMSControlFlowCommand =
  | 'RANDOM'
  | 'SETRANDOM'
  | 'IF'
  | 'ELSEIF'
  | 'ELSE'
  | 'ENDIF'
  | 'ENDRANDOM'
  | 'SWITCH'
  | 'SETSWITCH'
  | 'CASE'
  | 'SKIP'
  | 'DEF'
  | 'ENDSW'
  | BMSConditionalCommand;

/**
 * KaleidBeat's `#CONDITIONAL` block: `#CONDITIONAL <measure>`, then `#WHEN <condition>` / `#ELSEWHEN <condition>`
 * branches and a `#DEFAULT` branch, closed by `#ENDCONDITIONAL`. The branch is picked during play from live values. A
 * chart is resolved with every branch kept for that, or with the `#DEFAULT` branches alone.
 */
export type BMSConditionalCommand = 'CONDITIONAL' | 'WHEN' | 'ELSEWHEN' | 'DEFAULT' | 'ENDCONDITIONAL';

export interface BMSControlFlowDirectiveEntry {
  kind: 'directive';
  command: BMSControlFlowCommand;
  value?: string;
}

export interface BMSControlFlowHeaderEntry {
  kind: 'header';
  command: string;
  value: string;
  /**
   * Case-preserved command. Only set when the original source line had a case that differs from the uppercased
   * `command` — most commonly because the chart opted into the `#BASE 62` extension and the captured directive carries
   * a lowercase ID (e.g. `#WAV0a` inside a `#RANDOM` block). Replay paths use this to reconstruct the lowercase key; if
   * absent, callers fall back to `command` (= upper-cased) for case-insensitive base-36 charts.
   */
  commandRaw?: string;
  /**
   * `true` when a top-level line later in the file defines the same header. LR2 and beatoraja apply header lines in
   * file order, so that later line wins even when this branch is taken, and resolving the control flow skips this
   * entry. Never set on repeatable headers (`#STP`, `#WAVCMD`, `#LNOBJ`), which add up instead.
   */
  overriddenByLaterHeader?: true;
  /**
   * On a `#WAVxx` line: how many `#WAVxx` lines outside control flow stand above it, whose order
   * {@link BMSExtensions.wavLines} has. Absent when all of them do.
   */
  wavLinesAbove?: number;
}

/** A `#WAVxx` line outside control flow, in {@link BMSExtensions.wavLines}. */
export interface BmsWAVLine {
  id: string;
  /** The name the line gives the id, where a later line gives it another. */
  path?: string;
}

export interface BMSControlFlowObjectEntry {
  kind: 'object';
  measure: number;
  channel: string;
  events: BeMusicEvent[];
  measureLength?: number;
  /** The line order of a measure length ({@link BeMusicMeasure.bmsLineOrder}); that of an object is on the event. */
  bmsLineOrder?: number;
}

export type BMSControlFlowEntry = BMSControlFlowDirectiveEntry | BMSControlFlowHeaderEntry | BMSControlFlowObjectEntry;

export type BMSSourceLineEntry = BMSControlFlowEntry;

export interface BMSExtensions {
  controlFlow: BMSControlFlowEntry[];
  /** `#LNTYPE`: how the objects of channels `5x` / `6x` make long notes. {@link BeMusicMetadata.lnMode} is their kind. */
  lnType?: number;
  lnObjs?: string[];
  volWAV?: number;
  defExRank?: number;
  argb: Record<string, string>;
  player?: number;
  pathWAV?: string;
  baseBPM?: number;
  stp: string[];
  /** Whole #OPTION declaration payloads in source order, without splitting vendor arguments. */
  options?: string[];
  /** The control-flow program includes every #OPTION, including unconditional declarations, in source order. */
  optionHeadersInControlFlow?: true;
  changeOption: Record<string, string>;
  /**
   * pomu `#SONGxx`: the obsolete name of `#TEXTxx` for channel `99`. Kept apart so it round-trips as written; the chart
   * text timeline reads it only for indices `resources.text` leaves undefined.
   */
  songText: Record<string, string>;
  /**
   * Every `#WAVCMD pp xx vv` line as the raw post-directive text, in declaration order: charts write one line per
   * `(parameter, slot)` pair. `@be-music/chart-model`'s `parseBmsWAVCmd` reads an entry.
   */
  wavCmds: string[];
  /**
   * The `#WAVxx` lines outside control flow in file order, which LR2 groups the sounds of a chart by. Absent when they
   * come in ascending order of their ids and each id once, as `resources.wav` tells then, and in a `#BASE 62` chart, which
   * LR2 does not read.
   */
  wavLines?: BmsWAVLine[];
  exWAV: Record<string, string>;
  /**
   * Slots whose `#EXWAVxx` a later `#WAVxx` redefines (#1197): nanasigroove keeps one table for both, so the line later
   * in the file wins. The `exWAV` declarations stay as authored; `@be-music/chart-model` skips these slots' EXWAV.
   */
  exWAVOverridden?: string[];
  exBMP: Record<string, string>;
  bga: Record<string, string>;
  poorBGA?: string;
  swBGA: Record<string, string>;
  /** `#VIDEOFILE`: a video played from the start of the chart, over and over, under the BGA images. */
  videoFile?: string;
  /** `#VIDEOf/s`: how many frames of `#VIDEOFILE` play in a second; the file's own rate without it. */
  videoFPS?: number;
  /** `#VIDEODLY`: the frame `#VIDEOFILE` starts from. */
  videoDelay?: number;
  /** `#VIDEOCOLORS`: the colour depth of `#VIDEOFILE`, in bits per pixel. */
  videoColors?: number;
  /** `#MOVIE`: a video played once from the start of the chart, in place of the still base images. */
  movie?: string;
  /** `#CHARFILE`: the chart's POMYU character (`.chp`), a path relative to the chart. */
  charFile?: string;
  midiFile?: string;
  materials?: string;
  divideProp?: string;
  charset?: string;
  /**
   * Original first one/two filename bytes, in hex and keyed by WAV path; LR2 EXTRA groups sounds by these bytes. A
   * parsed chart lists only the paths whose text does not tell them (`wavNameBytePrefixOfText` in
   * `@be-music/chart-model`), which few charts have.
   */
  wavNameBytePrefixes?: Record<string, string>;
  // The headers only KaleidBeat defines. Paths are relative to the chart, as written. See
  // `docs/research/kaleidbeat-extensions.md`.
  /**
   * `true` for a chart read as `.bmd`: object ids are base 62 without `#BASE 62`, and a `#WAVxx` value may be a
   * synthesizer sound definition instead of a file name (`parseBMDSoundDefinition` in `@be-music/chart-model`).
   */
  bmd?: true;
  /** `#CNOBJ`: like `#LNOBJ`, but the long note it ends is a CN. Normalized object ids, in source order. */
  cnObjs?: string[];
  /** `#HCNOBJ`: like `#LNOBJ`, but the long note it ends is an HCN. */
  hcnObjs?: string[];
  /** `#HLNOBJ`: like `#LNOBJ`, but the long note it ends is an HLN. */
  hlnObjs?: string[];
  /** `#LOADINGFILE`: image shown while the chart loads, in place of `#STAGEFILE`. */
  loadingFile?: string;
  /** `#READYFILE`: image shown from READY on, in place of `#STAGEFILE`. */
  readyFile?: string;
  /** `#DECIDEFILE`: sound of the decide screen. */
  decideFile?: string;
  /** `#PLAYSTOPFILE`: sound of a survival gauge failing. */
  playStopFile?: string;
  /** `#RESULTFILE`: sound of the result screen, whatever the outcome. */
  resultFile?: string;
  /** `#RESULTCLEARFILE`: result sound on a clear. */
  resultClearFile?: string;
  /** `#RESULTFAILFILE`: result sound on a fail. */
  resultFailFile?: string;
  /** `#RESULTFIRSTFILE`: result sound on the first play of the chart. */
  resultFirstFile?: string;
  /** `#SONGSOUNDMODE` as written: `EXCLUSIVE` (the default) or `MIX`. */
  songSoundMode?: string;
  /** `#BGAOVERFLOW` as written: `0`, `1` or `Y`. */
  bgaOverflow?: string;
  /** `#DISPLAYBPM` as written. Only the selection screen uses this value. */
  displayBPM?: string;
  /** `#TARGETHASH`: SHA-256 of the chart this one is a difference of. */
  targetHash?: string;
  /** `#SOUNDFONT`: the SoundFont a `.bmd` chart asks for. */
  soundFont?: string;
  /** Scratchless keyboard declared by Qwilight (`#4K` / `#6K`) or UE-style BMS (`#8K`). */
  keyMode?: 4 | 6 | 8;
}

export interface BMSPreservation {
  /** The lines of the file in order, those inside control flow included. */
  sourceLines: BMSSourceLineEntry[];
}

export interface BmsonPreservation {
  bpmEvents: BmsonBPMEventEntry[];
  stopEvents: BmsonStopEventEntry[];
  /** The beatoraja extension `scroll_events`, as authored; left out when the chart has none. */
  scrollEvents?: BmsonScrollEventEntry[];
  soundChannels: BmsonSoundChannelEntry[];
}

export interface BeMusicPreservation {
  bms: BMSPreservation;
  bmson: BmsonPreservation;
}

/** A warning about input the chart reader or resolver recovered from. */
export interface ChartDiagnostic {
  readonly code:
    | 'legacy-bmson'
    | 'unknown-mode-hint'
    | 'stacked-note-length'
    | 'missing-reference'
    | 'unsupported-option'
    | 'invalid-option'
    | 'unsupported-lane-type'
    | 'unsupported-channel'
    | 'unsupported-conditional';
  readonly message: string;
  readonly subject?: string;
  readonly position:
    | { readonly kind: 'field'; readonly path: string }
    | {
        readonly kind: 'object';
        readonly measure: number;
        readonly position: BeMusicPosition;
        readonly channel: string;
      };
}

/**
 * What preparing a chart for play works out: resolving its branches, settling its lanes, or stitching the stages of a
 * NONSTOP course into one chart. No file has it: a chart is saved as it was before, and prepared again when it is read
 * ({@link isPreparedChart}).
 */
export interface PreparedChart {
  /** Intrinsic per-slot linear gain, e.g. a composed NONSTOP stage's VOLWAV. Omitted slots use unity. */
  wavGain?: Record<string, number>;
  /**
   * The format whose playback rules a WAV slot follows where it differs from the chart's `sourceFormat`, e.g. a BMS
   * stage's slot in a NONSTOP chart stitched as bmson (BMS slots restart on retrigger). Omitted slots follow
   * `sourceFormat`.
   */
  wavSourceFormat?: Record<string, BeMusicSourceFormat>;
  /**
   * The synthesizer sound of a WAV slot whose length the chart's own tempo does not give: a `.bmd` stage's slot in a
   * stitched NONSTOP chart, which runs at one tempo. Slots left out follow the chart ({@link BMSExtensions.bmd}).
   */
  wavSynthesis?: Record<string, WAVSlotSynthesis>;
  /**
   * The format whose drawing rules a BMP slot follows where it differs from the chart's `sourceFormat`, e.g. a BMS
   * stage's image in a NONSTOP chart stitched as bmson (BMS keys out layer black). Omitted slots follow `sourceFormat`.
   */
  bmpSourceFormat?: Record<string, BeMusicSourceFormat>;
  /**
   * What channel 26 is: the 2P scratch, or the foot pedal of a chart that is not in BMS format (a NONSTOP course
   * stitched as bmson). Absent, the lanes of a BMS chart decide.
   */
  channel26Role?: 'scratch' | 'pedal';
  /**
   * The `#CONDITIONAL` blocks of a chart resolved with every branch kept, which {@link PreparedEvent.conditional}
   * indexes.
   */
  conditionalBlocks?: BMSConditionalBlock[];
  /** The LR2 reversals that the branches of the chart's `#CONDITIONAL` blocks can lead to. */
  conditionalReversals?: ConditionalReversalPath[];
}

export interface BeMusicJSON {
  format: typeof BMS_JSON_FORMAT;
  sourceFormat: BeMusicSourceFormat;
  /** Warnings from reading the original input, when available. */
  diagnostics?: readonly ChartDiagnostic[];
  /**
   * The radix of the ids that name the chart's resources, in `resources`, `bms` and `events` alike. Base 36 when absent:
   * `0-9A-Z`, whatever the case. `62` has lowercase `a-z` as ids of their own, so `0a` and `0A` name different sounds: a
   * chart with `#BASE 62`, a `.bmd` chart, or one of another format with more resources than base 36 has ids for.
   */
  idBase?: 62;
  metadata: BeMusicMetadata;
  resources: BMSResources;
  measures: BeMusicMeasure[];
  events: BeMusicEvent[];
  bms: BMSExtensions;
  bmson: BmsonExtensions;
  /** The LRX values with no BMS counterpart; only on a chart read from LRX. */
  lrx?: LRXExtensions;
  preservation: BeMusicPreservation;
  /**
   * What editing tools keep with the chart, such as markers and view settings, by the name of the tool. It says nothing
   * of the chart: play, judgment and fingerprints never read it, and only Be-Music JSON has it. A tool leaves the entries
   * of the others as they are.
   */
  editor?: Record<string, JSONFields>;
  /** What preparing the chart for play worked out. Never in a file. */
  prepared?: PreparedChart;
}

export const DEFAULT_BPM = 130;

const BASE36_UPPER_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const BASE36_PAD_1_DIVISOR = 36;
const BASE36_PAD_2_DIVISOR = BASE36_PAD_1_DIVISOR * BASE36_PAD_1_DIVISOR;
const BASE36_PAD_2_TABLE = Array.from({ length: BASE36_PAD_2_DIVISOR }, (_value, index) => {
  const high = Math.floor(index / BASE36_PAD_1_DIVISOR);
  const low = index % BASE36_PAD_1_DIVISOR;
  return `${BASE36_UPPER_DIGITS[high]}${BASE36_UPPER_DIGITS[low]}`;
});

export function createEmptyJSON(sourceFormat: BeMusicSourceFormat = 'bms'): BeMusicJSON {
  return {
    format: BMS_JSON_FORMAT,
    sourceFormat,
    metadata: {
      bpm: DEFAULT_BPM,
      extras: {},
    },
    resources: {
      wav: {},
      bmp: {},
      bpm: {},
      stop: {},
      scroll: {},
      speed: {},
      exRank: {},
      text: {},
    },
    measures: [],
    events: [],
    bms: {
      controlFlow: [],
      lnObjs: [],
      argb: {},
      stp: [],
      wavCmds: [],
      changeOption: {},
      songText: {},
      exWAV: {},
      exBMP: {},
      bga: {},
      swBGA: {},
    },
    bmson: {
      info: {},
      bga: {
        header: [],
        events: [],
        layerEvents: [],
        poorEvents: [],
      },
    },
    preservation: {
      bms: {
        sourceLines: [],
      },
      bmson: {
        bpmEvents: [],
        stopEvents: [],
        soundChannels: [],
      },
    },
  };
}

/**
 * Whether the chart, or one of its objects, has something preparing it for play worked out. Such a chart cannot become a
 * file. Without these values it would be another chart: the objects of every `#CONDITIONAL` branch would play at once.
 */
export function isPreparedChart(chart: {
  readonly prepared?: unknown;
  readonly events?: ReadonlyArray<{ readonly prepared?: unknown } | null>;
}): boolean {
  return chart.prepared !== undefined || chart.events?.some((event) => event?.prepared !== undefined) === true;
}

/** How to copy the fields of `Source` that are not copied by {@link clonePlain}. */
type FieldCloners<Source> = { readonly [Key in keyof Source]?: (value: NonNullable<Source[Key]>) => Source[Key] };

/**
 * A deep copy of a chart. A field needs no line here to be copied: the few named ones are the long lists and tables,
 * which have a faster copy, and the unknown bmson fields, which are checked as they are copied.
 */
export function cloneJSON(json: BeMusicJSON): BeMusicJSON {
  return cloneFields(json, {
    resources: (resources) =>
      cloneFields(resources, {
        wav: cloneFlatTable,
        bmp: cloneFlatTable,
        bpm: cloneFlatTable,
        stop: cloneFlatTable,
        scroll: cloneFlatTable,
        speed: cloneFlatTable,
        exRank: cloneFlatTable,
        text: cloneFlatTable,
      }),
    events: cloneEvents,
    bms: (bms) => cloneFields(bms, { controlFlow: cloneBMSLines }),
    bmson: (bmson) =>
      cloneFields(bmson, { channelExtraFields: cloneExtraFieldTable, lineExtraFields: cloneExtraFieldTable }),
    preservation: (preservation) =>
      cloneFields(preservation, {
        bms: (bms) => cloneFields(bms, { sourceLines: cloneBMSLines }),
      }),
    editor: cloneEditorFields,
  });
}

function cloneFields<Source extends object>(source: Source, cloners?: FieldCloners<Source>): Source {
  const copy = { ...source };
  // `for…in`, since the notes of a bmson chart come through here one by one and `Object.keys` makes a list for each.
  for (const key in copy) {
    const value = copy[key];
    if (typeof value !== 'object' || value === null) continue;
    const clone = cloners?.[key];
    if (clone !== undefined) copy[key] = clone(value);
    else copy[key] = key === 'extraFields' ? (cloneJSONFields(value) as typeof value) : clonePlain(value);
  }
  return copy;
}

/** A copy of any part of a chart, which is JSON data throughout. */
function clonePlain<Value>(value: Value): Value {
  if (typeof value !== 'object' || value === null) return value;
  return Array.isArray(value) ? (value.map(clonePlain) as Value) : cloneFields(value);
}

/**
 * A copy of a table that holds no objects, without a look at each of its hundreds of entries. The type refuses a table
 * whose values would need a deep copy.
 */
function cloneFlatTable<Value extends string | number>(table: Readonly<Record<string, Value>>): Record<string, Value> {
  return { ...table };
}

function cloneExtraFieldTable(table: Readonly<Record<string, JSONFields>>): Record<string, JSONFields> {
  return Object.fromEntries(Object.entries(table).map(([key, fields]) => [key, cloneJSONFields(fields)!]));
}

/**
 * Normalizes a 2-character BMS object ID for storage. With the default `base = 36`, lowercase `a-z` is folded to
 * uppercase so `#WAV0a` and `#WAV0A` collapse to the same key. With `base = 62` (the beatoraja `#BASE 62` extension),
 * case is preserved — they become distinct IDs.
 *
 * Always returns a 2-character string. Single-character / empty / malformed inputs are padded or truncated rather than
 * raising because the parser already filters at the syntactic level; this is the post-syntactic normalizer.
 */
/**
 * Structured form of a `bmson info.subartists[]` entry. The spec authors entries as `"role:name"` strings; consumers
 * that want to group / filter contributors by role (illustrator, objet author, lyricist, …) split each entry through
 * {@link parseBmsonSubartist} and read the structured pair instead of the raw string.
 */
export interface BmsonSubartistEntry {
  /** The lower-cased role tag, or `undefined` if the entry is just a name. */
  role?: string;
  /** Contributor name with surrounding whitespace trimmed. */
  name: string;
}

/**
 * Splits a `subartists[]` entry on the first `:` per the bmson 1.0.0 convention. Whitespace around either half is
 * trimmed, and the role half is lower-cased so a downstream lookup (e.g. `byRole.get('illust')`) is case-insensitive
 * against common variants (`Illust:` / `ILLUST:` / `illust:`).
 *
 * Entries without a `:` (legacy free-form names) come back with `role` undefined and the whole string as `name`.
 */
export function parseBmsonSubartist(entry: string): BmsonSubartistEntry {
  if (typeof entry !== 'string') {
    return { name: '' };
  }
  const colon = entry.indexOf(':');
  if (colon < 0) {
    return { name: entry.trim() };
  }
  const role = entry.slice(0, colon).trim().toLowerCase();
  const name = entry.slice(colon + 1).trim();
  if (role.length === 0) {
    return { name };
  }
  return { role, name };
}

export function normalizeObjectKey(value: string, base: 36 | 62 = 36, allowLongKeys = false): string {
  // bmson has no two-character resource limit. BMS callers retain their original token normalization.
  if (allowLongKeys && value.length > 2) {
    const trimmed = value.trim();
    if (trimmed.length > 2) return base === 62 ? trimmed : trimmed.toUpperCase();
  }
  if (base === 62) {
    return normalizeObjectKeyBase62(value);
  }
  if (value.length === 2) {
    const raw0 = value.charCodeAt(0);
    const raw1 = value.charCodeAt(1);
    const code0 = normalizeASCIIBase36Code(raw0);
    const code1 = normalizeASCIIBase36Code(raw1);
    if (code0 >= 0 && code1 >= 0) {
      // Already normalized (the common case, called per event in every hot loop): no new string.
      return code0 === raw0 && code1 === raw1 ? value : String.fromCharCode(code0, code1);
    }
  }
  if (value.length === 1) {
    const code = normalizeASCIIBase36Code(value.charCodeAt(0));
    if (code >= 0) {
      return String.fromCharCode(0x30, code);
    }
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '00';
  }
  if (trimmed.length === 1) {
    const sourceCode = trimmed.charCodeAt(0);
    const code = normalizeASCIIBase36Code(sourceCode);
    if (code >= 0) {
      return code === sourceCode ? `0${trimmed}` : `0${String.fromCharCode(code)}`;
    }
    return `0${trimmed.toUpperCase()}`;
  }
  if (trimmed.length === 2) {
    const sourceCode0 = trimmed.charCodeAt(0);
    const sourceCode1 = trimmed.charCodeAt(1);
    const code0 = normalizeASCIIBase36Code(sourceCode0);
    const code1 = normalizeASCIIBase36Code(sourceCode1);
    if (code0 >= 0 && code1 >= 0) {
      if (code0 === sourceCode0 && code1 === sourceCode1) {
        return trimmed;
      }
      return String.fromCharCode(code0, code1);
    }
    return trimmed.toUpperCase();
  }
  return trimmed.toUpperCase().slice(0, 2);
}

function normalizeObjectKeyBase62(value: string): string {
  // Fast path: already 2 ASCII chars in `[0-9A-Za-z]`. Returned verbatim — no case folding in base-62 mode.
  if (value.length === 2) {
    const code0 = normalizeASCIIBase62Code(value.charCodeAt(0));
    const code1 = normalizeASCIIBase62Code(value.charCodeAt(1));
    if (code0 >= 0 && code1 >= 0) {
      return value;
    }
  }
  if (value.length === 1) {
    const code = normalizeASCIIBase62Code(value.charCodeAt(0));
    if (code >= 0) {
      return `0${value}`;
    }
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '00';
  }
  if (trimmed.length === 1) {
    const code = normalizeASCIIBase62Code(trimmed.charCodeAt(0));
    if (code >= 0) {
      return `0${trimmed}`;
    }
    // Out of base-62 range — fall back to the base-36 normalizer so callers still get a sensible 2-char key.
    return `0${trimmed.slice(0, 1).toUpperCase()}`;
  }
  if (trimmed.length === 2) {
    const code0 = normalizeASCIIBase62Code(trimmed.charCodeAt(0));
    const code1 = normalizeASCIIBase62Code(trimmed.charCodeAt(1));
    if (code0 >= 0 && code1 >= 0) {
      return trimmed;
    }
    // Mixed valid / invalid — uppercase as a deterministic fallback (matches the base-36 path's behavior).
    return trimmed.toUpperCase();
  }
  return trimmed.slice(0, 2);
}

export function normalizeChannel(value: string): string {
  if (value.length === 2) {
    const raw0 = value.charCodeAt(0);
    const raw1 = value.charCodeAt(1);
    const code0 = normalizeASCIIBase36Code(raw0);
    const code1 = normalizeASCIIBase36Code(raw1);
    if (code0 >= 0 && code1 >= 0) {
      // Already normalized (the common case, called per event in every hot loop): no new string.
      return code0 === raw0 && code1 === raw1 ? value : String.fromCharCode(code0, code1);
    }
  }
  return normalizeObjectKey(value);
}

/**
 * Returns the radix the chart's object IDs should be interpreted under. `36` is the default (case-folded `0-9A-Z`);
 * `62` is the beatoraja `#BASE 62` extension (case-sensitive `0-9A-Za-z`).
 *
 * Use this everywhere an `event.value` / `#WAVxx`-style key is about to be looked up against `json.resources.wav`,
 * `json.resources.bpm`, etc. — passing the result through `normalizeObjectKey(value, base)` so the lookup honors the
 * chart's authored case-sensitivity.
 *
 * Reads only `idBase`, so a caller with part of a chart can use it too.
 */
export function resolveIdBase(json: { readonly idBase?: 62 } | undefined): 36 | 62 {
  return json?.idBase ?? 36;
}

export function intToBase36(value: number, pad = 2): string {
  if (!Number.isFinite(value) || value < 0) {
    return '0'.repeat(pad);
  }
  const normalized = Math.floor(value);
  if (pad === 1) {
    return BASE36_UPPER_DIGITS[normalized % BASE36_PAD_1_DIVISOR] ?? '0';
  }
  if (pad === 2) {
    return BASE36_PAD_2_TABLE[normalized % BASE36_PAD_2_DIVISOR] ?? '00';
  }
  const encoded = normalized.toString(36).toUpperCase();
  return encoded.padStart(pad, '0').slice(-pad);
}

export function ensureMeasure(json: BeMusicJSON, index: number): BeMusicMeasure {
  const measureCount = json.measures.length;
  if (measureCount > 0) {
    const lastMeasure = json.measures[measureCount - 1]!;
    if (lastMeasure.index === index) {
      return lastMeasure;
    }
    if (lastMeasure.index < index) {
      const created: BeMusicMeasure = {
        index,
        length: 1,
      };
      json.measures.push(created);
      return created;
    }
  }
  for (let measureIndex = 0; measureIndex < json.measures.length; measureIndex += 1) {
    const measure = json.measures[measureIndex]!;
    if (measure.index === index) {
      return measure;
    }
  }
  const created: BeMusicMeasure = {
    index,
    length: 1,
  };
  json.measures.push(created);
  return created;
}

/** Copies `events` with every field, as {@link cloneJSON} does for those of a whole chart. */
export function cloneEvents(events: readonly BeMusicEvent[]): BeMusicEvent[] {
  return events.map(cloneEvent);
}

function cloneEvent(event: BeMusicEvent): BeMusicEvent {
  // Optional fields are assigned, not spread, so clones share the hidden classes of parsed events; extra shapes slow
  // every event comparison. The key order matches the declaration's.
  const cloned: BeMusicEvent = {
    measure: event.measure,
    channel: event.channel,
    position: [event.position[0], event.position[1]],
    value: event.value,
  };
  if (event.bmsLineOrder !== undefined) cloned.bmsLineOrder = event.bmsLineOrder;
  if (event.lr2LineOrder !== undefined) cloned.lr2LineOrder = event.lr2LineOrder;
  if (event.bmson !== undefined) cloned.bmson = clonePlain(event.bmson);
  if (event.lrx !== undefined) cloned.lrx = clonePlain(event.lrx);
  if (event.prepared !== undefined) cloned.prepared = clonePlain(event.prepared);
  return cloned;
}

function cloneBMSLines(lines: readonly BMSControlFlowEntry[]): BMSControlFlowEntry[] {
  return lines.map((line) => ('events' in line ? { ...line, events: line.events.map(cloneEvent) } : { ...line }));
}
