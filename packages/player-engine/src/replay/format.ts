import type { ChartOptionProgram, ChartPlayOptionProgram, PlayerChartPlayOptions } from '@be-music/chart-model';
import { parseChartOptionProgram, parseChartPlayOptionProgram } from './chart-options.ts';
import {
  isReplayNotePlayed,
  assertConditionalTags,
  parseConditionalBlocks,
  parseConditionalTag,
  type ReplayConditionalBlock,
} from './conditional-blocks.ts';
import type { BeMusicRank, BeMusicTotal } from '@be-music/chart-source';
import { isClearLamp, type ClearLamp } from '../ruleset/clear-lamp.ts';
import type { ReplayEnd } from './end.ts';
import { type BeatorajaCustomJudge } from '../ruleset/custom-judge.ts';
import type { CourseLaneOption } from '../course/stage-rules.ts';
import { isLongNoteMode } from '@be-music/chart-model';
import { type ReplayOptionState, type ReplayOptionChange } from './options.ts';
import type { LongNoteMode, RandomDraw } from '@be-music/chart-model';
import { isScratchSpin, type ScratchSpin } from '../core/scratch-spin.ts';
import { type GaugePick, type GaugeAutoShift, type GaugeShiftBottom } from '../ruleset/gauge-type.ts';
import type { CourseGaugeSet, CourseJudgeConstraint, RulesetCourseKind } from '../ruleset/course.ts';
import { type RulesetId } from '../ruleset/definitions.ts';
import type { RulesetNoteCounts } from '../ruleset/facts.ts';
import { type ReplayTempoChange, type ReplayViewChange, type ReplayViewState } from './view.ts';
import {
  expectChannel,
  expectFields,
  expectFiniteNumber,
  expectLaneMode,
  expectNonNegativeInteger,
  expectRecord,
  onlyKnownFields,
  optionalFiniteNumber,
  optionalString,
  parseBoolean,
  parseCreatedAt,
  parseJudgeRank,
  parseRecorder,
  parseTotal,
  ReplayParseError,
  type FieldNames,
  type RawFields,
} from './parse.ts';
import { type ReplayAnalogScratch, type ReplayInputSource } from './input-sources.ts';

import type {
  ReplayBattle,
  ReplayExtraNotes,
  ReplayLongNoteModifier,
  ReplayLongNoteOverride,
  ReplayLR2Extra,
  ReplayLR2Mania,
  ReplayMineModifier,
  ReplayScrollModifier,
  ReplaySevenToNine,
  ReplaySides,
} from './modifiers.ts';
import { parseReplayPlay } from './parse-play.ts';
import { parseResults } from './parse-results.ts';
import type { ReplayRules } from './rules.ts';

export type {
  ReplayBattle,
  ReplayExtraNotes,
  ReplayLongNoteModifier,
  ReplayLongNoteOverride,
  ReplayLR2Extra,
  ReplayLR2Mania,
  ReplayMineModifier,
  ReplayScrollModifier,
  ReplayScrollPoint,
  ReplaySevenToNine,
  ReplaySides,
} from './modifiers.ts';
export { createReplayRules, LONG_NOTE_SEMANTICS, type ReplayRules } from './rules.ts';
export { isReplayGivenUp, type ReplayEnd } from './end.ts';
export { ReplayParseError } from './parse.ts';
export {
  isReplayDefaultNote,
  isReplayNotePlayed,
  resolveReplayConditionalBranch,
  type ReplayConditionalBlock,
} from './conditional-blocks.ts';
export type { ReplayAnalogScratch, ReplayInputSource } from './input-sources.ts';
export { parseReplayAnalogScratch, parseReplayInputSources } from './input-sources.ts';

/**
 * Be-Music replay ("replay") format.
 *
 * A replay is an INPUT REPLAY, not a result log: the canonical payload is the resolved chart that actually
 * scrolled past the player (post `#RANDOM`, post lane-shuffle / DP-flip), the raw key press / release stream, and
 * the play settings. Judgments, EX-SCORE, combo, and gauge values are deliberately NOT part of the canonical data —
 * they are re-derived by ruleset simulators (`simulate.ts`), so a later fix to a ruleset re-scores every past play
 * without re-recording anything. `results` is a regenerable cache, never the source of truth.
 *
 * Times are integer microseconds relative to chart zero (the same t=0 the engine's note `seconds` axis uses). `inputs`
 * are in the order the engine took them: read them by time, and those of one time in the order of the list.
 */
export const BE_MUSIC_REPLAY_FORMAT = 'be-music-replay';
/**
 * The replay format's version, a semantic version. `0.0.0` while the format is still being defined: it may change
 * incompatibly without the version moving. See docs/versioning.md for the first stable one.
 */
export const BE_MUSIC_REPLAY_VERSION = '0.0.0';

/** Recommended file suffix for serialized replays (JSON payload). */
export const REPLAY_FILE_SUFFIX = '.bmplay.json';

/** `potion` is a KaleidBeat potion note: held through, it refills the gauge by `recovery` and is never judged. */
export type ReplayNoteType = 'normal' | 'long' | 'mine' | 'invisible' | 'freezone' | 'potion';

