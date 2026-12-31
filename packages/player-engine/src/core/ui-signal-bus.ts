import type { GaugeName } from '../ruleset/gauge-id.ts';
import type { RulesetId } from '../ruleset/ruleset-id.ts';
import type { ScratchSpin } from './scratch-spin.ts';
import type { ChartOptionState, LongNoteMode, TempoReversalPoint } from '@be-music/chart-model';
import type { BmsonBGAFrame } from './bmson-bga.ts';
import { signal } from 'alien-signals';
import type { KeyBoundBGAFrame } from './key-bound-bga.ts';

type WritableSignal<T> = {
  (): T;
  (value: T): void;
};

export interface PlayerUIFrameSummary {
  total: number;
  perfect: number;
  fast: number;
  slow: number;
  great: number;
  good: number;
  bad: number;
  poor: number;
  /** Empty POOR (空POOR) count — see `PlayerSummary.emptyPoor`. */
  emptyPoor: number;
  /** The notes judged, where the counts cannot tell (`PlayerSummary.judgedNotes`). */
  judgedNotes?: number;
  exScore: number;
  score: number;
  /** The combo running now (`PlayerSummary.combo`); absent from a summary a host builds itself. */
  combo?: number;
  /** The highest combo so far (`PlayerSummary.maxCombo`). */
  maxCombo?: number;
  /** Whether the play is a full combo so far, where the counts cannot tell (`PlayerSummary.fullCombo`). */
  fullCombo?: boolean;
  /** How many judgments a play with `#CONDITIONAL` blocks has to make (`PlayerSummary.playedNoteCount`). */
  playedNoteCount?: number;
  gauge?: PlayerGaugeSummary;
  /** A course stage's course-wide combo and max combo (`PlayerSummary.course`). */
  course?: { combo: number; maxCombo: number };
}

/**
 * The clock a frame's chart time holds at, so a host can run its own clock on from the frame: chart second
 * `currentSeconds` is reached when the output clock reads `outputSeconds`, and chart time runs `tempo` times as fast as
 * it from there unless `paused`.
 */
export interface PlayerUIFrameClock {
  /**
   * The audio session's output clock (`AudioSession.getClockState().outputSeconds`) — or, without one, the engine
   * scheduler's (`performance.now()`) in seconds — at which the play reaches the frame's chart second.
   */
  outputSeconds: number;
  /** Chart seconds per output-clock second. */
  tempo: number;
  /** The play is paused: chart time holds at the frame's second. */
  paused: boolean;
}

/**
 * Gauge state carried on every summary. Shared by the UI frame payload and the engine's own
 * `PlayerSummary` (`PlayerSummary.gauge`) so the two can never drift.
 */
export interface PlayerGaugeSummary {
  /** Raw values of parallel gauges, used to carry course class gauges independently. */
  values?: Readonly<Record<string, number>>;
  /** Raw gauge units, relative to `max`; PMS normal gauges use a maximum of 120. */
  current: number;
  max: number;
  clearThreshold: number;
  initial: number;
  effectiveTotal: number;
  cleared: boolean;
  /**
   * Ruleset-scoped gauge id — `'GROOVE'` / `'EASY'` / `'HARD'` / `'DEATH'` under LR2, `'NORMAL'` /
   * `'ASSIST-EASY'` / `'EX-HARD'` / `'HAZARD'` under beatoraja, `'ASSISTED-EASY'` / `'EX-HARD'` under That-Which-Must-Not-Be-Named.
   * A host's placeholder names the player's pick. `describeGauge` tells what kind of gauge the name is.
   */
  type?: GaugeName;
  /**
   * The source whose gauge {@link type} names, when the play runs another source's gauge than the judge ruleset's own
   * (`'lr2:HARD'` under beatoraja judging, #1171). Absent: the judge ruleset's own.
   */
  source?: RulesetId;
  /** True for gauges that fail at 0 % instead of clearing on a threshold (HARD / EX-HARD / HAZARD families). */
  survival?: boolean;
  /** True once a survival gauge bottomed out mid-play; the run keeps judging but can no longer clear. */
  failedMidPlay?: boolean;
}

