/**
 * The LR2 family's result screen: an LR2 result skin (`Result/*.lr2skin`, or the course-result skin for a course run)
 * drawn on its canvas, letterboxed into the window. It draws the result session's frames through the LR2 result state
 * (`resolveLR2ResultState`) and LR2's result timers, which it reads off each frame (`resolveLR2ResultTimers`), and
 * turns a click into a `continue` intent (a press on, as Enter); the session plays the jingle and steps the screen.
 */

import { resolveBeatorajaResultGaugeFill } from '@be-music/skin-beatoraja';
import {
  loadedLR2Skin,
  LR2_SKIN_INFORMATION_TYPE,
  type LR2DestinationRect,
  type LR2GaugeChartElement,
  type LR2GrooveGaugeElement,
  type LR2ScoreChartElement,
  type LR2Skin,
  type LR2SpecialGraphic,
} from '@be-music/skin-lr2';
import { LR2_TIMER } from '@be-music/skin-lr2/ids';
import {
  isLR2RedGauge,
  resolveLR2GraphReveal,
  resolveLR2ResultState,
  resolveLR2ResultTimers,
  showsLR2RankingCounts,
  type LR2ResultState,
} from '@be-music/skin-lr2/state';
import { scrollCourseStages, type ChartRanking, type PlayResult } from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord } from '@be-music/player-skin-sdk';
import { Color, Container, Graphics, type Texture } from 'pixi.js';
import type { BrowserAssetSource } from '../../collection/types.ts';
import type { LR2Kit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import {
  resolveDesignTextResolution,
  resolveScaledViewport,
  setDesignPixelRatio,
  setDesignTextResolution,
} from '../../stage/viewport.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { LR2DrawSlice } from '../../skin/lr2/draw-slice.ts';
import { listUsedLR2FontSlots, loadSkinBitmapFonts } from '../../skin/lr2/font-loader.ts';
import { drawLR2Cell, pickAnimatedCell, resolveLR2CellTexture } from '../../skin/lr2/render.ts';
import {
  listLR2SceneElements,
  toLR2SceneElements,
  type LR2SceneContext,
  type LR2SceneElement,
} from '../../skin/lr2/scene-elements.ts';
import {
  LR2ChartGraphicTextureStore,
  LR2SkinTextureStore,
  collectResultSkinTexturePaths,
} from '../../skin/lr2/scene-textures.ts';
import { LR2SkinText } from '../../skin/lr2/skin-text.ts';
import type { IntentSink, ResultFrame, ResultIntent, ResultView, ResultViewTiming } from '../types.ts';
import { layoutLR2ResultGraph, paceLR2ScoreGraph, type LR2ResultGraphInput } from './result-graph.ts';
import { LR2DialectCharts, listLR2DialectCharts } from './dialect-charts.ts';
import { ResultIds, withBeatorajaIds } from './dialect-state.ts';
import { renderBeatorajaGaugeElement } from './play-hud.ts';
import { releaseLR2FontSheets } from './scene-fonts.ts';
import { LR2FrameRate, lr2RankingTimerStart, lr2ResultRanking, lr2SceneInputs } from './scene-inputs.ts';

/** The course stages an LR2 skin lists at once: texts 150-154 and 160-164 name stages 1-5. */
const LR2_COURSE_STAGE_ROWS = 5;

const log = logger('result');

/** The window size assumed while the host's screen reads 0: LR2's 640x480. */
const FALLBACK_SCREEN_WIDTH = 640;
const FALLBACK_SCREEN_HEIGHT = 480;
const BG = new Color('#05070b');

/** The heights of a 1P / 2P gauge graph's two lines, by index: LR2 draws the gauge in two colours around 80 %. */
const LR2_GAUGE_BANDS = [
  { from: 0, below: 0.8 },
  { from: 0.8, below: Number.POSITIVE_INFINITY },
] as const;

/**
 * The result skin's timing, 0 for what it leaves out: input opens after the first column of its `#STARTINPUT`, a press
 * shows the record update the second column after the graphs, and one leaves the third column after that. The graphs
 * draw between the `start` and the `end` of the first 1P gauge graph, and the screen fades out over `#FADEOUT`.
 *
 * On a skin of beatoraja's dialect the graphs' timers start with the screen, and the second column only says whether
 * the record update waits for a press: with 0, or on a course's result, it shows at once.
 */
export function resolveLR2ResultTiming(
  skin: Pick<LR2Skin, 'timing' | 'gaugeCharts'> & Partial<Pick<LR2Skin, 'dialect' | 'informationType'>>,
): ResultViewTiming {
  const { startInput = 0, startInputRank = 0, startInputUpdate = 0, fadeOut = 0 } = skin.timing;
  if (skin.dialect === 'beatoraja') {
    return {
      inputDelayMs: Math.max(0, startInput),
      fadeOutMs: Math.max(0, fadeOut),
      graphs: { startMs: 0, endMs: 0 },
      showsUpdateWithGraphs: startInputRank === 0 || skin.informationType === LR2_SKIN_INFORMATION_TYPE.COURSE_RESULT,
    };
  }
  const graph = skin.gaugeCharts.find((chart) => chart.side === '1P' && chart.source.index === 0)?.source;
  return {
    inputDelayMs: Math.max(0, startInput),
    updateDelayMs: Math.max(0, startInputRank),
    leaveDelayMs: Math.max(0, startInputUpdate),
    fadeOutMs: Math.max(0, fadeOut),
    graphs: { startMs: graph?.start ?? 0, endMs: graph?.end ?? 0 },
  };
}

export interface LR2ResultViewOptions {
  /** Where the result's chart files are, for its `*STAGEFILE`, `*BANNER` and `*BACKBMP`; none load without one. */
  readonly source?: BrowserAssetSource;
}

/** What the elements of a result read on one frame. */
interface LR2ResultContext extends LR2SceneContext {
  readonly result: PlayResult;
  /** The best record the play met and its target ({@link lr2ResultComparison}). */
  readonly comparison: ReturnType<typeof lr2ResultComparison>;
  /** The play stands on the 2P side. */
  readonly flipped: boolean;
}

/** Whether `result` shows on the 2P side: the result skin's own say, and without one the play skin's. */
function isResultFlipped(skin: Pick<LR2Skin, 'scratchFlip'>, result: PlayResult): boolean {
  return skin.scratchFlip?.flipResult ?? result.flipResult === true;
}

/**
 * What `skin` compares a result with: the best record from before the play, and the target. A skin written for beatoraja
 * reads both on every result, as beatoraja does. One written for LR2 reads the record off the chart's facts, and a course
 * run has no one chart; a NONSTOP run is one play and has a play's target. What LR2 shows of a course's record and of a
 * target on a course's result is not documented, so its skins show no record there, and no target of an EXPERT / GRADE
 * course.
 */
export function lr2ResultComparison(
  skin: Pick<LR2Skin, 'dialect'>,
  { result, chartFacts, previousBest }: Pick<ResultFrame, 'result' | 'chartFacts' | 'previousBest'>,
): { readonly record?: BeMusicChartBestRecord; readonly target?: NonNullable<PlayResult['target']> } {
  const readsAsBeatoraja = skin.dialect === 'beatoraja';
  const record = (readsAsBeatoraja ? previousBest : undefined) ?? chartFacts?.record;
  const target = readsAsBeatoraja || result.run !== 'course' ? result.target : undefined;
  return { ...(record !== undefined ? { record } : {}), ...(target !== undefined ? { target } : {}) };
}

/**
 * What `skin` reads of the result `frame` shows: LR2's ids, and beatoraja's (`beatorajaIds`) over them for a skin of its
 * dialect.
 */
export function readLR2Result(
  frame: ResultFrame,
  skin: Pick<LR2Skin, 'customOps' | 'dialect' | 'numbers' | 'scratchFlip'>,
  frameRate: LR2FrameRate,
  beatorajaIds?: ResultIds,
): LR2ResultState {
  const { result } = frame;
  const state = resolveLR2ResultState({
    ...lr2SceneInputs(frame, frame.playChart ?? result.chart.chart, frameRate),
    ...lr2ResultRanking(frame.ranking),
    result,
    ...(result.playOptions !== undefined ? { options: result.playOptions } : {}),
    ...(frame.volumes !== undefined ? { volumes: frame.volumes } : {}),
    ...lr2ResultComparison(skin, frame),
    ...(result.gaugeTotal !== undefined ? { gaugeTotal: result.gaugeTotal } : {}),
    // A course run longer than LR2's five stage rows (texts 150-154) scrolls its stage list to show every stage.
    ...(result.course !== undefined
      ? {
          course: scrollCourseStages(result.course, frame.clock.nowMs - frame.clock.enteredAtMs, LR2_COURSE_STAGE_ROWS),
        }
      : {}),
    flipResult: isResultFlipped(skin, result),
    rankingCounts: showsLR2RankingCounts(skin),
    // The skin's own options: LITONE4-style result skins gate most of their chrome on them.
    customOps: skin.customOps,
  });
  return beatorajaIds !== undefined ? withBeatorajaIds(state, beatorajaIds.read(frame)) : state;
}

/** The LR2 result view. See the module comment. */
export class LR2ResultView implements ResultView {
  public readonly family = 'lr2' as const;
  public readonly root: Container = new Container();
  public readonly timing: ResultViewTiming;
  private readonly designRoot = new Container();
  private readonly viewportBackground = new Graphics();
  private readonly background = new Graphics();
  private readonly skinLayer = new Container();
  /** Keeps the skin's artwork out of the letterbox bars. */
  private readonly designClipMask = new Graphics();
  /** The sizes the static rects were last drawn at; Pixi rebuilds a `Graphics` on every redraw. */
  private cachedScreenWidth = -1;
  private cachedScreenHeight = -1;
  private cachedDesignWidth = -1;
  private cachedDesignHeight = -1;
  private readonly kit: LR2Kit;
  private readonly source: BrowserAssetSource | undefined;
  private readonly skinTextures = new LR2SkinTextureStore();
  private readonly chartGraphicTextures = new LR2ChartGraphicTextureStore();
  /** The skin's elements and graphs in the order it declares them. */
  private elements: readonly LR2SceneElement<LR2ResultContext>[] | undefined;
  /** The skin's sprites and texts, kept from one frame to the next. */
  private readonly skinSlice = new LR2DrawSlice(this.skinLayer);
  private readonly skinText: LR2SkinText;
  /** The frame being drawn: its clock and its running timers. */
  private nowMs = 0;
  /** The internet ranking the play was sent to, for the timers that follow it. */
  private ranking: ChartRanking | undefined;
  private timers: ReadonlyMap<number, number> = new Map();
  /** The graphs have drawn, or the player skipped them. */
  private graphsShown = false;
  private readonly frameRate = new LR2FrameRate();
  /** beatoraja's ids, for a skin of its LR2 dialect. */
  private readonly beatorajaIds: ResultIds | undefined;
  private readonly dialectCharts: LR2DialectCharts | undefined;
  private host: PixiSceneHost | undefined;
  private emit: IntentSink<ResultIntent> | undefined;
  private built = false;
  private disposed = false;

  public constructor(kit: LR2Kit, options: LR2ResultViewOptions = {}) {
    this.kit = kit;
    this.source = options.source;
    this.skinText = new LR2SkinText(kit.skin.systemFonts);
    if (kit.skin.dialect === 'beatoraja') {
      this.beatorajaIds = new ResultIds(kit.skin);
      this.dialectCharts = new LR2DialectCharts(this.beatorajaIds.charts);
    }
    this.timing = resolveLR2ResultTiming(kit.skin);
  }

  /** An LR2 kit carries nothing but its skin, which the view keeps: another skin needs another view. */
  public updateKit(kit: LR2Kit): void {
    if (loadedLR2Skin(kit.skin) !== loadedLR2Skin(this.kit.skin))
      log.warn('a result view keeps its skin; ignoring a kit of another skin');
  }

  /**
   * Builds the scene graph and starts loading the skin's images and bitmap fonts on the first attach, then listens for
   * clicks on the canvas.
   */
  public attach(host: PixiSceneHost, emit: IntentSink<ResultIntent>): void {
    if (this.disposed) return;
    if (!this.built) {
      this.build();
      void this.loadSkinTextures();
      void this.loadBitmapFonts();
    }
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
    const host = this.host;
    this.detach();
    this.disposed = true;
    this.root.parent?.removeChild(this.root);
    this.skinSlice.destroy();
    releaseLR2FontSheets(host, this.skinText.fonts);
    this.skinText.clear();
    this.dialectCharts?.destroy();
    try {
      this.skinTextures.dispose();
      this.chartGraphicTextures.dispose();
    } catch (error) {
      log.warn('texture cleanup threw', error);
    }
    try {
      this.root.destroy({ children: true, context: true });
    } catch (error) {
      log.warn('root.destroy threw', error);
    }
  }

  public draw(frame: ResultFrame): void {
    const host = this.host;
    if (host === undefined || this.disposed) return;
    this.nowMs = frame.clock.nowMs;
    this.ranking = frame.ranking;
    this.timers = resolveLR2ResultTimers(frame);
    this.graphsShown = frame.graphShownAtMs !== undefined;
    const skin = this.kit.skin;
    const screenWidth = host.app.screen.width || FALLBACK_SCREEN_WIDTH;
    const screenHeight = host.app.screen.height || FALLBACK_SCREEN_HEIGHT;
    const designWidth = skin.width;
    const designHeight = skin.height;
    const viewport = resolveScaledViewport(screenWidth, screenHeight, designWidth, designHeight);
    setDesignTextResolution(
      resolveDesignTextResolution(
        Math.max(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale),
        host.app.renderer.resolution,
      ),
    );
    setDesignPixelRatio(
      Math.max(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale) * host.app.renderer.resolution,
    );
    if (this.cachedScreenWidth !== screenWidth || this.cachedScreenHeight !== screenHeight) {
      this.viewportBackground.clear().rect(0, 0, screenWidth, screenHeight).fill(BG);
      this.cachedScreenWidth = screenWidth;
      this.cachedScreenHeight = screenHeight;
    }
    this.designRoot.position.set(viewport.x, viewport.y);
    this.designRoot.scale.set(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale);
    host.setStageOrientation('landscape');
    if (this.cachedDesignWidth !== designWidth || this.cachedDesignHeight !== designHeight) {
      this.designClipMask.clear().rect(0, 0, designWidth, designHeight).fill(0xffffff);
      this.background.clear().rect(0, 0, designWidth, designHeight).fill(BG);
      this.cachedDesignWidth = designWidth;
      this.cachedDesignHeight = designHeight;
    }
    this.drawSkin(
      frame,
      isResultFlipped(skin, frame.result),
      readLR2Result(frame, skin, this.frameRate, this.beatorajaIds),
    );
  }

  /** Builds the scene graph under {@link root}, once. */
  private build(): void {
    this.built = true;
    this.root.label = 'result/scene';
    this.designRoot.label = 'result/root';
    this.viewportBackground.label = 'result/viewport-bg';
    this.background.label = 'result/background';
    this.skinLayer.label = 'result/skin';
    this.designClipMask.label = 'result/design-clip';
    this.root.addChild(this.viewportBackground, this.designRoot);
    this.designRoot.addChild(this.background, this.skinLayer, this.designClipMask);
    this.designRoot.mask = this.designClipMask;
  }

  private async loadSkinTextures(): Promise<void> {
    const skin = this.kit.skin;
    await this.skinTextures.preload(skin, collectResultSkinTexturePaths(skin), () => !this.disposed);
  }

  private async loadBitmapFonts(): Promise<void> {
    const skin = this.kit.skin;
    if (skin.lr2FontPaths.length === 0) return;
    const loaded = await loadSkinBitmapFonts(skin.lr2FontPaths, skin.files, listUsedLR2FontSlots(skin));
    if (this.disposed) releaseLR2FontSheets(this.host, loaded);
    else this.skinText.fonts = loaded;
  }

  /**
   * Draws the skin's elements and graphs in the order it declares them, as LR2 does (a later line paints on top): the
   * stock result skin declares its high-score panel after the score numbers and the graphs, and the panel has to cover
   * them once timer 152 shows it.
   */
  private drawSkin(frame: ResultFrame, flipped: boolean, state: LR2ResultState): void {
    const { skin } = this.kit;
    const { result } = frame;
    this.elements ??= listLR2SceneElements<LR2ResultContext>(skin, [
      ...toLR2SceneElements<LR2ResultContext, LR2GaugeChartElement>(skin.gaugeCharts, (ctx, slice, chart, dst) => {
        this.drawGaugeChart(ctx, slice, chart, dst);
      }),
      ...toLR2SceneElements<LR2ResultContext, LR2ScoreChartElement>(skin.scoreCharts, (ctx, slice, chart, dst) => {
        this.drawScoreChart(ctx, slice, chart, dst);
      }),
      ...listLR2DialectCharts<LR2ResultContext>(skin, () => this.dialectCharts),
      // beatoraja's gauge shows the final gauge here.
      ...(skin.dialect === 'beatoraja'
        ? toLR2SceneElements<LR2ResultContext, LR2GrooveGaugeElement>(skin.grooveGauges, (ctx, slice, gauge, dst) => {
            this.drawBeatorajaGauge(ctx, slice, gauge, dst);
          })
        : []),
    ]);
    const context: LR2ResultContext = {
      skin,
      result,
      comparison: lr2ResultComparison(skin, frame),
      flipped,
      state,
      textures: this.skinTextures.asReadonlyMap(),
      text: this.skinText,
      elapsedSinceTimer: this.elapsedSinceTimer,
      timerActive: this.timerActive,
      resolveSpecialGraphicTexture: (path) => this.chartGraphicTexture(result, path),
    };
    this.skinText.begin();
    this.skinSlice.begin();
    for (const element of this.elements) element.draw(context, this.skinSlice);
    this.skinSlice.end();
  }

  /** The final gauge on a skin of beatoraja's dialect, filling up over the time its columns 17 and 18 give. */
  private drawBeatorajaGauge(
    ctx: LR2ResultContext,
    slice: LR2DrawSlice,
    element: LR2GrooveGaugeElement,
    dst: LR2DestinationRect,
  ): void {
    const { beatoraja: gauge, source } = element;
    const state = this.beatorajaIds?.gauge;
    if (gauge === undefined || state === undefined) return;
    const clockMs = this.elapsedSinceTimer(LR2_TIMER.SCENE_START);
    const rise = { starttime: gauge.riseStartMs, endtime: gauge.riseEndMs };
    const shown = resolveBeatorajaResultGaugeFill(rise, state, clockMs);
    const elapsedMs = ctx.elapsedSinceTimer(source.timer);
    renderBeatorajaGaugeElement(slice, element, gauge, shown, ctx.textures, dst, {
      elapsedMs,
      clockMs,
    });
  }

  /**
   * One `#SRC_GAUGECHART_*` line. The two lines of a side share its gauge: index 0 draws it below 80 % and index 1 from
   * there on, or all of it on a survival gauge and in a course. The 1P side draws the play and the 2P one the second
   * player; a flipped result swaps them, and without a second player only the side with the play draws.
   */
  private drawGaugeChart(
    ctx: LR2ResultContext,
    slice: LR2DrawSlice,
    chart: LR2GaugeChartElement,
    dst: LR2DestinationRect,
  ): void {
    const { result, flipped } = ctx;
    const shown = (chart.side === '2P') === flipped ? result : result.secondPlayer;
    if (shown === undefined) return;
    const { index } = chart.source;
    if (index !== 0 && index !== 1) return;
    const single = result.course !== undefined || isLR2RedGauge(shown.gaugeType ?? 'GROOVE');
    if (single && index === 0) return;
    this.drawChart(ctx, slice, chart, dst, {
      points: shown.gaugeHistory.map((sample) => ({ x: sample.progress, y: sample.value / 100 })),
      ...(single ? {} : { band: LR2_GAUGE_BANDS[index] }),
      label: `gaugechart[${chart.side}/idx=${index}]`,
    });
  }

  /**
   * One `#SRC_SCORECHART` line, over the highest EX score: this play (index 0), and the paces of the best record it met
   * (1) and of its target (2), which lie on the ground without one.
   */
  private drawScoreChart(
    ctx: LR2ResultContext,
    slice: LR2DrawSlice,
    chart: LR2ScoreChartElement,
    dst: LR2DestinationRect,
  ): void {
    const { result, comparison } = ctx;
    const { index } = chart.source;
    const exMax = result.score.total * 2;
    if (exMax <= 0) return;
    this.drawChart(ctx, slice, chart, dst, {
      points:
        index === 0
          ? result.scoreHistory.map((sample) => ({ x: sample.progress, y: sample.exScore / exMax }))
          : paceLR2ScoreGraph(
              result.scoreHistory,
              (index === 1 ? comparison.record : comparison.target)?.exScore ?? 0,
              exMax,
            ),
      label: `scorechart[idx=${index}]`,
    });
  }

  /** Paints a graph with its source's cell; see {@link layoutLR2ResultGraph}. */
  private drawChart(
    ctx: LR2ResultContext,
    slice: LR2DrawSlice,
    chart: LR2ScoreChartElement,
    dst: LR2DestinationRect,
    graph: Pick<LR2ResultGraphInput, 'points' | 'band'> & { readonly label: string },
  ): void {
    const { source } = chart;
    const texture = ctx.textures.get(source.imagePath);
    if (texture === undefined) return;
    const cell = pickAnimatedCell(source, ctx.elapsedSinceTimer(source.timer), texture);
    const picture = resolveLR2CellTexture(source.imagePath, texture, cell);
    // A skipped graph shows all of itself at once.
    const reveal = this.graphsShown
      ? 1
      : resolveLR2GraphReveal(this.elapsedSinceTimer(LR2_TIMER.SCENE_START), source.start, source.end);
    const runs = layoutLR2ResultGraph({
      points: graph.points,
      ...(graph.band !== undefined ? { band: graph.band } : {}),
      cell: dst,
      fieldWidth: source.fieldWidth,
      fieldHeight: source.fieldHeight,
      reveal,
    });
    for (const run of runs) {
      drawLR2Cell(slice, picture, { x: run.x, y: run.y, w: run.width, h: run.height }, dst, graph.label);
    }
  }

  /** How long `timer` has run on the frame's clock; 0 before it starts, which holds an element at its first keyframe. */
  private readonly elapsedSinceTimer = (timer: number): number => {
    const startedAt = this.timers.get(timer) ?? this.rankingTimerStart(timer);
    return startedAt === undefined ? 0 : Math.max(0, this.nowMs - startedAt);
  };

  /** Whether `timer` runs on the frame: timer 0 always does; an element on a timer that has not started stays hidden. */
  private readonly timerActive = (timer: number): boolean =>
    timer === LR2_TIMER.SCENE_START || this.timers.has(timer) || this.rankingTimerStart(timer) !== undefined;

  /** When a timer that follows the internet ranking the play was sent to began. */
  private rankingTimerStart(timer: number): number | undefined {
    return lr2RankingTimerStart(timer, this.ranking, 'result', this.kit.skin.dialect);
  }

  /**
   * The texture of one of LR2's chart-bound images (`*BANNER`, `*STAGEFILE`, `*BACKBMP`) for the chart just played; the
   * first miss starts loading it, and a later frame draws it.
   */
  private chartGraphicTexture(result: PlayResult, path: LR2SpecialGraphic): Texture | undefined {
    return this.chartGraphicTextures.resolveFromSource(this.source, result.chart, path, () => undefined);
  }

  private readonly handlePointerDown = (): void => {
    this.emit?.({ type: 'continue' });
  };
}
