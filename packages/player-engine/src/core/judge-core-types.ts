import type { ResolvedChainSound } from '@be-music/chart-model';
import type { ConditionalPlay } from './conditional-play.ts';
import type { BeMusicEvent, BeMusicSourceFormat } from '@be-music/chart-source';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import type { ReplayInputEvent } from '../replay/format.ts';
import type { RulesetConfig } from '../ruleset/definitions.ts';
import type { GaugeJudgeIndex } from '../ruleset/gauge.ts';
import type { HCNTickCounter } from '../ruleset/long-note.ts';
import type { GrooveGaugeJudgmentKind } from './groove-gauge.ts';
import type { AnyKeyRoutes } from './any-key.ts';
import type { createNoteStateReader } from './note-state.ts';
import type { LaneHoldHistory } from './lane-hold.ts';
import type { ScratchSpin } from './scratch-spin.ts';
import type { PlugoutLaneSoundState } from './plugout-lane-sound.ts';
import type { InputSource } from './input-source.ts';
import { type PendingAutoLongNoteState, type TimedManualJudge } from './judge-rules.ts';
import { type ScoreSummary, type ScoreTracker } from './scoring.ts';
import type { PlayerGaugeSummary, PlayerUICommand } from './ui-signal-bus.ts';

/**
 * The judge core's state, inputs, effects and tuning constants (see `judge-core.ts`).
 */

/** Slack added to "has chart time reached X" checks so float noise never holds an event back by one step. */
export const JUDGE_TIME_EPSILON_SECONDS = 1e-6;
/** `#WAV00` — the sample a mine explosion plays, when the chart defines one. */
export const LANDMINE_EXPLOSION_SAMPLE_KEY = '00';

/**
 * Everything about the play that stays fixed while it runs. No field is optional: live play and re-judging a replay each
 * build one, and a field added here does not compile until both have decided on it (`undefined` where it has none).
 */
export interface JudgeCoreConfig {
  ruleset: RulesetConfig;
  /** Judged notes, sorted by time. The core marks them `judged` (and sets `visibleUntilBeat` on long notes). */
  scorableNotes: TimedPlayableNote[];
  landmineNotes: TimedLandmineNote[];
  invisibleNotes: TimedPlayableNote[];
  /** KaleidBeat dummy taps and dummy long notes, sorted by time: retired as they reach the judgment line. */
  dummyNotes: TimedPlayableNote[] | undefined;
  /** The FREE ZONE notes of `17` and `27`, which are only drawn: a `#CONDITIONAL` block switches them with the others. */
  freeZoneNotes: TimedPlayableNote[] | undefined;
  /** Notes whose keysound a note-less press plays (LR2 lane-sound hold). */
  laneSoundNotes: TimedPlayableNote[];
  /** Scratch lanes (`16` / `26` and their mapped equivalents) — they read the scratch window tables. */
  scratchChannels: ReadonlySet<string>;
  /** AUTO SCRATCH: the core plays the scratch lanes itself and ignores input on them. */
  autoScratch: boolean;
  /** The assisted subset of scratchChannels; `undefined` means all of them. */
  autoScratchChannels: ReadonlySet<string> | undefined;
  /**
   * ANY KEY (#751): a press takes the nearest unjudged note in reach on any lane and holds that lane until its key comes
   * up (`any-key.ts`). Inputs keep naming the keys' own lanes; the core routes them.
   */
  anyKey: boolean;
  /**
   * Scale of the millisecond domain (`nowMs`, release-margin deadlines, lane press / release stamps) per chart second.
   * Live play runs it on the playback clock (`1000 / speed`, wall-clock milliseconds); a replay runs it on chart time
   * (`1000`).
   */
  judgeMsPerChartSecond: number;
  /**
   * Skip building `trace` effects. Live play with a UI discards them (only the terminal log writes them), so it sets
   * this to keep their objects off the judge path.
   */
  omitTraceEffects: boolean;
  /** `#WAVxx` table, for the mine explosion sample. */
  wavResources: Readonly<Record<string, string>>;
  /**
   * The explosion slot by chart time in place of `#WAV00` (`PlayerPlayRuntime.landmineSampleKeys`), in time order: a
   * mine uses the last cue at or before its own time; a cue without `sampleKey` is silent.
   */
  landmineSampleKeys: ReadonlyArray<{ seconds: number; sampleKey?: string }> | undefined;
  /** Object-id radix, for reading mine damage values. */
  idBase: 36 | 62;
  sourceFormat: BeMusicSourceFormat;
  /** The base mine damage values are read in (`resolveLandmineDamageBase`): 62 for a `.bmd` chart. */
  mineDamageBase: 36 | 62;
  /**
   * Authored time of the negative BPM that freezes chart events, autoplay, mines and miss sweeps.
   */
  reversalSeconds: number | undefined;
  /** Observed activation tick used to mirror input times. */
  reversalAnchor: { readonly seconds: number } | undefined;
  /**
   * The play ends the moment a survival gauge empties (`PlayerOptions.endOnFailure`): from the judgment that emptied
   * it on, nothing is scored (see `isJudgingClosed`).
   */
  endOnFailure: boolean;
  /**
   * Practice starts here: earlier note heads (including their tails) are consumed without scoring, those of the branches
   * the `#CONDITIONAL` blocks passed take included.
   */
  practiceFromSeconds: number | undefined;
  /** The chart second the play starts at: 0, or below it for a play that starts before its chart. */
  startSeconds: number;
  /** The chart's KaleidBeat `#CONDITIONAL` blocks (`conditional-play.ts`); `undefined` for a chart without any. */
  conditional: ConditionalPlay | undefined;
}