export interface PlayerUIFrameNote {
  channel: string;
  beat: number;
  endBeat?: number;
  visibleUntilBeat?: number;
  seconds: number;
  judged: boolean;
  mine?: boolean;
  /** A KaleidBeat potion, drawn with the mines (`mine` is set too). */
  potion?: boolean;
  invisible?: boolean;
  /** A KaleidBeat dummy note, long note, mine or potion: drawn, never judged. */
  dummy?: boolean;
  /** A frame holds the notes in play only (`listNotesInPlay`), so the lists of every `#CONDITIONAL` branch do not fit. */
  conditionalHidden?: never;
  /**
   * Long-note mode for the note's pair: `1` = LN (legacy long note), `2` = CN (charge note),
   * `3` = HCN (hell charge note). Only meaningful when `endBeat` is set. Undefined for tap
   * notes.
   *
   * Surfaces to the renderer so it can match upstream beatoraja's `LaneRenderer.drawLongNote`
   * (`LaneRenderer.java:671-697`) per-mode visual divergence:
   *   - mode 1 (LN): draws body + tail only; HEAD is rendered through the regular `note[]`
   *     image (the same sprite a tap note uses). The upstream LN code path explicitly skips
   *     `longImage[0]` (= `lnstart`) for LN.
   *   - mode 2 (CN): draws head (`lnstart[]`) + body + tail.
   *   - mode 3 (HCN): same as CN visually; head + body + tail.
   *
   * Without this field the renderer cannot replicate the LN-vs-CN head distinction and ends
   * up drawing every LN with the small `lnstart` cap on top of the body — user-visible
   * symptom: the LN head's small `lns-*` cap stuck onto the body looked off compared to
   * upstream's full note-sized head. LR2 renderers that don't
   * inspect this field continue to render as before.
   */
  longNoteMode?: LongNoteMode;
}

/** A Hell Charge note passing the judgment line and whether its gauge currently gains. */
export interface PlayerHCNLaneState {
  readonly channel: string;
  readonly gaining: boolean;
}

export interface PlayerUIFramePayload {
  /** Effective compulsory chart-authored display state; absent fields restore user settings. */
  chartOptions?: ChartOptionState;
  /** Active chart-authored text, including the engine's transient TEXT00 miss selection. */
  chartText?: string;
  /** Active input-driven SWBGA frame; absent while no key-bound animation is visible. */
  keyBoundBGA?: KeyBoundBGAFrame;
  /** Active conditional bmson animation, resolved on the engine chart clock. */
  bmsonBGA?: BmsonBGAFrame;
  currentBeat: number;
  currentSeconds: number;
  /**
   * Display beat mirrored in chart-position space around the LR2 negative-BPM reversal
   * (`2 * reversalBeat - currentBeat`) — set only once the chart is past the reversal point. Renderers scroll from it
   * (falling back to `currentBeat`); the true clock keeps driving audio, BGA, and the forward judge-state sweep.
   */
  displayBeat?: number;
  /** Chart time of the LR2 negative-BPM reversal, when the chart has one — BGA compositors freeze there. */
  reversalSeconds?: number;
  /** Actual update around which the game mirrors its judge clock and display position. */
  reversalActivation?: Readonly<TempoReversalPoint>;
  totalSeconds: number;
  summary: PlayerUIFrameSummary;
  /** The 2P player's summary of a two-player play (LR2 BATTLE); `summary` is the 1P player's. */
  summary2P?: PlayerUIFrameSummary;
  /**
   * The notes, mines and invisible objects in play, by beat. The arrays are the same from frame to frame until a
   * `#CONDITIONAL` branch or a seek changes what is in play, which replaces all three.
   */
  notes: PlayerUIFrameNote[];
  /** Authoritative HCN animation state; absent before a judge is created. */
  hcnLanes?: readonly PlayerHCNLaneState[];
  /** Scored note judgments, excluding empty POOR and mine-only POOR. */
  judgedNoteCount?: number;
  landmineNotes?: PlayerUIFrameNote[];
  invisibleNotes?: PlayerUIFrameNote[];
  audioBackend?: string;
  activeAudioFiles?: string[];
  activeAudioVoiceCount?: number;
  /** The seek generation: 0 until the play first seeks, then one more for every seek the engine applied. */
  generation?: number;
  /** The clock the frame's chart time holds at; absent before the engine runs a clock. */
  clock?: PlayerUIFrameClock;
}

