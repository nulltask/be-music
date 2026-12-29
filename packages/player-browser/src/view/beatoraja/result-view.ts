/**
 * The beatoraja family's result screen: a beatoraja result skin (`header.type` 7, or the course-result skin for a course
 * run) drawn by `BeatorajaPlaySkinView`, its canvas fitted into the window. It reads the result session's `PlayResult`
 * directly through the scene mapping (`resolveBeatorajaResult*` of `@be-music/skin-beatoraja/scene`): the score, the
 * judgments and their timings, the gauge with its border and TOTAL, the rank, verdict and lamp ops, the graphs and the
 * course. The chart's note kinds, BPM graph and `#TOTAL` come from the chart as the play played it
 * (`ResultFrame.playChart`), the chart's own images from its files; beatoraja's scene timers are read off each frame.
 * The session times the screen from the skin's `input` and `fadeout` ({@link resolveBeatorajaResultTiming}). As on
 * beatoraja, the screen takes keys and no mouse clicks; a tap (a touch or a pen) presses on as Enter does, so a device
 * with no keyboard can leave it ({@link resolveBeatorajaResultPointerIntent}).
 */

import { buildBaseOpSet, type BeatorajaLuaRuntimeContext, type BeatorajaSkin } from '@be-music/skin-beatoraja';
import {
  beatorajaPlannedPlayStyle,
  beatorajaReplayButtonSlot,
  resolveBeatorajaResultReplayOps,
  resolveBeatorajaResultFloat,
  resolveBeatorajaResultGaugeGraph,
  resolveBeatorajaResultGaugePercent,
  resolveBeatorajaResultGaugeState,
  resolveBeatorajaResultGraphValue,
  resolveBeatorajaResultNumber,
  resolveBeatorajaResultOps,
  resolveBeatorajaResultText,
  resolveBMZIndex,
  resolveBMZNumber,
  resolveBMZOps,
  resolveBMZText,
  type BeatorajaJudgeStateTracker,
  type BeatorajaNoteBreakdown,
  type BeatorajaResultInput,
  type BMZFacts,
} from '@be-music/skin-beatoraja/scene';
import { resolveChartTotal } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveReplayRecordPolicy } from '@be-music/player-engine/records';
import {
  resolveLibraryChartPlayVariant,
  scrollCourseStages,
  type LibraryChart,
  type PlayOptions,
  type PlayResult,
  type ReplaySlotState,
} from '@be-music/player-scene-model';
import { isRulesetId, resolveGaugePickSource, type GaugeBorder } from '@be-music/player-engine/ruleset';
import { Point, type Container, type Renderer } from 'pixi.js';
import type { BeatorajaBPMGraph } from '../../chart/beatoraja/bpm-graph.ts';
import { changedModeGauges } from '../../chart/beatoraja/changed-mode-gauges.ts';
import { BeatorajaChartGraphs } from '../../chart/beatoraja/chart-graphs.ts';
import { computeBeatorajaNoteBreakdown } from '../../chart/beatoraja/note-counts.ts';
import { resolveShownChart } from '../../chart/main-bpm.ts';
import type { BeatorajaChartNoteDistribution } from '../../chart/beatoraja/note-distribution.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import type { BeatorajaKit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import { BMZButtons, NO_HELD_BUTTONS, skinPropertyOps, type HeldButtons } from './bmz-buttons.ts';
import { readBMZResultFacts } from './bmz-scene-facts.ts';
import { isGaugeRef, resolveBeatorajaOptionRef } from './option-refs.ts';
import { resolveResultAssignedLane } from './result-lanes.ts';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import { BeatorajaSkinLuaContext } from './skin-view/lua-context.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import { countTimingDistribution, type TimingDistribution } from './skin-view/timing-layout.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaSkinAudio } from '../../skin/beatoraja/audio.ts';
import type { IntentSink, ResultFrame, ResultIntent, ResultView, ResultViewTiming } from '../types.ts';
import {
  BeatorajaSkinStage,
  BeatorajaViewChartImages,
  beatorajaSceneNowMs,
  beatorajaChartTextOf,
  resolveBeatorajaFadeOutMs,
  resolveBeatorajaSceneTimers,
  resolveBeatorajaSkinTimingMs,
  resolveSkinCustomOffsets,
} from './scene-frame.ts';
import { FrameRate, readScreenClock, showsChartBGA } from './screen-clock.ts';
import { beatorajaHostChartText, beatorajaHostInputs, beatorajaRankingTimerOnScreen } from './host-inputs.ts';
import { beatorajaVolumeIntent, beatorajaVolumesOf } from './volumes.ts';
import { selectChartFacts } from './select/chart-facts.ts';

