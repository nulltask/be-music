import type { WebAudioSessionSlicePlayback } from '../../runtime/web-audio-session.ts';
/**
 * The engine side of a play on the built-in and LR2 play screens (`PlaySession`): launches the shared engine
 * (`runEngineDriver`) on the prepared chart, drains its UI signals each frame into the score, gauge, judgement, combo
 * and lane-effect state the scene draws (key beams, bombs, POOR BGA, long-note holds), and starts the ending once
 * the chart settles. ESC / F5 / a teardown interrupt the engine here.
 *
 * The functions read and write the scene's state through {@link PlayEngineContext}; the play session passes itself.
 */

import type { RandomDraws, TimedSampleTrigger, TimingResolver, ChartPlayVariant } from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import {
  PlayerInterruptedError,
  type PlayerRulesetInfo,
  type PlayerSummary,
  type PreparedPlaybackChartData,
} from '@be-music/player-engine';
import { resolveLR2LaneIndex, clampHRandomThresholdBPM } from '@be-music/player-engine/lanes';
import type {
  PlayerInputSignalBus,
  PlayerGaugeSummary,
  PlayerUICommand,
  PlayerUIFramePayload,
  PlayerUISignalBus,
  PlayerJudgeComboSignalState,
  PlayerStateSignals,
} from '@be-music/player-engine/signals';
import type { TimedPlayableNote } from '@be-music/player-engine/display';
import type {
  BeMusicReplay,
  ReplayRecordingOptions,
  ReplayViewState,
  ReplayOptionState,
} from '@be-music/player-engine/replay';
import { resolvePlayedLongNoteOverride } from '@be-music/player-engine/lanes';
import {
  resolveDisplayedPoor,
  type GaugePick,
  type JudgmentKind,
  type ScoreSummary,
} from '@be-music/player-engine/ruleset';
import {
  playEventFromUICommand,
  reducePlayState,
  ReplayViewCursor,
  type LibraryChart,
  type PlayResult,
} from '@be-music/player-scene-model';
import { resolveScratchAngle } from '@be-music/player-skin-sdk';
import type { BeMusicJudgeWindows } from '@be-music/player-skin-sdk';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import { runEngineDriver } from '../../runtime/engine-driver.ts';
import type { NonstopStageMixer } from '../../runtime/nonstop-audio.ts';
import { supportsLiveTempoChange, type ReplayTempo } from '../../runtime/play-tempo.ts';
import { drainWebUISignals, type WebUIRuntimeCallbacks } from '../../runtime/web-ui-runtime.ts';
import type { PlayChartContext } from './play-chart.ts';
import { resolvePlayerMineModifier, type PlaySessionOptions } from './play-options.ts';
import { toBeMusicJudgeWindows } from './judge-windows.ts';
import type { LongNoteTracker } from './long-note-tracker.ts';
import type { LiveTempo } from './live-tempo.ts';
import { logger } from '../../logger.ts';
import { resolveBeMusicLaneKind } from '../../skin/be-music/registry.ts';
import type { BeMusicJudgmentKind } from '../../skin/be-music/types.ts';
import { beginExitSequence, isEveryNoteJudged, resolvePlayEnding, type PlayEndingContext } from './play-ending.ts';
import { advanceJudgeSideTimings, type PlayPresentation } from './play-presentation.ts';
import { canSwitchAutoPlay, resolveSeekWaiters, settleSeekWaiters } from './play-seek.ts';
import { applyPlayEvent } from './play-state.ts';
import { resolveLaneInputTokens } from './play-cover-keys.ts';
import { shouldSkipPlayKey } from './play-keys.ts';
import { samplePlaybackRate } from './play-media.ts';
import { resolveAudioEndSeconds } from './result-delay.ts';
import {
  flushReplayView,
  followTempoChange,
  startReplayView,
  updateReplayView,
  type PlayViewSettingsContext,
} from './play-view-settings.ts';

const log = logger('gameplay');

/** The scene's members the engine side reads and writes: the play session's members of these names. */
export interface PlayEngineContext
  extends PlayViewSettingsContext, PlayEndingContext, Omit<PlayPresentation, 'longNotes' | 'playMoments'> {
  readonly options: Readonly<
    Pick<
      PlaySessionOptions,
      | 'judgeTimingMs'
      | 'judgeTimingAutoAdjust'
      | 'onJudgeTimingChange'
      | 'autoPlay'
      | 'autoPlaySwitch'
      | 'allowSeek'
      | 'judgeAlgorithm'
      | 'customJudge'
      | 'lr2Gambol'
      | 'longNoteModifier'
      | 'longNoteRate'
      | 'longNoteOverride'
      | 'sevenToNinePattern'
      | 'sevenToNineType'
      | 'battleMode'
      | 'dBattleScratch'
      | 'practiceRange'
      | 'lr2ExtraMode'
      | 'lr2ExtraLevel'
      | 'extraNoteDepth'
      | 'extraNoteScratch'
      | 'scrollSection'
      | 'scrollRate'
      | 'scrollModifier'
      | 'mineModifier'
      | 'crazyAddMine'
      | 'gaugeAutoShift'
      | 'bmsonTotalMode'
      | 'bottomShiftableGauge'
      | 'autoScratch1P'
      | 'autoScratch2P'
      | 'anyKey'
      | 'laneKeys'
      | 'playSide'
      | 'chartMD5'
      | 'chartSHA256'
      | 'course'
      | 'dpFlip'
      | 'gauge'
      | 'gauge2P'
      | 'judgeRuleset'
      | 'nonstop'
      | 'onChartFinished'
      | 'onExit'
      | 'onRestart'
      | 'replayRecorder'
      | 'conditionalLamp'
      | 'replayDeviceNames'
      | 'randomSeed1P'
      | 'randomSeed2P'
      | 'randomFixedLane1P'
      | 'randomFixedLane2P'
      | 'lr2RandomScratch1P'
      | 'lr2RandomScratch2P'
      | 'hRandomThresholdBPM'
      | 'random1P'
      | 'random2P'
      | 'replay'
      | 'fixedArrangement'
      | 'tempoPitchMode'
      | 'playAudioTail'
      | 'hsFix'
      | 'classicHiSpeed'
      | 'floatingHiSpeed'
      | 'fixedDisplayArea'
      | 'normalHiSpeedLevel'
      | 'hiSpeedLocked'
      | 'onHiSpeedChange'
      | 'onLiftChange'
      | 'onTempoChange'
      | 'replayView'
      | 'laneCover'
      | 'shutter'
      | 'hiddenSudden1P'
      | 'hiddenSudden2P'
    >
  >;
  readonly chart: LibraryChart | undefined;
  readonly resolvedChart: BeMusicJSON | undefined;
  readonly randomDraws: RandomDraws | undefined;
  readonly conditionalChart?: BeMusicJSON | undefined;
  readonly randomSeeds?: { p1?: string; p2?: string };
  /** The chart's own gameplay options and the lane / mine selection they leave (#844). */
  readonly chartPlay?: PlayChartContext['chartPlay'];
  readonly preparedChart: PreparedPlaybackChartData | undefined;
  readonly notes: TimedPlayableNote[];
  readonly autoSampleTriggers: readonly TimedSampleTrigger[];
  readonly timingResolver: TimingResolver | undefined;
  readonly chartPlayVariant: ChartPlayVariant;
  readonly audioContext: AudioContext | undefined;
  readonly audioBus: AudioBusHandle | undefined;
  readonly decodedSamples: Map<string, AudioBuffer>;
  readonly wavCmdVolumeMultipliers: Map<string, number>;
  readonly bmsonSlicePlayback: Map<BeMusicEvent, WebAudioSessionSlicePlayback> | undefined;
  readonly synthesizedSamples: Map<BeMusicEvent, AudioBuffer> | undefined;
  readonly synthesizedVoices: ReadonlyMap<BeMusicEvent, string> | undefined;
  readonly nonstopMixer: NonstopStageMixer | undefined;
  /** The output latency the clocks run behind the audio context, set as the play starts (`outputLatencyCompensation`). */
  readonly outputDelaySeconds: number;
  readonly replayTempo: ReplayTempo | undefined;
  readonly liveTempo: LiveTempo;
  sharedEnginePromise: Promise<unknown> | undefined;
  sharedEngineAbortController: AbortController | undefined;
  chartEndHold: AbortController | undefined;
  onHeldPlayEnded: ((summary: Readonly<PlayerSummary>) => void) | undefined;
  sharedEngineLastJudgeComboTick: number;
  sharedEngineSignals: { uiSignals: PlayerUISignalBus; stateSignals?: PlayerStateSignals } | undefined;
  sharedEngineInputSignals: PlayerInputSignalBus | undefined;
  sharedEngineInterrupt: 'escape' | 'restart' | undefined;
  sharedEngineChartSettled: boolean;
  engineFrame: Readonly<PlayerUIFramePayload> | undefined;
  chartDurationSeconds: number;
  seekGeneration: number;
  practice: boolean;
  engineStartRequested: boolean;
  readonly paused: boolean;
  readonly seekWaiters: Array<{ seconds: number; resolve: () => void }>;
  bgaActiveVideos: Record<string, { key: string; cueSeconds: number } | undefined>;
  chartEnded: boolean;
  chartEndTimeout: number | undefined;
  chartEndGate?: (seconds: number) => void;
  /** Starts the outro's fade-out at once, skipping what is left of the lead-out; set while the lead-out runs. */
  chartEndFade?: (() => void) | undefined;
  replay: BeMusicReplay | undefined;
  readonly replayWaiters: Array<(replay: BeMusicReplay) => void>;
  replayViewCursor: ReplayViewCursor | undefined;
  score: ScoreSummary;
  gaugeState: PlayerGaugeSummary;
  fastCount: number;
  slowCount: number;
  judgeWindows: BeMusicJudgeWindows | undefined;
  readonly longNotes: LongNoteTracker;
  readonly playMoments: PlayPresentation['playMoments'];
  pauseAllBGAVideos(): void;
  resolveSelectedGauge(): GaugePick;
  getResultData(): PlayResult | undefined;
}

