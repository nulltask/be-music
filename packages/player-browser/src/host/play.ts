/**
 * The host API for the play screen: `createPlayScene(kit, options)` pairs a play session with the view of the kit's
 * family and returns the scene to load with `prepare`, show with `PixiSceneHost.setScene` and begin with `start`.
 */

import type { SceneChartFacts } from '../collection/chart-facts.ts';
import { BGACameraFeed } from '../media/bga-camera.ts';
import type { GuideSound, ResolvedPlayChart } from '@be-music/player-engine';
import {
  resolveChartModifiers,
  resolvePracticeChartModifiers,
  type PickedChartModifiers,
} from '@be-music/player-engine/lanes';
import { resolveReplayGaugePick, type BeMusicReplay, type ReplayCourseStage } from '@be-music/player-engine/replay';
import { gaugePickType, type RulesetId, type ClearLamp } from '@be-music/player-engine/ruleset';
import {
  DEFAULT_PLAY_OPTIONS,
  resolvePlayOptions,
  resolvePracticeSelection,
  type CourseView,
  type LibraryChart,
  type PlayOptions,
  type PlayResult,
  type PlaySide,
  type PracticeRange,
  type GuideSoundSlot,
  type RankingScoreTarget,
  type SystemSound,
  type SystemSoundSet,
} from '@be-music/player-scene-model';
import type { EveryField } from '@be-music/shared-utils/core';
import type { Texture } from 'pixi.js';
import type { BrowserAssetSource } from '../collection/types.ts';
import type { GameplayRecorderResult } from '../recording/gameplay-recorder.ts';
import type { RecordingFormat, RecordingQuality } from '../recording/recording-format.ts';
import type {
  AudioBusChannel,
  CompressorEngine,
  CompressorParams,
  CompressorStage,
  TunableCompressor,
} from '../runtime/audio-bus.ts';
import type { AudioOwner, AudioService } from '../runtime/audio-service.ts';
import type { PlayDisposeOptions, PlaySessionOptions, SkinAdjust } from '../session/play/play-options.ts';
import type { GhostSource } from '../session/play/ghost/ghost.ts';
import type { PlayLoudnessStatus } from '../session/play/play-loudness.ts';
import type { PlayOutputLatency } from '../runtime/output-latency.ts';
import type { PixiSceneHost } from './scene-host.ts';
import { PlaySceneSession } from '../session/play/play-scene-session.ts';
import { PlaySession } from '../session/play/play-session.ts';
import type { PlayReplayViewScale, PlaySessionTheme } from '../session/play/play-session-theme.ts';
import type { SceneVolumeSettings } from '../session/scene-volumes.ts';
import { SessionScene, type SessionSceneOptions } from '../session/session-scene.ts';
import { logger } from '../logger.ts';
import { BeatorajaPlayView } from '../view/beatoraja/play-view.ts';
import { BuiltInPlayView, LIFT_SKINS } from '../view/built-in/play-view.ts';
import { LR2PlayView } from '../view/lr2/play-view.ts';
import { readLR2SongSkin } from '../view/lr2/scene-skin.ts';
import { LR2TextureRetainer } from '../view/lr2/texture-retainer.ts';
import type { PlayFrame, PlayIntent, PlayView, PlayfieldSkin } from '../view/types.ts';
import type { BeatorajaKit, BuiltInKit, LR2PlayKit } from './family-kit.ts';
import type { BPMGuideKinds } from '../chart/bpm-guide.ts';
import { resolveLaneInputTokens } from '../session/play/play-cover-keys.ts';
import { resolveControlScheme } from '../session/controls/control-buttons.ts';
import { keyboardEventToTokens } from '../runtime/web-input-runtime.ts';
import { chartSoundsOf, loadChartSystemSounds } from '../chart/chart-system-sounds.ts';

const log = logger('gameplay');

/**
 * The kits the play scene takes: a Be-Music Skin, an LR2 play skin (with the 9-keys skin for invisible notes), or a
 * beatoraja theme's play entry.
 */
export type PlaySceneKit = BuiltInKit | LR2PlayKit | BeatorajaKit;

/**
 * How a play runs, apart from its chart, its skin and where it leads: the play options it judges and scrolls with
 * (`autoPlay`, the gauge, the lane options, the hi-speed and HS-FIX, the covers), the tempo, the audio mix, the BGA and
 * the debug drawing options.
 */
export type PlaySceneSettings = Omit<
  PlaySessionOptions,
  | 'beMusicEffects'
  | 'onExit'
  | 'onRestart'
  | 'onChartFinished'
  | 'onJudgeTimingChange'
  | 'onHiSpeedChange'
  | 'onLiftChange'
  | 'onSkinAdjustChange'
  | 'onTempoChange'
  | 'onLoudnessAnalysis'
  | 'onOutputLatency'
  | 'replay'
  | 'preResolved'
  | 'conditionalLamp'
  | 'audio'
  | 'course'
  | 'courseInfo'
>;

/** The course a play is a stage of: the stage's rules and carried-in state, and the course as a skin shows it. */
export interface PlaySceneCourse {
  /** A previous stage sought; the entire course stays practice. */
  readonly practice?: boolean;
  /** The stage's rules for the engine (`ReplayCourseStage`), with what the previous stage carried in. */
  readonly stage: ReplayCourseStage;
  /** The course and the stage being played, for the skin. */
  readonly view?: CourseView;
}

/** Where a play leads. */
export interface PlaySceneEvents {
  /** The chart was played to its end (the ending has run): the result, and the replay the engine recorded. */
  finish(result: PlayResult, replay: BeMusicReplay | undefined): void;
  /** The player left the play (Escape, the Backspace hold, `requestExit`); its replay follows (`waitForReplay`). */
  exit(): void;
  /** The player asked to play the chart again (F5). */
  restart(): void;
  /** The player stepped the hi-speed; on the player's own scale, to remember for the next play. */
  hiSpeed?(hiSpeed: number, normalLevel?: number, floating?: boolean): void;
  /** The player changed a side's LIFT (its height as a fraction of the lane, or whether it is on), to remember it. */
  lift?(side: PlaySide, lift: number, liftOn: boolean): void;
  /** The play's tempo changed (a live change, or a replay following its log). */
  tempo?(tempo: number): void;
  judgeTiming?(judgeTimingMs: number): void;
  /** The player moved or scaled the play skin (LR2's 1 / 2 + the arrows), to keep for the next play. */
  skinAdjust?(adjust: SkinAdjust): void;
  /**
   * The loudness analysis went on (`settings.loudnessNormalization`): `analyzing` once the mix has to be measured, so
   * the host can say so and offer {@link PlayScene.skipLoudnessAnalysis}, then `ready` or `fallback` (unity gain).
   */
  loudnessAnalysis?(status: PlayLoudnessStatus): void;
  /** The play measured the output latency as it started, and applied it with `settings.outputLatencyCompensation`. */
  outputLatency?(latency: PlayOutputLatency): void;
}