const log = logger('result');

/** When a beatoraja result screen takes input, for a skin without `input`: the 500 ms of `resultmain.lua`. */
export const BEATORAJA_RESULT_DEFAULT_INPUT_MS = 500;

/**
 * The result skin's timing: input opens after its `input` (500 ms without one) and holds back every key until then, as
 * beatoraja's `MusicResult` does; the first press leaves, with no steps to press through, after a fade-out over its
 * `fadeout` (500 ms without one). The screen does not move on by itself.
 */
export function resolveBeatorajaResultTiming(skin: Pick<BeatorajaSkin, 'input' | 'fadeout'>): ResultViewTiming {
  return {
    inputDelayMs: Math.max(0, resolveBeatorajaSkinTimingMs(skin.input, BEATORAJA_RESULT_DEFAULT_INPUT_MS)),
    fadeOutMs: resolveBeatorajaFadeOutMs(skin.fadeout),
    escapeWaitsForInput: true,
    skipsResultSteps: true,
  };
}

/**
 * What a pointer pressed on a beatoraja result screen asks for: a tap (a touch or a pen) presses on, as Enter does (the
 * session waits for input to open), so a phone or a tablet can leave the screen; a mouse click asks for nothing, as
 * beatoraja's `MusicResult.input` reads keys only.
 */
export function resolveBeatorajaResultPointerIntent(pointerType: string): ResultIntent | undefined {
  return pointerType === 'touch' || pointerType === 'pen' ? { type: 'continue' } : undefined;
}

/**
 * What the result skin reads of one result, worked out once per result ({@link readBeatorajaResult}): the ops at once,
 * each graph the first time a skin draws it.
 */
export interface BeatorajaResultReading {
  readonly result: PlayResult;
  readonly playChart: BeMusicJSON | undefined;
  /** What the host said of the player as the reading was made. */
  readonly player: BeatorajaResultPlayer;
  readonly input: BeatorajaResultInput;
  /** What bmz-player's own ids read. */
  readonly bmz: BMZFacts;
  /** The run's ops (rank, verdict, lamp, judgments, course stage) and those that compare it with the record before it. */
  readonly ops: readonly number[];
  /** bmz-player's own ops lit, which give way to the skin's options. */
  readonly bmzOps: readonly number[];
  /** The BPM graph of the chart as the play ran it; absent without the chart as played. */
  readonly bpmGraph: BeatorajaBPMGraph | undefined;
  /** The notes per second of the chart as played; absent without it. */
  readonly distribution: BeatorajaChartNoteDistribution | undefined;
  /** The judge graphs of the play; absent without the chart or the judgments (a course run's result has none). */
  readonly judgeStates: BeatorajaJudgeStateTracker | undefined;
  /** The judgments by how far off they were; absent without the judgments. */
  readonly timingDistribution: TimingDistribution | undefined;
}

/**
 * What a result skin reads of the player besides the result: the name, and the record before the play, which is
 * `previousBest` or, without one, the record of `chartFacts`.
 */
export type BeatorajaResultPlayer = Pick<ResultFrame, 'chartFacts' | 'previousBest' | 'playerName'>;

export interface BeatorajaResultViewOptions {
  /** The chart the result is of, whose images the view loads before its first frame. */
  readonly chart?: Pick<LibraryChart, 'chart' | 'chartPath'>;
  /** Where the chart's files are, for its `#STAGEFILE`, `#BACKBMP` and `#BANNER`; none load without one. */
  readonly source?: BrowserAssetSource;
  /** Where the skin's Lua sounds play (`main_state.audio_*`); they are silent without it. */
  readonly skinSounds?: BeatorajaSkinAudio;
}