/**
 * How long a PRACTICE play fades in as it starts, and how long each loop back to its start crossfades: the end of the
 * round fades out under the start of the next (#949).
 */
const PRACTICE_LOOP_CROSSFADE_SECONDS = 0.5;

/**
 * "Fully on" hold time before {@link flashKeyBeam} hands the lane laser to the release-fade path.
 * Without this hold the sprite would only stay at peak alpha for the first frame (≈16 ms at 60 fps) before the fade
 * tween kicked in, which made auto-judged short-note flashes look like a single-frame blink. ~60 ms is enough to
 * register visually as a deliberate "tap" without lingering through the next note.
 */
const KEY_ON_FLASH_HOLD_MS = 60;

/**
 * Hands the play over to the host once ({@link sharedEngineInterrupt}): a play still being judged is interrupted, so
 * the engine stops (and, for ESC, records the play as given up); a play whose chart already settled is complete, so
 * its hold is let go and it ends with its replay as usual. A no-op before the engine is running.
 */
export function interruptSharedEngine(ctx: PlayEngineContext, reason: 'escape' | 'restart'): void {
  if (ctx.sharedEngineInterrupt !== undefined) return;
  const signals = ctx.sharedEngineInputSignals;
  if (signals === undefined) return;
  ctx.sharedEngineInterrupt = reason;
  flushReplayView(ctx);
  if (ctx.sharedEngineChartSettled) {
    ctx.chartEndHold?.abort();
    return;
  }
  signals.pushCommand({ kind: 'interrupt', reason });
}

/**
 * Turns `channel`'s key beam on (`keyBeamStartedAt`, by channel; a view maps the channel onto its own timers, the LR2
 * view onto LR2's key-on bank).
 */
function startKeyBeam(ctx: PlayEngineContext, channel: string): void {
  const now = ctx.playClock();
  ctx.lanePressedAt.set(channel, now);
  ctx.keyBeamStartedAt.set(channel, now);
  // A fresh press cancels any in-flight release fade on the same lane; the laser is fully on again from this instant.
  ctx.keyBeamFadeStartedAt.delete(channel);
}

/**
 * Smoothly extinguishes the lane laser when a key (or auto LN head) releases: the lane's key beam stays on for the
 * view's key-beam fade (`PlaySessionTheme.keyOnFadeMs`) while a render-time alpha taper drives the visible amplitude
 * down to 0, then its entry is deleted. Anchored on `playClock` so the fade pauses cleanly with the rest of the scene.
 *
 * The taper is what makes manual key-ups, auto-judged short notes (via {@link flashKeyBeam}), and auto-LN releases
 * all decay at the same speed without restarting the key-on keyframe (which would blink the LR2 default skin's lane
 * laser back to its fade-in origin before the decay).
 */
function releaseKeyBeam(ctx: PlayEngineContext, channel: string): void {
  ctx.laneReleasedAt.set(channel, ctx.playClock());
  // Stamp the fade origin unconditionally — the render-side cleanup uses it as the authoritative clock for the
  // 1 → 0 alpha taper, and an early return on a missing `keyBeamStartedAt` entry would leave the LN-end path stuck at
  // full brightness whenever the deferred startKeyBeam / releaseKeyBeam interleaving had already retired the beam (a
  // racy setTimeout cleanup from a previous press could have wiped it between the LN's startKeyBeam and this
  // release). The `keyBeamStartedAt.has` gate controls only the deferred cleanup below — the fade start is committed
  // regardless so the render side (lane beam / skin key-on sprites) can taper any still-visible laser through to
  // alpha=0.
  ctx.keyBeamFadeStartedAt.set(channel, ctx.playClock());
  if (!ctx.keyBeamStartedAt.has(channel)) return;
  const fadeMs = ctx.theme.keyOnFadeMs(channel);
  const timeout = window.setTimeout(() => {
    ctx.keyFlashTimeouts.delete(timeout);
    if (ctx.disposed) return;
    // If the player (or autoplay) re-pressed the same lane during the fade window, leave the beam on and skip the
    // delete — the new press has its own lifecycle.
    if (!ctx.pressedChannels.has(channel)) {
      ctx.keyBeamStartedAt.delete(channel);
    }
    ctx.keyBeamFadeStartedAt.delete(channel);
  }, fadeMs);
  ctx.keyFlashTimeouts.add(timeout);
}

/**
 * Starts a bomb (hit explosion) on `channel`. The core scene draws it from `bombStartedAt`; themes react through the
 * `bomb` event (the LR2 family stamps its per-lane bomb timer at the same instant). A chart's `774:CRAZY_DARK2` (#931)
 * draws no bombs; the beatoraja family leaves its bomb timers out the same way.
 */
function triggerBomb(ctx: PlayEngineContext, channel: string, judge?: BeMusicJudgmentKind): void {
  if (ctx.engineFrame?.chartOptions?.crazyDark === 'DARK2') return;
  const now = ctx.playClock();
  ctx.bombStartedAt.set(channel, now);
  if (judge) ctx.bombJudge.set(channel, judge);
  else ctx.bombJudge.delete(channel);
  ctx.theme.moment({ kind: 'bomb', channel, at: now });
}

/**
 * Auto-play loop: when enabled, every playable note is judged as PERFECT exactly at its scheduled time. Background
 * lane sounds (`scheduleAutoSamples`) still handle non-input channels separately.
 *
 * Long notes are NOT judged on the head; instead the head time marks the LN as actively held (sample + bomb +
 * sustained key beam for the visual lane laser) and the actual scoreboard / gauge / combo commit is deferred to
 * {@link autoFinalizeLongNotes} when chart-time crosses `endSeconds`. This mirrors what real LR2 does (and what
 * `@be-music/player-engine`'s engine does via `pendingAutoLongNotes`): one judgement event per LN, fired at the tail timing
 * so the combo pulse aligns with the LN visually completing rather than at its start.
 */
/**
 * Brief key-on flash. We turn the lane's key beam on and schedule it to clear after a short interval so the laser
 * fades like a real keystroke. Used by autoplay (no real keyboard event) so the player still sees the lane / key
 * visuals react.
 *
 * Auto-judged short notes simulate a "press + release" in one tick: the lane laser lights up immediately (stamped at
 * `playClock()`, so the LR2 key-on keyframe begins) and stays at peak alpha for {@link KEY_ON_FLASH_HOLD_MS} before
 * handing off to the release-fade path. Without that brief hold the sprite would taper from full to invisible across
 * the first 1–2 render frames and the press would read as a single-frame blink rather than a deliberate flash.
 */
function flashKeyBeam(ctx: PlayEngineContext, channel: string): void {
  startKeyBeam(ctx, channel);
  const timeout = window.setTimeout(() => {
    ctx.keyFlashTimeouts.delete(timeout);
    if (ctx.disposed) return;
    // A real press took over during the hold — skip the auto-release, the press lifecycle is in charge. (LN
    // sustains drive their own `hold-lane-until-beat` timer keep-alive via `applyEngineCommand`.)
    if (ctx.pressedChannels.has(channel)) {
      return;
    }
    releaseKeyBeam(ctx, channel);
  }, KEY_ON_FLASH_HOLD_MS);
  ctx.keyFlashTimeouts.add(timeout);
}

function publishJudge(
  ctx: PlayEngineContext,
  judge: JudgmentKind,
  seconds: number,
  state: Readonly<Pick<PlayerJudgeComboSignalState, 'channel' | 'deltaMs' | 'combo'>>,
): void {
  const until = seconds + 0.6;
  const channel = state.channel;
  ctx.lastJudge = judge;
  ctx.lastJudgeUntil = until;
  ctx.lastJudgeAt = ctx.playClock();
  // Themes restart their per-side judge animation on every judgement (LR2 timer 46 / 47 drives the attached
  // `#DST_NOWJUDGE` / `#DST_NOWCOMBO` chains from time=0 per hit). When `channel` isn't supplied (legacy callers) we
  // default to the 1P side. PMS / 9 KEY is single-side so every judgement collapses onto 1P regardless of the
  // sourcing channel — the LR2 9-key skin authors only the 1P judge plate (channels 22..25 belong to the central /
  // right half of the Pop'n nine-lane bank, not the second player).
  const isPlayer2 = ctx.chartPlayVariant !== '9' && typeof channel === 'string' && channel.startsWith('2');
  const side: '1P' | '2P' = isPlayer2 ? '2P' : '1P';
  // The judgment goes with the moment, so a view keeps each lane's and each plate's own (a beatoraja skin's).
  ctx.theme.moment({
    kind: 'judge',
    side,
    at: ctx.playClock(),
    judge,
    ...(channel !== undefined ? { channel } : {}),
    ...(typeof state.deltaMs === 'number' && Number.isFinite(state.deltaMs) ? { deltaMs: state.deltaMs } : {}),
    combo: state.combo,
  });
  // Snapshot the verdict + combo for this side so DP rendering shows each lane group's *own* combo number — frozen at
  // the moment that side last hit a note — rather than mirroring the global running combo on both sides.
  // A course stage also snapshots the course combo, which an LR2 skin shows there during an expert or grade course.
  const { combo, courseCombo } = ctx.playState;
  const timings = advanceJudgeSideTimings(ctx.judgeSideState[side].timings, judge, channel, state.deltaMs, until);
  ctx.judgeSideState[side] = {
    judge,
    until,
    combo,
    ...(courseCombo !== undefined ? { courseCombo: courseCombo.combo } : {}),
    ...(timings !== undefined ? { timings } : {}),
  };
  // POOR / BAD judgements briefly swap the base BGA for the chart's POOR BGA. We trigger the same window for `BAD`
  // because the LR2 spec doesn't distinguish the two for the BGA channel.
  if (judge === 'POOR' || judge === 'BAD') {
    ctx.lastPoorAt = ctx.playClock();
  }
  maybeFireFullCombo(ctx);
}