export interface PlaySceneOptions extends SessionSceneOptions {
  /** The chart to play. */
  readonly chart: LibraryChart;
  /** Where the chart's files are: its samples, BGA and images. */
  readonly source?: BrowserAssetSource;
  readonly settings: PlaySceneSettings;
  /** Allow manual seeking; the first seek makes the play practice and disables saved results. */
  readonly allowSeek?: 'practice';
  /**
   * Let the play hand its lanes between the player and AUTO while it runs ({@link PlayScene.setAutoPlay}). It starts
   * as `settings.autoPlay` says, can seek either way, and is practice from its start: no saved result, no replay.
   */
  readonly autoPlaySwitch?: boolean;
  /**
   * Start the chart as soon as it is ready, without the skin's intro: for a play that goes on from another one, which
   * the viewer is already watching.
   */
  readonly skipIntro?: boolean;
  /**
   * The bars a PRACTICE play loops, as chart milliseconds (`chartScoreRangeTimes` of the bars picked on the chart's
   * score). Read only when the play options turn PRACTICE on for a single fresh play; without it the whole chart loops.
   */
  readonly practiceRange?: PracticeRange;
  /** The course stage this play is, if any. */
  readonly course?: PlaySceneCourse;
  /** A replay to play back instead of the player's input: its recorded setup, arrangement, tempo and view. */
  readonly replay?: BeMusicReplay;
  /**
   * The chart's `#RANDOM` / `#SWITCH` branches as the decide screen drew them (`DecideScene.resolved`), so the play
   * plays the branches the screen showed. Without it the play draws its own; a replay plays its log's. A host
   * that resolves the chart itself keeps the `#CONDITIONAL` branches (`resolvePlayChart` with `conditionalBranches`);
   * without them the play takes `#DEFAULT` only.
   */
  readonly preResolved?: ResolvedPlayChart;
  /**
   * The `LAMP` KaleidBeat `#CONDITIONAL` conditions read: the clear lamp of the player's best on the chart as the play
   * starts. NO PLAY when absent; a replay plays with the one it recorded.
   */
  readonly conditionalLamp?: ClearLamp;
  /** The host's audio service: the play opens its own context and bus through it. */
  readonly audio: AudioService;
  /** Optional theme sounds; `playStop` plays once when the play fails. */
  readonly sounds?: SystemSoundSet;
  /** The play options as the select screen set them, for the frames a view reads. Defaults to `DEFAULT_PLAY_OPTIONS`. */
  readonly playOptions?: PlayOptions;
  readonly scoreTargets?: PlayFrame['scoreTargets'];
  /**
   * The replay of the play `scoreTargets.bestEXScore` was made in, when the host keeps one: an LR2 or a beatoraja skin
   * then paces the play against that play's course. Read beside the chart; the play does not wait for it.
   */
  readonly bestScoreReplay?: GhostSource;
  /**
   * The EX score at a ranking target's place (`IR_*` in `PlayOptions.scoreTarget`) on the chart's ranking, or
   * `undefined` when the chart has none. Without it a ranking target shows nothing.
   */
  readonly rankingTarget?: (target: RankingScoreTarget) => Promise<number | undefined>;
  /**
   * What the player and the library have on the chart (`resolveSceneChartFacts`): an LR2 or beatoraja skin shows the
   * best record, the folder's other charts and the text file's and replays' buttons from it.
   */
  readonly chartFacts?: SceneChartFacts;
  /** The signed-in player's name, which a skin may show beside the chart. */
  readonly playerName?: string;
  /**
   * The player's volume settings, which a classic skin shows and its volume sliders change: `read` is asked every
   * frame, `set` when the player moves one. Without them a skin's volume sliders do nothing.
   */
  readonly volumes?: SceneVolumeSettings;
  /**
   * Whether the play may better the record's score, which a beatoraja skin shows (ops 60-62): not with an assist on.
   */
  readonly savesScore?: boolean;
  /**
   * The host the scene will show on. With it the scene builds its layers as it loads, so the BGA uploads to the GPU
   * behind a decide screen instead of on its first cue.
   */
  readonly host?: PixiSceneHost;
  readonly on: PlaySceneEvents;
}

/** A play's recording of its canvas and mix, as the host's recorder drives it. */
export interface PlaySceneRecording {
  /** Starts recording the play in `format` (MP4 · H.264 by default) at `quality` (`standard` by default). */
  startRecording(options?: { format?: RecordingFormat; quality?: RecordingQuality }): void;
  stopRecording(): Promise<GameplayRecorderResult | undefined>;
  /** Fades the recording to black; resolves once the fully faded frame is recorded. */
  fadeOutRecording?(durationMs: number): Promise<void>;
  isRecording(): boolean;
}