export interface ReplayNote {
  /** Normalized playable channel AFTER every lane transform (`11`..`19` / `21`..`29`), i.e. the lane the player saw. */
  channel: string;
  /** Original lane when rearranged; omitted when it is the same as channel. */
  sourceChannel?: string;
  /** A generated long-note head; source identity and endpoint reconstruct the modifier without rerolling. */
  generatedLongNote?: true;
  /**
   * A long note whose tail the long-note modifier took ({@link ReplayPlay.longNotes}): a `normal` note, a `freezone`
   * note where it stood on a FREE ZONE column, or a `long` note where LR2's ADD LONGNOTES then gave it another tail (the
   * copy NOTES DOUBLE makes of that one is not marked {@link generatedLongNote}).
   */
  tailRemoved?: true;
  /**
   * A copy NOTES DOUBLE made. NOTES DBLCOPY can give it the source lane and the time of a note that COPY mirrored to
   * another lane; playback tells the two apart by this once a lane option has moved them.
   */
  doubled?: true;
  type: ReplayNoteType;
  timeUs: number;
  /** Long-note / freezone tail. Present only when `type` is `'long'` or `'freezone'`. */
  endTimeUs?: number;
  /**
   * The tail as played, when a `#CONDITIONAL` branch taken after the head moved it to another time: the time to judge
   * and draw the note by. At {@link timeUs} it says that the note was played as a tap. {@link endTimeUs} then keeps the
   * tail of the chart with its `#DEFAULT` branches, the chart the fingerprints are taken of.
   */
  playedEndTimeUs?: number;
  /** The mode a `type: 'long'` note was played in (1: LN / 2: CN / 3: HCN / 4: HLN), after the Long Note Override. */
  lnMode?: LongNoteMode;
  /** The mode the note had before the Long Note Override changed it ({@link ReplayPlay.longNoteOverride}). */
  sourceLNMode?: LongNoteMode;
  /** Gauge damage percentage for `type: 'mine'` notes (base-36 value / bmson `damage`, already resolved). */
  damage?: number;
  /** Gauge recovery percentage for `type: 'potion'` notes (the object value in base 36, already resolved). */
  recovery?: number;
  /** Generated mines carry no explosion sample. Valid only for mine notes. */
  silent?: boolean;
  /**
   * On a mine the mine option added: the beat of its row, when {@link timeUs} does not tell the row. A very fast tempo
   * puts several rows in one microsecond, and EXTRA NOTE fills each by the cells its mines leave open.
   */
  beat?: number;
  /**
   * A note plugout judges but leaves out of its note count: an LRX chain note at the start of its lane. Only the
   * `plugout` ruleset reads it.
   */
  uncounted?: true;
  /**
   * On a `freezone` note: a judged FREE ZONE (KaleidBeat's `SF`-`SI` objects), from `timeUs` to `endTimeUs`. It is one
   * judged note of the scratch lane beside its column (`17` → `16`, `27` → `26`) and counts as one note.
   */
  zone?: true;
  /**
   * On a `normal` note: an inner note of the judged FREE ZONE that holds its time on its lane (the first by start). A
   * press that hits it counts towards the zone; it is not judged or counted itself.
   */
  zoneInner?: true;
  /**
   * A note of a KaleidBeat `#CONDITIONAL` branch: `block` indexes `chart.conditionalBlocks`, `branch` the block's
   * branches. Whether it was played follows from the branch its block took ({@link isReplayNotePlayed}). `clock` marks a
   * note outside every branch that the tempo of a branch moved, on the lanes of either player: it is recorded where it
   * was and where it went, and the 1P player's branch of `block` decides which was played. `alternate` numbers the notes
   * that share a source lane, a time and a tag, on all but the first: only several blocks together tell which of them is
   * played, and a lane option can part them.
   */
  conditional?: { block: number; branch: number; clock?: true; alternate?: number };
  /**
   * The last block of `chart.conditionalBlocks` that had a say in whether the note is in play, where it is not the block
   * of {@link conditional}: its branches can share the note's place or pair the long-note objects of the lane
   * differently, and a moved note is tagged with the block that moved it. A press before the block could wait for it.
   */
  decidingBlock?: number;
  /**
   * Numbers the notes without a tag that share a source lane and a time, on all but the first, once a lane option parted
   * them or an option made one of them a long note: playback has to give each its sound. LR2's EXTRA MODE can put two
   * notes in one place, and a very fast tempo several rows in one microsecond.
   */
  alternate?: number;
  /**
   * The chart µs from which the note was at `timeUs`: the time of the last `#CONDITIONAL` block whose branch moved it.
   * A press before it saw the note somewhere else.
   */
  movedAtUs?: number;
  /**
   * The places the note or mine was at before a `#CONDITIONAL` block moved it, or took it away after another had moved it,
   * the oldest first: the chart µs of the place, until that of the block. A press before the block can have met the mine
   * there, drawn the note's miss, or waited for one that a block had yet to decide. The list ends with the last place
   * within the reach of such a press, and has only the last of several in a row beyond it. One that moved more than once
   * always has the first, as {@link movedAtUs} does not tell when it left that.
   */
  movedFrom?: ReplayNotePlace[];
  /**
   * On a note of the default chart that one `#CONDITIONAL` block took away and a later one brought back, or could have:
   * when it was out of play. The notes of the branches taken no longer show it. Only the last time, if there were more.
   */
  absence?: ReplayNoteAbsence;
}

/** The chart µs of the `#CONDITIONAL` blocks between which a note was out of play. */
export interface ReplayNoteAbsence {
  fromUs: number;
  untilUs: number;
}

/** Where a note was until a `#CONDITIONAL` block moved it or took it away. */
export interface ReplayNotePlace {
  timeUs: number;
  untilUs: number;
}

/**
 * Where the last note the play played ends, in chart microseconds: a long note at its tail as played. The notes of the
 * `#CONDITIONAL` branches not taken count for nothing. `undefined` when it played none.
 */
export function resolveReplayNotesEndUs(chart: Pick<ReplayChart, 'notes' | 'conditionalBlocks'>): number | undefined {
  let last: number | undefined;
  for (const note of chart.notes) {
    if (!isReplayNotePlayed(note, chart.conditionalBlocks)) continue;
    const endUs = note.playedEndTimeUs ?? note.endTimeUs ?? note.timeUs;
    if (last === undefined || endUs > last) last = endUs;
  }
  return last;
}

export type ReplayInputAction = 'down' | 'up';

export interface ReplayInputEvent {
  timeUs: number;
  action: ReplayInputAction;
  /**
   * Playable channels the physical input resolved to under the play session's lane bindings (auto-scratch lanes
   * already filtered out). One press can cover several channels (e.g. a token bound to multiple lanes); simulators
   * search all of them for a judgable note, mirroring the live engine.
   */
  channels: string[];
  /**
   * The physical input the event came from: an `id` in {@link ReplayPlay.inputSources}. Authoritative: the judge and
   * the simulators key a scratch hold by it (beatoraja's back-spin scratch and scratch LN rules), and lane holds and
   * ANY KEY routes by it.
   */
  source: number;
  /**
   * The physical input the player pressed or let go: a keyboard's `KeyboardEvent.code` (`'KeyZ'`, `'ShiftLeft'`), or
   * `'touch'` for a touch lane. Diagnostic only; absent when the host named none (a terminal, an inferred release).
   */
  code?: string;
  /**
   * The way a scratch press turned the turntable (`'cw'` / `'ccw'`): the direction a controller reported, or the
   * keyboard's odd-even key. Display only (the turntable's animation in a replay); judging reads {@link source}. Only
   * on a `down`; absent when the press reported no spin.
   */
  spin?: ScratchSpin;
  /**
   * An `up` the engine inferred: the input reported no key releases (a terminal without the kitty keyboard protocol),
   * so this is the instant the engine took the key as let go — when its repeats stopped for longer than the hold
   * grace. Diagnostic only: replays and simulators read it as any release.
   */
  inferred?: true;
  /**
   * On a `down` within a second of chart time before the next `#CONDITIONAL` block: what the notes of the replay, which
   * are those of the branches taken, no longer tell about it. `waited` says that its judgment waited for a block, whose
   * notes it could reach. `noteTimeUs` is the first note that was ahead on its lane, judged or not, which an empty POOR
   * is measured against. A press on several lanes has `noteTimesUs` instead, by the lane, without the lanes with no
   * note ahead. `unjudgedTimesUs` has, by the lane, the first note ahead that was not judged yet, where an earlier press
   * had judged the first one and the next is within a second: LR2 measures its empty POOR against that one.
   */
  undecided?: {
    waited?: true;
    noteTimeUs?: number;
    noteTimesUs?: Record<string, number>;
    unjudgedTimesUs?: Record<string, number>;
  };
}

/**
 * A press or release of a control button that is not a lane: START / SELECT (`'1P-start'`, `'2P-select'`, as the host
 * names them), on the chart clock of `inputs`. Diagnostic only: what the button did shows in `viewChanges` and the
 * rest, and simulators don't read it.
 */
export interface ReplayControlInputEvent {
  timeUs: number;
  action: ReplayInputAction;
  /** The logical button. */
  button: string;
  /** The physical input (`ReplayInputEvent.code`). */
  code?: string;
}