/** The play's running result — the same shape as the engine's public `PlayerSummary`. */
export interface JudgeCoreSummary extends ScoreSummary {
  fast: number;
  slow: number;
  gauge?: PlayerGaugeSummary;
}

/** The score side of the state: the summary the host shows, and the gauge it is updated through. */
export interface JudgeCoreScore {
  summary: JudgeCoreSummary;
  scoreTracker: ScoreTracker;
  applyGaugeJudge: (judge: GrooveGaugeJudgmentKind) => void;
  applyGaugeDelta: (delta: number) => void;
  /** One Hell Charge tick: a judge-table entry at a rate (beatoraja's `gauge.update(judge, rate)`). */
  applyGaugeTick: (judge: GaugeJudgeIndex, rate: number) => void;
  /** Empties the gauge for good (LR2's `HP = 0` when a reversed play ends with notes outstanding). */
  drainGaugeToZero: () => void;
  /** Hears every judgment right after it is scored. Hearing them changes nothing the core derives. */
  onJudgment?: (judgment: ScoredJudgment) => void;
}

/** A judgment the core scored, as a replay's judgment timeline needs it. */
export interface ScoredJudgment {
  readonly kind: GrooveGaugeJudgmentKind;
  /** The chart second it was made at. */
  readonly seconds: number;
  readonly channel: string;
  /** The note judged; absent for an empty POOR, which takes no note. */
  readonly note?: TimedPlayableNote;
  /** The note is done with this judgment: not so for the head of a charge note, or a BAD that keeps its note. */
  readonly settlesNote: boolean;
  /** How late (ms, < 0 early) the key was; absent for a judgment no key was timed for. */
  readonly signedDeltaMs?: number;
}

/** A Hell Charge note passing the judge line: its gauge ticks run from its judged head until its tail passes. */
export interface HCNPassingState {
  note: TimedPlayableNote;
  /** The tail's microsecond: the counter stops there. */
  endUs: number;
  counter: HCNTickCounter;
  /** The tail was released at GOOD or better: the lane gains until the tail passes, held or not. */
  tailGood: boolean;
  /** The gaining state last sent to the UI (`hell-charge` command), so only a switch is sent. */
  reported?: 'gaining' | 'draining';
  /** The lane's next Hell Charge note, judged before this one has passed: it ticks once this one's tail passes. */
  next?: HCNPassingState;
}

/** A long note whose head was hit and whose tail is not resolved yet. */
export interface ActiveLongNoteState {
  endSeconds: number;
  note: TimedPlayableNote;
  mode: 1 | 2 | 3;
  /** KaleidBeat's HLN: letting go before the tail costs nothing, the note keeps its head judgment. */
  freeRelease?: true;
  headJudge: TimedManualJudge;
  audioStopped: boolean;
  /**
   * True when `headJudge` has ALREADY been applied to the score (charge modes judge the head on the press). The
   * tail then stands alone; LN mode instead defers, and resolves head and tail into one combined judgment.
   */
  headScored: boolean;
  /**
   * A back-spin scratch (`isBackSpinScratch`): its tail is judged on a press from another source than
   * {@link headSource} (`endsBackSpinScratch`), and a release settles it only as the ruleset says.
   */
  backSpinScratch?: true;
  /**
   * The source of the press that hit the head of a scratch long note (beatoraja's `sckey`): a back-spin scratch's, or
   * an LN's on a scratch lane under a ruleset that keys scratch holds by source. `undefined` when the input named none.
   */
  headSource?: InputSource;
}

