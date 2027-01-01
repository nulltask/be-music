import { resolveConstantVisibility } from '@be-music/player-scene-model';
import {
  diffReplayOptions,
  resolveReplayOptionsAt,
  selectReplayOptions,
  type ReplayOptionState,
} from '@be-music/player-engine/replay';
import {
  parseRankingScoreTarget,
  pickLiveDisplayPlayOptions,
  readRecordedPlayOptions,
  resolvePlayOptions,
  resolveScoreTarget,
  type RankingScoreTarget,
  type RecordedPlayOptions,
} from '@be-music/player-scene-model';
/**
 * The play session as a scene session (`SceneSession`, `session/session-scene.ts`): what `createPlayScene` hands its
 * `SessionScene` so the scene's ticker reads a {@link PlayFrame} off the play every frame and the view's intents reach
 * it. The play's own keys stay the play's (`play-input.ts` listens on the window), so they reach the play directly
 * rather than through the scene; the view's touch lanes reach it as `lane` intents.
 */

import type { CourseView, LibraryChart, PlayOptions, PlayResult, SystemSoundSet } from '@be-music/player-scene-model';
import { SILENT_AUDIO } from '@be-music/player-skin-sdk';
import type { SceneChartFacts } from '../../collection/chart-facts.ts';
import type { AudioService } from '../../runtime/audio-service.ts';
import type { PlayDisposeOptions } from './play-options.ts';
import type { PlayFrame, PlayIntent, PlayStage, SecondPlayerStanding } from '../../view/types.ts';
import { setSceneVolume, type SceneVolumeSettings } from '../scene-volumes.ts';
import type { SceneSession, SessionKeyEvent } from '../session-scene.ts';
import { drainSharedEngineSignals } from './play-engine.ts';
import { handleTouchLaneIntent, heldCoverKeys, heldStartSelect } from './play-input.ts';
import type { PlaySession } from './play-session.ts';
import type { GhostPaceScore, GhostPresentation, GhostSource } from './ghost/ghost.ts';
import { canSeekPlay } from './play-seek.ts';
import type { PlayMoment } from './play-session-theme.ts';
import { PlayViewHistory, playViewEventFromMoment } from './play-view-events.ts';
import { changePlayView, updateReplayView } from './play-view-settings.ts';
import type { ChartSystemSoundLoads } from '../../chart/chart-system-sounds.ts';
import { playChartLayeredSound } from '../chart-sounds.ts';
import { loadBestScorePace, resolveBestPaceEXScore, type BestScorePace } from './ghost/best-pace.ts';

/**
 * What a play's frames carry besides the play itself: the chart picked, its course stage and the play options; and the
 * audio service the view's own sounds play through as the session's (a beatoraja skin's Lua sounds), stopped as the
 * scene leaves the stage.
 */
export interface PlaySceneFacts {
  readonly chart: LibraryChart;
  readonly course?: CourseView;
  readonly playOptions: PlayOptions;
  readonly scoreTargets?: PlayFrame['scoreTargets'];
  /** The replay of the best record's play, when the host keeps one: the frames pace against it (`best-pace.ts`). */
  readonly bestScoreReplay?: GhostSource;
  /**
   * The EX score at a ranking target's place on the chart's ranking, or `undefined` when the chart has no ranking (or
   * no host fetches one). Asked once per target the play shows; the target is drawn from when it settles.
   */
  readonly rankingTarget?: (target: RankingScoreTarget) => Promise<number | undefined>;
  /** What the player and the library had on the chart as the play started, for the frames. */
  readonly chartFacts?: SceneChartFacts;
  readonly playerName?: string;
  /** The player's volume settings, for the frames and a skin's volume sliders; the play's own gains without. */
  readonly volumes?: SceneVolumeSettings;
  /** Whether the play may better the record's score by its options; a practice may not. */
  readonly savesScore?: boolean;
  readonly audio?: Pick<AudioService, 'stopOwned' | 'playCue'>;
  readonly sounds?: SystemSoundSet;
  /** The chart's own sounds (KaleidBeat's): its `playStop` plays in place of the theme's, or with it under MIX. */
  readonly chartSounds?: ChartSystemSoundLoads;
  /**
   * Whether the view drawing the play now shows the play's ghost (`PlaySession.ghost`): a built-in family view does,
   * the LR2 and beatoraja ones have no second field to draw it in. Without it the ghost is not shown.
   */
  readonly showsGhost?: () => boolean;
}