export interface ReplayJudgeRank {
  /**
   * The rank the chart opens with, as it wrote it: `#RANK` (`index`) or bmson `info.judge_rank` (`percent`, 100 =
   * NORMAL). Absent when the chart names none: each ruleset applies its own default.
   */
  rank?: BeMusicRank;
  /** `#DEFEXRANK` of a BMS chart (100 = NORMAL), which can stand beside a `#RANK`. Each ruleset picks which it reads. */
  defExRank?: number;
  /** Dynamic `#EXRANKxx` changes (channel `A0`), in chart order. Values share the `100 = NORMAL` unit. */
  timeline?: Array<{ timeUs: number; exRankValue: number }>;
  /**
   * A stitched LR2 NONSTOP play's later stages taking over the judge rank with their `#RANK`, in time order: from
   * `timeUs` on, the windows a chart opening with `rank` gets (`'chart'`) or LR2's NONSTOP rank table
   * (`'lr2-nonstop'`).
   */
  stageRanks?: Array<{
    timeUs: number;
    rank: number;
    table: 'chart' | 'lr2-nonstop' | 'bmson' | 'bms-exrank' | 'bms-exrank-change';
  }>;
}

export interface ReplayChart {
  /** Recorded effective display operations; never reinterprets unsupported source declarations. */
  chartOptions?: ChartOptionProgram;
  /**
   * The chart-authored gameplay options the play ran with (#844): the forced lane arrangement and ADDMINE (whose
   * result `notes` already holds) and the judge modifiers a re-simulation applies. Absent when the chart forced none.
   */
  chartPlayOptions?: ChartPlayOptionProgram;
  /** Original header BPM, kept separately from the effective tempo map. */
  headerBPM?: number;
  /** Resolved chart BPM extrema, used for source option classification. */
  bpmRange?: { min: number; max: number };
  title?: string;
  subtitle?: string;
  artist?: string;
  genre?: string;
  /** `#PLAYLEVEL` / bmson `info.level` as the chart wrote it (a number for most charts, text for some). */
  playLevel?: string;
  /** `#DIFFICULTY`: 1 BEGINNER, 2 NORMAL, 3 HYPER, 4 ANOTHER, 5 INSANE. */
  difficulty?: number;
  /** Lowercase-hex SHA-256 of the source chart FILE bytes — the primary key for matching a log back to its chart. */
  sha256?: string;
  /** Lowercase-hex MD5 of the source chart FILE bytes — how LR2 and LR2IR name a chart. */
  md5?: string;
  /**
   * Chart fingerprint (`bmfp0:…`, docs/fingerprint-spec.md) of the source chart, every `#RANDOM` / `#SWITCH` branch
   * included — identifies the chart regardless of file bytes, keysounds, BGA, metadata or which branches this play
   * rolled, so plays of one chart share it. Equal to {@link playFingerprint} for a chart without control flow. Omitted
   * when the recorder did not have the source chart (a host resolved `#RANDOM` itself without passing it).
   */
  chartFingerprint?: string;
  /**
   * Play fingerprint (`bmfp0:…`) of the chart after this play's `#RANDOM` / `#SWITCH` outcomes — identifies what
   * the player played. Lane options (MIRROR / RANDOM / FLIP) are part of neither fingerprint; they live in `play`.
   */
  playFingerprint?: string;
  /** The chart's source format. An LRX chart reads its rank and TOTAL as a BMS chart does. */
  sourceFormat: 'bms' | 'bmson' | 'lrx';
  /**
   * Present when the chart is a KaleidBeat `.bmd` file, whose `#WAVxx` may be synthesizer definitions. A display can
   * tell its scores apart: KaleidBeat sends none of them to its ranking. Omitted for every other chart.
   */
  bmd?: true;
  /** Engine lane display mode (`'7 KEY SP'`, `'14 KEY DP'`, ... — `resolveLaneDisplayMode` output). */
  laneMode: string;
  /**
   * `#TOTAL` / bmson `info.total` as the chart wrote it, not the effective TOTAL, which each ruleset resolves on replay
   * (`percent` is a percentage of the ruleset's default). Absent when the chart names none.
   */
  total?: BeMusicTotal;
  /** Chart-level long-note mode (1: LN / 2: CN / 3: HCN / 4: HLN) after `#LNMODE` / `info.ln_type` resolution. */
  lnMode: LongNoteMode;
  judgeRank: ReplayJudgeRank;
  /**
   * LR2 negative-BPM reversal in chart µs (#134). Judging and realtime audio froze here during the recorded run,
   * so re-simulations must apply the same cutoff. Absent when the chart has no negative `#BPMxx`.
   */
  reversalTimeUs?: number;
  /** Observed play tick at which the negative BPM fired: inputs past it are judged at the mirrored time. */
  reversalActivationUs?: number;
  /** The chart's KaleidBeat `#CONDITIONAL` blocks, which its notes' `conditional` tags index. */
  conditionalBlocks?: ReplayConditionalBlock[];
  /**
   * The `LAMP` the `#CONDITIONAL` conditions read: the clear lamp of the player's best when the play started. Recorded
   * with {@link conditionalBlocks}.
   */
  conditionalLamp?: ClearLamp;
  notes: ReplayNote[];
  /**
   * What the `#CONDITIONAL` branches the play took changed in {@link notes}, when they moved, replaced or left out any:
   * the notes as the play laid them out are {@link notes} without those at the indexes `removed` and with `added`
   * (`resolveReplayArrangedNotes`). A playback finds the lane of each note of a freshly prepared chart there. Re-judging
   * reads from them where a press before a block saw a note, but judges none of `added`.
   */
  arrangedNotes?: ReplayArrangedNotes;
  /**
   * The long notes and mines an option put at random on the scratch lanes, in a battle that plays those lanes in the
   * background. {@link notes} has none of their notes and mines, and no judgment reads these. A playback needs them for the notes
   * that EXTRA NOTE makes around them, and for the sound of LR2's mines. Absent where no option could put any, and in
   * older replays, which do not tell.
   */
  backgroundNotes?: ReplayNote[];
}

/** See {@link ReplayChart.arrangedNotes}. */
export interface ReplayArrangedNotes {
  /** Indexes in `notes`, ascending. */
  removed: number[];
  added: ReplayNote[];
}