/** The course stages a beatoraja skin lists at once: strings 150-159 name stages 1-10. */
const BEATORAJA_COURSE_STAGE_ROWS = 10;

/**
 * How a skin reads the result `readingOf` gives by beatoraja's property ids; every value is `undefined` before there is
 * one. `textsOf` is the result as the texts show it.
 */
function resultSkinResolvers(
  readingOf: () => BeatorajaResultReading | undefined,
  textsOf: (input: BeatorajaResultInput) => BeatorajaResultInput = (input) => input,
): Pick<
  BeatorajaPlaySkinViewOptions,
  | 'resolveRefValue'
  | 'resolveTextContent'
  | 'resolveNumberValue'
  | 'resolveGraphValue'
  | 'resolveSliderValue'
  | 'resolveFloatValue'
  | 'resolveGaugePercent'
  | 'resolveChangedModeGauges'
> {
  const read = <T>(resolve: (input: BeatorajaResultInput) => T): T | undefined => {
    const reading = readingOf();
    return reading !== undefined ? resolve(reading.input) : undefined;
  };
  return {
    resolveRefValue: (ref) => {
      const { result, playChart, input, bmz } = readingOf() ?? {};
      return (
        (input !== undefined && isGaugeRef(ref, 1) ? resolveBeatorajaResultGaugeState(input)?.mode : undefined) ??
        resolveBeatorajaOptionRef(ref, {
          ...(playChart !== undefined ? { chart: playChart } : {}),
          ...(result?.playOptions !== undefined ? { playOptions: result.playOptions } : {}),
          ...(result?.lamp !== undefined ? { lamp: result.lamp } : {}),
          // A result has a record to compare with always: beatoraja's is an empty one without a play before.
          ...(input !== undefined ? { previousLamp: input.previousBest?.lamp ?? 'NO_PLAY' } : {}),
        }) ??
        (result !== undefined ? resolveResultAssignedLane(ref, result) : undefined) ??
        (bmz !== undefined ? resolveBMZIndex(ref, bmz) : undefined) ??
        0
      );
    },
    resolveTextContent: (ref) =>
      resolveBMZText(ref, readingOf()?.bmz ?? {}) ?? read((input) => resolveBeatorajaResultText(ref, textsOf(input))),
    resolveNumberValue: (ref) =>
      read((input) => resolveBeatorajaResultNumber(ref, input)) ?? resolveBMZNumber(ref, readingOf()?.bmz ?? {}),
    resolveGraphValue: (type) => read((input) => resolveBeatorajaResultGraphValue(type, input)),
    // beatoraja's graphs and sliders share their types.
    resolveSliderValue: (type) => read((input) => resolveBeatorajaResultGraphValue(type, input)),
    resolveFloatValue: (id) => read((input) => resolveBeatorajaResultFloat(id, input)),
    resolveGaugePercent: () => read((input) => resolveBeatorajaResultGaugePercent(input)),
    resolveChangedModeGauges: () => {
      const result = readingOf()?.result;
      return result === undefined ? undefined : resultModeGauges(result);
    },
  };
}

/** The gauges of the mode a result's play ran in, when its replay tells that an option changed it. */
function resultModeGauges({
  replay,
  judgeRuleset,
}: Pick<PlayResult, 'replay' | 'judgeRuleset'>): readonly GaugeBorder[] | undefined {
  if (replay === undefined) return undefined;
  const ruleset = isRulesetId(judgeRuleset) ? judgeRuleset : 'lr2';
  const { sevenToNine, battle, gauge } = replay.play;
  return changedModeGauges(
    { sevenToNineApplied: sevenToNine?.applied, battleMode: battle?.mode },
    resolveGaugePickSource(gauge.p1, ruleset),
    replay.chart.laneMode,
  );
}