/** The judge state of one manual play. Owned by the core: drivers read it, only {@link runJudgeCoreStep} writes it. */
export interface JudgeCoreState {
  readonly config: JudgeCoreConfig;
  readonly summary: JudgeCoreScore['summary'];
  readonly scoreTracker: ScoreTracker;
  readonly applyGaugeJudge: (judge: GrooveGaugeJudgmentKind) => void;
  readonly applyGaugeDelta: (delta: number) => void;
  readonly applyGaugeTick: (judge: GaugeJudgeIndex, rate: number) => void;
  readonly drainGaugeToZero: () => void;
  readonly onJudgment: JudgeCoreScore['onJudgment'];
  combo: number;
  /**
   * Lanes whose key is down: from a `press` to a `release`, the two a replay records. The core takes key-state input only: a driver
   * whose input reports no releases infers them first (`play-key-inference.ts`). Under ANY KEY only the press knows the
   * lane (`pressAnyKey`).
   */
  readonly heldChannels: Set<string>;
  readonly activeLongNotes: Map<string, ActiveLongNoteState>;
  /**
   * Millisecond each let-go long note settles at: at once (`-Infinity`), or once the ruleset's release margin has run
   * out (beatoraja's `longnoteMargin`), until when pressing the lane again resumes the hold.
   */
  readonly longNoteSettleMs: Map<string, number>;
  /** Chart second each held long note was released at — its tail is judged against the release, not the tick. */
  readonly longHoldReleaseSeconds: Map<string, number>;
  /** Each lane's press and release instants, for asking whether it was down when a mine crossed the line. */
  readonly laneHolds: Map<string, LaneHoldHistory>;
  /** ANY KEY: the lane each pressed key was routed to (empty without {@link JudgeCoreConfig.anyKey}). */
  readonly anyKeyRoutes: AnyKeyRoutes;
  /**
   * The instant (true clock, seconds) the judge stands at — an ESC abort stops there. A key event delivered late moves
   * it back to the event, since nothing was settled in between ({@link settledThroughSeconds}).
   */
  advancedThroughSeconds: number;
  /**
   * The first microsecond (in seconds) after the last timed judgment a live play settled, the earliest instant its next
   * key event is judged and recorded at (`resolveInputSeconds`). A replay never applies an event late and leaves it.
   */
  settledThroughSeconds: number;
  readonly pendingAutoScratchLongNotes: PendingAutoLongNoteState[];
  readonly autoScratchNotes: TimedPlayableNote[];
  /** The notes in play on each lane by time, judged or not: those a press on no note can charge an empty POOR about. */
  emptyPoorNotesByChannel: ReadonlyMap<string, readonly TimedPlayableNote[]>;
  autoScratchCursor: number;
  scorableMissCursor: number;
  landmineExpireCursor: number;
  /**
   * How far each unsettled mine has been checked: 1 once it crossed the judge line behind a note still to be judged,
   * which it waits for under LR2's rule, 2 once its crossing was checked. A mine is settled (judged) after its last
   * check.
   */
  readonly landminePhases: Map<TimedLandmineNote, number>;
  /** The Hell Charge note passing each lane, while its gauge ticks run. */
  readonly hcnPassing: Map<string, HCNPassingState>;
  invisibleExpireCursor: number;
  remainingScorableNotes: number;
  remainingLandmineNotes: number;
  remainingInvisibleNotes: number;
  /** Finds the note that has the state of one a chart lists: the note a judged FREE ZONE is judged as, for its column. */
  readonly withState: ReturnType<typeof createNoteStateReader>;
  /** Each lane's sound cursor under a ruleset that picks lane sounds as plugout does (`RulesetConfig.laneSound`). */
  readonly plugoutLaneSounds?: PlugoutLaneSoundState;
  /** The judged FREE ZONEs of the play, by start; absent for a chart without any (`judge-core-zone.ts`). */
  readonly judgedZones?: readonly JudgedZoneState[];
  /** {@link judgedZones} by the note each is judged as. */
  readonly judgedZoneByNote?: ReadonlyMap<TimedPlayableNote, JudgedZoneState>;
  /** Zones before this index are judged and their inner notes are off the lane. */
  judgedZoneCursor: number;
  /** `#CONDITIONAL` blocks before this index are evaluated (`judge-core-conditional.ts`). */
  conditionalCursor: number;
  /** The inputs waiting for the next `#CONDITIONAL` block, in the order they happened (`waitForBlock`). */
  waitingInputs: WaitingLaneInput[];
  /** An input that waited is being judged: it counts though the gauge has emptied since it was made. */
  judgesWaitingInput: boolean;
}