/**
 * Raises the `full-combo` theme event (LR2 timers 48 = 1P, 49 = 2P) the moment the player's running combo equals the
 * chart's playable note count — i.e. every note has been hit GREAT-or-better and the chain never broke. Latches
 * `fullComboFired` so subsequent judges don't re-raise it (which would replay the skin's FC slide-in animation from
 * time=0).
 *
 * AUTO mode also reaches this state on the very last note (every judge is auto-PERFECT, so combo === total at the
 * end) — the player specifically asked for the FC presentation to fire in AUTO too, which falls out for free since
 * the path is the same `publishJudge` chain manual play uses.
 *
 * One event covers both sides because we don't yet model per-side combos. For DP this is correct (one player, one
 * combo). Battle mode would split.
 */
function maybeFireFullCombo(ctx: PlayEngineContext): void {
  if (ctx.fullComboFired) return;
  if (ctx.score.bad > 0 || ctx.score.poor > 0) return;
  if (ctx.score.total <= 0) return;
  if (ctx.playState.combo < ctx.score.total) return;
  ctx.fullComboFired = true;
  ctx.theme.moment({ kind: 'full-combo', at: ctx.playClock() });
  log.info('FULL COMBO');
}

/** Records the latest key press / autoplay hit for input-reactive skin visuals. */
function noteImpulse(ctx: PlayEngineContext, channel: string): void {
  ctx.lastImpulseAt = ctx.playClock();
  ctx.lastImpulseKind = resolveBeMusicLaneKind(
    channel,
    resolveLR2LaneIndex(channel, ctx.chartPlayVariant),
    ctx.chartPlayVariant,
  );
}

/**
 * Kicks off the shared-engine playback loop in the background. Called from the play-start gate inside
 * {@link start}. The returned promise is captured on `this.sharedEnginePromise` so a defensive re-entry
 * doesn't spawn a second engine; we don't `await` it because the chart can run for several minutes and
 * `start()` must return synchronously to the host's setVisible chain.
 *
 * Catches {@link PlayerInterruptedError} so the engine's `interrupt(escape)` / `interrupt(restart)` commands
 * route to the host's `onExit` / `onRestart` callbacks the same way the legacy DOM keyhandler did.
 */
/**
 * The chart the engine plays in shared-engine mode: the one `prepareChart` resolved. Since the renderer hands the
 * engine its own `PreparedPlaybackChartData` instance (which already encodes shuffle / DP-flip), the chart events
 * here only feed engine-internal helpers (timing resolver, BGM / BGA / dynamic-volume realtime audio scheduling),
 * none of which care about the shuffled lane channels. The resolved chart carries no control flow, so the engine
 * plays it as is; {@link randomDraws} travel with it for the RANDOM summary.
 */
function buildSharedEngineChart(ctx: PlayEngineContext): BeMusicJSON {
  return ctx.resolvedChart ?? ctx.chart!.chart;
}

/**
 * What a recorded play's log says of its settings and chart, for every family: the gauge, the file hashes and the
 * recorder the host gave, the lane options and DP FLIP it played with, the view at the start, and the chart path in
 * `native` so a dropped log can be matched back to its song. The engine plays the chart the session resolved (and
 * flipped); the song's chart is the source both fingerprints describe (`#RANDOM` unresolved, no lane option applied).
 */
export function resolveReplayRecording(
  options: Pick<
    PlaySessionOptions,
    | 'gauge'
    | 'chartSHA256'
    | 'chartMD5'
    | 'replayRecorder'
    | 'replayDeviceNames'
    | 'randomSeed1P'
    | 'randomSeed2P'
    | 'randomFixedLane1P'
    | 'randomFixedLane2P'
    | 'lr2RandomScratch1P'
    | 'lr2RandomScratch2P'
    | 'hRandomThresholdBPM'
    | 'random1P'
    | 'random2P'
    | 'dpFlip'
    | 'recordingOptionState'
    | 'autoPlay'
    | 'initialHiSpeed'
    | 'hsFix'
    | 'classicHiSpeed'
    | 'floatingHiSpeed'
    | 'fixedDisplayArea'
    | 'normalHiSpeedLevel'
    | 'judgeTimingMs'
    | 'judgeTimingAutoAdjust'
    | 'visualConstant'
    | 'lift1P'
    | 'lift2P'
    | 'liftOn1P'
    | 'liftOn2P'
    | 'noteDurationMs'
    | 'constantFadeMs'
    | 'bpmGuide'
    | 'hiddenSudden1P'
    | 'hiddenSudden2P'
    | 'shutter'
    | 'laneCover'
    | 'judgeAlgorithm'
    | 'customJudge'
    | 'longNoteModifier'
    | 'longNoteRate'
    | 'longNoteOverride'
    | 'sevenToNinePattern'
    | 'sevenToNineType'
    | 'battleMode'
    | 'dBattleScratch'
    | 'lr2ExtraMode'
    | 'lr2ExtraLevel'
    | 'extraNoteDepth'
    | 'extraNoteScratch'
    | 'scrollSection'
    | 'scrollRate'
    | 'scrollModifier'
    | 'mineModifier'
    | 'gaugeAutoShift'
    | 'bmsonTotalMode'
    | 'bottomShiftableGauge'
    | 'autoScratch1P'
    | 'autoScratch2P'
  >,
  chartEntry: Pick<LibraryChart, 'chart' | 'chartPath'> | undefined,
  view: ReplayViewState,
  effectivePlayerHiSpeed?: number,
  effectiveRandomSeeds?: { p1?: string; p2?: string },
): ReplayRecordingOptions {
  const effectiveOptions: ReplayOptionState = {};
  for (const [key, value] of Object.entries({
    autoPlay: options.autoPlay,
    hiSpeed: effectivePlayerHiSpeed ?? options.initialHiSpeed,
    hsFix:
      options.floatingHiSpeed || options.classicHiSpeed || (options.normalHiSpeedLevel ?? 0) > 0
        ? 'OFF'
        : options.hsFix,
    classicHiSpeed: options.classicHiSpeed,
    floatingHiSpeed: options.floatingHiSpeed,
    fixedDisplayArea: options.fixedDisplayArea,
    ...(options.floatingHiSpeed ? { floatingHiSpeedProfile: 'AC32-measured' } : {}),
    normalHiSpeedLevel: options.classicHiSpeed ? 0 : options.normalHiSpeedLevel,
    ...(!options.classicHiSpeed && (options.normalHiSpeedLevel ?? 0) > 0
      ? { normalHiSpeedProfile: 'AC32-measured' }
      : {}),
    bpmGuide: options.bpmGuide,
    judgeTimingMs: options.judgeTimingMs,
    judgeTimingAutoAdjust: options.judgeTimingAutoAdjust,
    visualConstant: options.visualConstant,
    noteDurationMs: options.noteDurationMs,
    lift1P: options.lift1P,
    lift2P: options.lift2P,
    liftOn1P: options.liftOn1P,
    liftOn2P: options.liftOn2P,

    constantFadeMs: options.constantFadeMs,
    hiddenSudden1P: options.hiddenSudden1P,
    hiddenSudden2P: options.hiddenSudden2P,
    shutter: options.shutter,
    laneCover: options.laneCover,
    gauge1P: options.gauge,
    random1P: options.random1P,
    randomSeed1P: effectiveRandomSeeds?.p1 ?? options.randomSeed1P,
    randomSeed2P: effectiveRandomSeeds?.p2 ?? options.randomSeed2P,
    randomFixedLane1P: options.randomFixedLane1P,
    randomFixedLane2P: options.randomFixedLane2P,
    lr2RandomScratch1P: options.lr2RandomScratch1P,
    lr2RandomScratch2P: options.lr2RandomScratch2P,
    hRandomThresholdBPM:
      options.hRandomThresholdBPM === undefined ? undefined : clampHRandomThresholdBPM(options.hRandomThresholdBPM),
    random2P: options.random2P,
    dpFlip: options.dpFlip,
    judgeAlgorithm: options.judgeAlgorithm,
    customJudge: options.customJudge === undefined ? undefined : true,
    customJudgeKeyPerfectGreat: options.customJudge?.keyPerfectGreat,
    customJudgeKeyGreat: options.customJudge?.keyGreat,
    customJudgeKeyGood: options.customJudge?.keyGood,
    customJudgeScratchPerfectGreat: options.customJudge?.scratchPerfectGreat,
    customJudgeScratchGreat: options.customJudge?.scratchGreat,
    customJudgeScratchGood: options.customJudge?.scratchGood,
    customJudgeLongNoteMargin: options.customJudge?.longNoteMargin,
    longNoteModifier: options.longNoteModifier,
    longNoteRate: options.longNoteRate,
    longNoteOverride: options.longNoteOverride,
    sevenToNinePattern: options.sevenToNinePattern,
    sevenToNineType: options.sevenToNineType,
    battleMode: options.battleMode,
    dBattleScratch: options.dBattleScratch,
    lr2ExtraMode: options.lr2ExtraMode,
    lr2ExtraLevel: options.lr2ExtraLevel,
    extraNoteDepth: options.extraNoteDepth,
    extraNoteScratch: options.extraNoteScratch,
    mineModifier: resolvePlayerMineModifier(options),
    scrollModifier: options.scrollModifier,
    scrollSection: options.scrollSection,
    scrollRate: options.scrollRate,
    gaugeAutoShift: options.gaugeAutoShift,
    bmsonTotalMode: options.bmsonTotalMode,
    bottomShiftableGauge: options.bottomShiftableGauge,
    autoScratch1P: options.autoScratch1P,
    autoScratch2P: options.autoScratch2P,
  })) {
    if (value !== undefined) effectiveOptions[key] = value;
  }
  return {
    gauge: options.gauge,
    options: { ...options.recordingOptionState, ...effectiveOptions },
    ...(options.chartSHA256 !== undefined ? { chartSHA256: options.chartSHA256 } : {}),
    ...(options.chartMD5 !== undefined ? { chartMD5: options.chartMD5 } : {}),
    ...(options.replayRecorder !== undefined ? { recorder: options.replayRecorder } : {}),
    ...(options.replayDeviceNames === true ? { includeDeviceNames: true } : {}),
    ...(chartEntry !== undefined ? { sourceChart: chartEntry.chart } : {}),
    ...(options.random1P !== undefined || options.random2P !== undefined
      ? {
          randomLane: {
            ...(options.random1P !== undefined ? { p1: options.random1P } : {}),
            ...(options.random2P !== undefined ? { p2: options.random2P } : {}),
          },
        }
      : {}),
    ...(options.dpFlip !== undefined ? { dpFlip: options.dpFlip } : {}),
    view,
    ...(chartEntry?.chartPath !== undefined ? { native: { chartPath: chartEntry.chartPath } } : {}),
  };
}

