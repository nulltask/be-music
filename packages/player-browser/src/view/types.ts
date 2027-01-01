/**
 * The contract between a scene session and a family view (ADR 0001). Each frame the session hands its view a **frame**:
 * plain data over the scene models (`@be-music/player-scene-model`). The view draws it in its family's skin. What the player
 * does on the view (a click on a bar, a skin button, a touch lane) comes back as an **intent**. A view decides nothing
 * about how the screen behaves, never drives the engine and plays no sound; `vite.config.ts` lints `view/**` for that.
 *
 * Keys do not pass through the view: the scene (`SessionScene`) hands them to the session.
 */

import type { BeMusicJSON } from '@be-music/chart-source';
import type {
  CourseDraft,
  LR2RandomMixSetting,
  LR2RandomMixSettings,
  NonstopConnection,
} from '@be-music/player-engine/course';
import type {
  BeMusicAudioFrame,
  BeMusicChartScoreboard,
  BeMusicCourseBestRecord,
  BeMusicChartBestRecord,
  BeMusicDanRank,
  BeMusicJudgeRuleset,
} from '@be-music/player-skin-sdk';
import type { RulesetId } from '@be-music/player-engine/ruleset';
import type { PlayerGaugeSummary } from '@be-music/player-engine/signals';
import type {
  ChartRanking,
  BrowseCommand,
  BrowseEvent,
  BrowseSort,
  BrowseState,
  CourseView,
  DisplayedScore,
  HiSpeedCommand,
  JudgmentKind,
  LaneCoverCommand,
  LibraryChart,
  LibraryCourse,
  LibraryEntry,
  PlayOptionChoices,
  PlayOptions,
  PlayResult,
  PlaySide,
  PlayState,
  ReplayAutoSaveRule,
  ReplaySlotState,
  ResultPresentation,
} from '@be-music/player-scene-model';
import type { Container, Sprite, Texture } from 'pixi.js';
import type { HostChartFacts, SceneChartFacts } from '../collection/chart-facts.ts';
import type { BrowserChartCollection } from '../collection/types.ts';
import type { SceneFamily } from '../host/family-kit.ts';
import type { PixiSceneHost } from '../host/scene-host.ts';
import type { NoteInPlay } from '@be-music/player-engine/display';
import type { BPMGuideKind, BPMGuideKinds } from '../chart/bpm-guide.ts';
import type { PlayfieldRuntime } from './shared/playfield/context.ts';

/** Where an intent goes: the session the view belongs to. */
export type IntentSink<Intent> = (intent: Intent) => void;

/**
 * A skin family's drawing of one scene: frames in, intents out. The `SessionScene` that holds it attaches it when
 * the scene enters, draws it on every tick and detaches it when the scene leaves the stage; a detached view keeps what it
 * loaded, so the scene can enter again.
 */
export interface FamilyView<Frame, Intent> {
  /** The family the view draws in. */
  readonly family: SceneFamily;
  /** The view's scene graph; the host adds it to the stage while the scene is active. */
  readonly root: Container;
  /**
   * Gets ready to draw on `host` and starts listening for its own pointer input, sending what the player asks for to
   * `emit`. Called on every entry.
   */
  attach(host: PixiSceneHost, emit: IntentSink<Intent>): void | Promise<void>;
  /** Draws one frame. */
  draw(frame: Frame): void;
  /** Stops listening and keeps what it loaded, for the next `attach`. */
  detach(): void;
  /** Releases everything; the view is not attached again. */
  dispose(): void;
  /**
   * The skin's design-space container and authored size, for screenshots (`PixiScene.getStageInfo`); without it the
   * host captures the whole stage.
   */
  getStageInfo?(): { container: Container; width: number; height: number };
  /** `false` when every screen the view shows is DOM, so the host can take its canvas out (`PixiScene.drawsOnCanvas`). */
  readonly drawsOnCanvas?: boolean;
}

/** When a frame is drawn. */
export interface SceneClock {
  /** The host's clock (`performance.now()`), in ms. */
  readonly nowMs: number;
  /** When the scene was last entered, on the same clock: a skin's scene timers count from it. */
  readonly enteredAtMs: number;
}

/** A screen on its way out: where to, and since when on the clock (its skin's fade-out counts from it). */
export interface SceneLeaving<To extends string> {
  readonly to: To;
  readonly atMs: number;
}

/** When a screen takes input and how it leaves, as its skin authors it, in ms from scene start. */
export interface SceneViewTiming {
  /** Until input opens (LR2's `#STARTINPUT`, beatoraja's `input`). */
  readonly inputDelayMs: number;
  /** Until the screen moves on by itself (beatoraja's decide `scene`); without it the screen waits for input. */
  readonly autoAdvanceMs?: number;
  /** The fade-out as the screen leaves (LR2's `#FADEOUT`, beatoraja's `fadeout`). */
  readonly fadeOutMs: number;
  /**
   * Escape waits for input to open too, as beatoraja's `input` holds back every key; without it Escape leaves at any
   * time, as LR2 lets it before `#STARTINPUT`.
   */
  readonly escapeWaitsForInput?: boolean;
}

/** The player's volume settings, 0 to 1 each: the whole mix, the key sounds and the BGM. */
export interface SceneVolumes {
  readonly master: number;
  readonly key: number;
  readonly bgm: number;
}

export type SceneVolumeChannel = keyof SceneVolumes;