/**
 * A press that may be early for a note a `#CONDITIONAL` block has yet to bring into play, or a later input on its
 * lanes. Everything but its judgment (the record, the mines, the lane cues) happened with the input. The judgments of
 * other lanes in the meantime come first.
 */
export interface WaitingLaneInput {
  /** The lanes whose later inputs wait behind it. Under ANY KEY, the keys' own lanes. */
  readonly channels: ReadonlySet<string>;
  /** ANY KEY: the keys of a press the block has yet to route, or of their release (`anyKeyRouteKeys`). */
  readonly keys?: readonly string[];
  /** ANY KEY: the note the press sounded for, which a later press leaves to it. */
  readonly claims?: TimedPlayableNote;
  /** Judges the input at its own instant. Called once the block has picked its branch. */
  readonly judge: (emit: JudgeCoreEffectSink) => void;
  /** The input came after judging had stopped (`isJudgingClosed`), so it counts for nothing. */
  readonly closed?: true;
}

/** A judged FREE ZONE during a play: what the player did in it so far. */
export interface JudgedZoneState {
  /** The note the zone is judged as (`TimedPlayableNote.zone`): on the scratch lane, at the zone's end. */
  readonly note: TimedPlayableNote;
  /** Its inner notes ({@link JudgedZoneLink.inner}); a `#CONDITIONAL` block can link others. */
  inner: readonly TimedPlayableNote[];
  startUs: number;
  endUs: number;
  /** The last microsecond a press still falls in the zone. */
  closeUs: number;
  /** The miss deadline of each inner note. */
  innerDeadlinesUs: readonly number[];
  /** {@link innerDeadlinesUs}, `-Infinity` for a note that was hit. */
  pendingInnerDeadlinesUs: number[];
  /** A press fell in the zone or hit one of its inner notes. */
  pressed: boolean;
  /** The inner notes hit GOOD or better. */
  readonly hits: Set<TimedPlayableNote>;
  /** Inner notes before this index are off the lane. */
  retireCursor: number;
}

/** One thing that happens to the judge state, stamped with chart seconds (and the millisecond domain). */
export type JudgeCoreInput =
  /** Time passes: long-note holds and tails, HCN ticks, auto-scratch, misses, mines and invisible notes resolve. */
  | { kind: 'advance'; nowSec: number; nowMs: number }
  /**
   * A lane press on `channels` (already mapped from key tokens). `source` is the physical input it came from: a scratch
   * hold remembers it, lane holds and ANY KEY routes are keyed by it (by `tokens` when it is absent), and the replay
   * records it. `spin` is the way a scratch press turned the turntable, for display only.
   */
  | {
      kind: 'press';
      channels: ReadonlySet<string>;
      tokens: readonly string[];
      nowSec: number;
      nowMs: number;
      source?: InputSource;
      spin?: ScratchSpin;
      /** The physical input, only recorded (`ReplayInputEvent.code`). */
      code?: string;
    }
  /**
   * Keys went down (key-state input): a cue for their lanes, but under ANY KEY, where only the press knows its lane.
   * `inferred`: the driver inferred it from input without releases, so nothing shows it. It judges nothing: the replay
   * does not record it, so the `press` is what holds a lane.
   */
  | {
      kind: 'hold';
      channels: ReadonlySet<string>;
      inferred?: boolean;
    }
  /**
   * Keys came up at `nowSec`, where the release is judged and recorded. `inferred`: the driver inferred it from input
   * without releases (the replay marks it), so no lane cue shows it.
   */
  | {
      kind: 'release';
      channels: ReadonlySet<string>;
      tokens: readonly string[];
      nowSec: number;
      nowMs: number;
      inferred?: boolean;
      /** The physical input that came up (see `press`). */
      source?: InputSource;
      /** The physical input, only recorded (`ReplayInputEvent.code`). */
      code?: string;
    }
  /** The play is aborted (ESC): the inputs still waiting for a `#CONDITIONAL` block are judged on the notes in play. */
  | { kind: 'abort' }
  /**
   * The play ended: anything still unjudged is charged as POOR at `totalSeconds` — except, past an LR2 negative-BPM
   * reversal, the notes the frozen pump never reached, which empty the gauge instead.
   */
  | { kind: 'finish'; totalSeconds: number };