export interface ReplayPlay {
  /**
   * The physical inputs the play used (#605), numbered by `id`; every input event names one (`ReplayInputEvent.source`).
   * Coarse device classes and normalised labels, plus a source's `deviceName` (a browser's `Gamepad.id`) only when the
   * player opted in to recording it (`ReplayRecordingOptions.includeDeviceNames`, off by default). Never a serial.
   */
  inputSources: ReplayInputSource[];
  /** How the host turned an analog turntable axis into presses and releases, when one was played. */
  analogScratch?: ReplayAnalogScratch;
  /** Absent retains beatoraja-compatible bmson zero-total recovery. */
  bmsonTotalMode?: import('../ruleset/bmson-total.ts').BmsonTotalMode;
  /** Selected source options at the start; typed effective play/chart fields remain authoritative for judging. */
  options?: ReplayOptionState;
  /** Every later selected-option change, on the same chart clock as inputs and view changes. */
  optionChanges?: ReplayOptionChange[];
  mode: 'manual' | 'auto';
  /** The ruleset the play was judged by, and the version of every rule it ran on. */
  rules: ReplayRules;
  /** The sides AUTO SCRATCH played the scratches of. A chart without a 2P side has nothing for `p2` to play. */
  autoScratch: ReplaySides<boolean>;
  judgeAlgorithm?: 'combo' | 'duration' | 'lowest';
  /** LR2's mania option GAMBOL, LEVEL 1 or 2: the play's fixed judge windows under LR2 rules. Absent while it was off. */
  lr2Gambol?: 1 | 2;
  /** beatoraja CUSTOM JUDGE rates in percent; absent while the option was off. */
  customJudge?: BeatorajaCustomJudge;
  /** The options below changed the chart that was played. Each is absent while it was off. */
  longNotes?: ReplayLongNoteModifier;
  longNoteOverride?: ReplayLongNoteOverride;
  mines?: ReplayMineModifier;
  scroll?: ReplayScrollModifier;
  battle?: ReplayBattle;
  sevenToNine?: ReplaySevenToNine;
  extraNotes?: ReplayExtraNotes;
  lr2Extra?: ReplayLR2Extra;
  lr2Mania?: ReplayLR2Mania;
  /**
   * ANY KEY (That-Which-Must-Not-Be-Named PC, #751): each press took the nearest unjudged note in reach on any lane.
   * `inputs` keep the keys' own lanes, and replays and simulators route them again. Absent = off.
   */
  anyKey?: true;
  /**
   * Gauge the player selected for the session (declared by the host; LR2-family gauge id). A bare value is the played
   * ruleset's own gauge, read under a re-judging ruleset as that ruleset's own. A qualified one (`lr2:HARD`) keeps its
   * source's gauge, auto-shift ladder and course gauges under every ruleset (ADR 0019, #1171).
   *
   * `p2` is the 2P player's gauge of a two-player play (`battle.mode: 'TWO-PLAYER'`); `results.secondPlayer` is its
   * result. A play by one player has one gauge, `p1`.
   */
  gauge: { p1: GaugePick; p2?: GaugePick };
  /**
   * Lane-arrangement option per side, when the host applied one (`'MIRROR'` / `'RANDOM'` / `'lr2:S-RANDOM'` / ...). A
   * side is `'OFF'` only beside one that is not. A bare colliding name (`'S-RANDOM'`, `'CONVERGE'`) is the played ruleset's own (ADR 0019).
   */
  randomLane?: { p1?: CourseLaneOption; p2?: CourseLaneOption };
  /**
   * The nanasigroove CRAZY gameplay options the player chose that the play ran with (#1243): those of
   * `chart.chartPlayOptions` the chart's own `#OPTION` does not set (`playerChartPlayOptionsOf`). Absent when the player
   * added none. A player's NOTES COPY / DBLCOPY keeps no record (`classifyReplayAssists`).
   */
  playerChartPlayOptions?: PlayerChartPlayOptions;
  dpFlip?: true;
  /** Debug BAD-window override (`PlayerOptions.judgeWindowMs`) — simulations of such plays are non-standard. */
  judgeWindowOverrideMs?: number;
  /**
   * The play's `#RANDOM` / `#SETRANDOM` / `#SWITCH` / `#SETSWITCH` outcomes (`RandomDraws` from `@be-music/chart-model`): one
   * entry per such line of the chart, in file order. With the chart file, `resolveBMSControlFlowWithDraws(json,
   * randomDraws)` rebuilds the chart that was played (so a verifier can recompute `chart.playFingerprint`), and a
   * replay passes them back as `PlayerOptions.randomDraws`. Absent for charts without control flow.
   */
  randomDraws?: RandomDraw[];
  /** How the play ended, and when, if the player gave it up. */
  end: ReplayEnd;
  /**
   * True when the play ended the moment its survival gauge emptied (`PlayerOptions.endOnFailure`): nothing after the
   * judgment that emptied it counts.
   */
  endOnFailure?: true;
  gaugeAutoShift?: Exclude<GaugeAutoShift, 'NONE'>;
  bottomShiftableGauge?: GaugeShiftBottom;
  /** Set when the play was one stage of a course: what the stage's rules and starting state were. */
  course?: ReplayCourseStage;
  /**
   * How long before the chart's second 0 the play started, in chart time: the room in front of a note at the very start
   * of measure 0 (`PlayerPlaySettings.openingMeasureSeconds`). A playback starts there too. The chart's own times do not
   * move, so only the times recorded before second 0 are negative and a re-simulation is unaffected. Absent = the play
   * started with the chart.
   */
  openingMeasureUs?: number;
  /**
   * The play tempo (`PlayerOptions.speed`): the chart, its audio and the play clock ran `tempo` times as fast (0.5 to
   * 1.5 in the web player). Judgments and input times stay in chart time, so a re-simulation is unaffected; a replay
   * plays back at the same tempo. Absent = 1, and on a log re-recorded from a replay (`replayInputs`), whose speed only
   * sets how fast it is re-driven. A play at another tempo is a practice play and is not ranked. This is the tempo at
   * the start; {@link tempoChanges} lists the changes during the play.
   */
  tempo?: number;
  /** Tempo changes during the play, in chart-time order (the web player lets the tempo change mid-play). */
  tempoChanges?: ReplayTempoChange[];
  /** What the player saw at the start: hi-speed, hi-speed fix, lane covers and lift. Judgments do not depend on it. */
  view?: ReplayViewState;
  /** Changes to {@link view} during the play, in chart-time order. */
  viewChanges?: ReplayViewChange[];
  /** The control buttons (START / SELECT) pressed and let go during the play, in chart-time order. */
  controlInputs?: ReplayControlInputEvent[];
}

/** The course context a stage was played in. A stage log replays on its own with it. */
export interface ReplayCourseStage {
  kind: RulesetCourseKind;
  /** The course's `gauge_*` constraint (beatoraja's class-gauge set), when it named one. */
  gaugeSet?: CourseGaugeSet;
  /** The course's `no_good` / `no_great` constraint. */
  judge?: CourseJudgeConstraint;
  /** The state the previous stage left. Absent for the first stage, which starts on a full gauge and no combo. */
  carryIn?: ReplayCourseCarry;
  /**
   * A stage cut out of a NONSTOP play: the FIT time-stretch it was played at (its notes keep the stretched times; 1
   * without FIT). Display only; the log replays as recorded.
   */
  rate?: number;
  /**
   * A stage cut out of a NONSTOP play: the note counts of the whole play, whose one gauge the stage was judged on. The
   * gauge values that depend on a chart's notes come from them.
   */
  gaugeNotes?: ReplayGaugeNotes;
}

/** The note counts a play's gauge values were resolved with. */
export interface ReplayGaugeNotes {
  /** Every scorable note. */
  all: RulesetNoteCounts;
  /** Those AUTO SCRATCH played. */
  autoScratch?: RulesetNoteCounts;
  /** Those plugout leaves out of its count (`ReplayNote.uncounted`), other than AUTO SCRATCH's. */
  uncounted?: RulesetNoteCounts;
}

/** The state carried from one course stage into the next. */
export interface ReplayCourseCarry {
  /** Every course gauge of the ruleset's ladder (raw values), carried independently under gauge auto-shift. */
  gauges?: Record<string, number>;
  /** Gauge value in percent. */
  gauge: number;
  /** The course-wide combo running into the stage. */
  combo: number;
  /** The course-wide max combo so far. */
  maxCombo: number;
}