/** A play session driven by a `SessionScene`. See the module comment. */
export class PlaySceneSession implements SceneSession<PlayFrame, PlayIntent> {
  public readonly kind = 'play' as const;
  public readonly play: PlaySession;
  /** How the play's audio ends when the scene is disposed. */
  public disposeOptions: PlayDisposeOptions = {};
  private readonly facts: PlaySceneFacts;
  private recordedOptions: ReplayOptionState | undefined;
  /** What the replay played back ran with, which no option change of it moves. */
  private replayedOptions: RecordedPlayOptions | undefined;
  /** What happened in the play, for the views that draw it; the frames give each one what it has not had. */
  private readonly history = new PlayViewHistory();
  /** The view the frames are for; the session itself until a scene names one. */
  private view: object = this;
  /** The play options the frames carry: the ones the play started with, and its display options as changed since. */
  private playOptions: PlayOptions;
  /** The options and the score targets of the last frame drawn, for the play's result. */
  private lastFrame: Pick<PlayFrame, 'playOptions' | 'scoreTargets'> | undefined;
  private enteredAtMs = 0;
  private failureSoundPlayed = false;
  /** Between `enter` and `exit`: a sound read later than that does not play. */
  private onStage = false;
  /** The course of the best score, once its replay has been read. */
  private bestPace: BestScorePace | undefined;

  public constructor(play: PlaySession, facts: PlaySceneFacts) {
    this.play = play;
    this.facts = facts;
    this.playOptions = facts.playOptions;
    // Beside the chart's load, and never waited for: the play paces by a share of the best score until it is read.
    if (facts.bestScoreReplay !== undefined) {
      void loadBestScorePace(facts.bestScoreReplay, () => !play.disposed).then((pace) => {
        this.bestPace = pace;
      });
    }
  }

  /** A moment the play raised for its views (the session's theme `moment`), for the next frame. */
  public queueEvent(event: PlayMoment): void {
    if (event.kind === 'exit-close' && !this.failureSoundPlayed) {
      this.failureSoundPlayed = true;
      playChartLayeredSound(
        (sound) => void this.facts.audio?.playCue(sound, { owner: this }),
        this.facts.sounds?.playStop,
        this.facts.chartSounds?.playStop,
        this.facts.chartSounds?.mix ?? false,
        () => this.onStage,
      );
    }
    const mapped = playViewEventFromMoment(event);
    if (mapped !== undefined) this.history.add(mapped);
  }

  public drawnBy(view: object): void {
    this.view = view;
  }

  /** The play is on the stage: its own input listens (the scene gave the play its host before the view attached). */
  public enter(nowMs: number): void {
    this.enteredAtMs = nowMs;
    this.onStage = true;
    const host = this.play.host;
    if (host !== undefined) this.play.attachInput(host);
  }

  /**
   * The play left the stage: its input stops, and so do the sounds the view played as the session's (a beatoraja
   * skin's loops); the engine and the chart's sound run on (a play that ended keeps its tail).
   */
  public exit(): void {
    this.onStage = false;
    this.play.detachInput();
    this.facts.audio?.stopOwned(this);
  }

  public dispose(): void {
    this.play.dispose(this.disposeOptions);
  }

  /** Keys reach the play through its own listeners (`play-input.ts`), not through the scene. */
  public handleKey(_event: SessionKeyEvent): boolean {
    return false;
  }