/** A `name value` field of a no-TUI trace line (the time field is added from the effect's `seconds`). */
export type JudgeTraceField = readonly [key: string, value: string | number | boolean | undefined];

/** Where a keysound the core triggered came from. */
export type JudgeSoundSource = 'auto-scratch' | 'manual-note' | 'lane-fallback' | 'mine-hit' | 'long-note-end';

/** What a step produced, in order. Drivers map these onto audio, the UI buses, the replay and the no-TUI trace. */
export type JudgeCoreEffect =
  /**
   * Record a raw input in the replay (before it is judged). `channels` is only valid during dispatch. `inferred`
   * marks a release the driver inferred from input without releases.
   */
  | {
      kind: 'record-input';
      action: ReplayInputEvent['action'];
      seconds: number;
      /** The physical input (`ReplayInputEvent.source`); `undefined` when the input named none. */
      source: InputSource | undefined;
      channels: ReadonlySet<string>;
      inferred?: boolean;
      /** The scratch spin of a press (`ReplayInputEvent.spin`). */
      spin?: ScratchSpin;
      /** The physical input (`ReplayInputEvent.code`). */
      code?: string;
    }
  /** Count an empty POOR in the replay's native result. */
  | { kind: 'record-empty-poor' }
  /** An input is about to be judged at `seconds` (replay): flush time-scheduled trace output up to it first. */
  | { kind: 'input-time'; seconds: number }
  /** Play a keysound / explosion sample. */
  | { kind: 'sound'; source: JudgeSoundSource; event: BeMusicEvent; seconds: number; channel: string }
  /** A press sounded a note that LRX chain notes follow: play them, each its delay after `seconds`. */
  | { kind: 'chain-sounds'; sounds: readonly ResolvedChainSound[]; seconds: number; channel: string }
  /** Cut a lane's sounding keysound (a long note released or broken). */
  | {
      kind: 'stop-sound';
      channel: string;
      seconds: number;
      reason: 'long-note-release' | 'long-note-break';
      event: BeMusicEvent;
    }
  /** The gauge moved (`judge` absent for raw deltas). `delta` is the applied change, after clamping. */
  | { kind: 'gauge'; seconds: number; reason: string; judge?: GrooveGaugeJudgmentKind; delta?: number }
  /** The combo was set to `value`. */
  | { kind: 'combo'; seconds: number; value: number; reason: string; judge?: string; channel?: string }
  /** A long note changed state. */
  | {
      kind: 'long-note';
      seconds: number;
      channel: string;
      state: 'start' | 'release' | 'break' | 'complete';
      mode: 1 | 2 | 3;
      event: BeMusicEvent;
      endSeconds: number;
    }
  /** A presentation cue for the gameplay UI (lane flashes, holds, long-note bars). */
  | { kind: 'ui'; command: PlayerUICommand }
  /** The POOR BGA was triggered / cleared — delivered to every host, UI or not. */
  | { kind: 'poor-bga'; action: 'trigger' | 'clear'; seconds: number }
  /** The no-TUI trace's POOR BGA marker at this point of the output. */
  | { kind: 'poor-trace'; action: 'trigger' | 'clear'; seconds: number }
  /**
   * The judge readout: what the UI's judge / combo display shows. `longNote` marks a judgment of a long note (its head
   * in a charge mode, or the whole note), which LR2's automatic judge timing does not sample.
   */
  | {
      kind: 'judge-combo';
      seconds?: number;
      judge: string;
      combo: number;
      channel?: string;
      signedDeltaMs?: number;
      longNote?: boolean;
      /** A BAD that leaves its note on the lane, to be judged again (`RulesetConfig.oneMissPerNote`). */
      keepsNote?: true;
      /**
       * A POOR that takes no note: an empty POOR (a press near a note that does not consume it), or the one that sums
       * up the notes a stopped play left. Absent for a POOR on a note.
       */
      poor?: 'empty' | 'remaining';
      /**
       * How late (ms, < 0 early) the press of an empty POOR is for the nearest note in reach. Apart from
       * `signedDeltaMs`, because the press judges no note: neither the FAST / SLOW counts nor the automatic judge timing
       * take it.
       */
      emptyPoorDeltaMs?: number;
    }
  /** A no-TUI trace line. */
  | { kind: 'trace'; name: string; seconds: number; fields: readonly JudgeTraceField[] }
  /** The play state changed outside a frame tick: republish the frame (at `beat`, or the beat of `seconds`). */
  | { kind: 'frame'; seconds: number; beat?: number };

export type JudgeCoreEffectSink = (effect: JudgeCoreEffect) => void;