export interface ReplayJudgmentCounts {
  pgreat: number;
  great: number;
  good: number;
  bad: number;
  poor: number;
  /** LR2-style empty POOR count — never part of the judgment counters above. */
  emptyPoor: number;
}

export interface ReplayGaugeResult {
  /** Raw values for every parallel gauge; course stages carry these into the next stage. */
  values?: Record<string, number>;
  /** Gauge id in its source's line-up (`'GROOVE'`, `'HARD'`, `'NORMAL'`, `'EX-HARD'`, ...). */
  type: string;
  /**
   * The source whose gauge {@link type} names, when the play ran another source's gauge than the judging ruleset's own
   * (`play.gauge: 'lr2:HARD'` under beatoraja judging, #1171). Absent: the judging ruleset's own.
   */
  source?: RulesetId;
  /** Final gauge value in percent. */
  final: number;
  cleared: boolean;
  /** True when a survival gauge bottomed out mid-play (the simulator keeps judging to the end regardless). */
  failedMidPlay?: boolean;
}

export interface ReplayRulesetResult {
  /** Ruleset identifier + revision (e.g. `'lr2/0'`, `'beatoraja/0'`, `'dx/0'`, `'be-music/native'`). */
  ruleset: string;
  judge: ReplayJudgmentCounts;
  fast: number;
  slow: number;
  exScore: number;
  /**
   * The ruleset's judgment-note count (EX-SCORE denominator ÷ 2). Differs per ruleset: charge-note styles
   * (beatoraja CN/HCN, That-Which-Must-Not-Be-Named CN) count a long note's head and tail as two judgments, LN styles as one.
   */
  noteCount: number;
  /**
   * Whether the play is a full combo, where the counts against `noteCount` cannot tell: a mode whose empty POOR breaks
   * combo (once one happened, or a BAD that left its note on the lane), and a chart with `#CONDITIONAL` blocks, whose branches differ in notes. Absent otherwise:
   * the counts decide.
   */
  fullCombo?: boolean;
  /**
   * How many judgments the play had to make, on a chart with `#CONDITIONAL` blocks: `noteCount`, which counts the
   * `#DEFAULT` branches, with the notes of the branches taken in their place (a block never evaluated counts as its
   * `#DEFAULT` branch). BP and an LR2 course's clear count the unjudged notes against it. Absent otherwise.
   */
  playedNoteCount?: number;
  maxCombo: number;
  /** LR2 mine hits included in judge.poor, excluded from the judged-note count. */
  minePoor?: number;
  /**
   * How many notes were judged, where the counts of `judge` do not add up to it: under a rule that charges a note one miss
   * at most (beatoraja's 9 KEY), a BAD leaves its note to be judged again and a note whose miss was charged goes by
   * without a POOR. BP counts the unjudged notes by it. Absent otherwise.
   */
  judgedNotes?: number;
  /** 200000-max money score where the ruleset defines one. */
  score?: number;
  /** That-Which-Must-Not-Be-Named DJ LEVEL label (`'AAA'`..`'F'`) where the ruleset defines one. */
  djLevel?: string;
  gauge: ReplayGaugeResult;
  /** For a course stage: the course-wide combo and max combo the stage left, which the next stage carries in. */
  course?: { combo: number; maxCombo: number };
}

/**
 * Software that recorded the play — self-reported, so it identifies builds for compatibility and bug triage, never
 * for trust. Every field is optional: a log from a host that declared nothing still carries the engine version.
 */
export interface ReplayRecorderInfo {
  /** Recording application id (`'be-music-web'`, `'be-music-tui'`, ...). */
  name?: string;
  /** Recording application version. */
  version?: string;
  /** Build identifier of the application, e.g. the source commit. */
  build?: string;
  /** `@be-music/player-engine` version whose engine ran the play — filled by the recorder, not the host. */
  engine?: string;
  /** Coarse platform label (`'web'`, `'node'`, ...). Never a full user-agent string. */
  platform?: string;
}

/** The engine's own results of a play: the 1P player's, and the 2P player's of a two-player play. */
export interface ReplayResults {
  native?: ReplayRulesetResult;
  secondPlayer?: ReplayRulesetResult;
}

export interface BeMusicReplay {
  format: typeof BE_MUSIC_REPLAY_FORMAT;
  version: typeof BE_MUSIC_REPLAY_VERSION;
  /** ISO 8601 timestamp of the recording, when the recorder had a clock available. */
  createdAt?: string;
  /** Software that recorded the play, when the host names itself. */
  recorder?: ReplayRecorderInfo;
  clock: { unit: 'us'; origin: 'chart-zero' };
  chart: ReplayChart;
  inputs: ReplayInputEvent[];
  play: ReplayPlay;
  /** What the engine itself judged. A regenerable cache, never authoritative — delete freely. */
  results?: ReplayResults;
}

export function serializeReplay(replay: BeMusicReplay): string {
  return JSON.stringify(replay);
}

/**
 * Suggested download / save filename for a replay: `<title>-<timestamp>.bmplay.json` with
 * filesystem-hostile characters stripped. `when` defaults to the replay's own `createdAt`.
 */
export function resolveReplayFilename(replay: BeMusicReplay, when?: Date): string {
  const stemSource = replay.chart.title ?? 'play';
  const stem =
    stemSource
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'play';
  const timestampSource = when ?? (replay.createdAt !== undefined ? new Date(replay.createdAt) : undefined);
  const timestamp =
    timestampSource !== undefined && Number.isFinite(timestampSource.getTime())
      ? timestampSource.toISOString().replace(/[:.]/g, '-')
      : 'unknown-time';
  return `${stem}-${timestamp}${REPLAY_FILE_SUFFIX}`;
}

/**
 * Parses (and defensively validates) a serialized replay. Accepts either the JSON text or an already-parsed
 * value. Throws {@link ReplayParseError} with a field-path message on structural problems, and on a field it does not
 * know: a newer build may have judged by it (ADR 0075). Only the names in `play.options` and
 * `play.optionChanges[].values` are free.
 */