/** The play screen as a scene. */
export interface PlayScene extends SessionScene<PlayFrame, PlayIntent> {
  /**
   * Loads the play: the chart, its samples (decoded, stretched for a keep-pitch tempo) and the BGA, which goes on
   * loading in the background. Touches nothing on the stage, so a decide screen can show meanwhile; run while the
   * scene is shown, the playfield draws in its loading state. Reports 0..1 as it goes.
   */
  prepare(onProgress?: (progress: number) => void): Promise<void>;
  /** Begins the play once it is prepared and shown: the intro, then the chart. Later calls do nothing. */
  start(): void;
  /** Leaves the play as Escape does: the fade-out, then `on.exit`. */
  requestExit(): void;
  /** Pauses or resumes the play, as Space does. */
  requestTogglePause(): void;
  /** Stops waiting for the loudness analysis: the play plays at unity gain. Does nothing once the gain is settled. */
  skipLoudnessAnalysis(): void;
  isPaused(): boolean;
  /** Whether a lane of the chart takes the key (`code`): a key every screen takes (F4, F6) is the lane's then. */
  takesKey(event: { readonly code: string }): boolean;
  /**
   * Moves an AUTO play or replay to chart second `seconds` (clamped to the chart) and plays on from there, as a preview's seek bar
   * does; a paused play stays paused there. The running play seeks — it is not started again — and the promise resolves
   * once the play shows the second sought (its frames are of the new seek generation). Manual play requires
   * `allowSeek: 'practice'` and the first seek disables result persistence (`PlayFrame.seekable`).
   */
  seek(seconds: number): Promise<void>;
  /** The chart second the play is at, on the scale {@link seek} takes; below 0 before the chart starts. */
  getChartSeconds(): number;
  /**
   * Hands the lanes to AUTO (`enabled`) or back to the player while the play runs, as often as asked: the play is not
   * started again, and its audio, its position, its score and its gauge go on. AUTO finishes the long notes the player
   * holds, and the player gets the notes after the hand-back. Only a play made with `autoPlaySwitch` takes it; returns
   * whether it did. `PlayFrame.autoPlay` follows.
   */
  setAutoPlay(enabled: boolean): boolean;
  /** Changes the play's tempo (pitch mode, not in a replay); whether it was taken. */
  setTempo(tempo: number): boolean;
  getTempo(): number;
  /** Sets the player's hi-speed (HS-FIX applies on top). */
  setHiSpeed(hiSpeed: number): void;
  /** beatoraja display-clock calibration; never shifts recorded inputs. */
  setJudgeTimingMs(judgeTimingMs: number): void;
  getHiSpeed(): number;
  /** The play's recording. */
  readonly recording: PlaySceneRecording;
  /** The play as a result so far (the test hook reads it); `undefined` before the chart is loaded. */
  progress(): PlayResult | undefined;
  /**
   * The chart as the play plays it — its `#RANDOM` / `#SWITCH` branches drawn, with the draws — once it is loaded and
   * until the scene is disposed: what a result's graphs plot.
   */
  readonly resolved: ResolvedPlayChart | undefined;
  /** The replay once the engine has recorded it, also after Escape; `undefined` after `timeoutMs` without one. */
  waitForReplay(timeoutMs?: number): Promise<BeMusicReplay | undefined>;
  /**
   * Takes the player's new settings for the kit's skin; the next frame draws with them. The scene keeps its family: a
   * kit of another family is ignored. A built-in or LR2 scene keeps its skin too, while a beatoraja scene takes another
   * entry's skin (the player's play-skin picker) and rebuilds its stage.
   */
  updateKit(kit: PlaySceneKit): void;
  /**
   * Draws the play with `kit` from the next frame. The chart, judgments and audio stay. A kit this scene already draws
   * is handed to {@link updateKit}. Another family's view is disposed; its LR2 textures stay until the play ends, so
   * switching back does not decode the same bytes again.
   */
  replaceFamily(kit: PlaySceneKit): Promise<void>;
  setAudioVolume(channel: AudioBusChannel, volume: number): void;
  setAudioCompressor(enabled: boolean): void;
  setAudioCompressorMode(mode: 'split' | 'legacy'): void;
  setAudioCompressorStageEnabled(stage: CompressorStage, enabled: boolean): void;
  setAudioCompressorEngine(engine: CompressorEngine): void;
  setAudioCompressorParams(compressor: TunableCompressor, params: Partial<CompressorParams>): void;
  setAutoPauseOnBlur(enabled: boolean): void;
  setShowInvisibleNotes(enabled: boolean): void;
  /** Which labels BPM GUIDE shows, from the next frame (a viewing preference: no record or replay changes). */
  setBPMGuideKinds(kinds: BPMGuideKinds): void;
  /**
   * Shows `camera.stream` in the BGA frame in place of the chart's BGA, flipped left to right when `camera.mirror` is
   * set, or the chart's BGA again with `undefined`. Takes effect from the next frame, during a play too. The scene only
   * shows the stream: the caller opens it and stops its tracks.
   */
  setBGACamera(camera: BGACamera | undefined): void;
  /** Ends the scene; `preserveAudioTail` lets a play that ended ring out before its audio closes. */
  dispose(options?: PlayDisposeOptions): void;
}

/** A camera for the BGA frame ({@link PlayScene.setBGACamera}). */
export interface BGACamera {
  readonly stream: MediaStream;
  readonly mirror: boolean;
}

/** A family's play view, and what the scene and the play session ask of it. */
interface FamilyPlayView {
  readonly view: PlayView;
  /** How the view's skin answers the shared playfield: its key-beam fade. */
  readonly playfieldSkin: PlayfieldSkin;
  /** Builds the view's layers on `host` ahead of its first frame, so what the play loads can upload to the GPU. */
  prepareOn(host: PixiSceneHost): void;
  /** Loads the view's own assets once the chart is prepared (the session theme's `prepareView`). */
  prepareView?(): Promise<void>;
  beginLoadingLayout?(): Promise<void> | undefined;
  /** The scale the view's hi-speed reads on in the replay, when it has its own (the session theme's `replayView`). */
  replayView?(): PlayReplayViewScale | undefined;
  /** The view draws the LIFT (the session theme's `drawsLift`). */
  readonly drawsLift?: boolean;
  uploadTextures(textures: Iterable<Texture | undefined>, isCancelled: () => boolean): Promise<void>;
  setShowInvisibleNotes(enabled: boolean): void;
  setBPMGuideKinds(kinds: BPMGuideKinds): void;
  updateKit(kit: PlaySceneKit): void;
}

/** What a family's play view is made from, beside the play. */
type PlayViewSource = Pick<
  PlaySceneOptions,
  'chart' | 'chartFacts' | 'playOptions' | 'settings' | 'course' | 'source' | 'audio' | 'replay'
>;

/**
 * The play view of `kit`'s family, drawing `play`. A beatoraja skin's Lua sounds play through the audio service as
 * `soundOwner`'s, so they stop as the scene leaves the stage.
 */