/** The result a skin is loaded for ({@link createBeatorajaResultLoadState}): what its {@link ResultFrame} will hold. */
export type BeatorajaResultLoadInput = Pick<
  ResultFrame,
  'result' | 'playChart' | 'chartFacts' | 'previousBest' | 'playerName' | 'volumes'
>;

/**
 * What `main_state` reads of the result while a result skin's Lua `main()` runs, for the `state` of
 * `createBeatorajaSkinLoadContext`. beatoraja loads the skin once the play is over and its score compared with the
 * record, so a skin can work out its layout from them (ovnz_blanket picks its rank images by the numbers and the rank
 * ops). It reads values only: no timer runs yet, and there is no event to start.
 */
export function createBeatorajaResultLoadState(load: BeatorajaResultLoadInput): BeatorajaLuaRuntimeContext {
  const reading = readBeatorajaResult(load.result, load.playChart, {}, load);
  Object.assign(reading.input, readScreenClock(new FrameRate()), { volumes: beatorajaVolumesOf(load.volumes) });
  const lua = new BeatorajaSkinLuaContext(resultSkinResolvers(() => reading));
  const {
    setTimer: _setTimer,
    eventExec: _eventExec,
    screenSize: _screenSize,
    ...state
  } = lua.buildLuaRuntimeContext({
    activeOps: new Set([...reading.ops, ...reading.bmzOps]),
    getTimerStart: () => undefined,
    resolveGaugeState: () => resolveBeatorajaResultGaugeState(reading.input),
    nowMs: 0,
  });
  return state;
}

/** The beatoraja result view. See the module comment. */
export class BeatorajaResultView implements ResultView {
  public readonly family = 'beatoraja' as const;
  public readonly timing: ResultViewTiming;
  private kit: BeatorajaKit;
  /** The player's custom offsets of the skin. */
  private offsets: ReturnType<typeof resolveSkinCustomOffsets>;
  private readonly options: BeatorajaResultViewOptions;
  private readonly stage: BeatorajaSkinStage;
  private readonly chartImages: BeatorajaViewChartImages;
  /** What the skin reads of the result being drawn; the skin view's resolvers read it. */
  private reading: BeatorajaResultReading | undefined;
  private baseOps: ReadonlySet<number> | undefined;
  private readonly propertyOps: ReadonlySet<number>;
  private activeOps: ReadonlySet<number> | undefined;
  /** The replay slots the active ops were lit for. */
  private replaySlotsKey = '';
  private host: PixiSceneHost | undefined;
  private emit: IntentSink<ResultIntent> | undefined;
  private disposed = false;
  private readonly frameRate = new FrameRate();
  /** START and SELECT, as the skin reads them. */
  private heldButtons: HeldButtons = NO_HELD_BUTTONS;
  private readonly buttons = new BMZButtons();
  /** How long the screen has shown, on its own clock: a long course run's stage list scrolls by it. */
  private sceneMs = 0;

  public constructor(kit: BeatorajaKit, options: BeatorajaResultViewOptions = {}) {
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.options = options;
    this.chartImages = new BeatorajaViewChartImages(options.chart, options.source);
    const { skin, textures, fonts } = kit.kit;
    this.propertyOps = skinPropertyOps(skin);
    this.timing = resolveBeatorajaResultTiming(skin);
    this.stage = new BeatorajaSkinStage(
      new BeatorajaPlaySkinView({
        skin,
        textures,
        ...resultSkinResolvers(
          () => this.reading,
          (input) => this.withScrolledStages(input),
        ),
        resolveFontFamily: fonts !== undefined ? (id) => fonts.family(id) : undefined,
        resolveFontKind: fonts !== undefined ? (id) => fonts.kind(id) : undefined,
        resolveBPMGraphData: () => this.reading?.bpmGraph,
        resolveNoteDistribution: () => this.reading?.distribution,
        resolveJudgeStateBuckets: (type) => this.reading?.judgeStates?.graph(type),
        resolveGaugeGraph: () =>
          this.reading !== undefined ? resolveBeatorajaResultGaugeGraph(this.reading.input) : undefined,
        resolveTimingDistribution: () => {
          const { timingDistribution: distribution, result } = this.reading ?? {};
          return distribution !== undefined ? { distribution, windows: result?.judgeWindows } : undefined;
        },
        chartImageProvider: (id) => this.chartImages.resolve(id),
        resolveHeldButtons: () => this.heldButtons,
        // The replay buttons (19, 316-318) save the play into their slot, as beatoraja's result does.
        onButtonAction: (act) => {
          const slot = beatorajaReplayButtonSlot(act);
          if (slot !== undefined) this.emit?.({ type: 'saveReplay', slot });
        },
        onSetRate: (id, value) => {
          const intent = beatorajaVolumeIntent(id, value);
          if (intent !== undefined) this.emit?.(intent);
        },
      }),
    );
  }