export function parseReplay(source: unknown): BeMusicReplay {
  let value: unknown = source;
  if (typeof source === 'string') {
    try {
      value = JSON.parse(source);
    } catch (error) {
      throw new ReplayParseError(`invalid JSON: ${(error as Error).message}`);
    }
  }
  const root = expectRecord(value, 'replay');
  if (root.format !== BE_MUSIC_REPLAY_FORMAT) {
    throw new ReplayParseError(`format: expected '${BE_MUSIC_REPLAY_FORMAT}', got ${JSON.stringify(root.format)}`);
  }
  if (root.version !== BE_MUSIC_REPLAY_VERSION) {
    throw new ReplayParseError(`version: unsupported version ${JSON.stringify(root.version)}`);
  }
  onlyKnownFields<BeMusicReplay>(root, '', REPLAY_FIELDS);
  const clock = expectFields<BeMusicReplay['clock']>(root.clock, 'clock', CLOCK_FIELDS);
  if (clock.unit !== 'us' || clock.origin !== 'chart-zero') {
    throw new ReplayParseError(`clock: expected { unit: 'us', origin: 'chart-zero' }`);
  }

  const chart = parseChart(expectFields<ReplayChart>(root.chart, 'chart', CHART_FIELDS));
  const inputs = parseInputs(root.inputs);
  const play = parseReplayPlay(expectRecord(root.play, 'play'));
  // The player's selections are part of the program the play ran with.
  for (const [key, value] of Object.entries(play.playerChartPlayOptions ?? {}))
    if (chart.chartPlayOptions?.options[key as keyof PlayerChartPlayOptions] !== value)
      throw new ReplayParseError(`play.playerChartPlayOptions.${key}: not in chart.chartPlayOptions`);
  if (
    chart.reversalTimeUs === undefined &&
    (play.end.reason === 'complete-at-reversal' || play.end.reason === 'quit-after-reversal')
  )
    throw new ReplayParseError(`play.end.reason: '${play.end.reason}' on a chart without a reversal`);
  const sourceIds = new Set(play.inputSources.map((source) => source.id));
  inputs.forEach((input, index) => {
    if (!sourceIds.has(input.source)) {
      throw new ReplayParseError(`inputs[${index}].source: no input source ${input.source} in play.inputSources`);
    }
  });
  if (play.bmsonTotalMode === 'spec' && chart.total?.unit === 'percent' && chart.total.value < 0)
    throw new ReplayParseError('chart.total: bmson spec mode requires a normalized non-negative percentage.');
  const results = root.results === undefined ? undefined : parseResults(root.results);
  const recorder = root.recorder === undefined ? undefined : parseRecorder(root.recorder);

  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    createdAt: parseCreatedAt(root.createdAt),
    ...(recorder !== undefined ? { recorder } : {}),
    clock: { unit: 'us', origin: 'chart-zero' },
    chart,
    inputs,
    play,
    ...(results !== undefined ? { results } : {}),
  };
}

const REPLAY_FIELDS: FieldNames<BeMusicReplay> = {
  format: true,
  version: true,
  createdAt: true,
  recorder: true,
  clock: true,
  chart: true,
  inputs: true,
  play: true,
  results: true,
};
const CLOCK_FIELDS: FieldNames<BeMusicReplay['clock']> = { unit: true, origin: true };
const CHART_FIELDS: FieldNames<ReplayChart> = {
  chartOptions: true,
  chartPlayOptions: true,
  headerBPM: true,
  bpmRange: true,
  title: true,
  subtitle: true,
  artist: true,
  genre: true,
  playLevel: true,
  difficulty: true,
  sha256: true,
  md5: true,
  chartFingerprint: true,
  playFingerprint: true,
  sourceFormat: true,
  bmd: true,
  laneMode: true,
  total: true,
  lnMode: true,
  judgeRank: true,
  reversalTimeUs: true,
  reversalActivationUs: true,
  conditionalBlocks: true,
  conditionalLamp: true,
  notes: true,
  arrangedNotes: true,
  backgroundNotes: true,
};
const BPM_RANGE_FIELDS: FieldNames<NonNullable<ReplayChart['bpmRange']>> = { min: true, max: true };

function parseChart(chart: RawFields<ReplayChart>): ReplayChart {
  const sourceFormat = chart.sourceFormat;
  if (sourceFormat !== 'bms' && sourceFormat !== 'bmson' && sourceFormat !== 'lrx') {
    throw new ReplayParseError(`chart.sourceFormat: expected 'bms' | 'bmson' | 'lrx'`);
  }
  const judgeRank = parseJudgeRank(chart.judgeRank, 'chart.judgeRank');

  const notesRaw = chart.notes;
  if (!Array.isArray(notesRaw)) {
    throw new ReplayParseError('chart.notes: expected an array');
  }
  const notes = notesRaw.map((note, index) => parseNote(note, `chart.notes[${index}]`));

  const lnMode = chart.lnMode;
  if (!isLongNoteMode(lnMode)) {
    throw new ReplayParseError('chart.lnMode: expected 1 | 2 | 3 | 4');
  }

  let bpmRange: ReplayChart['bpmRange'];
  if (chart.bpmRange !== undefined) {
    const range = expectFields<NonNullable<ReplayChart['bpmRange']>>(
      chart.bpmRange,
      'chart.bpmRange',
      BPM_RANGE_FIELDS,
    );
    const min = expectFiniteNumber(range.min, 'chart.bpmRange.min');
    const max = expectFiniteNumber(range.max, 'chart.bpmRange.max');
    if (min > max) throw new ReplayParseError('chart.bpmRange: min must not exceed max');
    bpmRange = { min, max };
  }
  const parsed: ReplayChart = {
    ...(bpmRange !== undefined ? { bpmRange } : {}),
    ...(chart.headerBPM !== undefined ? { headerBPM: expectFiniteNumber(chart.headerBPM, 'chart.headerBPM') } : {}),
    title: optionalString(chart.title, 'chart.title'),
    subtitle: optionalString(chart.subtitle, 'chart.subtitle'),
    artist: optionalString(chart.artist, 'chart.artist'),
    genre: optionalString(chart.genre, 'chart.genre'),
    playLevel: optionalString(chart.playLevel, 'chart.playLevel'),
    difficulty: optionalFiniteNumber(chart.difficulty, 'chart.difficulty'),
    sha256: optionalString(chart.sha256, 'chart.sha256'),
    md5: optionalString(chart.md5, 'chart.md5'),
    chartFingerprint: optionalString(chart.chartFingerprint, 'chart.chartFingerprint'),
    playFingerprint: optionalString(chart.playFingerprint, 'chart.playFingerprint'),
    sourceFormat,
    laneMode: expectLaneMode(chart.laneMode, 'chart.laneMode'),
    ...(chart.total !== undefined ? { total: parseTotal(chart.total, 'chart.total') } : {}),
    lnMode,
    judgeRank,
    reversalActivationUs: optionalFiniteNumber(chart.reversalActivationUs, 'chart.reversalActivationUs'),
    reversalTimeUs: optionalFiniteNumber(chart.reversalTimeUs, 'chart.reversalTimeUs'),
    notes,
  };
  for (const key of [
    'title',
    'subtitle',
    'artist',
    'genre',
    'playLevel',
    'difficulty',
    'sha256',
    'md5',
    'chartFingerprint',
    'playFingerprint',
    'reversalActivationUs',
    'reversalTimeUs',
  ] as const) {
    if (parsed[key] === undefined) delete parsed[key];
  }
  if (chart.arrangedNotes !== undefined) parsed.arrangedNotes = parseArrangedNotes(chart.arrangedNotes, notes.length);
  if (chart.backgroundNotes !== undefined) parsed.backgroundNotes = parseBackgroundNotes(chart.backgroundNotes);
  if (chart.conditionalBlocks !== undefined) parsed.conditionalBlocks = parseConditionalBlocks(chart.conditionalBlocks);
  assertConditionalTags(notes, parsed.conditionalBlocks);
  assertConditionalTags(parsed.arrangedNotes?.added ?? [], parsed.conditionalBlocks, 'chart.arrangedNotes.added');
  assertConditionalTags(parsed.backgroundNotes ?? [], parsed.conditionalBlocks, 'chart.backgroundNotes');
  if (chart.conditionalLamp !== undefined) {
    if (!isClearLamp(chart.conditionalLamp))
      throw new ReplayParseError(`chart.conditionalLamp: unknown lamp ${JSON.stringify(chart.conditionalLamp)}`);
    parsed.conditionalLamp = chart.conditionalLamp;
  }
  if (chart.bmd !== undefined && parseBoolean(chart.bmd, 'chart.bmd')) parsed.bmd = true;
  if (chart.chartOptions !== undefined) parsed.chartOptions = parseChartOptionProgram(chart.chartOptions);
  if (chart.chartPlayOptions !== undefined)
    parsed.chartPlayOptions = parseChartPlayOptionProgram(chart.chartPlayOptions);
  return parsed;
}