/** One judgment of a play rebuilt by a seek, in the order the play made it. */
export interface PlayerUISeekJudgment {
  judge: string;
  combo: number;
  channel?: string;
  /** Signed timing offset (positive = late), as on a judge cue; absent for AUTO judgments and misses. */
  deltaMs?: number;
  /** A POOR that takes no note, as on a judge cue; absent for a POOR on a note. */
  poor?: 'empty' | 'remaining';
  /** A BAD that leaves its note on the lane, as on a judge cue. */
  keepsNote?: true;
  /** The chart second the judgment was made at. */
  seconds: number;
  /** The gauge right after it. */
  gauge?: number;
  /** The EX score right after it. */
  exScore: number;
}

/**
 * A note that went by after it had drawn its one miss, a BAD or an empty POOR (`RulesetConfig.oneMissPerNote`): it is
 * missed, but no judgment says so.
 */
export interface PlayerUIPassedNote {
  readonly channel: string;
  /** The chart second of the press that drew the miss. */
  readonly seconds: number;
  /** How late (ms, < 0 early) that press was for the note. */
  readonly deltaMs: number;
}

/**
 * What a seek rebuilt the play to: its summary at the second sought (the combo and max combo with it) and every
 * judgment before it, so a host can rebuild what it derives from the judge cues (graphs, timings) without them. Each
 * player of a two-player play has a snapshot of its own; a double play has one player, whose judgments are both sides'.
 */
export interface PlayerUISeekSnapshot {
  summary: PlayerUIFrameSummary;
  combo: number;
  maxCombo: number;
  judgments: PlayerUISeekJudgment[];
  /** The notes that went by after they had drawn their miss; absent when there is none. */
  passedNotes?: PlayerUIPassedNote[];
  /** The 2P player's, in a two-player play; the snapshot itself is then the 1P player's. */
  secondPlayer?: Omit<PlayerUISeekSnapshot, 'secondPlayer'>;
}

/**
 * How the active ruleset plays a long note — which is not always the chart's `#LNMODE`: LR2 plays every long note as
 * an `'ln'`, That-Which-Must-Not-Be-Named plays them as charge notes. `'ln'` judges once (the start; an early release follows the ruleset's `lnEarlyRelease`), `'cn'` judges the
 * start and the release, `'hcn'` additionally drains the gauge while it isn't held.
 */
export type PlayerUILongNoteMode = 'ln' | 'cn' | 'hcn';

/**
 * How a held long note finished: `'complete'` when its end was judged a hit, `'dropped'` when it ended in a BAD / POOR
 * (released early, or a broken charge-note head under That-Which-Must-Not-Be-Named).
 */
export type PlayerUILongNoteOutcome = 'complete' | 'dropped';

/**
 * Where a hell charge note passing the judgement line stands: `'gaining'` while it fills the gauge (a key on its lane is
 * down, or its tail was released at GOOD or better), `'draining'` while it empties it (the lane is up: let go, or its
 * head was missed, and a press makes it gain again), `'passed'` once its tail has crossed the line and it does neither.
 */
export type PlayerUIHellChargeState = 'gaining' | 'draining' | 'passed';