/** Set one of the player's volumes to `value`, 0 to 1 (a skin's volume slider, or its Lua's `set_volume_*`). */
export interface SetVolumeIntent {
  readonly type: 'set-volume';
  readonly channel: SceneVolumeChannel;
  readonly value: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// Select
// ---------------------------------------------------------------------------------------------------------------------

/** The player's best records, as the select screen shows them on its bars and panels. */
export interface SelectRecords {
  chart(chart: LibraryChart): BeMusicChartBestRecord | undefined;
  course(course: LibraryCourse): BeMusicCourseBestRecord | undefined;
  /**
   * What the Be-Music Scoreboard knows of a chart (`frame.chartScoreboard` of a Be-Music Skin), when the host asks it:
   * it reads the charts `on.around` reports and gives the screen the same library again (`setLibrary`) as they arrive.
   */
  scoreboard?(chart: LibraryChart): BeMusicChartScoreboard | undefined;
  /** The player's dan rank per key mode (`frame.danRanks` of a Be-Music Skin), when the host keeps them. */
  danRanks?(): readonly BeMusicDanRank[];
  /**
   * Which of a chart's or course's replay slots hold a replay (`REPLAY_SLOT_COUNT` of them), when the host keeps replay
   * slots: the screen picks one for REPLAY, and a beatoraja skin lights their ops.
   */
  replaySlots?(entry: Exclude<LibraryEntry, { kind: 'folder' }>): readonly boolean[];
  /**
   * What the host keeps of the chart under the cursor and of the player, for the classic skins; without a chart (a
   * folder's or a course's bar) what it keeps of the player alone. Read every frame, so it only looks up what is there.
   */
  hostFacts?(chart: LibraryChart | undefined): HostChartFacts;
}

/**
 * Something that happened on the select screen since the last frame, for the view's slides, timers and overlays. `atMs`
 * is on the host clock.
 */
export type SelectViewEvent =
  /**
   * A browse command did something (`reduceBrowse`): the cursor moved, a folder opened or closed, the list changed. A
   * one-bar step on a list of one bar reports a cursor event that stays on that bar, so the list still slides.
   */
  | { readonly kind: 'browse'; readonly event: BrowseEvent; readonly atMs: number }
  /** An option panel opened or closed (LR2's timers 21-29 and 31-39 start then). */
  | { readonly kind: 'panel'; readonly panel: number; readonly open: boolean; readonly atMs: number }
  /** The README dialog scrolls by `delta` pixels (a key); the view clamps it to the text. */
  | { readonly kind: 'readtext-scroll'; readonly delta: number };

/** The course maker as a select skin shows it: the course being made and a new NONSTOP course's connection. */
export interface SelectCourseMakerState {
  /** The course being made; absent while none is. */
  readonly draft?: CourseDraft;
  /** The connection a new NONSTOP course gets. */
  readonly defaultConnection: NonstopConnection;
  /** The RANDOM MIX settings, when the host lists RANDOM MIX bars (LR2's texts 190-196, buttons 260-266). */
  readonly randomMixSettings?: LR2RandomMixSettings;
}

/**
 * What the player asks of the course maker: name the course being made (or their own course under the cursor),
 * delete their course under the cursor or flag it for IR (`ir`, LR2's button 253), finish or cancel the course being made, or step a connection of their NONSTOP
 * course under the cursor (`slot`, after stage `slot + 1`) or the default one, or step a RANDOM MIX setting.
 */
export type SelectCourseMakerAction =
  | { readonly kind: 'name' }
  | { readonly kind: 'delete' }
  | { readonly kind: 'ir' }
  | { readonly kind: 'finish' }
  | { readonly kind: 'cancel' }
  | { readonly kind: 'connection'; readonly slot: number; readonly step: 1 | -1 }
  | { readonly kind: 'default-connection'; readonly step: 1 | -1 }
  | { readonly kind: 'random-mix'; readonly setting: LR2RandomMixSetting; readonly step: 1 | -1 };

/** A text file, decoded. */
export interface SelectText {
  readonly name: string;
  readonly text: string;
}

/** The README dialog's texts: the text files of a chart's folder, the likeliest README first, and the one shown. */
export interface SelectReadText {
  /** The chart they lie beside; absent for a help text of the skin. */
  readonly chart?: LibraryChart;
  readonly files: readonly SelectText[];
  /** The file shown: an index into {@link files}. */
  readonly selected: number;
}

/** What the select screen draws. */
export interface SelectFrame {
  readonly clock: SceneClock;
  /** The library, with the files of its charts (their images and text files). */
  readonly library: BrowserChartCollection;
  readonly browse: BrowseState;
  /** The list shown (`browseEntries`) and the cursor in it (`browseCursor`). */
  readonly entries: readonly LibraryEntry[];
  readonly hiddenOfflineCount?: number;
  readonly cursor: number;
  /**
   * Bumped whenever what the frame shows changed, besides the clock and the audio: a view rebuilds what it builds once
   * per change when it changes.
   */
  readonly revision: number;
  /** What happened since the last frame, oldest first. */
  readonly events: readonly SelectViewEvent[];
  readonly playOptions: PlayOptions;
  /** The sorts the player can pick here (`PlayOptions.sort`). */
  readonly sortChoices: readonly BrowseSort[];
  /**
   * The choices of the play options a built-in skin offers only some of; without it, or for an option it leaves out,
   * every choice (`PLAY_OPTION_CHOICES`). Read as a view builds the screen.
   */
  readonly playOptionChoices?: () => Partial<PlayOptionChoices>;
  /** The judge ruleset, when the host lets a built-in skin change it. Read as a view builds the screen. */
  readonly judgeRuleset?: () => BeMusicJudgeRuleset;
  /** The option panel open (LR2's panels 1-9), or none. */
  readonly panel?: number;
  readonly records: SelectRecords;
  /** The signed-in player's name, when the host has one. */
  readonly playerName?: string | undefined;
  /** The host's text field is over the search box: the skin leaves the query to it. */
  readonly searchEditing: boolean;
  /** Why the chart filter expression searched for (`?…`) does not parse; the list is not filtered meanwhile. */
  readonly searchError?: string;
  /** When the player started the bar under the cursor: a skin's launch outro counts from it, and input waits. */
  readonly startedAtMs?: number;
  /**
   * The README dialog: the text files of a chart's folder, the likeliest README first, and the one shown (an index into
   * `files`).
   */
  readonly readText?: SelectReadText;
  /** The course maker, when the player makes courses (LR2's course-maker ops, texts and buttons). */
  readonly courseMaker?: SelectCourseMakerState;
  /**
   * The replay slots of the chart or course under the cursor, when the host keeps replay slots: which hold a replay,
   * and the one REPLAY plays (−1 for none), as beatoraja's select screen picks it.
   */
  readonly replaySlots?: { readonly exists: readonly boolean[]; readonly selected: number };
  /** Each replay slot's auto-save rule, when the host keeps them. */
  readonly replayAutoSave?: readonly ReplayAutoSaveRule[];
  /** Whether the play may better the record's score, when the host tells: an assisted one may not. */
  readonly savesScore?: boolean;
  /** The player's volumes, when the host tells. */
  readonly volumes?: SceneVolumes;
  /** The screen's music (BGM and chart preview), analysed for audio-reactive skins. */
  readonly audio: BeMusicAudioFrame;
}

/** What the player asks of the select screen. */
export type SelectIntent =
  /** Browse the list: move, jump to a clicked bar, pick at random, open, close, search, sort or filter, favourite. */
  | { readonly type: 'browse'; readonly command: BrowseCommand }
  /** Take the bar under the cursor, as Enter and a click on a bar do: open its folder, or start its chart or course. */
  | { readonly type: 'activate' }
  /** Play the chart or course under the cursor (in AUTO with `autoPlay`): a skin's PLAY and AUTO buttons. */
  | { readonly type: 'start'; readonly autoPlay?: boolean }
  | { readonly type: 'practice' }
  /**
   * Replay the chart or course under the cursor from replay slot `slot` (a skin's replay buttons), or from the slot
   * picked when no slot is named (the REPLAY key); a slot that holds no replay starts nothing.
   */
  | { readonly type: 'replay'; readonly slot?: number }
  /** Pick the next (`step` 1) or previous (−1) replay slot holding a replay (beatoraja's NEXT / PREV_REPLAY). */
  | { readonly type: 'replay-slot'; readonly step: 1 | -1 }
  /**
   * Step a play option from its value as the intent is handled through its choices (`cyclePlayOptionValue`), or the
   * hi-speed by its step. With `offered`, a built-in skin's, through only the choices the host offers.
   */
  | { readonly type: 'play-option'; readonly key: keyof PlayOptions; readonly step: number; readonly offered?: true }
  /** Set a play option; a value outside its choices (or range) is ignored (`resolvePlayOptionValue`). */
  | { readonly type: 'set-play-option'; readonly key: keyof PlayOptions; readonly value: unknown }
  /** Set the play options `update` works out from those in force as the intent is handled, each as `set-play-option`. */
  | {
      readonly type: 'update-play-options';
      readonly update: (options: Readonly<PlayOptions>) => Partial<PlayOptions>;
    }
  /** Pick the judge ruleset; one the host does not offer is ignored. */
  | { readonly type: 'judge-ruleset'; readonly ruleset: RulesetId }
  /** Step the judge ruleset from the one in force as the intent is handled, through those the host offers. */
  | { readonly type: 'judge-ruleset'; readonly step: 1 | -1 }
  /** Open an option panel, closing the one open, or close it when it is the one open; `undefined` closes it. */
  | { readonly type: 'panel'; readonly panel: number | undefined }
  /** Edit the search: the host lays its text field over the skin's search box. */
  | { readonly type: 'search' }
  /** Show the text file of the chart under the cursor, or close the one shown. */
  | { readonly type: 'readtext' }
  /** Show another of the README dialog's text files (an index into `SelectReadText`'s `files`). */
  | { readonly type: 'readtext-tab'; readonly index: number }
  /** Show a help text of the skin in the README dialog (LR2's `#HELPFILE`). */
  | { readonly type: 'skin-text'; readonly file: SelectText }
  /** The course maker (LR2's buttons and course name). */
  | { readonly type: 'course-maker'; readonly action: SelectCourseMakerAction }
  /**
   * Put the cursor `ratio` (0 to 1) of the way down the list, without the cursor's cue (a skin's song list slider);
   * nothing at 1, as in beatoraja.
   */
  | { readonly type: 'scroll-to'; readonly ratio: number }
  /** Open the skin's options. */
  | { readonly type: 'skin-config' }
  /** Open the settings of the lane keys. */
  | { readonly type: 'key-config' }
  /** Save the replays of replay slot `slot` (0-3) by `rule`. */
  | { readonly type: 'replay-auto-save'; readonly slot: number; readonly rule: ReplayAutoSaveRule }
  | SetVolumeIntent
  /** Leave the select screen. */
  | { readonly type: 'exit' }
  /** The player touched the screen: a gesture the browser lets start sound with. */
  | { readonly type: 'gesture' };

/** A skin family's drawing of the select screen. */
export interface SelectView extends FamilyView<SelectFrame, SelectIntent> {
  readonly ownsSearchInput?: boolean;
  focusSearch?(): boolean;
  /** How long the skin's launch outro plays before a started chart is handed on, in ms; `0` for none. */
  readonly launchOutroMs: number;
  /**
   * Where the skin's search box is on the canvas, in CSS pixels from its top-left corner, or `undefined` when it has
   * none (or nothing is drawn yet).
   */
  searchFieldRect(): { x: number; y: number; width: number; height: number; fontSize?: number } | undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Decide
// ---------------------------------------------------------------------------------------------------------------------

/** What the decide screen draws. */
export interface DecideFrame {
  readonly clock: SceneClock;
  readonly chart: LibraryChart;
  /**
   * The chart as the play will play it: its `#RANDOM` / `#SWITCH` branches drawn once for this screen, which the play
   * plays too. A skin's graphs (beatoraja's BPM graph) read it.
   */
  readonly playChart: BeMusicJSON;
  /** The course and the stage about to be played, for a course stage. */
  readonly course?: CourseView;
  readonly playOptions: PlayOptions;
  /**
   * What the player and the library have on the chart beside the chart itself (the best record, its folder's charts,
   * its text file, its replays), when the host tells: a classic skin draws them on every screen.
   */
  readonly chartFacts?: SceneChartFacts;
  /** The signed-in player's name, when the host has one. */
  readonly playerName?: string;
  /** Whether the play about to start is a replay played back. */
  readonly replay?: boolean;
  /** The judge ruleset the play will run under, when the host tells. */
  readonly judgeRuleset?: string;
  /**
   * How far the play behind the screen has loaded, 0..1: the host's progress, else how much of the auto advance has
   * gone by (the screen stands for the load as it moves on by itself). Absent with neither.
   */
  readonly progress?: number;
  /** Whether the play may better the record's score, when the host tells: an assisted one may not. */
  readonly savesScore?: boolean;
  /** The player's volumes, when the host tells. */
  readonly volumes?: SceneVolumes;
  /** When input opens, on the clock. */
  readonly inputOpenAtMs: number;
  readonly leaving?: SceneLeaving<'play' | 'select'>;
}

/** What the player asks of the decide screen. */
export type DecideIntent = { readonly type: 'continue' } | { readonly type: 'cancel' } | SetVolumeIntent;

export interface DecideView extends FamilyView<DecideFrame, DecideIntent> {
  readonly timing: SceneViewTiming;
}

// ---------------------------------------------------------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------------------------------------------------------

/** Where a play is: loading, the intro before the chart, the chart, paused, and the ending (lead-out and fade). */
export type PlayStage = 'loading' | 'intro' | 'playing' | 'paused' | 'ending';

/**
 * One note the playfield draws. The engine's UI frame notes have this shape, and the session passes them through
 * uncopied so their `judged` flags stay live.
 */
export interface PlayfieldNote {
  readonly channel: string;
  readonly beat: number;
  readonly endBeat?: number;
  readonly visibleUntilBeat?: number;
  readonly seconds: number;
  readonly judged: boolean;
  readonly mine?: boolean;
  readonly invisible?: boolean;
  /** A long note's mode: 1 LN, 2 CN, 3 HCN. */
  readonly longNoteMode?: 1 | 2 | 3 | 4;
}

/**
 * Something that happened in a play, for the skin's timers and effects (the play session's moments, and the engine's
 * lane commands in the view's own words). `atMs` is when, on the play clock.
 */
export type PlayViewEvent =
  | {
      readonly kind:
        | 'scene-start'
        | 'input-start'
        | 'load-end'
        | 'play-start'
        | 'music-end'
        | 'exit-fade-out'
        | 'exit-close';
      readonly atMs: number;
    }
  | {
      readonly kind: 'judge';
      readonly judge: JudgmentKind;
      readonly side: PlaySide;
      readonly channel?: string;
      readonly deltaMs?: number;
      /** The POOR is an empty one: a press on `channel` that judged no note. */
      readonly emptyPoor?: true;
      /** How late (ms, < 0 early) an empty POOR's press is for the nearest note in reach; it has no `deltaMs`. */
      readonly emptyPoorDeltaMs?: number;
      /** The running combo after the judgment. */
      readonly combo?: number;
      /** The course's combo after the judgment, on a course stage. */
      readonly courseCombo?: number;
      readonly atMs: number;
    }
  | { readonly kind: 'full-combo'; readonly atMs: number }
  /** The gauge moved, from `previous` to `next` percent of its maximum. */
  | { readonly kind: 'gauge'; readonly previous: number; readonly next: number; readonly atMs: number }
  | { readonly kind: 'bomb'; readonly channel: string; readonly atMs: number }
  | { readonly kind: 'bomb-retired'; readonly channel: string; readonly atMs: number }
  /** A lane's key went down or up, or flashed (an auto lane). */
  | {
      readonly kind: 'lane';
      readonly channel: string;
      readonly action: 'press' | 'release' | 'flash';
      readonly atMs: number;
    }
  /** An auto lane is held until `untilBeat` (a long note played by AUTO). */
  | { readonly kind: 'lane-hold'; readonly channel: string; readonly untilBeat: number; readonly atMs: number }
  | {
      readonly kind: 'long-note-start';
      readonly channel: string;
      readonly beat: number;
      readonly mode: 'ln' | 'cn' | 'hcn';
      readonly atMs: number;
    }
  | {
      readonly kind: 'long-note-end';
      readonly channel: string;
      readonly outcome: 'complete' | 'dropped';
      readonly atMs: number;
    }
  /** A hell charge note (its head at `beat`) started gaining or draining the gauge, or passed the judgement line. */
  | {
      readonly kind: 'hell-charge';
      readonly channel: string;
      readonly beat: number;
      readonly state: 'gaining' | 'draining' | 'passed';
      readonly atMs: number;
    }
  /** The POOR image shows (a miss at chart time `seconds`) or clears. */
  | { readonly kind: 'poor-bga'; readonly shown: boolean; readonly seconds?: number; readonly atMs: number }
  /** The player's keys changed a view setting (the hi-speed, a lane cover): the frame's state has the new value. */
  | { readonly kind: 'view-setting'; readonly setting: PlayViewSetting; readonly atMs: number }
  /**
   * The play sought to chart second `seconds`, its gauge `gauge` percent there: what the view started for the judgments
   * and the lanes before (skin timers, bombs, plates) is void; the frame's state is the one at `seconds`, `judgments` are
   * the judgments before it, both players' in a two-player play (each at its chart second, with its timing when it has
   * one, and `poor` on a POOR that takes no note), and the long notes held across it come again as `lane-hold` /
   * `long-note-start` events.
   */
  | {
      readonly kind: 'seek';
      readonly seconds: number;
      readonly gauge: number;
      readonly judgments: readonly {
        readonly judge: string;
        readonly seconds: number;
        readonly deltaMs?: number;
        readonly channel?: string;
        /** A POOR that takes no note: an empty POOR, or the one that sums up the notes a stopped play left. */
        readonly poor?: 'empty' | 'remaining';
      }[];
      readonly atMs: number;
    };

/**
 * A view setting the player's keys change during a play: the hi-speed, SUDDEN+ (`sudden`), the LIFT, HIDDEN+'s height
 * (`hidden`), or HIDDEN+ switched on or off (`hidden-toggle`).
 */
export type PlayViewSetting = 'hi-speed' | 'sudden' | 'lift' | 'hidden' | 'hidden-toggle';

/** How the player looks at a play beside the play options: it changes no record and no replay. */
export interface PlayViewPreferences {
  /** Draws the chart's invisible notes (channels 3x / 4x) as markers. */
  readonly showInvisibleNotes: boolean;
  /** Which of the STOP, `#SCROLL` and `#SPEED` guide labels show; the BPM labels follow the option `bpmGuide`. */
  readonly bpmGuideKinds: BPMGuideKinds | undefined;
}

/** A judgment's timing on a side's plate: the signed offset (ms, > 0 late) and until when it shows (chart seconds). */
export interface JudgeSideTiming {
  judge: JudgmentKind;
  deltaMs: number;
  until: number;
}

/** A side's judgment plate: its last judgment, shown until chart second `until`. */
export interface JudgeSideState {
  judge: JudgmentKind | '';
  /** The POOR is an empty one, for a press no note was near. */
  emptyPoor?: true;
  until: number;
  combo: number;
  courseCombo?: number;
  /** The timings the judge detail reads: the plate's own judgment's, and the last of the keys and of the scratch. */
  timings?: { last?: JudgeSideTiming; keys?: JudgeSideTiming; scratch?: JudgeSideTiming };
}

/** How the play stands, beside its `PlayState`: the engine's score and gauge, and the judgments the view shows. */
export interface PlayStanding {
  readonly score: DisplayedScore;
  /** The score readout, easing toward the score after each judgment. */
  readonly displayedScore: number;
  readonly gauge: PlayerGaugeSummary;
  readonly fastCount: number;
  readonly slowCount: number;
  readonly lastJudge: string;
  /** The chart second the last judgment shows until. */
  readonly lastJudgeUntil: number;
  /** When the last judgment was, on the play clock. */
  readonly lastJudgeAt: number | undefined;
  readonly judgeSides: Readonly<Record<PlaySide, JudgeSideState>>;
}

/** The 2P player of a two-player play: LR2 BATTLE's, or a replay ghost on the 2P side. */
export interface SecondPlayerStanding {
  readonly state: PlayState;
  readonly score: DisplayedScore;
  /** Absent until the engine tells it, and for a ghost. */
  readonly gauge?: PlayerGaugeSummary;
  /** A ghost's name, such as the rival who set its run. */
  readonly name?: string;
}

/**
 * What the play screen draws. What does not change during a play (the prepared chart, its measure lines and scroll
 * timeline, the BGA) goes to the view when the scene is made, not in every frame.
 */
export interface PlayFrame {
  /** Current engine-selected plain chart text; empty or absent clears it. */
  readonly chartText?: string;
  readonly clock: SceneClock;
  readonly chart: LibraryChart;
  /** The course and the stage being played, for a course stage. */
  readonly course?: CourseView;
  /**
   * The play options as they stand now: a view draws by these and keeps no copy, so a change during the play reaches
   * every family's view, and one that takes the play over draws as the one before it did.
   */
  readonly playOptions: PlayOptions;
  /** What the player chose to see beside the play options, as it stands now. */
  readonly viewPreferences: PlayViewPreferences;
  /** The running play: gauge, score, combo, judgments, hi-speed and lane covers. */
  readonly state: PlayState;
  readonly standing: PlayStanding;
  /** The 2P player of a two-player play (LR2 BATTLE, or a replay ghost on the 2P side). */
  readonly second?: SecondPlayerStanding;
  /**
   * Optional personal best and target EX scores for skin comparison animations; missing values mean zero. A ghost
   * shown as a pacemaker (`session/play/ghost/`) is the target: its EX score over the chart, its EX score at the notes
   * the play has judged (`targetPaceEXScore`, in place of a share of the whole), and its name.
   */
  readonly scoreTargets?: {
    readonly bestEXScore?: number;
    /**
     * The best record's EX score at the notes the play has judged, for a host that has its replay: an LR2 or a beatoraja
     * skin paces the play against it, and against a share of `bestEXScore` without it.
     */
    readonly bestPaceEXScore?: number;
    readonly targetEXScore?: number;
    readonly targetPaceEXScore?: number;
    readonly targetLabel?: string;
  };
  /**
   * What the player and the library have on the chart beside the chart itself (the best record, its folder's charts,
   * its text file, its replays), when the host tells: a classic skin draws them on every screen.
   */
  readonly chartFacts?: SceneChartFacts;
  /** The signed-in player's name, when the host has one. */
  readonly playerName?: string;
  readonly stage: PlayStage;
  /** How far the play has loaded, 0..1, while loading. */
  readonly progress?: number;
  /** Chart time in seconds; negative during the intro. */
  readonly seconds: number;
  /** Whether a `seek` intent moves the play now: an AUTO play or replay whose chart is running (paused or not). */
  readonly seekable: boolean;
  /** The BPM shown now. */
  readonly bpm?: number;
  readonly autoPlay: boolean;
  readonly replay: boolean;
  /** The lanes held down now, by channel. */
  readonly heldLanes: ReadonlySet<string>;
  /** Whether the player holds START and SELECT now. */
  readonly heldButtons?: { readonly start: boolean; readonly select: boolean };
  /** Whether each side holds START or SELECT now, the buttons that move its lane cover. */
  readonly coverKeysHeld?: Readonly<Record<PlaySide, boolean>>;
  /** Whether the play may better the record's score, when the host tells: an assisted one may not. */
  readonly savesScore?: boolean;
  /**
   * The volumes of the key sounds and the BGM, as linear gains (1 is full, up to 2), and of the whole mix when the host
   * tells.
   */
  readonly volumes?: Omit<SceneVolumes, 'master'> & Partial<Pick<SceneVolumes, 'master'>>;
  /**
   * What happened since the last frame, oldest first. The first frame of a view that takes over a running play has all
   * that happened before it, since the play's start or its last seek: a view times what an event starts by its `atMs`,
   * and needs nothing else to show what the view before it did.
   */
  readonly events: readonly PlayViewEvent[];
  /** The play's mix, analysed for audio-reactive skins. */
  readonly audio: BeMusicAudioFrame;
  /**
   * Whether the play shows yet: from the session's `start`, or from the chart's preparation when the play is on the
   * stage while it loads. A view draws nothing of the play before.
   */
  readonly shown: boolean;
  /**
   * The running play as the shared playfield reads it (`view/shared/playfield`): the lanes laid out, the notes and
   * their scroll, the lane effects, the BGA's timelines and textures and the clocks. The session passes itself; the
   * view only reads it, and writes the lanes it lays out and the BGA videos it plays.
   */
  readonly playfield: PlayfieldRuntime;
}

/** What the player asks of the play screen through the view (keys go to the session directly). */
export type PlayIntent =
  /** A touch lane went down or up, at `atMs` on the host clock. */
  | { readonly type: 'lane'; readonly channel: string; readonly pressed: boolean; readonly atMs: number }
  /** Change the hi-speed (a skin button, the wheel). */
  | { readonly type: 'hi-speed'; readonly command: HiSpeedCommand }
  /** Move or switch a lane cover (beatoraja's cover buttons and wheel). */
  | { readonly type: 'cover'; readonly command: LaneCoverCommand }
  | { readonly type: 'constant-visibility'; readonly durationMs?: number; readonly fadeMs?: number }
  /** Display-only play options changed during the play (`pickLiveDisplayPlayOptions`); the frames follow at once. */
  | { readonly type: 'display-options'; readonly values: Partial<PlayOptions> }
  | SetVolumeIntent
  | { readonly type: 'pause' }
  /** Give the play up, as holding ESC does. */
  | { readonly type: 'quit' }
  /** Play the chart again from the start. */
  | { readonly type: 'restart' }
  /** Move an AUTO play or replay to chart second `seconds` (a preview's seek bar). */
  | { readonly type: 'seek'; readonly seconds: number };

/**
 * The play screen's timing as its skin authors it, in ms from scene start (LR2's `#LOADSTART` + `#LOADEND`,
 * `#PLAYSTART`, `#FADEOUT`, `#CLOSE`). The session gates the chart and times the ending with it.
 */
export interface PlayViewTiming {
  /** When loading counts as finished. */
  readonly loadEndOffsetMs: number;
  /** When the chart begins; `0` uses the player's own intro length. */
  readonly playStartOffsetMs: number;
  /** Optional input-ready stage, in milliseconds from scene start. */
  readonly inputStartOffsetMs?: number;
  /** When present, wait this long after actual load end, including media loading; zero starts immediately. */
  readonly playStartAfterLoadEndMs?: number;
  /** The fade-out as the play ends; `0` skips it. */
  readonly fadeOutMs: number;
  /** The hold after the fade before the scene moves on; `0` skips it. */
  readonly closeMs: number;
  /** Optional chart-time delay after the last note/event before the music-end stage. */
  readonly musicEndDelayMs?: number;
  /** Wall-clock hold after music end, before fade-out. */
  readonly finishMarginMs?: number;
}

export interface PlayView extends FamilyView<PlayFrame, PlayIntent> {
  readonly timing: PlayViewTiming;
}

// ---------------------------------------------------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------------------------------------------------

/** What the result screen draws. */
export interface ResultFrame {
  readonly clock: SceneClock;
  readonly result: PlayResult;
  /**
   * The chart as the play played it (its `#RANDOM` branches drawn), when the host has it: a skin's chart graphs read it
   * (beatoraja's BPM graph and note kinds, and its TOTAL readout).
   */
  readonly playChart?: BeMusicJSON;
  /** How the run is presented: the course-result skin, the course jingles, quick retry. */
  readonly presentation: ResultPresentation;
  /**
   * The player's best record on the chart (or the course) before this play, for the best and difference figures of a
   * beatoraja skin; the record of `chartFacts` stands in without it.
   */
  readonly previousBest?: BeMusicChartBestRecord;
  /**
   * What the player and the library have on the chart beside the chart itself (the best record before this play, its
   * folder's charts, its text file, its replays), when the host tells: a classic skin draws them on every screen.
   */
  readonly chartFacts?: SceneChartFacts;
  /**
   * The internet ranking the play was sent to, as it stands now: being sent, ranked, or not taken. Absent for a play that
   * was not sent, or `offline` with the reason in its `message`; `chartFacts.ranking` is the ranking from before the
   * play.
   */
  readonly ranking?: ChartRanking;
  /** The signed-in player's name, when the host has one. */
  readonly playerName?: string;
  /** When input opens, on the clock (LR2's timer 1); the result's graphs start drawing then without `graphStartAtMs`. */
  readonly inputOpenAtMs: number;
  /** When the graphs start drawing, on the clock (LR2's timer 150), when the skin names it (`ResultViewTiming.graphs`). */
  readonly graphStartAtMs?: number;
  /**
   * When the graphs finished drawing, by themselves or because the player skipped them, on the clock (LR2's timer
   * 151): the rank and the score show from then. Absent while they draw.
   */
  readonly graphShownAtMs?: number;
  /** When the player pressed on to the record update, on the clock (LR2's timer 152). Absent until then. */
  readonly updateShownAtMs?: number;
  /**
   * Each replay slot of the chart (or the course) as this result sees it (beatoraja's ops 196-198 and 1196-1204), when
   * the host keeps replay slots.
   */
  readonly replaySlots?: readonly ReplaySlotState[];
  /** Whether the player holds START and SELECT now. */
  readonly heldButtons?: { readonly start: boolean; readonly select: boolean };
  /** The player's volumes, when the host tells. */
  readonly volumes?: SceneVolumes;
  readonly leaving?: SceneLeaving<'continue' | 'retry'>;
}

/**
 * What the player asks of the result screen: `continue` presses on, as Enter does (skip the graphs, show the record
 * update, then leave), `retry` plays the chart again, as R does, and `saveReplay` saves the play into a replay slot, as
 * keys 1-4 and a beatoraja skin's replay buttons do.
 */
export type ResultIntent =
  | { readonly type: 'continue' }
  | { readonly type: 'retry' }
  | { readonly type: 'saveReplay'; readonly slot: number }
  | SetVolumeIntent;

/** When the result screen takes input and how it leaves, as its skin authors it. */
export interface ResultViewTiming extends SceneViewTiming {
  /**
   * A press on (Enter, Space, the view's `continue`) leaves at once, as the beatoraja result screen does; without it the
   * first press skips the graphs, the next shows the record update and the one after leaves, as LR2's result does.
   */
  readonly skipsResultSteps?: boolean;
  /**
   * When the graphs start and finish drawing, in ms from scene start (an LR2 skin's gauge graph names both). Without it
   * they draw for `RESULT_GRAPH_DRAW_MS` once input opens.
   */
  readonly graphs?: { readonly startMs: number; readonly endMs: number };
  /** How long after the graphs a press shows the record update, and how long after that one leaves (`#STARTINPUT`). */
  readonly updateDelayMs?: number;
  readonly leaveDelayMs?: number;
  /** The record update shows with the graphs, without a press of its own: the next one leaves. */
  readonly showsUpdateWithGraphs?: boolean;
}

export interface ResultView extends FamilyView<ResultFrame, ResultIntent> {
  readonly timing: ResultViewTiming;
}

// ---------------------------------------------------------------------------------------------------------------------
// Playfield skin
// ---------------------------------------------------------------------------------------------------------------------

/** The design canvas the playfield is laid out on, in design pixels. */
export interface PlayfieldStage {
  readonly width: number;
  readonly height: number;
  /** Output aspect, independent of source coordinates. Classic LR2 skins use 640×480 coordinates on widescreen output. */
  readonly displayAspectRatio?: number;
}

/** A lane's rect on the stage. `bottom` is the judgement line a note's bottom edge lands on. */
export interface PlayfieldLaneRect {
  /** Original judgement line before LIFT; preserves replay and white-number scale. */
  readonly baseBottom?: number;
  readonly scrollScale?: number;
  readonly x: number;
  readonly w: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * The note parts a skin can draw. `invisible` is the overlay that shows invisible notes; `potion` is a KaleidBeat
 * potion, drawn as a mine when the skin has no image for it.
 */
export type PlayfieldNoteKind = 'note' | 'lnstart' | 'lnend' | 'lnbody' | 'mine' | 'potion' | 'invisible';

/**
 * Which images a long note's parts take, for a skin with images by long-note mode (KaleidBeat's LR2 extension):
 * `family` is the mode the note plays in, with an HLN apart from an HCN; `body` is the state its body is in.
 * `active`: held; `inactive`: not held; `reactive`: a hell charge note pressed again while it passes the judgement
 * line; `damage`: a hell charge note let go while it passes.
 */
export interface PlayfieldLongNoteLook {
  readonly family: 'ln' | 'cn' | 'hcn' | 'hln';
  readonly body: 'active' | 'inactive' | 'reactive' | 'damage';
}

/**
 * One sprite cell a skin draws a part with, in design pixels. `texture` is `undefined` when the skin authors the part
 * but its image is not ready this frame: the playfield then draws nothing for a long-note body or cap, and its own
 * shape for the rest.
 */
export interface PlayfieldCell {
  readonly texture: Texture | undefined;
  readonly width: number;
  readonly height: number;
  /** How far the part stands right of its lane's middle; 0 without one. */
  readonly dx?: number;
  /** How far its bottom edge stands below the note's place in time; 0 without one. */
  readonly dy?: number;
  /** A long note's body ends this far above its head's bottom edge, on the head's top; 0 without one. */
  readonly headInset?: number;
}

/** A measure line the skin draws, repeated at every measure: its cell and where it sits across the stage. */
export interface PlayfieldMeasureLine {
  readonly cell: PlayfieldCell;
  readonly x: number;
  readonly width: number;
  readonly height: number;
  /** Authored top-edge offset from the note timing origin. Defaults to zero. */
  readonly yOffset?: number;
  /** Applies the line's alpha, tint and blend to a placed sprite. */
  applyToSprite?(sprite: Sprite): void;
}

/** The covers over the lanes: SUDDEN+ from the top, HIDDEN+ and LIFT from the judgement line. */
export type PlayfieldCoverKind = 'sudden' | 'hidden' | 'lift';

/** The notes a play missed, for a skin that lets them fall below the judgement line (beatoraja's `#DST_NOTE2`). */
export interface PlayfieldMissedNotes {
  /** Whether `note` was judged a BAD or a POOR. */
  has(note: NoteInPlay): boolean;
  /**
   * How far below the judgement line of `lane` a note due at `seconds` is at `nowSeconds`, or `undefined` once it has
   * fallen as far as it goes.
   */
  fallOf(seconds: number, nowSeconds: number, lane: PlayfieldLaneRect): number | undefined;
  /** The cell of a falling note on `channel`. */
  cell(channel: string): PlayfieldCell | undefined;
}

/** A rect the chart's BGA is composited into, in design pixels. */
export interface PlayfieldBGATarget {
  readonly preserveVideoAspect?: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Leave out the base layer (channel 04), the layer (07 / 0A) or the POOR image (06) on this rect. */
  readonly noBase: boolean;
  readonly noLayer: boolean;
  readonly noPoor: boolean;
  /** Samples the BGA bilinearly instead of by the nearest pixel. */
  readonly smooth?: boolean;
  /** Applies the rect's alpha, tint and blend (and rotation) to the BGA sprite once it is placed and sized. */
  applyToSprite(sprite: Sprite): void;
}

/**
 * What a family's skin gives the shared playfield (`view/shared/playfield`): the stage, the lanes, the note, measure
 * line and bomb images, and the effect lengths. The playfield walks the notes and lays them out; the skin only answers
 * where and with what. A method that returns `undefined` leaves that part to the playfield's built-in drawing.
 *
 * It replaced the theme hooks the old gameplay view's subclasses overrode; `docs/player-browser.md` ("Scene sessions and
 * family views") lists which member took over each one.
 */
export interface PlayfieldSkin {
  /** The skin's authored design canvas, fitted to the host viewport as a whole. */
  readonly stage: PlayfieldStage;
  /** Design pixels per beat at hi-speed 1; defaults to the shared 640x480 baseline. */
  readonly pixelsPerBeat?: number;
  /**
   * The skin draws the lane backgrounds, key beams and bombs itself; the playfield still lays out the lanes for the
   * notes, measure lines and covers.
   */
  readonly ownsLanes: boolean;
  /** `channel`'s lane on `stage`, or `undefined` for the playfield's own layout of that lane. */
  laneRect(channel: string, stage: PlayfieldStage): PlayfieldLaneRect | undefined;
  /**
   * The cell for one part of a note on `channel` this frame, or `undefined` for the playfield's own shape. A long
   * note's parts pass its `look`.
   */
  noteCell(kind: PlayfieldNoteKind, channel: string, look?: PlayfieldLongNoteLook): PlayfieldCell | undefined;
  /** The measure lines this frame, or `undefined` for the playfield's own line. */
  measureLines(): readonly PlayfieldMeasureLine[] | undefined;
  /** The skin's lines at the chart's changes of `kind` while a guide shows them, or `undefined` for the playfield's. */
  guideLines?(kind: BPMGuideKind): readonly PlayfieldMeasureLine[] | undefined;
  /** The covers the skin draws itself. */
  readonly ownCovers?: ReadonlySet<PlayfieldCoverKind>;
  /** The missed notes, for a skin that lets them fall below the judgement line. */
  readonly missedNotes?: PlayfieldMissedNotes;
  /** Pushes this frame's BGA rects; pushing none hides the BGA. */
  bgaTargets(out: PlayfieldBGATarget[]): void;
  /**
   * The cell of `channel`'s bomb `elapsedMs` after it went off, drawn centred on the lane's judgement line, or
   * `undefined` for the playfield's own bomb. Not asked when the skin {@link ownsLanes}.
   */
  bombCell(channel: string, elapsedMs: number): PlayfieldCell | undefined;
  /** How long `channel`'s bomb lasts, in ms. */
  bombDurationMs(channel: string): number;
  /** How long `channel`'s key beam fades after the key is released, in ms. */
  keyOnFadeMs(channel: string): number;
}