const ARRANGED_NOTES_FIELDS: FieldNames<ReplayArrangedNotes> = { removed: true, added: true };

function parseArrangedNotes(value: unknown, noteCount: number): ReplayArrangedNotes {
  const path = 'chart.arrangedNotes';
  const { removed, added } = expectFields<ReplayArrangedNotes>(value, path, ARRANGED_NOTES_FIELDS);
  if (!Array.isArray(removed) || !Array.isArray(added))
    throw new ReplayParseError(`${path}: expected the lists removed and added`);
  let last = -1;
  return {
    removed: removed.map((entry, index) => {
      const noteIndex = expectNonNegativeInteger(entry, `${path}.removed[${index}]`);
      if (noteIndex <= last || noteIndex >= noteCount)
        throw new ReplayParseError(`${path}.removed[${index}]: expected ascending indexes in chart.notes`);
      last = noteIndex;
      return noteIndex;
    }),
    added: added.map((note, index) => parseNote(note, `${path}.added[${index}]`)),
  };
}

function parseBackgroundNotes(value: unknown): ReplayNote[] {
  const path = 'chart.backgroundNotes';
  if (!Array.isArray(value)) throw new ReplayParseError(`${path}: expected an array`);
  return value.map((raw, index) => {
    const note = parseNote(raw, `${path}[${index}]`);
    if (note.type !== 'long' && note.type !== 'mine')
      throw new ReplayParseError(`${path}[${index}].type: expected 'long' | 'mine'`);
    return note;
  });
}

const REPLAY_NOTE_TYPES: ReadonlySet<string> = new Set(['normal', 'long', 'mine', 'invisible', 'freezone', 'potion']);

const NOTE_FIELDS: FieldNames<ReplayNote> = {
  channel: true,
  sourceChannel: true,
  generatedLongNote: true,
  tailRemoved: true,
  doubled: true,
  type: true,
  timeUs: true,
  endTimeUs: true,
  playedEndTimeUs: true,
  lnMode: true,
  sourceLNMode: true,
  damage: true,
  recovery: true,
  silent: true,
  beat: true,
  uncounted: true,
  zone: true,
  zoneInner: true,
  conditional: true,
  alternate: true,
  movedAtUs: true,
  movedFrom: true,
  absence: true,
  decidingBlock: true,
};
const NOTE_PLACE_FIELDS: FieldNames<ReplayNotePlace> = { timeUs: true, untilUs: true };
const NOTE_ABSENCE_FIELDS: FieldNames<ReplayNoteAbsence> = { fromUs: true, untilUs: true };

function parseNotePlaces(value: unknown, path: string): ReplayNotePlace[] {
  if (!Array.isArray(value)) throw new ReplayParseError(`${path}: expected an array`);
  return value.map((entry, index) => {
    const { timeUs, untilUs } = expectFields<ReplayNotePlace>(entry, `${path}[${index}]`, NOTE_PLACE_FIELDS);
    return {
      timeUs: expectFiniteNumber(timeUs, `${path}[${index}].timeUs`),
      untilUs: expectFiniteNumber(untilUs, `${path}[${index}].untilUs`),
    };
  });
}

function parseNoteAbsence(value: unknown, path: string): ReplayNoteAbsence {
  const { fromUs, untilUs } = expectFields<ReplayNoteAbsence>(value, path, NOTE_ABSENCE_FIELDS);
  return {
    fromUs: expectFiniteNumber(fromUs, `${path}.fromUs`),
    untilUs: expectFiniteNumber(untilUs, `${path}.untilUs`),
  };
}