/** Where a play that waits for its last sound ends (`playAudioTail`); `undefined` for one that ends with its chart. */
function resolveAudioTailEndSeconds(ctx: PlayEngineContext): number | undefined {
  const chart = ctx.resolvedChart ?? ctx.chart?.chart;
  if (ctx.options.playAudioTail !== true || chart === undefined) return undefined;
  // plugout ends an LRX chart at its own end, whatever still sounds; a PRACTICE play ends with its range.
  if (chart.sourceFormat === 'lrx' || ctx.options.practiceRange !== undefined) return undefined;
  return resolveAudioEndSeconds(
    {
      chart,
      notes: ctx.notes,
      autoSampleTriggers: ctx.autoSampleTriggers,
      decodedSamples: ctx.decodedSamples,
      bmsonSlicePlayback: ctx.bmsonSlicePlayback,
      ...(ctx.synthesizedSamples !== undefined ? { synthesizedSamples: ctx.synthesizedSamples } : {}),
    },
    (ctx.playbackTempo ?? ctx.tempo) / samplePlaybackRate(ctx),
  );
}

export function launchSharedEngine(ctx: PlayEngineContext): void {
  if (ctx.disposed || ctx.sharedEnginePromise) return;
  if (!ctx.chart || !ctx.audioContext || !ctx.audioBus) return;
  // Build the chart the engine sees from the view's already-shuffled notes / mines / invisibles. The view's
  // `applyRandomMode` mutates `runtimeNote.channel` (NOT `event.channel`), so without this remap the engine
  // would extract notes from `chart.events` with their ORIGINAL pre-shuffle channels — its judge would target
  // a different lane than the visual the player is reading, so RANDOM / MIRROR / S-RANDOM / SCATTER would
  // make the chart unplayable. Rebuilding `events` with the post-shuffle channel keeps the engine and the
  // renderer on the same shuffle.
  const chart = buildSharedEngineChart(ctx);
  const callbacks: WebUIRuntimeCallbacks = {
    onFrame: (frame) => applyEngineFrame(ctx, frame),
    onCommand: (command) => applyEngineCommand(ctx, command),
    onJudgeCombo: (state) => applyEngineJudgeCombo(ctx, state),
    onSignalsReady: (signals) => {
      ctx.sharedEngineSignals = signals;
    },
  };
  const audioTailEndSeconds = resolveAudioTailEndSeconds(ctx);
  ctx.chartDurationSeconds = Math.max(ctx.chartDurationSeconds, audioTailEndSeconds ?? 0);
  ctx.engineFrame = undefined;
  applyPlayEvent(ctx, { type: 'chart-hi-speed' });
  // A replay shows its recorded view along the playhead; a recorded replays its own from the start.
  ctx.replayViewCoalescer = undefined;
  ctx.replayViewCursor =
    ctx.options.replay !== undefined
      ? new ReplayViewCursor(ctx.options.replay.play.view, ctx.options.replay.play.viewChanges)
      : undefined;
  ctx.sharedEnginePromise = runEngineDriver({
    chart,
    audio: {
      audioContext: ctx.audioContext,
      audioBus: ctx.audioBus,
      decodedSamples: ctx.decodedSamples,
      wavCmdVolumeMultipliers: ctx.wavCmdVolumeMultipliers,
      bmsonSlicePlayback: ctx.bmsonSlicePlayback,
      synthesizedSamples: ctx.synthesizedSamples,
      synthesizedVoices: ctx.synthesizedVoices,
      // The engine plays through its own session: a stitched NONSTOP chart's stage rates (FIT) and fades go with it.
      ...(ctx.nonstopMixer !== undefined ? { stageMixer: ctx.nonstopMixer } : {}),
      playbackRate: samplePlaybackRate(ctx),
      playbackRateFollowsTempo: supportsLiveTempoChange(ctx.options.tempoPitchMode ?? 'pitch'),
      tempo: ctx.playbackTempo ?? ctx.tempo,
      // A looping PRACTICE play fades in and crossfades back to its start each time round (#949).
      ...(!ctx.options.replay && ctx.options.practiceRange !== undefined
        ? { seekCrossfadeSeconds: PRACTICE_LOOP_CROSSFADE_SECONDS }
        : {}),
      // Read as the engine's session starts, after the play-start gate has measured it.
      getOutputDelaySeconds: () => ctx.outputDelaySeconds,
    },
    // A play that can hand its lanes to AUTO is a manual play; AUTO takes the lanes by command (below).
    mode: ctx.options.autoPlay && !canSwitchAutoPlay(ctx) ? 'auto' : 'manual',
    ui: audioTailEndSeconds !== undefined ? { ...callbacks, playbackEndSeconds: audioTailEndSeconds } : callbacks,
    onInputSignalsReady: (signals) => {
      ctx.sharedEngineInputSignals = signals.inputSignals;
      ctx.sharedEngineInterrupt = undefined;
      ctx.sharedEngineChartSettled = false;
      // A tempo asked for while the engine was starting.
      ctx.liveTempo.attach(signals.inputSignals);
      if (ctx.paused) signals.inputSignals.pushCommand({ kind: 'toggle-pause' });
      // Who starts the chart of a play that can switch: read now, so a change made while the engine was starting counts.
      if (canSwitchAutoPlay(ctx) && ctx.options.autoPlay === true)
        signals.inputSignals.pushCommand({ kind: 'auto-play', enabled: true });
      if (ctx.engineStartRequested) signals.inputSignals.pushCommand({ kind: 'start' });
    },
    // Listen on the window (default) so the runtime sees keyboard events regardless of which DOM element
    // currently holds focus — matches the legacy `window.addEventListener('keydown', ...)` behaviour. The
    // canvas's `tabIndex = 0` only makes it focusable, not auto-focused, so a canvas-scoped listener would
    // only fire after the user clicked the canvas first.
    shouldSkipKey: (event) => shouldSkipPlayKey(event, resolveLaneInputTokens(ctx.preparedChart?.laneBindings)),
    engineOptions: {
      // The draws `resolvedChart` was resolved with; the engine plays that chart as is and names them in its summary.
      ...(ctx.randomDraws !== undefined ? { randomDraws: ctx.randomDraws } : {}),
      // KaleidBeat `#CONDITIONAL` blocks: the branches to choose from, the LAMP they read, and a replay's recorded picks.
      ...(ctx.conditionalChart !== undefined
        ? {
            conditionalChart: ctx.conditionalChart,
            ...resolveConditionalPlayback(ctx.options),
          }
        : {}),
      // Prepare during the skin intro; chart time and audio wait for its PLAY START command.
      leadInMs: 0,
      waitForStart: true,
      // The play tempo: the engine's clock runs `tempo` times as fast and judges in chart time. A change during the
      // play comes back through `onTempoChange`, at the chart second the engine took it.
      speed: ctx.tempo,
      onTempoChange: (change) => followTempoChange(ctx, change),
      // Only the selected side's scratch lanes are assisted by the engine.
      autoScratch: ctx.options.autoScratch1P === true || ctx.options.autoScratch2P === true,
      bottomShiftableGauge: ctx.options.replay?.play.bottomShiftableGauge ?? ctx.options.bottomShiftableGauge,
      gaugeAutoShift:
        ctx.options.replay !== undefined ? ctx.options.replay.play.gaugeAutoShift : ctx.options.gaugeAutoShift,
      judgeAlgorithm: ctx.options.replay?.play.judgeAlgorithm ?? ctx.options.judgeAlgorithm,
      bmsonTotalMode: ctx.options.replay
        ? (ctx.options.replay.play.bmsonTotalMode ?? 'beatoraja')
        : ctx.options.bmsonTotalMode,
      customJudge: ctx.options.replay ? ctx.options.replay.play.customJudge : ctx.options.customJudge,
      lr2Gambol: ctx.options.replay ? ctx.options.replay.play.lr2Gambol : ctx.options.lr2Gambol,
      judgeTimingAutoAdjust: ctx.options.replay === undefined ? (ctx.options.judgeTimingAutoAdjust ?? 'OFF') : 'OFF',
      judgeTimingMs: ctx.options.judgeTimingMs,
      battleMode: ctx.options.replay
        ? (ctx.options.replay.play.battleMode ?? 'OFF')
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.battleMode ?? 'OFF')
          : ctx.options.battleMode,
      // A PRACTICE play loops its range in place until ESC (#949): the engine goes back to the start where the play would
      // end, and the scene takes it as a seek, keeping its samples, BGA and skin.
      practice:
        ctx.options.replay || ctx.options.practiceRange === undefined
          ? undefined
          : { ...ctx.options.practiceRange, loop: true },
      dBattleScratch: ctx.options.replay
        ? (ctx.options.replay.play.dBattleScratch ?? false)
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.dBattleScratch ?? false)
          : (ctx.preparedChart?.dBattleScratch ?? ctx.options.dBattleScratch),
      lr2ExtraMode: ctx.options.replay
        ? (ctx.options.replay.play.lr2ExtraMode ?? false)
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.lr2ExtraMode ?? false)
          : ctx.options.lr2ExtraMode,
      lr2ExtraLevel: ctx.options.replay
        ? (ctx.options.replay.play.lr2ExtraLevel ?? 0)
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.lr2ExtraLevel ?? 0)
          : ctx.options.lr2ExtraLevel,
      extraNoteDepth: ctx.options.replay
        ? (ctx.options.replay.play.extraNoteDepth ?? 0)
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.extraNoteDepth ?? 0)
          : ctx.options.extraNoteDepth,
      extraNoteScratch: ctx.options.replay
        ? (ctx.options.replay.play.extraNoteScratch ?? false)
        : ctx.options.fixedArrangement
          ? (ctx.options.fixedArrangement.play.extraNoteScratch ?? false)
          : ctx.options.extraNoteScratch,
      longNoteRate:
        ctx.options.replay?.play.longNoteRate ??
        ctx.options.fixedArrangement?.play.longNoteRate ??
        ctx.options.longNoteRate,
      longNoteModifier:
        ctx.options.replay?.play.longNoteModifier ??
        ctx.options.fixedArrangement?.play.longNoteModifier ??
        ctx.options.longNoteModifier,
      longNoteOverride: resolvePlayedLongNoteOverride(ctx.options),
      scrollSection:
        ctx.options.replay?.play.scrollSection ??
        ctx.options.fixedArrangement?.play.scrollSection ??
        ctx.options.scrollSection,
      scrollRate:
        ctx.options.replay?.play.scrollRate ?? ctx.options.fixedArrangement?.play.scrollRate ?? ctx.options.scrollRate,
      scrollModifier:
        ctx.options.replay?.play.scrollModifier ??
        ctx.options.fixedArrangement?.play.scrollModifier ??
        ctx.options.scrollModifier,
      mineModifier:
        ctx.options.replay?.play.mineModifier ??
        ctx.options.fixedArrangement?.play.mineModifier ??
        ctx.chartPlay?.selection.mineModifier ??
        resolvePlayerMineModifier(ctx.options),
      // The chart's gameplay program (#844): a replay's recorded one, or none for an older replay without it.
      chartPlayOptionProgram: ctx.options.replay
        ? (ctx.options.replay.chart.chartPlayOptions ?? { version: 1 as const, options: {} })
        : ctx.chartPlay?.program,
      autoScratch1P: ctx.options.autoScratch1P === true,
      autoScratch2P: ctx.options.autoScratch2P === true,
      anyKey: ctx.options.replay ? ctx.options.replay.play.anyKey === true : ctx.options.anyKey === true,
      // Hand the engine the same `PreparedPlaybackChartData` instance the renderer is already pointing at
      // (`this.notes` / `this.mineNotes` / `this.invisibleNotes` are references into this bundle). The
      // engine's `autoPlay` / `manualPlay` use it verbatim instead of running their own
      // `preparePlaybackChartData` pass, so the renderer's parallel arrays and the engine's playable note
      // arrays are guaranteed to be the same instances — no `inferBmsLNTypeWhenMissing` flag to keep in
      // sync, no `laneModeExtension` to forward separately (the bundle already encodes the lane bindings
      // computed under the right extension), no `bms.controlFlow` re-resolve to deduplicate, no
      // `random1P: 'OFF'` truthy-check to fix. Every "view extracted differently than engine" bug is
      // structurally impossible because there is only one extract.
      preparedChart: ctx.preparedChart,
      sevenToNinePattern: ctx.preparedChart?.sevenToNinePattern,
      sevenToNineType: ctx.preparedChart?.sevenToNineType,
      hRandomThresholdBPM: ctx.preparedChart?.sevenToNineThresholdBPM,
      // The gauge is part of the judging setup, not just a skin colour: the engine resolves it against the active
      // ruleset's gauge line-up and runs its curve, so HARD really drains and DEATH really ends the run.
      // `resolveSelectedGauge` prefers the replay's recorded pick, so a played-back log runs its original gauge.
      gauge: ctx.resolveSelectedGauge(),
      ...(ctx.options.replay !== undefined
        ? ctx.options.replay.play.gauge2P !== undefined
          ? { gauge2P: ctx.options.replay.play.gauge2P }
          : {}
        : ctx.options.gauge2P !== undefined
          ? { gauge2P: ctx.options.gauge2P }
          : {}),
      ...(ctx.options.replay === undefined && ctx.options.course !== undefined ? { course: ctx.options.course } : {}),
      keyBoundBGACues: ctx.options.nonstop?.keyBoundBGA,
      bmsonBGACues: ctx.options.nonstop?.bmsonBGA,
      ...(ctx.options.replay
        ? {
            chartOptionProgram: ctx.options.replay.chart.chartOptions ?? { version: 1 as const, initial: {}, cues: [] },
          }
        : {
            chartOptionProgram: ctx.options.nonstop?.chartOptions,
            chartOptionDiagnostics: [
              ...(ctx.options.nonstop?.chartOptionDiagnostics ?? []),
              ...(ctx.chartPlay?.diagnostics ?? []),
            ],
          }),
      chartTextStages: ctx.options.nonstop?.chartText,
      // Each stitched NONSTOP stage's mines explode with its own #WAV00.
      landmineSampleKeys: ctx.options.nonstop?.landmineSampleKeys,
      // A stitched NONSTOP chart's later stages take over the judge rank (a replay restores the recorded changes).
      ...(ctx.options.replay === undefined && ctx.options.nonstop !== undefined
        ? { stageRanks: ctx.options.nonstop.stageRanks }
        : {}),
      ...(ctx.options.replay?.chart.judgeRank.stageRanks !== undefined
        ? {
            stageRanks: ctx.options.replay.chart.judgeRank.stageRanks.map((change) => ({
              ...change,
              seconds: change.timeUs / 1_000_000,
            })),
          }
        : {}),
      // The engine reports the ruleset after applying the judge ruleset, the debug window override, and (for a
      // replay) the recorded settings below, so the windows skins see are the ones the run is judged with.
      onRulesetResolved: (info) => applyResolvedRuleset(ctx, info),
      signal: (ctx.sharedEngineAbortController = new AbortController()).signal,
      // Keys stay live after the last note until the fade-out is over; the outro starts when the chart settles.
      holdAfterChart: {
        signal: (ctx.chartEndHold = new AbortController()).signal,
        onSettled: () => {
          ctx.sharedEngineChartSettled = true;
          drainSharedEngineSignals(ctx);
          handleSharedEngineChartFinished(ctx, undefined, true);
        },
      },
      ...(ctx.options.replay !== undefined
        ? {
            // Replay playback — feed the recorded input stream; the engine ignores live lane input, and the run
            // records no new replay (replaying a replay would only duplicate the file). Auto scratch, the
            // judge ruleset, the debug judge-window override, the end-on-failure flag and the course stage are
            // restored from the log so the judging setup matches the recording.
            replayInputs: ctx.options.replay.inputs,
            replayCompletedAtReversal: ctx.options.replay.play.completedAtReversal,
            replayReversalActivationUs: ctx.options.replay.chart.reversalActivationUs,
            replayInputSources: ctx.options.replay.play.inputSources,
            // The tempo changes of the play, followed as the replay reaches them (`resolveReplayTempo`).
            ...(ctx.replayTempo !== undefined && ctx.replayTempo.changes.length > 0
              ? { replayTempoChanges: ctx.replayTempo.changes }
              : {}),
            // A play given up with ESC replays up to where it was given up, as its re-simulations do.
            ...(ctx.options.replay.play.aborted === true && ctx.options.replay.play.abortedAtUs !== undefined
              ? {
                  replayAbortedAtUs: ctx.options.replay.play.abortedAtUs,
                  replayExitedReversal: ctx.options.replay.play.exitedReversal,
                }
              : {}),
            autoScratch: ctx.options.replay.play.autoScratch,
            autoScratch1P: ctx.options.replay.play.autoScratch1P,
            autoScratch2P: ctx.options.replay.play.autoScratch2P,
            judgeRuleset: ctx.options.replay.play.judgeRuleset ?? 'lr2',
            // Logs from before plays ended on failure kept judging to the end; replay them that way.
            endOnFailure: ctx.options.replay.play.endOnFailure === true,
            ...(ctx.options.replay.play.course !== undefined ? { course: ctx.options.replay.play.course } : {}),
            ...(ctx.options.replay.play.judgeWindowOverrideMs !== undefined
              ? { judgeWindowMs: ctx.options.replay.play.judgeWindowOverrideMs }
              : {}),
          }
        : {
            ...(ctx.options.judgeRuleset !== undefined ? { judgeRuleset: ctx.options.judgeRuleset } : {}),
            // Replay recording: the engine snapshots the resolved (post-shuffle) chart and the raw input
            // replay, then hands the assembled log here right before the play promise settles. The host reads it
            // back through `getResultData().replay` for the result screen's auto-save.
            // What the player sees at the start; the changes during the play go in as `view` commands. A play that
            // seeks records none: the engine discards its recorder at the first seek.
            // A chart's RANDOM / ADDMINE (#844) replaced the player's lane and mine options: record what was played.
            // The player's own nanasigroove options are recorded apart from the chart's (#1243).
            recordReplay: {
              ...resolveReplayRecording(
                { ...ctx.options, ...ctx.chartPlay?.selection } as typeof ctx.options,
                ctx.chart,
                startReplayView(ctx),
                ctx.playState.view.hiSpeed.player,
                ctx.randomSeeds,
              ),
              ...(ctx.chartPlay !== undefined && Object.keys(ctx.chartPlay.player).length > 0
                ? { playerChartPlayOptions: ctx.chartPlay.player }
                : {}),
            },
            onReplayRecorded: ctx.practice
              ? undefined
              : (replay: BeMusicReplay) => {
                  ctx.replay = replay;
                  const waiters = ctx.replayWaiters.splice(0);
                  for (const resolve of waiters) resolve(replay);
                },
          }),
    },
  })
    .then((summary) => {
      log.info('shared engine driver finished');
      drainSharedEngineSignals(ctx);
      settleSeekWaiters(ctx);
      applyFinalSummary(ctx, summary);
      // A play the view interrupted (ESC / F5 / teardown) has already handed the host over; it does not finish.
      if (ctx.sharedEngineInterrupt !== undefined) return;
      // A held play ends when its outro lets go; one that ended on its own (a failed gauge, a replay stopping where its
      // log was given up) starts it now.
      const waiting = ctx.onHeldPlayEnded;
      if (waiting !== undefined) {
        ctx.onHeldPlayEnded = undefined;
        waiting(summary);
        return;
      }
      handleSharedEngineChartFinished(ctx, summary);
      // A reversed stage has already reached its exit. Its remaining chart time is unreachable.
      if (hasReachedReversal(ctx.engineFrame)) ctx.chartEndFade?.();
    })
    .catch((error: unknown) => {
      settleSeekWaiters(ctx);
      // The view's own ESC / F5 handler (`handleSharedEngineExitKey`) drives the LR2 fadeout animation, calls
      // the host's `onExit` / `onRestart` from the fade-completion callback, and then aborts the engine's
      // signal — which is what produced this rejection. The view is already disposing (or about to), so the
      // catch handler short-circuits to avoid double-firing the host transition. Same logic for any rejection
      // landing after `dispose` has flipped `disposed` (e.g. parent component teardown without ESC).
      if (ctx.disposed) return;
      if (ctx.sharedEngineAbortController?.signal.aborted) return;
      if (error instanceof PlayerInterruptedError) {
        if (error.reason === 'escape') {
          beginExitSequence(ctx, () => ctx.options.onExit?.());
        } else if (error.reason === 'restart') {
          ctx.options.onRestart?.();
        }
        return;
      }
      log.warn('shared engine driver threw', error);
    });
}