/** True when `view` is already drawing `kit`, so {@link PlayScene.updateKit} can take it without a new view. */
function viewDrawsKit(view: FamilyPlayView, kit: PlaySceneKit): boolean {
  if (view.view.family !== kit.family) return false;
  if (kit.family === 'beatoraja') return true;
  if (kit.family === 'lr2') return view.view instanceof LR2PlayView && view.view.drawsSkin(kit.skin);
  return view.view instanceof BuiltInPlayView && view.view.drawsSkin(kit.skin);
}

function createPlayView(
  kit: PlaySceneKit,
  play: PlaySession,
  options: PlayViewSource,
  soundOwner: AudioOwner,
  textures: LR2TextureRetainer,
): FamilyPlayView {
  const { settings, course, source } = options;
  if (kit.family === 'beatoraja') {
    const view = new BeatorajaPlayView(kit, play, {
      ...(settings.showInvisibleNotes !== undefined ? { showInvisibleNotes: settings.showInvisibleNotes } : {}),
      ...(settings.bpmGuideKinds !== undefined ? { bpmGuideKinds: settings.bpmGuideKinds } : {}),
      ...(settings.autoPlay !== undefined ? { autoPlay: settings.autoPlay } : {}),
      ...(settings.dpFlip !== undefined ? { dpFlip: settings.dpFlip } : {}),
      ...(course?.view !== undefined ? { course: course.view } : {}),
      ...(settings.nonstop !== undefined ? { nonstop: settings.nonstop } : {}),
      chartOptionProgram: options.replay ? options.replay.chart.chartOptions : settings.nonstop?.chartOptions,
      ...(source !== undefined ? { source } : {}),
      // The skin's Lua sounds play through the audio service, owned by the scene's session (not the play, which owns its
      // audio graph: a play that ended keeps ringing out after the scene leaves).
      skinSounds: options.audio.skinSounds.owned(soundOwner),
    });
    return {
      view,
      playfieldSkin: view.playfieldSkin,
      prepareOn: (host) => view.prepareOn(host),
      prepareView: () => view.prepare(),
      replayView: () => view.replayView(),
      drawsLift: true,
      uploadTextures: (textures, isCancelled) => view.uploadTextures(textures, isCancelled),
      setShowInvisibleNotes: (enabled) => view.setShowInvisibleNotes(enabled),
      setBPMGuideKinds: (kinds) => view.setBPMGuideKinds(kinds),
      updateKit: (next) => (next.family === 'beatoraja' ? view.updateKit(next) : ignoreKit(next, 'beatoraja')),
    };
  }
  const drawing = {
    ...(settings.visualConstant !== undefined ? { visualConstant: settings.visualConstant } : {}),
    ...(settings.noteDurationMs !== undefined ? { noteDurationMs: settings.noteDurationMs } : {}),
    ...(settings.constantFadeMs !== undefined ? { constantFadeMs: settings.constantFadeMs } : {}),
    ...(settings.judgeTimingMs !== undefined ? { judgeTimingMs: settings.judgeTimingMs } : {}),
    ...(settings.bpmGuide !== undefined ? { bpmGuide: settings.bpmGuide } : {}),
    ...(settings.bpmGuideKinds !== undefined ? { bpmGuideKinds: settings.bpmGuideKinds } : {}),
    ...(settings.bga !== undefined ? { bga: settings.bga } : {}),
    ...(settings.autoPlay !== undefined ? { autoPlay: settings.autoPlay } : {}),
    ...(settings.nonstop !== undefined ? { nonstop: settings.nonstop } : {}),
    ...(settings.showInvisibleNotes !== undefined ? { showInvisibleNotes: settings.showInvisibleNotes } : {}),
    ...(source !== undefined ? { source } : {}),
  };
  if (kit.family === 'lr2') {
    const skin = readLR2SongSkin(kit.skin, {
      ...options.chartFacts,
      chart: options.chart,
      options: options.playOptions ?? DEFAULT_PLAY_OPTIONS,
      ...(course?.view !== undefined ? { course: course.view } : {}),
      ...(options.replay !== undefined ? { replay: true } : {}),
    });
    const view = new LR2PlayView({ ...kit, skin }, play, {
      ...drawing,
      ...(settings.bgaSize !== undefined ? { bgaSize: settings.bgaSize } : {}),
      ...(settings.autoScratch1P !== undefined ? { autoScratch1P: settings.autoScratch1P } : {}),
      ...(settings.autoScratch2P !== undefined ? { autoScratch2P: settings.autoScratch2P } : {}),
      ...(settings.scoreGraph !== undefined ? { scoreGraph: settings.scoreGraph } : {}),
      ...(settings.battleMode !== undefined ? { battleMode: settings.battleMode } : {}),
      ...(settings.lr2ExtraMode !== undefined ? { lr2ExtraMode: settings.lr2ExtraMode } : {}),
      // A view labels the gauge by its type; the source of a qualified pick (`lr2:HARD`) stays with the engine.
      ...(settings.gauge2P !== undefined ? { gauge2P: gaugePickType(settings.gauge2P) } : {}),
      gauge: gaugePickType(play.resolveSelectedGauge()),
      courseGauge: course !== undefined,
      ...(course?.view !== undefined ? { course: course.view } : {}),
      ...(options.replay !== undefined ? { replay: true } : {}),
    });
    view.useTextureRetainer(textures);
    return {
      view,
      playfieldSkin: view.playfieldSkin,
      drawsLift: view.drawsLift,
      prepareOn: (host) => view.prepareOn(host),
      prepareView: () => view.prepare(),
      uploadTextures: (textures, isCancelled) => view.uploadTextures(textures, isCancelled),
      setShowInvisibleNotes: (enabled) => {
        view.options.showInvisibleNotes = enabled;
      },
      setBPMGuideKinds: (kinds) => {
        view.options.bpmGuideKinds = kinds;
      },
      updateKit: (next) => (next.family === 'lr2' ? view.updateKit(next) : ignoreKit(next, 'lr2')),
    };
  }
  const view = new BuiltInPlayView(kit, play, {
    ...drawing,
    ...(settings.layoutMode !== undefined ? { layoutMode: settings.layoutMode } : {}),
  });
  return {
    view,
    playfieldSkin: view.playfieldSkin,
    get drawsLift() {
      return view.drawsLift;
    },
    prepareOn: (host) => view.prepareOn(host),
    beginLoadingLayout: () => view.beginLoadingLayout(),
    uploadTextures: (textures, isCancelled) => view.uploadTextures(textures, isCancelled),
    setShowInvisibleNotes: (enabled) => {
      view.options.showInvisibleNotes = enabled;
    },
    setBPMGuideKinds: (kinds) => {
      view.options.bpmGuideKinds = kinds;
    },
    updateKit: (next) => (next.family === 'built-in' ? view.updateKit(next) : ignoreKit(next, 'built-in')),
  };
}