export type PlayerUICommand =
  | { kind: 'scratch-spin'; channels: readonly string[]; spin: ScratchSpin }
  | { kind: 'judge-timing'; value: number }
  | { kind: 'flash-lane'; channel: string }
  | { kind: 'hold-lane-until-beat'; channel: string; beat: number }
  | { kind: 'press-lane'; channel: string }
  | { kind: 'release-lane'; channel: string }
  /**
   * The POOR image shows from chart second `seconds`, for `DEFAULT_POOR_BGA_DISPLAY_SECONDS`. The engine alone decides
   * which judgments show it (`showPoorBGA`), so a host only times it; a later judgment does not end it.
   */
  | { kind: 'trigger-poor-bga'; seconds: number }
  /** A seek took the play away from the miss: the POOR image is gone at once. */
  | { kind: 'clear-poor-bga' }
  /**
   * A long note's head was hit (or autoplayed) and the hold began. `beat` is the head's beat, which identifies the long
   * note on its lane; `mode` is the mode the engine actually plays it in. At most one long note is held per channel.
   */
  | { kind: 'long-note-start'; channel: string; beat: number; mode: PlayerUILongNoteMode }
  /** The long note held on `channel` (announced by the last `long-note-start` there) finished. */
  | { kind: 'long-note-end'; channel: string; outcome: PlayerUILongNoteOutcome }
  /** A note whose miss was charged before went by without another judgment ({@link PlayerUIPassedNote}). */
  | ({ kind: 'note-passed' } & PlayerUIPassedNote)
  /**
   * A hell charge note on `channel` (its head at `beat`) switched between gaining and draining the gauge, or finished
   * passing the judgement line. Sent by the judge core from its head's judgment (pressed or missed) until its tail, once
   * per switch, so a live play and its replay send the same ones. An AUTO lane sends none: its notes always gain.
   */
  | { kind: 'hell-charge'; channel: string; beat: number; state: PlayerUIHellChargeState }
  /**
   * The play sought to chart second `seconds` (`generation` is the frames' from now on): what a host showed of the play
   * before it is void — lane beams, bombs, held long notes, judgment plates, the POOR image — and the judge state is
   * `snapshot`. The long notes held across `seconds` are announced again right after it.
   */
  | { kind: 'seek'; generation: number; seconds: number; snapshot: PlayerUISeekSnapshot };

export interface PlayerUISignalBus {
  readonly frameTick: WritableSignal<number>;
  readonly commandTick: WritableSignal<number>;
  getFrame: () => Readonly<PlayerUIFramePayload>;
  publishFrame: (frame: PlayerUIFramePayload) => void;
  pushCommand: (command: PlayerUICommand) => void;
  drainCommands: () => PlayerUICommand[];
}

/** The fields a published frame carries: every one of the payload, or this does not compile. */
const FRAME_FIELDS = Object.keys({
  chartText: true,
  chartOptions: true,
  keyBoundBGA: true,
  bmsonBGA: true,
  currentBeat: true,
  currentSeconds: true,
  displayBeat: true,
  reversalSeconds: true,
  reversalActivation: true,
  totalSeconds: true,
  summary: true,
  summary2P: true,
  notes: true,
  hcnLanes: true,
  judgedNoteCount: true,
  landmineNotes: true,
  invisibleNotes: true,
  audioBackend: true,
  activeAudioFiles: true,
  activeAudioVoiceCount: true,
  generation: true,
  clock: true,
} satisfies Record<keyof PlayerUIFramePayload, true>) as readonly (keyof PlayerUIFramePayload)[];

/** Copies a field of `from`, which clears it when `from` has none. */
function copyFrameField<Field extends keyof PlayerUIFramePayload>(
  to: PlayerUIFramePayload,
  from: PlayerUIFramePayload,
  field: Field,
): void {
  to[field] = from[field];
}

export function createPlayerUISignalBus(initialFrame: PlayerUIFramePayload): PlayerUISignalBus {
  const frameTick = signal(0);
  const commandTick = signal(0);
  const frameState: PlayerUIFramePayload = initialFrame;
  const commandQueue: PlayerUICommand[] = [];

  const publishFrame = (frame: PlayerUIFramePayload): void => {
    for (const field of FRAME_FIELDS) copyFrameField(frameState, frame, field);
    frameTick(frameTick() + 1);
  };

  const pushCommand = (command: PlayerUICommand): void => {
    commandQueue.push(command);
    commandTick(commandTick() + 1);
  };

  const drainCommands = (): PlayerUICommand[] => commandQueue.splice(0, commandQueue.length);

  return {
    frameTick,
    commandTick,
    getFrame: () => frameState,
    publishFrame,
    pushCommand,
    drainCommands,
  };
}