/**
 * Pulls the latest frame snapshot + queued commands + judge-combo state from the engine's signal buses. Called
 * from {@link tick} when shared-engine mode is on; the per-call callbacks were registered at engine launch.
 */
export function drainSharedEngineSignals(ctx: PlayEngineContext): void {
  if (!ctx.sharedEngineSignals) return;
  const result = drainWebUISignals(
    ctx.sharedEngineSignals.uiSignals,
    {
      onFrame: (frame) => applyEngineFrame(ctx, frame),
      onCommand: (command) => applyEngineCommand(ctx, command),
      onJudgeCombo: (state) => applyEngineJudgeCombo(ctx, state),
    },
    {
      stateSignals: ctx.sharedEngineSignals.stateSignals,
      lastJudgeComboTick: ctx.sharedEngineLastJudgeComboTick,
    },
  );
  ctx.sharedEngineLastJudgeComboTick = result.lastJudgeComboTick;
}

/**
 * Mirrors the engine's per-frame snapshot into the view's score / gauge / fast-slow fields so the LR2 NUMBER
 * elements + score-graph keep rendering from the existing source paths — they don't need to know the engine
 * replaced the in-tree judge ladder. The summary's optional `gauge` payload populates `this.gaugeState` so the
 * skin's `#DST_GAUGE` chrome animates against the same value the engine considers authoritative. The frame is also
 * what the chart's clock runs on from (`PlaySession.currentSeconds`); one of a seek generation older than the last
 * `seek` command is stale and dropped.
 */