  public dispatch(intent: PlayIntent): void {
    const play = this.play;
    switch (intent.type) {
      case 'hi-speed':
        changePlayView(play, intent.command);
        return;
      case 'constant-visibility': {
        const value = resolveConstantVisibility({
          durationMs: intent.durationMs ?? play.options.noteDurationMs,
          fadeMs: intent.fadeMs ?? play.options.constantFadeMs,
        });
        play.options.noteDurationMs = value.durationMs;
        play.options.constantFadeMs = value.fadeMs;
        return;
      }
      case 'cover':
        changePlayView(play, intent.command);
        return;
      case 'display-options': {
        // Only the display options: what shapes the chart, the judgment or the record stays as the play started.
        const live = pickLiveDisplayPlayOptions(intent.values);
        if (live !== undefined) this.playOptions = { ...this.playOptions, ...live };
        return;
      }
      case 'set-volume':
        setSceneVolume(this.facts.volumes, intent);
        return;
      case 'pause':
        play.requestTogglePause();
        return;
      case 'quit':
        play.requestExit();
        return;
      case 'restart':
        play.requestRestart();
        return;
      case 'seek':
        void play.seek(intent.seconds);
        return;
      case 'lane':
        // A touch lane the view's fingers pressed or let go: the engine takes it as the keyboard's lane keys. A
        // ghost's lane takes nothing.
        if (play.ghost !== undefined && !play.laneChannels.includes(intent.channel)) return;
        handleTouchLaneIntent(play, intent.channel, intent.pressed, intent.atMs);
        return;
    }
  }

  /**
   * What `result` carries of the frames beside the play itself, for the skins of the result screen: the options as they
   * stood at the end and the target the play paced against.
   */
  public completeResult(result: PlayResult): PlayResult {
    const { playOptions, scoreTargets } = this.lastFrame ?? { playOptions: this.playOptions };
    const target = scoreTargets?.targetEXScore;
    return {
      ...result,
      playOptions,
      ...(target !== undefined
        ? {
            target: {
              exScore: target,
              ...(scoreTargets?.targetLabel !== undefined ? { name: scoreTargets.targetLabel } : {}),
            },
          }
        : {}),
    };
  }

  /** The host's score targets with the fixed target, kept while the target, the note count and the host's object stay. */
  private fixedScoreTargets:
    | {
        id: PlayOptions['scoreTarget'];
        rate: number;
        rankingEXScore: number | undefined;
        totalNotes: number;
        host: PlayFrame['scoreTargets'];
        resolved: PlayFrame['scoreTargets'];
      }
    | undefined;

  /** The ranking targets asked for so far, each with its score once the host's ranking gave one. */
  private readonly rankingScores = new Map<PlayOptions['scoreTarget'], number | undefined>();

  /** The score at a ranking target's place, asking the host the first time the play shows that target. */
  private rankingEXScore(id: PlayOptions['scoreTarget']): number | undefined {
    if (this.rankingScores.has(id)) return this.rankingScores.get(id);
    const target = parseRankingScoreTarget(id);
    if (target === undefined) return undefined;
    this.rankingScores.set(id, undefined);
    void this.facts.rankingTarget?.(target).then(
      (score) => {
        if (score !== undefined) this.rankingScores.set(id, score);
      },
      () => undefined,
    );
    return undefined;
  }

  private resolveHostScoreTargets(options: PlayOptions, totalNotes: number): PlayFrame['scoreTargets'] {
    const host = this.facts.scoreTargets;
    const id = options.scoreTarget;
    const rate = options.scoreTargetRate;
    const rankingEXScore = this.rankingEXScore(id);
    const kept = this.fixedScoreTargets;
    if (
      kept !== undefined &&
      kept.id === id &&
      kept.rate === rate &&
      kept.rankingEXScore === rankingEXScore &&
      kept.totalNotes === totalNotes &&
      kept.host === host
    )
      return kept.resolved;
    const resolved = resolveFixedScoreTargets(host, id, totalNotes, { rate, rankingEXScore });
    this.fixedScoreTargets = { id, rate, rankingEXScore, totalNotes, host, resolved };
    return resolved;
  }