function parseNote(value: unknown, path: string): ReplayNote {
  const record = expectFields<ReplayNote>(value, path, NOTE_FIELDS);
  const type = record.type;
  if (typeof type !== 'string' || !REPLAY_NOTE_TYPES.has(type)) {
    throw new ReplayParseError(`${path}.type: expected one of ${[...REPLAY_NOTE_TYPES].join(' | ')}`);
  }
  const note: ReplayNote = {
    channel: expectChannel(record.channel, `${path}.channel`),
    type: type as ReplayNoteType,
    timeUs: expectFiniteNumber(record.timeUs, `${path}.timeUs`),
  };
  if (record.sourceChannel !== undefined) {
    note.sourceChannel = expectChannel(record.sourceChannel, `${path}.sourceChannel`);
  }
  const endTimeUs = optionalFiniteNumber(record.endTimeUs, `${path}.endTimeUs`);
  if (
    type === 'long'
      ? endTimeUs === undefined || endTimeUs < note.timeUs
      : endTimeUs !== undefined && type !== 'freezone'
  )
    throw new ReplayParseError(`${path}.endTimeUs: expected a tail on a long note, and on no other but a FREE ZONE`);
  if (endTimeUs !== undefined) note.endTimeUs = endTimeUs;
  if (record.playedEndTimeUs !== undefined) {
    const playedEndTimeUs = record.playedEndTimeUs as number;
    if (endTimeUs === undefined || !Number.isSafeInteger(playedEndTimeUs) || playedEndTimeUs < note.timeUs) {
      throw new ReplayParseError(
        `${path}.playedEndTimeUs: expected integer microseconds from the head on, on a note with a tail`,
      );
    }
    note.playedEndTimeUs = playedEndTimeUs;
  }
  if (record.lnMode !== undefined) {
    if (!isLongNoteMode(record.lnMode)) {
      throw new ReplayParseError(`${path}.lnMode: expected 1 | 2 | 3 | 4`);
    }
    note.lnMode = record.lnMode;
  }
  if (record.sourceLNMode !== undefined) {
    if (!isLongNoteMode(record.sourceLNMode) || type !== 'long' || note.lnMode === undefined)
      throw new ReplayParseError(`${path}.sourceLNMode: expected 1 | 2 | 3 | 4 on a long note`);
    note.sourceLNMode = record.sourceLNMode;
  }
  const damage = optionalFiniteNumber(record.damage, `${path}.damage`);
  if (damage !== undefined) note.damage = damage;
  const recovery = optionalFiniteNumber(record.recovery, `${path}.recovery`);
  if (recovery !== undefined) {
    if (type !== 'potion' || recovery < 0)
      throw new ReplayParseError(`${path}.recovery: expected a potion's recovery, 0 or more`);
    note.recovery = recovery;
  }
  const beat = optionalFiniteNumber(record.beat, `${path}.beat`);
  if (beat !== undefined) {
    if (type !== 'mine' || beat < 0) throw new ReplayParseError(`${path}.beat: expected a mine's beat, 0 or more`);
    note.beat = beat;
  }
  if (record.generatedLongNote !== undefined) {
    if (
      record.generatedLongNote !== true ||
      type !== 'long' ||
      note.lnMode === undefined ||
      !Number.isSafeInteger(note.timeUs) ||
      // It can end in the microsecond it starts in: half-way to an object a rounding error away, or in a very fast tempo.
      !Number.isSafeInteger(note.endTimeUs)
    )
      throw new ReplayParseError(`${path}.generatedLongNote: expected a timed long note with a resolved mode`);
    note.generatedLongNote = true;
  }
  if (record.tailRemoved !== undefined) {
    if (record.tailRemoved !== true || (type !== 'normal' && type !== 'freezone' && type !== 'long'))
      throw new ReplayParseError(`${path}.tailRemoved: expected true on a note that can lose its tail`);
    note.tailRemoved = true;
  }
  if (record.doubled !== undefined) {
    if (record.doubled !== true || (type !== 'normal' && type !== 'long' && type !== 'invisible'))
      throw new ReplayParseError(`${path}.doubled: expected true on a note NOTES DOUBLE can copy`);
    note.doubled = true;
  }
  if (record.uncounted !== undefined) {
    if (record.uncounted !== true || (type !== 'normal' && type !== 'long'))
      throw new ReplayParseError(`${path}.uncounted: expected true on a judged note`);
    note.uncounted = true;
  }
  if (record.zone !== undefined) {
    if (
      record.zone !== true ||
      type !== 'freezone' ||
      (note.channel !== '17' && note.channel !== '27') ||
      !Number.isSafeInteger(note.timeUs) ||
      !Number.isSafeInteger(note.endTimeUs) ||
      !(note.endTimeUs! > note.timeUs)
    )
      throw new ReplayParseError(`${path}.zone: expected true on a timed FREE ZONE note of 17 or 27`);
    note.zone = true;
  }
  if (record.zoneInner !== undefined) {
    if (record.zoneInner !== true || type !== 'normal')
      throw new ReplayParseError(`${path}.zoneInner: expected true on a normal note`);
    note.zoneInner = true;
  }
  if (record.conditional !== undefined) {
    note.conditional = parseConditionalTag(record.conditional, `${path}.conditional`);
  }
  if (record.alternate !== undefined) {
    const alternate = expectNonNegativeInteger(record.alternate, `${path}.alternate`);
    if (alternate === 0 || note.conditional !== undefined)
      throw new ReplayParseError(`${path}.alternate: expected a positive integer on a note without a tag`);
    note.alternate = alternate;
  }
  if (record.decidingBlock !== undefined)
    note.decidingBlock = expectNonNegativeInteger(record.decidingBlock, `${path}.decidingBlock`);
  if (record.movedAtUs !== undefined) note.movedAtUs = expectFiniteNumber(record.movedAtUs, `${path}.movedAtUs`);
  if (record.movedFrom !== undefined) note.movedFrom = parseNotePlaces(record.movedFrom, `${path}.movedFrom`);
  if (record.absence !== undefined) note.absence = parseNoteAbsence(record.absence, `${path}.absence`);
  if (record.silent !== undefined) {
    if (type !== 'mine' || typeof record.silent !== 'boolean')
      throw new ReplayParseError(`${path}.silent: expected a mine boolean`);
    note.silent = record.silent;
  }
  return note;
}

const INPUT_FIELDS: FieldNames<ReplayInputEvent> = {
  timeUs: true,
  action: true,
  channels: true,
  source: true,
  code: true,
  spin: true,
  inferred: true,
  undecided: true,
};
type UndecidedPress = NonNullable<ReplayInputEvent['undecided']>;
const UNDECIDED_PRESS_FIELDS: FieldNames<UndecidedPress> = {
  waited: true,
  noteTimeUs: true,
  noteTimesUs: true,
  unjudgedTimesUs: true,
};

function parseInputs(value: unknown): ReplayInputEvent[] {
  if (!Array.isArray(value)) {
    throw new ReplayParseError('inputs: expected an array');
  }
  return value.map((entry, index) => {
    const record = expectFields<ReplayInputEvent>(entry, `inputs[${index}]`, INPUT_FIELDS);
    const action = record.action;
    if (action !== 'down' && action !== 'up') {
      throw new ReplayParseError(`inputs[${index}].action: expected 'down' | 'up'`);
    }
    const channelsRaw = record.channels;
    if (!Array.isArray(channelsRaw) || channelsRaw.length === 0) {
      throw new ReplayParseError(`inputs[${index}].channels: expected at least one lane`);
    }
    const event: ReplayInputEvent = {
      timeUs: expectFiniteNumber(record.timeUs, `inputs[${index}].timeUs`),
      action,
      channels: channelsRaw.map((channel, lane) => expectChannel(channel, `inputs[${index}].channels[${lane}]`)),
      source: expectNonNegativeInteger(record.source, `inputs[${index}].source`),
    };
    if (record.code !== undefined) {
      if (typeof record.code !== 'string' || record.code.length === 0) {
        throw new ReplayParseError(`inputs[${index}].code: expected a non-empty string`);
      }
      event.code = record.code;
    }
    if (record.spin !== undefined) {
      if (!isScratchSpin(record.spin) || action !== 'down') {
        throw new ReplayParseError(`inputs[${index}].spin: expected 'cw' | 'ccw' on a 'down'`);
      }
      event.spin = record.spin;
    }
    if (record.inferred !== undefined) {
      if (record.inferred !== true || action !== 'up') {
        throw new ReplayParseError(`inputs[${index}].inferred: expected true on an 'up'`);
      }
      event.inferred = true;
    }
    if (record.undecided !== undefined) {
      if (action !== 'down') throw new ReplayParseError(`inputs[${index}].undecided: expected on a 'down' only`);
      event.undecided = parseUndecidedPress(record.undecided, `inputs[${index}].undecided`);
    }
    return event;
  });
}

function parseLaneTimes(value: unknown, path: string): Record<string, number> {
  return Object.fromEntries(
    Object.entries(expectRecord(value, path)).map(([channel, timeUs]) => [
      expectChannel(channel, `${path}.${channel}`),
      expectFiniteNumber(timeUs, `${path}.${channel}`),
    ]),
  );
}

function parseUndecidedPress(value: unknown, path: string): UndecidedPress {
  const { waited, noteTimeUs, noteTimesUs, unjudgedTimesUs } = expectFields<UndecidedPress>(
    value,
    path,
    UNDECIDED_PRESS_FIELDS,
  );
  if (waited !== undefined && waited !== true) throw new ReplayParseError(`${path}.waited: expected true`);
  return {
    ...(waited === true ? { waited } : {}),
    ...(noteTimeUs !== undefined ? { noteTimeUs: expectFiniteNumber(noteTimeUs, `${path}.noteTimeUs`) } : {}),
    ...(noteTimesUs !== undefined ? { noteTimesUs: parseLaneTimes(noteTimesUs, `${path}.noteTimesUs`) } : {}),
    ...(unjudgedTimesUs !== undefined
      ? { unjudgedTimesUs: parseLaneTimes(unjudgedTimesUs, `${path}.unjudgedTimesUs`) }
      : {}),
  };
}