function applyEngineFrame(ctx: PlayEngineContext, frame: Readonly<PlayerUIFramePayload>): void {
  if ((frame.generation ?? 0) < ctx.seekGeneration) return;
  // The signal bus reuses its frame object. Keep the applied clock metadata owned by this
  // session, so publishing a seek cannot move time before its score snapshot is drained.
  ctx.engineFrame = { ...frame };
  applyPlayEvent(ctx, { type: 'chart-hi-speed', value: frame.chartOptions?.hiSpeed });
  applyEngineSummary(ctx, frame.summary);
  if (frame.summary2P !== undefined) applySecondPlayerSummary(ctx, frame.summary2P);
  ctx.chartEndGate?.(frame.currentSeconds);
}

function applyEngineSummary(ctx: PlayEngineContext, summary: Readonly<PlayerSummary>): void {
  // `summary.total` is the engine's authoritative scorable-note count (`scorableNotes.length`, which excludes
  // Free-Zone channels). The view's own initial `score.total` is computed independently in `prepareChart` from
  // `notes.filter(isPlayableInputChannel).length`, which DOES include Free-Zone — so on charts that use
  // channel `17` / `27` as Free-Zone the two diverge by the Free-Zone count. That mismatch makes
  // `maybeFireFullCombo`'s `combo === score.total` predicate unreachable (combo can only ever climb to
  // the engine's smaller scorable count) and the FC presentation never fires. Sync `score.total` to the
  // engine's value here so the view always agrees with the authority on the scorable population.
  ctx.score.total = summary.total;
  if (summary.fullCombo !== undefined) ctx.score.fullCombo = summary.fullCombo;
  else delete ctx.score.fullCombo;
  ctx.score.perfect = summary.perfect;
  ctx.score.great = summary.great;
  ctx.score.good = summary.good;
  ctx.score.bad = summary.bad;
  ctx.score.emptyPoor = summary.emptyPoor;
  if (summary.minePoor !== undefined) ctx.score.minePoor = summary.minePoor;
  else delete ctx.score.minePoor;
  // `this.score` is the DISPLAY copy: under LR2 the POOR counter folds empty POORs in, matching the real thing
  // (OpenLR2 `ApplyJudgeNote` increments `playerstat.poor` for the empty-POOR branch, and LR2 exposes no
  // separate stat). Every LR2 read-out — the POOR row, BP, the per-judge rates, the skin's num 84 / 89 / 114 —
  // goes through this object, so folding here keeps them all consistent. `summary.poor` itself stays split, and the
  // result carries it beside the folded count (`judgedPoor`, `getResultData`) for a record's BP.
  ctx.score.poor = resolveDisplayedPoor(summary, ctx.resolveEmptyPoorCountsInPoorDisplay());
  ctx.score.exScore = summary.exScore;
  ctx.score.score = summary.score;
  ctx.fastCount = summary.fast;
  ctx.slowCount = summary.slow;
  // The play state's gauge and EX score, the graphs' next samples. The graphs run over the scene's own chart length.
  applyPlayEvent(ctx, { type: 'frame', frame: { totalSeconds: ctx.resolveChartDurationSeconds(), summary } });
  if (summary.gauge) {
    const previous = ctx.gaugeState.current;
    ctx.gaugeState = { ...summary.gauge };
    // Gauge-rise / gauge-max theme feedback (LR2 timers 42 / 44). Mirrors what the legacy `applyGaugeDelta` did —
    // raise on every transition so authored skin elements (rise sparkle, max-glow overlay) animate. We compare against the previous frame's value rather than against an "EMPTY_POOR-
    // sized delta" because the engine drives gauge updates monotonically through `summary.gauge.current`,
    // not through judge deltas.
    const next = summary.gauge.current;
    if (next !== previous) {
      ctx.theme.moment({ kind: 'gauge', previous, next, at: ctx.playClock() });
      // Latch the first rise above the starting value and the first time the gauge tops out.
      const moments = ctx.playMoments;
      if (next > summary.gauge.initial) moments.gaugeRiseAtMs ??= ctx.playClock();
      if (next >= summary.gauge.max) moments.gaugeMaxAtMs ??= ctx.playClock();
    }
    if (summary.gauge.failedMidPlay === true) ctx.playMoments.failedAtMs ??= ctx.playClock();
  }
  // `poor` excludes empty POORs, so this counts judged notes only.
  const judged = summary.perfect + summary.great + summary.good + summary.bad + summary.poor;
  if (summary.total > 0 && judged >= summary.total) ctx.playMoments.allNotesDoneAtMs ??= ctx.playClock();
  // Note: the per-note `judged` flag is no longer synced here. The renderer's `this.notes` /
  // `this.mineNotes` are references into the same `PreparedPlaybackChartData` instance the engine is
  // judging against (handed in via `engineOptions.preparedChart`), so when the engine sets
  // `note.judged = true` the renderer sees it on the next paint with no copy step. The fragile
  // index-based sync this used to perform was the source of the Phase-4c HIDE-on-judge dropout, the
  // mid-chart full-combo cue, and the AUTO PLAY < 200_000 score regressions — every one of them was
  // really "engine extract produced a different array than view extract." With the shared instance
  // there is no second extract.
}