  /**
   * Advances the play to now — the engine's UI signals drained into the play state, the replay's view recorded or
   * replayed, the score readout eased — and returns what the view draws.
   */
  public frame(nowMs: number): PlayFrame {
    const play = this.play;
    // A paused play drains too: a seek moves it while it stays paused.
    if (!play.disposed) drainSharedEngineSignals(play);
    const seconds = play.currentSeconds();
    const replay = play.options.replay;
    let playOptions = this.playOptions;
    const userHiSpeed = play.playState.view.hiSpeed.chartBase ?? play.playState.view.hiSpeed;
    if (replay !== undefined) {
      const recorded = resolveReplayOptionsAt(
        replay.play.options,
        replay.play.optionChanges,
        Math.round(seconds * 1_000_000),
      );
      this.replayedOptions ??= readRecordedPlayOptions(replay.play);
      playOptions = resolvePlayOptions({
        ...playOptions,
        ...this.replayedOptions,
        ...recorded,
        hiSpeed: userHiSpeed.player,
      });
      if (
        playOptions.judgeTimingAutoAdjust !== 'OFF' &&
        typeof recorded.judgeTimingMs === 'number' &&
        Number.isSafeInteger(recorded.judgeTimingMs)
      ) {
        playOptions = { ...playOptions, judgeTimingMs: recorded.judgeTimingMs };
      }
    } else if (play.sharedEngineInputSignals !== undefined) {
      const liveOptions: PlayOptions = {
        ...playOptions,
        hiSpeed: userHiSpeed.player,
        floatingHiSpeed: userHiSpeed.floating !== undefined,
        judgeTimingMs: play.options.judgeTimingMs ?? playOptions.judgeTimingMs,
        noteDurationMs: play.options.noteDurationMs ?? playOptions.noteDurationMs,
        constantFadeMs: play.options.constantFadeMs ?? playOptions.constantFadeMs,
        ...(userHiSpeed.normalLevel !== undefined ? { normalHiSpeedLevel: userHiSpeed.normalLevel } : {}),
      };
      for (const cover of play.playState.view.covers) {
        const heightKey = cover.side === '1P' ? 'lift1P' : 'lift2P';
        const onKey = cover.side === '1P' ? 'liftOn1P' : 'liftOn2P';
        liveOptions[heightKey] = cover.lift;
        liveOptions[onKey] = cover.liftOn ?? cover.lift > 0;
      }
      playOptions = liveOptions;
      const current: ReplayOptionState = { ...liveOptions };
      const change = diffReplayOptions(this.recordedOptions ?? { ...playOptions }, current);
      // Calibration is recorded synchronously by the engine; do not echo a stale rendered value back to it.
      if (change && (play.options.judgeTimingAutoAdjust ?? 'OFF') !== 'OFF') delete change.judgeTimingMs;
      const values = change && selectReplayOptions(change);
      if (values && Object.keys(values).length > 0)
        play.sharedEngineInputSignals.pushCommand({ kind: 'options', values });
      this.recordedOptions = current;
    }
    if (!play.paused && !play.disposed) updateReplayView(play, seconds);
    play.updateDisplayedScore();
    const events = this.history.take(this.view);
    const stage = resolvePlayStage(play);
    const bpm = play.displayBPM(seconds);
    // The ghost draws through the playfield the view reads, and only on a view that shows one; a ghost with no field of
    // its own (a pacemaker) keeps running on any view.
    const shows = this.facts.showsGhost?.() === true;
    const ghost = play.ghost;
    const running = ghost !== undefined && (shows || !ghost.drawsOnPlayfield) ? ghost : undefined;
    running?.update(seconds, play.playClock());
    const playfield = running !== undefined && shows ? running.present(play) : play;
    const second = (shows ? running?.second : undefined) ?? secondPlayerOf(play);
    const paced = resolveFrameScoreTargets(
      this.resolveHostScoreTargets(playOptions, play.score.total),
      running,
      play.score,
    );
    const bestPaceEXScore = resolveBestPaceEXScore(this.bestPace, paced?.bestEXScore, play.score);
    const scoreTargets = bestPaceEXScore !== undefined ? { ...paced, bestPaceEXScore } : paced;
    this.lastFrame = { playOptions, ...(scoreTargets !== undefined ? { scoreTargets } : {}) };
    return {
      clock: { nowMs, enteredAtMs: this.enteredAtMs },
      chart: play.chart ?? this.facts.chart,
      ...(this.facts.course !== undefined ? { course: this.facts.course } : {}),
      playOptions,
      viewPreferences: {
        showInvisibleNotes: play.options.showInvisibleNotes === true,
        bpmGuideKinds: play.options.bpmGuideKinds,
      },
      ...(scoreTargets !== undefined ? { scoreTargets } : {}),
      ...(this.facts.chartFacts !== undefined ? { chartFacts: this.facts.chartFacts } : {}),
      ...(this.facts.playerName !== undefined ? { playerName: this.facts.playerName } : {}),
      state: play.playState,
      standing: {
        score: play.score,
        displayedScore: play.displayedScore,
        gauge: play.gaugeState,
        fastCount: play.fastCount,
        slowCount: play.slowCount,
        lastJudge: play.lastJudge,
        lastJudgeUntil: play.lastJudgeUntil,
        lastJudgeAt: play.lastJudgeAt,
        judgeSides: play.judgeSideState,
      },
      ...(second !== undefined ? { second } : {}),
      stage,
      ...(stage === 'loading' ? { progress: this.play.loadProgress } : {}),
      seconds,
      chartText: play.engineFrame?.chartText,
      seekable: canSeekPlay(play),
      ...(bpm !== undefined ? { bpm } : {}),
      autoPlay: play.options.autoPlay === true,
      replay: play.options.replay !== undefined,
      heldLanes: play.pressedChannels,
      heldButtons: heldStartSelect(play),
      coverKeysHeld: heldCoverKeys(play),
      volumes: this.facts.volumes?.read() ?? play.audioVolumes,
      savesScore: this.facts.savesScore !== false && !play.practice,
      events,
      // Analysed only when a view reads it: only audio-reactive skins do, and the analysis (an FFT and the waveform,
      // every frame) is wasted on the rest and with effects off.
      get audio() {
        return play.audioAnalyzer?.sample(play.playClock()) ?? SILENT_AUDIO;
      },
      shown: play.shown,
      playfield,
    };
  }
}