function ignoreKit(kit: PlaySceneKit, family: PlaySceneKit['family']): void {
  log.warn(`a ${family} play scene keeps its family; ignoring a ${kit.family} kit`);
}

interface FamilySlot {
  current: FamilyPlayView;
}

class FamilyPlayScene extends SessionScene<PlayFrame, PlayIntent> implements PlayScene {
  public readonly recording: PlaySceneRecording;
  private readonly playSession: PlaySceneSession;
  private readonly familySlot: FamilySlot;
  private readonly textures: LR2TextureRetainer;
  private readonly audio: AudioService;
  private readonly soundOwner: AudioOwner;
  private readonly viewOptions: PlayViewSource;
  private readonly chart: LibraryChart;
  private readonly source: BrowserAssetSource | undefined;
  private readonly prepareHost: PixiSceneHost | undefined;
  /** Family swaps run one at a time. A newer one waits until the view being prepared is in place or discarded. */
  private replaceChain: Promise<void> = Promise.resolve();

  public constructor(
    session: PlaySceneSession,
    familySlot: FamilySlot,
    facts: {
      chart: LibraryChart;
      source?: BrowserAssetSource;
      host?: PixiSceneHost;
      audio: AudioService;
      soundOwner: AudioOwner;
      viewOptions: PlayViewSource;
      textures: LR2TextureRetainer;
    },
    options: SessionSceneOptions,
  ) {
    super(session, familySlot.current.view, options);
    this.playSession = session;
    this.familySlot = familySlot;
    this.textures = facts.textures;
    this.audio = facts.audio;
    this.soundOwner = facts.soundOwner;
    this.viewOptions = facts.viewOptions;
    this.chart = facts.chart;
    this.source = facts.source;
    this.prepareHost = facts.host;
    const play = session.play;
    this.recording = {
      startRecording: (recordingOptions) => play.startRecording(recordingOptions),
      stopRecording: () => play.stopRecording(),
      fadeOutRecording: (durationMs) => play.fadeOutRecording(durationMs),
      isRecording: () => play.isRecording(),
    };
  }

  private get play(): PlaySession {
    return this.playSession.play;
  }

  public override async enter(host: PixiSceneHost): Promise<void> {
    // The play's own input listens on the host's canvas from the scene's entry on (`PlaySceneSession.enter`).
    this.play.host ??= host;
    await super.enter(host);
  }

  public async prepare(onProgress?: (progress: number) => void): Promise<void> {
    if (this.prepareHost !== undefined) {
      this.play.host ??= this.prepareHost;
      this.familySlot.current.prepareOn(this.prepareHost);
    }
    onProgress?.(0);
    await this.play.load(this.chart, this.source);
    onProgress?.(1);
  }

  public start(): void {
    this.play.start();
  }

  public requestExit(): void {
    this.play.requestExit();
  }

  public requestTogglePause(): void {
    this.play.requestTogglePause();
  }

  public skipLoudnessAnalysis(): void {
    this.play.skipLoudnessAnalysis();
  }

  public isPaused(): boolean {
    return this.play.isPaused();
  }

  public takesKey(event: { readonly code: string }): boolean {
    const tokens = resolveLaneInputTokens(this.play.preparedChart?.laneBindings);
    return keyboardEventToTokens(event).some((token) => tokens.has(token));
  }

  public seek(seconds: number): Promise<void> {
    return this.play.seek(seconds);
  }

  public getChartSeconds(): number {
    return this.play.currentSeconds();
  }

  public setAutoPlay(enabled: boolean): boolean {
    return this.play.setAutoPlay(enabled);
  }

  public setTempo(tempo: number): boolean {
    return this.play.setTempo(tempo);
  }

  public getTempo(): number {
    return this.play.getTempo();
  }

  public setJudgeTimingMs(judgeTimingMs: number): void {
    this.play.setJudgeTimingMs(judgeTimingMs);
  }

  public setHiSpeed(hiSpeed: number): void {
    this.play.setHiSpeed(hiSpeed);
  }

  public getHiSpeed(): number {
    return this.play.getHiSpeed();
  }

  public progress(): PlayResult | undefined {
    const result = this.play.getResultData();
    return result === undefined ? undefined : completePlayResult(result, this.playSession, this.familySlot.current);
  }

  public get resolved(): ResolvedPlayChart | undefined {
    const { resolvedChart, randomDraws } = this.play;
    return resolvedChart !== undefined && randomDraws !== undefined ? { chart: resolvedChart, randomDraws } : undefined;
  }

  public waitForReplay(timeoutMs?: number): Promise<BeMusicReplay | undefined> {
    return this.play.waitForReplay(timeoutMs);
  }

  public updateKit(kit: PlaySceneKit): void {
    this.familySlot.current.updateKit(kit);
  }

  public replaceFamily(kit: PlaySceneKit): Promise<void> {
    const run = this.replaceChain.then(() => this.installFamily(kit));
    this.replaceChain = run.catch((error) => {
      log.warn('play family replace failed', error);
    });
    return run;
  }

  public setAudioVolume(channel: AudioBusChannel, volume: number): void {
    this.play.setAudioVolume(channel, volume);
  }

  public setAudioCompressor(enabled: boolean): void {
    this.play.setAudioCompressor(enabled);
  }

  public setAudioCompressorMode(mode: 'split' | 'legacy'): void {
    this.play.setAudioCompressorMode(mode);
  }

  public setAudioCompressorStageEnabled(stage: CompressorStage, enabled: boolean): void {
    this.play.setAudioCompressorStageEnabled(stage, enabled);
  }

  public setAudioCompressorEngine(engine: CompressorEngine): void {
    this.play.setAudioCompressorEngine(engine);
  }

  public setAudioCompressorParams(compressor: TunableCompressor, params: Partial<CompressorParams>): void {
    this.play.setAudioCompressorParams(compressor, params);
  }