/**
 * The play's final summary, as the engine hands it over: its scores and gauge, and its final judgment counts
 * (`finish`): a full combo makes the max combo every note, for any play, even where the engine published no combo for
 * some of them (an autoplayed chord).
 */
export function applyFinalSummary(ctx: PlayEngineContext, summary: Readonly<PlayerSummary>): void {
  applyEngineSummary(ctx, summary);
  applyPlayEvent(ctx, { type: 'finish', summary });
  const second = ctx.secondPlayer;
  if (second !== undefined && summary.secondPlayer !== undefined) {
    applySecondPlayerSummary(ctx, summary.secondPlayer);
    second.playState = reducePlayState(second.playState, { type: 'finish', summary: summary.secondPlayer });
  }
}

/** The 2P player's scores and play state from its summary (a two-player play), as the 1P player's are kept. */
function applySecondPlayerSummary(ctx: PlayEngineContext, summary: Readonly<PlayerSummary>): void {
  const second = ctx.secondPlayer;
  if (second === undefined) return;
  second.score = {
    ...second.score,
    total: summary.total,
    perfect: summary.perfect,
    great: summary.great,
    good: summary.good,
    bad: summary.bad,
    emptyPoor: summary.emptyPoor,
    poor: resolveDisplayedPoor(summary, ctx.resolveEmptyPoorCountsInPoorDisplay()),
    exScore: summary.exScore,
    score: summary.score,
  };
  if (summary.gauge !== undefined) second.gauge = { ...summary.gauge };
  second.playState = reducePlayState(second.playState, {
    type: 'frame',
    frame: { totalSeconds: ctx.resolveChartDurationSeconds(), summary },
  });
}

/**
 * Maps an engine UI command to the matching view-side visual effect. The visual-effect helpers
 * (`flashKeyBeam`, `startKeyBeam`, `releaseKeyBeam`, `triggerBomb`) are kept in shared-engine mode because
 * they own the per-lane book-keeping the lane beams animate against — only the judge / sample-trigger code
 * paths above were removed. Every command is then forwarded to the theme as a `lane-command` event (the LR2 family
 * drives its LN-hold timers and turntable from it).
 */
function applyEngineCommand(ctx: PlayEngineContext, command: PlayerUICommand): void {
  if (command.kind === 'seek') {
    applyEngineSeek(ctx, command);
    return;
  }
  switch (command.kind) {
    case 'judge-timing':
      // The engine already recorded the accepted update at its judgment timestamp.
      (ctx.options as PlaySessionOptions).judgeTimingMs = command.value;
      ctx.options.onJudgeTimingChange?.(command.value);
      return;
    case 'flash-lane':
      noteImpulse(ctx, command.channel);
      flashKeyBeam(ctx, command.channel);
      break;
    case 'scratch-spin': {
      const atMs = ctx.playClock();
      for (const channel of command.channels)
        ctx.scratchInputs.set(channel, {
          angle: resolveScratchAngle(0, ctx.scratchInputs.get(channel), atMs),
          direction: command.spin === 'cw' ? 1 : -1,
          atMs,
        });
      break;
    }
    case 'press-lane':
      noteImpulse(ctx, command.channel);
      ctx.pressedChannels.add(command.channel);
      startKeyBeam(ctx, command.channel);
      break;
    case 'release-lane':
      ctx.pressedChannels.delete(command.channel);
      releaseKeyBeam(ctx, command.channel);
      break;
    case 'hold-lane-until-beat':
      // Mark the lane as held for the LN's duration. Without this, a `flash-lane` command that arrives in
      // the same tick (typical for the LN HEAD: autoplay emits BOTH `flash-lane` and `hold-lane-until-beat`
      // on every LN start) schedules a `flashKeyBeam` setTimeout that calls `releaseKeyBeam` after
      // `KEY_ON_FLASH_HOLD_MS` because `pressedChannels.has(channel)` is `false`, and the lane laser fades
      // out ~150 ms into the LN even though the LN body is still scrolling. Adding the channel to
      // `pressedChannels` here makes the auto-release skip path fire the same way it does for a real key
      // press, and the laser stays lit for the full LN sustain. The matching `release-lane` (emitted by
      // `drainPendingAutoLongNotes` / `drainPendingAutoScratchLongNotes` at the LN tail) deletes the
      // channel and lets the lane laser fade out at the tail timing.
      ctx.pressedChannels.add(command.channel);
      startKeyBeam(ctx, command.channel);
      // The engine's hold-until-beat command implicitly says "the LN is firing now"; bomb-flash on the head
      // mirrors the legacy autoJudge behavior so the lane still blinks a positive-feedback explosion at LN
      // start in autoplay.
      triggerBomb(ctx, command.channel);
      break;
    case 'trigger-poor-bga': {
      // Commands carry chart seconds, but the shared miss-image window runs on the pause-aware play clock.
      ctx.lastPoorAt = ctx.playClock();
      // An empty POOR (the engine fires `trigger-poor-bga` for real POOR judgments too, and for empty presses and
      // misses past the window) moves the gauge without a judgment: the play state samples its graphs here. A real
      // POOR that also publishes a judgment gets a second sample at almost the same progress.
      const event = playEventFromUICommand(command);
      if (event !== undefined) applyPlayEvent(ctx, event);
      break;
    }
    case 'clear-poor-bga':
      ctx.lastPoorAt = -Number.POSITIVE_INFINITY;
      break;
    case 'long-note-start':
      ctx.longNotes.start(command.channel, command.beat, command.mode, ctx.playClock());
      break;
    case 'long-note-end':
      ctx.longNotes.end(command.channel, command.outcome, ctx.playClock());
      break;
    case 'hell-charge':
      ctx.longNotes.hellCharge(command.channel, command.beat, command.state);
      break;
  }
  ctx.theme.moment({ kind: 'lane-command', command });
}

/**
 * The engine sought: what the play showed of the old position is void — the lane effects, the held long notes, the
 * plates, the POOR image and the latched moments ({@link PlayPresentation.resetPresentation}), the lead-out and the
 * BGA videos — and the score, the gauge and the play state become the snapshot it rebuilt (the combo, the max combo,
 * the graphs and the timings of the judgments before the second sought included). The long notes held across it come
 * next, as the commands that follow. The view hears of it (`seek` moment), and the seeks waiting on it settle.
 */
function applyEngineSeek(ctx: PlayEngineContext, command: Extract<PlayerUICommand, { kind: 'seek' }>): void {
  const { snapshot, seconds, generation } = command;
  // The engine reports a held chart settled once. Sought to its end or past it (→ in the outro, or ← from deep in a
  // long one), the chart stays settled and no second report comes, so the outro starts over from here instead.
  const totalSeconds = ctx.engineFrame?.totalSeconds;
  const staysSettled = ctx.sharedEngineChartSettled && totalSeconds !== undefined && seconds >= totalSeconds;
  ctx.seekGeneration = generation;
  if (
    (ctx.options.autoPlay !== true && ctx.options.replay === undefined) ||
    ctx.options.course !== undefined ||
    ctx.options.nonstop !== undefined
  )
    ctx.practice = true;
  ctx.resetPresentation();
  // A play sought back out of its lead-out plays on: the engine settles the chart again (or it stays settled, below).
  if (ctx.chartEndTimeout !== undefined) {
    window.clearTimeout(ctx.chartEndTimeout);
    ctx.chartEndTimeout = undefined;
  }
  ctx.chartEndGate = undefined;
  ctx.chartEndFade = undefined;
  ctx.chartEnded = false;
  ctx.sharedEngineChartSettled = false;
  ctx.onHeldPlayEnded = undefined;
  // The next BGA sync starts each video at the chart time sought.
  ctx.pauseAllBGAVideos();
  ctx.bgaActiveVideos = {};
  applyEngineSummary(ctx, snapshot.summary);
  ctx.displayedScore = ctx.score.score;
  applyPlayEvent(ctx, { type: 'seek', snapshot, seconds, atMs: ctx.playClock(), tempo: ctx.tempo });
  ctx.lastPoorAt = -Number.POSITIVE_INFINITY;
  ctx.theme.moment({
    kind: 'seek',
    seconds,
    gauge: ctx.playState.gauge,
    judgments: snapshot.judgments,
    at: ctx.playClock(),
  });
  updateReplayView(ctx, seconds, true);
  resolveSeekWaiters(ctx, seconds);
  if (staysSettled) {
    ctx.sharedEngineChartSettled = true;
    handleSharedEngineChartFinished(ctx, undefined, true);
  }
}

/** Keeps the engine's judge windows (converted to ms) for the skin runtime. */
function applyResolvedRuleset(ctx: PlayEngineContext, info: PlayerRulesetInfo): void {
  ctx.judgeWindows = toBeMusicJudgeWindows(info.windows);
}

/**
 * Drives every per-judge visual the LR2 skin animates against from the engine's stateSignals judge-combo bus:
 *
 * - The play state takes the judgment (`reducePlayState`): the running combo `#SRC_NUMBER,st=70` (NOWCOMBO) renders,
 *   the max combo and course combo, the timed judgment with its early / late count, and a sample of the graphs.
 * - `publishJudge` does the rest of the legacy per-judge work — it stamps timer 46 (1P) or 47 (2P) so the
 *   `#DST_NOWJUDGE` / `#DST_NOWCOMBO` keyframe chains animate from time=0 on every hit (without this, the
 *   plate stays invisible because the timer's playhead is parked at scene start), latches `lastJudge` /
 *   `lastJudgeUntil` so the fallback `#SRC_TEXT` paints the verdict, snapshots `judgeSideState[side]` for DP
 *   per-side rendering, swaps to the POOR BGA on POOR/BAD, and fires `maybeFireFullCombo` for timers 48/49.
 * - On PERFECT / GREAT we additionally fire the lane bomb (the engine's `flash-lane` command is severity-
 *   independent so we can't piggy-back on it; the bomb is a positive-feedback cue specifically for clean
 *   hits). The legacy `commitFinalJudge` ran the same gate.
 */