  public get root(): Container {
    return this.stage.root;
  }

  /**
   * Takes the player's settings for the skin; the next frame draws with them. A beatoraja skin is loaded with its
   * options, so another skin needs another view.
   */
  public updateKit(kit: BeatorajaKit): void {
    if (kit.kit.skin !== this.kit.kit.skin) {
      log.warn('a result view keeps its skin; ignoring a kit of another skin');
      return;
    }
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.baseOps = undefined;
    this.activeOps = undefined;
  }

  /**
   * Gets ready to draw on `host`, once the chart's images have loaded (on the first attach), so the first frame shows
   * them, then listens for taps on the canvas. Of a mouse's clicks only those on the skin's buttons and sliders count.
   */
  public async attach(host: PixiSceneHost, emit: IntentSink<ResultIntent>): Promise<void> {
    if (this.disposed) return;
    await this.chartImages.load();
    if (this.disposed) return;
    this.detach();
    this.host = host;
    this.emit = emit;
    host.app.canvas.addEventListener('pointerdown', this.handlePointerDown);
  }

  public detach(): void {
    this.host?.app.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.host = undefined;
    this.emit = undefined;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.detach();
    this.disposed = true;
    this.stage.dispose();
    this.chartImages.dispose();
  }

  public getStageInfo(): { container: Container; width: number; height: number } {
    return this.stage.getStageInfo();
  }

  public draw(frame: ResultFrame): void {
    const host = this.host;
    if (host === undefined || this.disposed) return;
    this.stage.fitTo(host);
    const reading = this.readingOf(frame);
    this.frameRate.tick(frame.clock.nowMs);
    Object.assign(reading.input, readScreenClock(this.frameRate), {
      ranking: frame.ranking,
      volumes: beatorajaVolumesOf(frame.volumes),
    });
    this.sceneMs = beatorajaSceneNowMs(frame.clock);
    const timers = resolveBeatorajaSceneTimers(frame, 'entry', 'result');
    this.heldButtons = frame.heldButtons ?? NO_HELD_BUTTONS;
    this.buttons.update(this.sceneMs, this.heldButtons);
    const ops = this.opsOf(reading, frame.replaySlots);
    const heldOps = [...this.buttons.ops].filter((op) => !this.propertyOps.has(op));
    const skinSounds = this.options.skinSounds;
    this.stage.view.update({
      activeOps: heldOps.length > 0 ? new Set([...ops, ...heldOps]) : ops,
      // A timer that has not started reads `undefined`, which hides what is gated on it (the fade-out's black overlay).
      getTimerStart: (timerId) =>
        timers.get(timerId) ??
        this.buttons.timerStart(timerId) ??
        beatorajaRankingTimerOnScreen(timerId, frame.ranking, 'result', frame.clock),
      // The gauge the play ended on, so `main_state.gauge_type()` and the gauge slab name it (a course's class gauge
      // included) instead of defaulting to NORMAL.
      resolveGaugeState: () => resolveBeatorajaResultGaugeState(reading.input),
      gaugeFillsUp: true,
      nowMs: beatorajaSceneNowMs(frame.clock),
      mousePosition: this.stage.pointer,
      input: this.stage.input,
      resolveOffset: (id) => this.offsets.get(id),
      audioPlay: skinSounds === undefined ? undefined : (path, volume) => skinSounds.play(path, volume),
      audioLoop: skinSounds === undefined ? undefined : (path, volume) => skinSounds.loop(path, volume),
      audioStop: skinSounds === undefined ? undefined : (path) => skinSounds.stop(path),
    });
  }