/**
 * The host's score targets with the target the player picked (`PlayOptions.scoreTarget`) when the host names none: a
 * rank border, MAX, the next rank or a score rate (`rate`, in percent) for the play's note count, or a ranking
 * target once its score is known (`rankingEXScore`).
 */
export function resolveFixedScoreTargets(
  host: PlayFrame['scoreTargets'],
  scoreTarget: PlayOptions['scoreTarget'],
  totalNotes: number,
  extra: { readonly rate?: number; readonly rankingEXScore?: number | undefined } = {},
): PlayFrame['scoreTargets'] {
  if (host?.targetEXScore !== undefined) return host;
  const target = resolveScoreTarget(scoreTarget, {
    totalNotes,
    ...(extra.rate !== undefined ? { rate: extra.rate } : {}),
    ...(extra.rankingEXScore !== undefined ? { rankingEXScore: extra.rankingEXScore } : {}),
    ...(host?.bestEXScore !== undefined ? { bestEXScore: host.bestEXScore } : {}),
  });
  return target === undefined ? host : { ...host, targetEXScore: target.exScore, targetLabel: target.label };
}

/**
 * A frame's score targets: the host's (the best record's EX score), with a running ghost's pacemaker in place of the
 * target when it shows one. The host's object comes back as it is without one.
 */
export function resolveFrameScoreTargets(
  host: PlayFrame['scoreTargets'],
  ghost: Pick<GhostPresentation, 'scoreTarget'> | undefined,
  score: GhostPaceScore,
): PlayFrame['scoreTargets'] {
  const pacemaker = ghost?.scoreTarget?.(score);
  return pacemaker === undefined ? host : { ...host, ...pacemaker };
}

/** The 2P player of a two-player play as the frame has it. */
function secondPlayerOf({ secondPlayer }: Pick<PlaySession, 'secondPlayer'>): SecondPlayerStanding | undefined {
  if (secondPlayer === undefined) return undefined;
  const { playState: state, score, gauge } = secondPlayer;
  return { state, score, ...(gauge !== undefined ? { gauge } : {}) };
}

/** Where a play is: paused, ending (the lead-out and fade), loading its assets, in its intro, or playing. */
export function resolvePlayStage(
  play: Pick<PlaySession, 'paused' | 'exiting' | 'chartEnded' | 'assetsLoading' | 'isIntroPlaying'>,
): PlayStage {
  if (play.paused) return 'paused';
  if (play.exiting || play.chartEnded) return 'ending';
  if (play.assetsLoading) return 'loading';
  return play.isIntroPlaying() ? 'intro' : 'playing';
}