  public setAutoPauseOnBlur(enabled: boolean): void {
    this.play.setAutoPauseOnBlur(enabled);
  }

  public setShowInvisibleNotes(enabled: boolean): void {
    this.familySlot.current.setShowInvisibleNotes(enabled);
  }

  public setBPMGuideKinds(kinds: BPMGuideKinds): void {
    this.familySlot.current.setBPMGuideKinds(kinds);
  }

  public setBGACamera(camera: BGACamera | undefined): void {
    const current = this.play.bgaCamera;
    if (camera !== undefined && current?.stream === camera.stream) {
      current.mirror = camera.mirror;
      return;
    }
    current?.dispose();
    this.play.bgaCamera = camera !== undefined && !this.disposed ? new BGACameraFeed(camera.stream, camera) : undefined;
  }

  public override dispose(options: PlayDisposeOptions = {}): void {
    this.playSession.disposeOptions = options;
    this.play.bgaCamera?.dispose();
    this.play.bgaCamera = undefined;
    super.dispose();
    this.textures.destroyAll(this.prepareHost ?? this.play.host);
  }

  /** Swaps in `kit`'s view. The play session is not rebuilt. */
  private async installFamily(kit: PlaySceneKit): Promise<void> {
    if (this.disposed) return;
    const current = this.familySlot.current;
    if (viewDrawsKit(current, kit)) {
      current.updateKit(kit);
      this.play.options.coverKeys = takesCoverKeys(kit);
      this.play.options.controlScheme = resolveControlScheme(kit.family, this.play.options.builtInControlScheme);
      return;
    }
    this.audio.stopOwned(this.soundOwner);
    const next = createPlayView(kit, this.play, this.viewOptions, this.soundOwner, this.textures);
    const host = this.prepareHost ?? this.play.host;
    if (host !== undefined) next.prepareOn(host);
    try {
      await next.prepareView?.();
    } catch (error) {
      this.retire(next);
      throw error;
    }
    if (this.disposed) {
      this.retire(next);
      return;
    }
    this.familySlot.current = next;
    let installed = false;
    try {
      installed = await this.replaceView(next.view);
    } catch (error) {
      this.familySlot.current = current;
      this.retire(next);
      throw error;
    }
    if (!installed) {
      this.familySlot.current = current;
      this.retire(next);
      return;
    }
    this.play.options.coverKeys = takesCoverKeys(kit);
    this.play.options.controlScheme = resolveControlScheme(kit.family, this.play.options.builtInControlScheme);
    if (next.view instanceof LR2PlayView || next.view instanceof BeatorajaPlayView) next.view.joinRunningPlay();
    this.retire(current);
  }

  /** Drops `family`'s scene graph and DOM. LR2 textures go back to {@link textures} instead of being destroyed. */
  private retire(family: FamilyPlayView): void {
    family.view.dispose();
  }
}

/** The play options a play runs with: the player's, what the host sets for this play, and what a replay recorded. */
function resolveScenePlayOptions(options: PlaySceneOptions) {
  const { settings } = options;
  const recordedSpeed =
    options.replay !== undefined && (settings.replayView?.hiSpeed ?? true) ? options.replay.play.options : undefined;
  const speedProfile = recordedSpeed
    ? {
        ...(typeof recordedSpeed.floatingHiSpeed === 'boolean'
          ? { floatingHiSpeed: recordedSpeed.floatingHiSpeed }
          : {}),
        ...(typeof recordedSpeed.classicHiSpeed === 'boolean' ? { classicHiSpeed: recordedSpeed.classicHiSpeed } : {}),
        ...(typeof recordedSpeed.normalHiSpeedLevel === 'number'
          ? { normalHiSpeedLevel: recordedSpeed.normalHiSpeedLevel }
          : {}),
      }
    : {};
  return resolvePlayOptions({
    ...(options.playOptions ?? DEFAULT_PLAY_OPTIONS),
    ...Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)),
    ...(settings.initialHiSpeed !== undefined ? { hiSpeed: settings.initialHiSpeed } : {}),
    ...(settings.gauge !== undefined ? { gauge1P: settings.gauge } : {}),
    ...speedProfile,
    ...(options.replay !== undefined &&
    ((settings.replayView?.covers ?? true) || (settings.replayView?.lift ?? true)) &&
    typeof options.replay.play.options?.fixedDisplayArea === 'boolean'
      ? { fixedDisplayArea: options.replay.play.options.fixedDisplayArea }
      : {}),
  });
}

/**
 * The play screen for `kit`: a play session (the chart, media, engine, input, view settings and ending around one
 * `PlayState`) drawn by the kit's family view. Load it with `prepare`, show it with `PixiSceneHost.setScene`, begin it
 * with `start`, and dispose it once it is gone (with `preserveAudioTail` after it finished, so its last samples ring
 * out).
 */