  /**
   * A tap presses on (the session waits for input to open), unless it lands on one of the skin's buttons or sliders,
   * which act on their own; a mouse click does nothing.
   */
  private readonly handlePointerDown = (event: PointerEvent): void => {
    const intent = resolveBeatorajaResultPointerIntent(event.pointerType);
    if (intent !== undefined && !this.isOverButton(event)) this.emit?.(intent);
  };

  /** Whether `event` lands on an `act` button or a slider's track, by Pixi's own hit test. */
  private isOverButton(event: PointerEvent): boolean {
    const events = (this.host?.app as { renderer?: Partial<Pick<Renderer, 'events'>> } | undefined)?.renderer?.events;
    if (events === undefined) return false;
    const point = new Point();
    events.mapPositionToPoint(point, event.clientX, event.clientY);
    const hit = events.rootBoundary.hitTest(point.x, point.y);
    return hit !== null && hit.eventMode === 'static' && hit.cursor === 'pointer';
  }

  /**
   * The result as its stage list shows now: a course run longer than the skin's ten stage rows scrolls through every
   * stage ({@link scrollCourseStages}).
   */
  private withScrolledStages(input: BeatorajaResultInput): BeatorajaResultInput {
    const course = input.result.course;
    if (course === undefined) return input;
    const shown = scrollCourseStages(course, this.sceneMs, BEATORAJA_COURSE_STAGE_ROWS);
    return shown === course ? input : { ...input, result: { ...input.result, course: shown } };
  }

  /** What the skin reads of the frame's result, worked out again only for another result, chart, player or record. */
  private readingOf(frame: ResultFrame): BeatorajaResultReading {
    const current = this.reading;
    if (
      current !== undefined &&
      current.result === frame.result &&
      current.playChart === frame.playChart &&
      current.player.chartFacts === frame.chartFacts &&
      current.player.previousBest === frame.previousBest &&
      current.player.playerName === frame.playerName
    ) {
      return current;
    }
    const reading = readBeatorajaResult(frame.result, frame.playChart, this.kit.kit.skin, frame);
    this.reading = reading;
    this.activeOps = undefined;
    return reading;
  }

  /**
   * The ops of the player's picks for the skin's options, the run's ops and its replay slots', kept until the result,
   * the record it is compared with, the kit or a slot changes.
   */
  private opsOf(
    reading: BeatorajaResultReading,
    replaySlots: readonly ReplaySlotState[] | undefined,
  ): ReadonlySet<number> {
    const slotsKey = replaySlots?.join(',') ?? '';
    if (slotsKey !== this.replaySlotsKey) {
      this.replaySlotsKey = slotsKey;
      this.activeOps = undefined;
    }
    this.baseOps ??= buildBaseOpSet(this.kit.kit.skinConfig?.option);
    this.activeOps ??= new Set([
      ...this.baseOps,
      ...reading.ops,
      ...reading.bmzOps.filter((op) => !this.propertyOps.has(op)),
      ...(replaySlots !== undefined ? resolveBeatorajaResultReplayOps(replaySlots) : []),
    ]);
    return this.activeOps;
  }
}

/** Whether the play could better the record's score: a practice could not, nor one with an assist on. */
function savesScore({ practice, replay }: PlayResult): boolean {
  return practice !== true && (replay === undefined || resolveReplayRecordPolicy(replay).updatesScore);
}

/** The BATTLE mode a result was played in: two players', the one its replay recorded, else the option's. */
function battleModeOf({ secondPlayer, replay, playOptions }: PlayResult): PlayOptions['battleMode'] | undefined {
  return secondPlayer !== undefined ? 'TWO-PLAYER' : (replay?.play.battle?.mode ?? playOptions?.battleMode);
}