function applyEngineJudgeCombo(ctx: PlayEngineContext, state: Readonly<PlayerJudgeComboSignalState>): void {
  if (state.judge === 'READY') return;
  const judgeKind = state.judge as JudgmentKind;
  const seconds = ctx.currentSeconds();
  // Autoplay hits, mine BADs, and missed notes carry no `deltaMs`: the play state keeps no timing for them.
  const second = ctx.secondPlayer;
  if (second !== undefined && state.channel?.startsWith('2') === true) {
    // A two-player play's 2P judgment is the 2P player's.
    second.playState = reducePlayState(second.playState, {
      type: 'judge',
      judge: state,
      seconds,
      atMs: ctx.playClock(),
    });
  } else applyPlayEvent(ctx, { type: 'judge', judge: state, seconds, atMs: ctx.playClock() });
  publishJudge(ctx, judgeKind, seconds, state);
  if ((judgeKind === 'PERFECT' || judgeKind === 'GREAT') && state.channel) {
    triggerBomb(ctx, state.channel, judgeKind);
  }
}

/**
 * Fires when the engine driver's `manualPlay` / `autoPlay` promise resolves cleanly (= chart played to its end
 * without an interrupt). The host's `onChartFinished` callback receives a `PlayResult` snapshot and the theme's exit
 * (its fade-out, or a failed play's stop) runs before the result-screen transition. The engine's resolution is the
 * authoritative end-of-chart signal — the view's `currentSeconds` clock lags slightly behind the engine's
 * own bookkeeping, so we don't gate on it.
 */
/**
 * Starts the outro once the chart is over. `held` means the engine's play is still open (keys still live): the fade-out
 * runs first, then the play is let go and the result waits for its final summary.
 */
function handleSharedEngineChartFinished(
  ctx: PlayEngineContext,
  finalSummary: Readonly<PlayerSummary> | undefined,
  held = false,
): void {
  if (ctx.disposed || ctx.chartEnded) return;
  ctx.chartEnded = true;
  ctx.playMoments.outroAtMs ??= ctx.playClock();
  // The end-of-play policy every gameplay family shares (`resolvePlayEnding`): a lead-out after the last note, then the
  // fade-out, or — for a play cut short by its gauge emptying — a stop at once (`beginExitSequence`).
  const viewTiming = ctx.theme.timing();
  const ending = resolvePlayEnding({
    summary: finalSummary,
    notes: ctx.notes,
    timing: ctx.timingResolver,
    currentSeconds: ctx.currentSeconds(),
    tempo: ctx.tempo,
    musicEndDelayMs: viewTiming.musicEndDelayMs,
    finishMarginMs: viewTiming.finishMarginMs,
    ...(ctx.options.autoPlay ? { chartEndSeconds: ctx.resolveChartDurationSeconds() } : {}),
  });
  // Families without a music-end stage retain the two-measure lead-out. A family with that stage waits on the
  // engine's chart clock, then holds its finish margin on the scene clock before fading.
  const beginFade = () => {
    ctx.chartEndFade = undefined;
    ctx.chartEndTimeout = undefined;
    if (ctx.disposed || ctx.exiting) return;
    drainSharedEngineSignals(ctx);
    if (finalSummary !== undefined) applyFinalSummary(ctx, finalSummary);
    const finish = (): void => {
      const result = ctx.getResultData();
      if (ctx.options.onChartFinished && result) {
        ctx.options.onChartFinished(result);
        return;
      }
      ctx.options.onExit?.();
    };
    beginExitSequence(
      ctx,
      () => {
        if (!held) {
          finish();
          return;
        }
        // The outro is over: let the held play end, and show the result with its final summary.
        ctx.onHeldPlayEnded = () => {
          if (!ctx.disposed) finish();
        };
        flushReplayView(ctx);
        ctx.chartEndHold?.abort();
      },
      // A normal end lets its last keysounds ring through the fade-out; a failure fades them over its close.
      { failed: ending.failed, fadeAudio: false },
    );
  };
  if (ending.musicEndAtSeconds !== undefined) {
    const target = ending.musicEndAtSeconds;
    const musicEnd = () => {
      ctx.chartEndGate = undefined;
      if (ctx.disposed || ctx.exiting || !ctx.chartEnded) return;
      ctx.theme.moment({ kind: 'music-end', at: ctx.playClock() });
      ctx.chartEndTimeout = window.setTimeout(beginFade, ending.finishMarginMs ?? 0);
    };
    if (held) {
      // The one engine loop drives this gate: pause, tempo changes and seeks keep their chart-time meaning.
      ctx.chartEndGate = (seconds) => {
        if (seconds >= target) musicEnd();
      };
      ctx.chartEndGate(ctx.currentSeconds());
    } else {
      ctx.chartEndTimeout = window.setTimeout(musicEnd, Math.max(0, ending.leadOutMs - (ending.finishMarginMs ?? 0)));
    }
  } else {
    ctx.chartEndTimeout = window.setTimeout(beginFade, ending.leadOutMs);
  }
  ctx.chartEndFade = () => {
    if (ctx.chartEndTimeout !== undefined) window.clearTimeout(ctx.chartEndTimeout);
    ctx.chartEndGate = undefined;
    beginFade();
  };
}

function hasReachedReversal(frame: Readonly<PlayerUIFramePayload> | undefined): boolean {
  return frame?.reversalActivation !== undefined && frame.currentSeconds >= frame.reversalActivation.seconds;
}

/**
 * Takes an ESC (and the other ways out that act as it) on a play whose notes are all judged: the play finishes instead
 * of being given up, so its result shows, as beatoraja's `BMSPlayer.stopPlay` does (once the judged notes reach the
 * chart's note count it moves to `STATE_FINISHED` and starts `TIMER_FADEOUT`; a second ESC while that fade-out or the
 * failure close runs is ignored). What is left of the lead-out is skipped: the fade-out runs at once, the engine's hold
 * is let go, and the play ends complete with its replay as usual. Returns `false` when the ESC is the host's to take
 * (a looping PRACTICE play, one already handed over, or an ordinary play with notes still to judge). After a negative
 * BPM reversal, ESC instead ends the stage through the judge so outstanding notes count towards the final result.
 */
export function finishPlayOnExit(ctx: PlayEngineContext): boolean {
  if (ctx.disposed || ctx.sharedEngineInterrupt !== undefined) return false;
  if (ctx.chartEnded) {
    // The outro is under way: its fade-out (or a failed play's close) leads to the result, which ESC does not cut.
    if (ctx.exiting) return true;
    const fade = ctx.chartEndFade;
    if (fade === undefined) return false;
    fade();
    return true;
  }
  if (ctx.exiting || ctx.sharedEngineInputSignals === undefined) return false;
  // A looping PRACTICE play never reaches its end: ESC leaves it.
  if (!ctx.options.replay && ctx.options.practiceRange !== undefined) return false;
  if (hasReachedReversal(ctx.engineFrame)) {
    // ESC finalizes the reversed stage in the engine, including the gauge and replay. Its
    // completion handler owns the transition to the result screen.
    flushReplayView(ctx);
    ctx.sharedEngineInputSignals.pushCommand({ kind: 'interrupt', reason: 'escape' });
    return true;
  }
  if (!isEveryNoteJudged(ctx.engineFrame)) return false;
  handleSharedEngineChartFinished(ctx, undefined, true);
  ctx.chartEndFade?.();
  return true;
}

/** Stops the shared engine as the play is disposed (`PlaySession.dispose`) and lets go of its buses. */
export function stopSharedEngine(ctx: PlayEngineContext): void {
  ctx.chartEndGate = undefined;
  ctx.chartEndFade = undefined;
  // Abort the shared engine driver BEFORE the audio session tear-down so engine ticks don't fire fresh
  // sample triggers onto a session that's about to lose its bus references. The engine catches the abort via
  // `throwIfAborted` and unwinds; our launchSharedEngine catch swallows the resulting `AbortError` because
  // the host already initiated dispose.
  // A play torn down mid-chart is interrupted too, so the engine stops instead of running on to the chart's end.
  interruptSharedEngine(ctx, 'escape');
  if (ctx.sharedEngineAbortController) {
    try {
      ctx.sharedEngineAbortController.abort();
    } catch {
      // Already aborted or unsupported environment — swallow.
    }
    ctx.sharedEngineAbortController = undefined;
  }
  ctx.sharedEngineSignals = undefined;
  ctx.sharedEngineInputSignals = undefined;
  ctx.liveTempo.attach(undefined);
  ctx.sharedEnginePromise = undefined;
  settleSeekWaiters(ctx);
}

/**
 * The `LAMP` of a play's `#CONDITIONAL` conditions and, for a replay, the branches it took: a replay plays its recorded
 * branches with its recorded LAMP, a new play reads the host's.
 */
function resolveConditionalPlayback(options: Pick<PlayEngineContext['options'], 'conditionalLamp' | 'replay'>): {
  conditionalLamp?: number;
  conditionalSelections?: Array<number | undefined>;
} {
  const chart = options.replay?.chart;
  if (chart === undefined)
    return options.conditionalLamp !== undefined ? { conditionalLamp: options.conditionalLamp } : {};
  return {
    ...(chart.conditionalLamp !== undefined ? { conditionalLamp: chart.conditionalLamp } : {}),
    ...(chart.conditionalBlocks !== undefined
      ? { conditionalSelections: chart.conditionalBlocks.map((block) => block.branch) }
      : {}),
  };
}