export function createPlayScene(kit: PlaySceneKit, options: PlaySceneOptions): PlayScene {
  const { settings, course, on } = options;
  const playOptions = resolveScenePlayOptions(options);
  let sceneSession: PlaySceneSession | undefined;
  const familySlot: { current?: FamilyPlayView } = {};
  const textures = new LR2TextureRetainer();
  const viewOptions: { -readonly [K in keyof PlayViewSource]: PlayViewSource[K] } = {
    chart: options.chart,
    ...(options.chartFacts !== undefined ? { chartFacts: options.chartFacts } : {}),
    playOptions,
    settings,
    ...(course !== undefined ? { course } : {}),
    ...(options.source !== undefined ? { source: options.source } : {}),
    ...(options.replay !== undefined ? { replay: options.replay } : {}),
    audio: options.audio,
  };
  // The view is made for the play below; the play asks its theme nothing before both exist.
  const theme: PlaySessionTheme = {
    timing: () => familySlot.current!.view.timing,
    pixelsPerBeat: () => familySlot.current?.playfieldSkin.pixelsPerBeat,
    moment: (moment) => sceneSession?.queueEvent(moment),
    keyOnFadeMs: (channel) => familySlot.current!.playfieldSkin.keyOnFadeMs(channel),
    prepareView: () => familySlot.current?.prepareView?.() ?? Promise.resolve(),
    beginLoadingLayout: () => familySlot.current?.beginLoadingLayout?.(),
    uploadTextures: (uploaded) =>
      familySlot.current?.uploadTextures(uploaded, () => play.disposed) ?? Promise.resolve(),
    replayView: () => familySlot.current?.replayView?.(),
    drawsLift: () => familySlot.current?.drawsLift === true,
  };
  const play = new PlaySession(
    {
      ...settings,
      ...(takesCoverKeys(kit) ? { coverKeys: true } : {}),
      controlScheme: resolveControlScheme(kit.family, settings.builtInControlScheme),
      ...(playOptions.windowHold ? { windowHold: true } : {}),
      // beatoraja's GUIDE SE: the sound set's judgment sounds, when the player turned them on.
      ...(playOptions.guideSE ? { guideSounds: resolveGuideSounds(options.sounds) } : {}),
      judgeTimingAutoAdjust: playOptions.judgeTimingAutoAdjust,
      ...(playOptions.lr2Gambol !== 0 && (settings.judgeRuleset ?? 'lr2') === 'lr2'
        ? { lr2Gambol: playOptions.lr2Gambol }
        : {}),
      ...(playOptions.customJudge && settings.judgeRuleset === 'beatoraja'
        ? {
            customJudge: {
              keyPerfectGreat: playOptions.customJudgeKeyPerfectGreat,
              keyGreat: playOptions.customJudgeKeyGreat,
              keyGood: playOptions.customJudgeKeyGood,
              scratchPerfectGreat: playOptions.customJudgeScratchPerfectGreat,
              scratchGreat: playOptions.customJudgeScratchGreat,
              scratchGood: playOptions.customJudgeScratchGood,
              longNoteMargin: playOptions.customJudgeLongNoteMargin,
            },
          }
        : {}),
      ...pickChartModifiers(playOptions),
      crazyJudge: playOptions.crazyJudge,
      crazyHellJudge: playOptions.crazyHellJudge,
      crazyAddMine: playOptions.crazyAddMine,
      crazyNotes: playOptions.crazyNotes,
      // A replay runs the 2P gauge it recorded, so a skin labels that one.
      gauge2P: options.replay !== undefined ? resolveReplayGaugePick(options.replay.play, 2) : playOptions.gauge2P,
      mRan1P: playOptions.mRan1P,
      mRan2P: playOptions.mRan2P,
      longNoteMode: playOptions.longNoteMode,
      gaugeAutoShift: playOptions.gaugeAutoShift,
      bmsonTotalMode: playOptions.bmsonTotalMode,
      openingMeasure: playOptions.openingMeasure,
      bottomShiftableGauge: playOptions.bottomShiftableGauge,
      randomSeed1P: playOptions.randomSeed1P,
      randomSeed2P: playOptions.randomSeed2P,
      randomFixedLane1P: playOptions.randomFixedLane1P,
      randomFixedLane2P: playOptions.randomFixedLane2P,
      lr2RandomScratch1P: playOptions.lr2RandomScratch1P,
      lr2RandomScratch2P: playOptions.lr2RandomScratch2P,
      classicHiSpeed: playOptions.classicHiSpeed,
      floatingHiSpeed: playOptions.floatingHiSpeed,
      fixedDisplayArea: playOptions.fixedDisplayArea,
      normalHiSpeedLevel: playOptions.normalHiSpeedLevel,
      visualConstant: playOptions.visualConstant,
      noteDurationMs: playOptions.noteDurationMs,
      lift1P: playOptions.lift1P,
      lift2P: playOptions.lift2P,
      liftOn1P: playOptions.liftOn1P,
      liftOn2P: playOptions.liftOn2P,

      constantFadeMs: playOptions.constantFadeMs,
      hsFix: playOptions.hsFix,
      // The built-in and LR2 views draw the guide by the setting, the beatoraja view by the play option.
      bpmGuide: settings.bpmGuide === true || playOptions.bpmGuide,
      recordingOptionState: { ...playOptions },
      ...(options.allowSeek !== undefined ? { allowSeek: options.allowSeek } : {}),
      ...(options.skipIntro === true ? { skipIntro: true } : {}),
      ...(options.autoPlaySwitch === true ? { autoPlaySwitch: true } : {}),
      ...(course !== undefined
        ? {
            course: course.stage,
            ...(course.view !== undefined ? { courseInfo: course.view } : {}),
            ...(course.practice === true ? { practice: true } : {}),
          }
        : {}),
      ...(options.replay !== undefined ? { replay: options.replay } : {}),
      ...(options.preResolved !== undefined ? { preResolved: options.preResolved } : {}),
      ...(options.conditionalLamp !== undefined ? { conditionalLamp: options.conditionalLamp } : {}),
      ...resolvePracticeSessionOptions(
        playOptions,
        settings.judgeRuleset,
        course === undefined && options.replay === undefined,
        options.practiceRange,
      ),
      audio: options.audio,
      onExit: () => on.exit(),
      onRestart: () => on.restart(),
      onChartFinished: (result) =>
        on.finish(completePlayResult(result, sceneSession, familySlot.current), result.replay),
      ...(on.judgeTiming !== undefined ? { onJudgeTimingChange: (value: number) => on.judgeTiming?.(value) } : {}),
      ...(on.hiSpeed !== undefined
        ? {
            onHiSpeedChange: (hiSpeed: number, normalLevel?: number, floating?: boolean) =>
              on.hiSpeed?.(hiSpeed, normalLevel, floating),
          }
        : {}),
      ...(on.lift !== undefined
        ? { onLiftChange: (side: PlaySide, lift: number, liftOn: boolean) => on.lift?.(side, lift, liftOn) }
        : {}),
      ...(on.tempo !== undefined ? { onTempoChange: (tempo: number) => on.tempo?.(tempo) } : {}),
      ...(on.skinAdjust !== undefined ? { onSkinAdjustChange: (adjust: SkinAdjust) => on.skinAdjust?.(adjust) } : {}),
      ...(on.loudnessAnalysis !== undefined
        ? { onLoudnessAnalysis: (status: PlayLoudnessStatus) => on.loudnessAnalysis?.(status) }
        : {}),
      ...(on.outputLatency !== undefined
        ? { onOutputLatency: (latency: PlayOutputLatency) => on.outputLatency?.(latency) }
        : {}),
    },
    theme,
  );
  sceneSession = new PlaySceneSession(play, {
    chart: options.chart,
    ...(course?.view !== undefined ? { course: course.view } : {}),
    playOptions,
    ...(options.scoreTargets !== undefined ? { scoreTargets: options.scoreTargets } : {}),
    ...(options.bestScoreReplay !== undefined ? { bestScoreReplay: options.bestScoreReplay } : {}),
    ...(options.rankingTarget !== undefined ? { rankingTarget: options.rankingTarget } : {}),
    ...(options.chartFacts !== undefined ? { chartFacts: options.chartFacts } : {}),
    ...(options.playerName !== undefined ? { playerName: options.playerName } : {}),
    ...(options.volumes !== undefined ? { volumes: options.volumes } : {}),
    ...(options.savesScore !== undefined ? { savesScore: options.savesScore } : {}),
    audio: options.audio,
    ...(options.sounds !== undefined ? { sounds: options.sounds } : {}),
    ...chartSoundsOf(loadChartSystemSounds(options.chart, options.source, ['playStop'])),
    // A ghost draws a field of its own (a second playfield, marks over the lanes) only on a built-in family view.
    showsGhost: () => familySlot.current?.view.family === 'built-in',
  });
  // The views draw with the session's settings: the host's, with what the session resolved from them.
  viewOptions.settings = play.options;
  familySlot.current = createPlayView(kit, play, viewOptions, sceneSession, textures);
  return new FamilyPlayScene(
    sceneSession,
    familySlot as FamilySlot,
    {
      chart: options.chart,
      ...(options.source !== undefined ? { source: options.source } : {}),
      ...(options.host !== undefined ? { host: options.host } : {}),
      audio: options.audio,
      soundOwner: sceneSession,
      viewOptions,
      textures,
    },
    {
      // The play listens for its own keys (`play-input.ts`), so the scene listens for none.
      keyTarget: options.keyTarget ?? NO_KEYS,
      ...(options.now !== undefined ? { now: options.now } : {}),
    },
  );
}