/**
 * What a result skin reads of `result` (`BeatorajaResultInput`): the result itself, the record before it and the
 * target, the chart's `#TOTAL` and note kinds (counted the first time a skin asks) from the chart as played, the
 * library's facts of the chart, the play options, the player's name, the chart's song texts and the skin's own; with
 * the run's ops, the BPM graph and the timings as the timing distribution graph reads them. The BPM graph is that of
 * the chart as its scroll modifier left it, flat after REMOVE and with the drawn SCROLL values after ADD: beatoraja's
 * `BMSPlayer` puts the chart its modifiers rewrote into the song data, and the result screen's `SkinBPMGraph` reads it
 * from there. `player` is what the host says of the player: the name and the record from before the play, which the skin
 * compares the run with.
 */
export function readBeatorajaResult(
  result: PlayResult,
  playChart: BeMusicJSON | undefined,
  skin: Pick<BeatorajaSkin, 'name' | 'author'>,
  player: BeatorajaResultPlayer = {},
): BeatorajaResultReading {
  let breakdown: BeatorajaNoteBreakdown | undefined;
  const { chartPath } = result.chart;
  const { judgments, scrollModifier, scrollModifierTimeline } = result;
  const graphs = new BeatorajaChartGraphs(
    () => (playChart !== undefined ? resolveShownChart(playChart, chartPath) : undefined),
    { played: { scrollModifier, scrollModifierTimeline }, ...(judgments !== undefined ? { judgments } : {}) },
  );
  let timingDistribution: TimingDistribution | undefined;
  const chartEntry = beatorajaChartTextOf(result.chart);
  const { playOptions } = result;
  const { chartFacts, playerName } = player;
  const previousBest = player.previousBest ?? chartFacts?.record;
  const chartTotal = playChart === undefined ? undefined : resolveChartTotal(playChart).value;
  const hostInputs = beatorajaHostInputs(chartFacts, playerName);
  const input: BeatorajaResultInput = {
    result,
    ...hostInputs,
    facts: selectChartFacts(result.chart),
    playLevel: result.chart.playLevel,
    bpm: result.chart.bpm,
    ...(playOptions !== undefined
      ? { playConfig: playOptions, options: playOptions, bga: showsChartBGA(playOptions.bga, playOptions.autoPlay) }
      : {}),
    savesScore: savesScore(result),
    playStyle: beatorajaPlannedPlayStyle(resolveLibraryChartPlayVariant(result.chart), battleModeOf(result)),
    ...(result.judgeRuleset !== undefined ? { judgeRuleset: result.judgeRuleset } : {}),
    ...(previousBest !== undefined ? { previousBest } : {}),
    ...(result.target !== undefined ? { target: result.target } : {}),
    ...(playerName !== undefined ? { playerName } : {}),
    ...(chartTotal !== undefined ? { chartTotal } : {}),
    get breakdown(): BeatorajaNoteBreakdown | undefined {
      const { chart } = graphs;
      if (chart === undefined) return undefined;
      breakdown ??= computeBeatorajaNoteBreakdown(chart);
      return breakdown;
    },
    ...(chartEntry !== undefined ? { chart: { ...chartEntry, ...beatorajaHostChartText(chartFacts) } } : {}),
    skin: { name: skin.name, author: skin.author },
  };
  const bmz = readBMZResultFacts(result, { playChart, ...player });
  return {
    result,
    playChart,
    player: {
      chartFacts,
      playerName,
      previousBest: player.previousBest,
    },
    input,
    bmz,
    ops: resolveBeatorajaResultOps(input),
    bmzOps: resolveBMZOps(bmz),
    get bpmGraph(): BeatorajaBPMGraph | undefined {
      return graphs.bpmGraph;
    },
    get distribution(): BeatorajaChartNoteDistribution | undefined {
      return graphs.distribution;
    },
    get judgeStates(): BeatorajaJudgeStateTracker | undefined {
      return judgments !== undefined ? graphs.judgeStates : undefined;
    },
    get timingDistribution(): TimingDistribution | undefined {
      if (judgments === undefined) return undefined;
      // An autoplayed note has no offset: beatoraja's autoplay presses it on time.
      timingDistribution ??= countTimingDistribution(judgments.map(({ deltaMs = 0 }) => deltaMs));
      return timingDistribution;
    },
  };
}