/** A play's result with what its scene knows beside the play: the options, the target, and the play skin's wish. */
function completePlayResult(
  result: PlayResult,
  session: PlaySceneSession | undefined,
  family: FamilyPlayView | undefined,
): PlayResult {
  const completed = session?.completeResult(result) ?? result;
  return family?.view instanceof LR2PlayView && family.view.skin.scratchFlip?.flipResult === true
    ? { ...completed, flipResult: true }
    : completed;
}

const NO_KEYS = { addEventListener: (): void => {}, removeEventListener: (): void => {} };

/**
 * Whether a play that `kit` draws takes the lane cover keys: under a beatoraja skin, and under a built-in one that draws
 * the covers. The lane options (RANDOM, MIRROR, S-RANDOM), HS-FIX and the lane covers it starts with are the host's on
 * every family.
 */
function takesCoverKeys(kit: PlaySceneKit): boolean {
  return kit.family === 'beatoraja' || (kit.family === 'built-in' && LIFT_SKINS.has(kit.skin.id));
}

/**
 * The play options that change the chart, by the engine's names. An option added to the engine does not compile until it
 * is here. The long-note modifier and override come with the play's settings instead, since a course can replace them.
 */
function pickChartModifiers(
  playOptions: Readonly<PlayOptions>,
): EveryField<Omit<PickedChartModifiers, 'longNoteModifier' | 'longNoteOverride'>> {
  return {
    battleMode: playOptions.battleMode,
    dBattleScratch: playOptions.dBattleScratch,
    lr2ExtraMode: playOptions.lr2ExtraMode,
    lr2ExtraLevel: playOptions.lr2ExtraLevel,
    lr2Mania: {
      addNotes: playOptions.lr2AddNotes,
      loudness: playOptions.lr2Loudness,
      addLongNotes: playOptions.lr2AddLongNotes,
      addMines: playOptions.lr2AddMines,
    },
    extraNoteDepth: playOptions.extraNoteDepth,
    extraNoteScratch: playOptions.extraNoteScratch,
    longNoteRate: playOptions.longNoteRate,
    mineModifier: playOptions.mineModifier,
    scrollModifier: playOptions.scrollModifier,
    scrollSection: playOptions.scrollSection,
    scrollRate: playOptions.scrollRate,
    sevenToNinePattern: playOptions.sevenToNinePattern,
    sevenToNineType: playOptions.sevenToNineType,
    hRandomThresholdBPM: playOptions.hRandomThresholdBPM,
  };
}

/**
 * PRACTICE for a single fresh play, under every judge ruleset (#933): the bars picked and the rules read under the ruleset
 * (`resolvePracticeSelection`), a practice play saving nothing, and no chart modifier, as beatoraja applies them only in
 * PLAY / AUTOPLAY.
 */
function resolvePracticeSessionOptions(
  playOptions: Readonly<PlayOptions>,
  ruleset: RulesetId | undefined,
  single: boolean,
  range: PracticeRange | undefined,
): Partial<PlaySessionOptions> {
  if (!playOptions.practice || !single) return {};
  return {
    practice: true,
    practiceRange: resolvePracticeSelection(playOptions, ruleset ?? 'lr2', range),
    ...resolvePracticeChartModifiers(resolveChartModifiers(pickChartModifiers(playOptions))),
    crazyJudge: 'OFF',
    crazyHellJudge: false,
    crazyAddMine: false,
    crazyNotes: 'OFF',
  };
}

/** beatoraja's name for each guide sound slot, in its judge order. */
const GUIDE_SOUND_NAMES: readonly (readonly [GuideSound, GuideSoundSlot])[] = [
  ['PG', 'guidePG'],
  ['GR', 'guideGR'],
  ['GD', 'guideGD'],
  ['BD', 'guideBD'],
  ['PR', 'guidePR'],
  ['MS', 'guideMS'],
];

/** The guide sound of each judgment a sound set has: its `guidePG` to `guideMS` slots, by beatoraja's judge names. */
export function resolveGuideSounds(sounds: SystemSoundSet | undefined): Partial<Record<GuideSound, SystemSound>> {
  const found: Partial<Record<GuideSound, SystemSound>> = {};
  for (const [name, slot] of GUIDE_SOUND_NAMES) {
    const sound = sounds?.[slot];
    if (sound !== undefined) found[name] = sound;
  }
  return found;
}
