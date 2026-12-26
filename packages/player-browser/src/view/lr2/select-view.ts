import { LR2_GAUGE_TYPES, gaugePickType } from '@be-music/player-engine/ruleset';
/**
 * The LR2 family's select view: an LR2 select skin's `#SRC_*` / `#DST_*` elements and its bar list (`select-bars.ts`),
 * drawn in the order the skin declares them, over the select session's frames.
 * The skin's ops, numbers, texts, button cells and sliders come from `resolveLR2SelectState`, its buttons' actions from
 * `resolveLR2SelectButton` / `resolveLR2CourseMakerAction`, and its timers from `resolveLR2SelectTimers`, started by
 * what the frames report (the screen's entry, cursor moves, option panels, the course being made). The LR2 ids stay in
 * this view: the session sees intents.
 */

import type { BeMusicSelectLayout } from '@be-music/player-skin-sdk';
import { Color, Container, Graphics, type Sprite, type Texture } from 'pixi.js';
import {
  loadedLR2Skin,
  type LR2ButtonElement,
  type LR2DestinationRect,
  type LR2ImageRect,
  type LR2OnMouseElement,
  type LR2Skin,
  type LR2SliderElement,
  type LR2SpecialGraphic,
} from '@be-music/skin-lr2';
import { LR2_TEXT, LR2_TIMER } from '@be-music/skin-lr2/ids';
import {
  resolveLR2CourseMakerAction,
  resolveLR2ListSlider,
  resolveLR2SliderChange,
  resolveLR2SliderGrip,
  LR2_BATTLE_CYCLE,
  LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE,
  stepLR2JudgeTiming,
  stepLR2LaneOption,
  resolveLR2SelectButton,
  resolveLR2SelectState,
  resolveLR2SelectTimers,
  type LR2SelectState,
  type LR2TimerUpdate,
} from '@be-music/skin-lr2/state';
import { HS_FIX_CYCLE, nextChoice, type LibraryChart, type LibraryEntry } from '@be-music/player-scene-model';
import type { BrowserChartCollection } from '../../collection/types.ts';
import { COURSE_NAME_PROMPT } from '../../collection/course-maker.ts';
import { resolveSceneChartFacts, type SceneChartFacts } from '../../collection/chart-facts.ts';
import { resolveChartBPMRange } from '../../chart/bpm-range.ts';
import type { LR2Kit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import {
  designRectToCanvas,
  resolveDesignTextResolution,
  resolveScaledViewport,
  setDesignPixelRatio,
  setDesignTextResolution,
  type ScaledViewport,
} from '../../stage/viewport.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { PerfTracker } from '../shared/perf.ts';
import { disposeChildren } from '../../stage/pixi-utils.ts';
import type { LR2LoadedFont } from '../../skin/lr2/bitmap-text.ts';
import { loadSkinBitmapFonts } from '../../skin/lr2/font-loader.ts';
import type { LR2DestinationElement } from '../../skin/lr2/keyframes.ts';
import { createLR2CellSprite, normalizeRect, pickAnimatedCell, resolveLR2CellTexture } from '../../skin/lr2/render.ts';
import {
  listLR2SceneElements,
  resolveLR2SceneDestination,
  toLR2SceneElements,
  type LR2SceneElement,
} from '../../skin/lr2/scene-elements.ts';
import {
  collectSelectSkinTexturePaths,
  LR2ChartGraphicTextureStore,
  LR2SkinTextureStore,
} from '../../skin/lr2/scene-textures.ts';
import { renderEmptyStateHint } from '../built-in/select-empty-hint.ts';
import { SelectReadmeDialog } from '../shared/readme-dialog.ts';
import { SelectPointer, type SelectDesignSize, type SelectPointerContext } from '../shared/select-pointer.ts';
import type { IntentSink, SelectFrame, SelectIntent, SelectView } from '../types.ts';
import { LR2DialectCharts, listLR2DialectCharts } from './dialect-charts.ts';
import { beatorajaButtonIntents, SelectIds, withBeatorajaIds } from './dialect-state.ts';
import { LR2FrameRate, lr2ClockNow } from './scene-inputs.ts';
import {
  evaluateLR2BarSlot,
  listLR2SelectBarElements,
  resolveLR2SelectBars,
  type LR2SelectBar,
  type LR2SelectBarsContext,
} from './select-bars.ts';

/**
 * The song-list window a pulled list settles by: the geometry of the built-in select list the LR2 select has always
 * used (on the 16:9 stage). The skin's own slots still place the bars.
 */
const LR2_SELECT_LIST_LAYOUT: BeMusicSelectLayout = { listX: 320, listTop: 60, listBottomInset: 26, rowHeight: 28 };

const log = logger('select');

const BG = new Color('#050912');

/** How long LR2 shows the skin's mouse cursor after the pointer last moved, and how long it then fades. */
const MOUSE_CURSOR_SHOWN_MS = 10_000;
const MOUSE_CURSOR_FADE_MS = 500;

/** What the select elements read on one frame. */
interface LR2SelectContext extends LR2SelectBarsContext {
  readonly state: LR2SelectState;
  /** The pointer in design pixels, while it is on the canvas. */
  readonly pointer: { readonly x: number; readonly y: number } | undefined;
  /** The opacity of the skin's mouse cursor. */
  readonly mouseCursorAlpha: number;
}

const NO_ENTRIES: readonly LibraryEntry[] = [];
const EMPTY_LIBRARY: BrowserChartCollection = { sources: [], charts: [], errors: [] };

/** The LR2 select view. See the module comment. */
export class LR2SelectView implements SelectView {
  public readonly family = 'lr2' as const;
  /** An LR2 skin has no launch outro: a started chart is handed on at once. */
  public readonly launchOutroMs = 0;
  /** The viewport background and the letterboxed design canvas. */
  public readonly root: Container = new Container();
  private readonly designRoot = new Container();
  /** Clips the design canvas, so an element sliding in from off-canvas (`#DST_BAR_BODY_OFF`) is cut at its edge. */
  private readonly designClipMask = new Graphics();
  private readonly viewportBackground = new Graphics();
  private readonly background = new Graphics();
  /** The skin's elements and its bar list. Cleared every frame. */
  private readonly skinLayer: Container = new Container();
  private readonly readme: SelectReadmeDialog = new SelectReadmeDialog();
  private readonly pointer: SelectPointer;
  /** Per-frame timing, logged every second with `?perf` or `globalThis.__BE_MUSIC_PERF__ = true`. */
  private readonly perf: PerfTracker = new PerfTracker('select');
  private kit: LR2Kit;
  private host: PixiSceneHost | undefined;
  private emit: IntentSink<SelectIntent> | undefined;
  private attached = false;
  private built = false;
  private disposed = false;
  /** The last frame drawn: what the hit tests and the pointer read between frames. */
  private frame: SelectFrame | undefined;
  /** The frame clock now, while a frame draws. */
  private nowMs = 0;
  /** When the screen was entered, on the frame clock: timer 0 counts from it and timer 1 after `#STARTINPUT`. */
  private enteredAtMs = Number.NaN;
  /**
   * When each LR2 timer the screen drives last started, on the frame clock: 0 at the entry, 10-13 on cursor moves,
   * 21-29 / 31-39 as the option panels open and close, 15 / 16 as the text file does, 17 / 18 as a course starts and
   * stops being made. A missing one
   * has not started (elapsed 0, inactive); starting one again replays the keyframes anchored to it.
   */
  private readonly timerStartedAt = new Map<number, number>();
  /** Whether a course was being made at the last frame, to start timer 17 / 18 as making starts and ends. */
  private makingCourse = false;
  /** Whether the text file was shown at the last frame, to start timer 15 / 16 as it opens and closes. */
  private readingText = false;
  private readonly frameRate = new LR2FrameRate();
  /** beatoraja's ids, for a skin of its LR2 dialect. */
  private beatorajaIds: SelectIds | undefined;
  private dialectCharts: LR2DialectCharts | undefined;
  /** What {@link chartFacts} resolved last, and what for: the frames of one revision show the same. */
  private chartFactsCache:
    | { readonly chart: LibraryChart; readonly revision: number; readonly facts: SceneChartFacts }
    | undefined;
  /**
   * How far the bar list still is from the cursor after a move, in bars: the bars stay where they were (`+1` for a step
   * down) and ease to their places over a few frames.
   */
  private listScrollOffset = 0;
  private lastScrollUpdate = 0;
  /** The slider the pointer holds. */
  private heldSlider: LR2SliderElement | undefined;
  /** How far from the cursor a dragged list slider holds the list. */
  private draggedListOffset: number | undefined;
  private cachedScreenWidth = -1;
  private cachedScreenHeight = -1;
  private cachedDesignWidth = -1;
  private cachedDesignHeight = -1;
  /** The viewport of the last frame, to place the search box on the page. */
  private lastViewport: ScaledViewport | undefined;
  /** The pointer in design pixels, `-1` while it is off the canvas (`#SRC_ONMOUSE`, `#SRC_MOUSECURSOR`). */
  private mouseX = -1;
  private mouseY = -1;
  /** When the pointer last moved, on the frame clock. */
  private mouseMovedAt = Number.NEGATIVE_INFINITY;
  /** The skin's elements and bar list in the order it declares them, built once per skin. */
  private elements: readonly LR2SceneElement<LR2SelectContext>[] | undefined;
  /** The skin's images, loaded on the first attach; a frame skips what is still loading. */
  private readonly skinTextures = new LR2SkinTextureStore();
  /** The skin's `#LR2FONT` fonts by index, once loaded; text draws with a system font until then. */
  private bitmapFonts: Map<number, LR2LoadedFont> = new Map();
  /** The focused chart's STAGEFILE / BACKBMP / BANNER (`#SRC_IMAGE` gr 100-102), by chart. */
  private readonly chartGraphicTextures = new LR2ChartGraphicTextureStore();

  public constructor(kit: LR2Kit) {
    this.kit = kit;
    this.pointer = new SelectPointer(LR2SelectView.createPointerContext(this));
  }

  /** Whether the view draws `skin`, whatever state it was read for. */
  public drawsSkin(skin: LR2Skin): boolean {
    return loadedLR2Skin(skin) === loadedLR2Skin(this.kit.skin);
  }

  /** Takes another LR2 select skin: its images and fonts load again, and the next frame draws with it. */
  public updateKit(kit: LR2Kit): void {
    if (kit.skin === this.kit.skin) return;
    this.kit = kit;
    this.skinTextures.clear();
    this.bitmapFonts = new Map();
    this.elements = undefined;
    this.beatorajaIds = undefined;
    this.dialectCharts?.destroy();
    this.dialectCharts = undefined;
    if (this.built) this.loadSkin(kit.skin);
  }

  public attach(host: PixiSceneHost, emit: IntentSink<SelectIntent>): void {
    if (this.disposed) return;
    this.host = host;
    this.emit = emit;
    if (!this.built) {
      this.build();
      this.loadSkin(this.kit.skin);
    }
    const canvas = host.app.canvas;
    canvas.addEventListener('pointerdown', this.pointer.handlePointerDown);
    canvas.addEventListener('pointermove', this.pointer.handlePointerMove);
    canvas.addEventListener('pointerleave', this.pointer.handlePointerLeave);
    canvas.addEventListener('pointerup', this.pointer.handlePointerUp);
    canvas.addEventListener('pointercancel', this.pointer.handlePointerCancel);
    // `passive: false`, so a wheel over the list does not also scroll the page under it.
    canvas.addEventListener('wheel', this.pointer.handleWheel, { passive: false });
    // Left over from before the screen last left: a slide that would decay over minutes, a wheel throttle.
    this.listScrollOffset = 0;
    this.lastScrollUpdate = 0;
    this.pointer.lastWheelMoveAt = Number.NEGATIVE_INFINITY;
    this.readme.attach(
      () => host.domRoot,
      () => this.emit?.({ type: 'readtext' }),
      (index) => this.emit?.({ type: 'readtext-tab', index }),
    );
    this.attached = true;
  }

  public detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.pointer.fling = undefined;
    this.heldSlider = undefined;
    this.draggedListOffset = undefined;
    const canvas = this.host?.app.canvas;
    if (canvas !== undefined) {
      canvas.removeEventListener('pointerdown', this.pointer.handlePointerDown);
      canvas.removeEventListener('pointermove', this.pointer.handlePointerMove);
      canvas.removeEventListener('pointerleave', this.pointer.handlePointerLeave);
      canvas.removeEventListener('pointerup', this.pointer.handlePointerUp);
      canvas.removeEventListener('pointercancel', this.pointer.handlePointerCancel);
      canvas.removeEventListener('wheel', this.pointer.handleWheel);
    }
    this.readme.detach();
    this.emit = undefined;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.detach();
    this.disposed = true;
    this.root.parent?.removeChild(this.root);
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
    this.host = undefined;
  }

  public draw(frame: SelectFrame): void {
    if (this.disposed || this.host === undefined) return;
    this.frame = frame;
    this.nowMs = frame.clock.nowMs;
    if (frame.clock.enteredAtMs !== this.enteredAtMs) this.startScene(frame.clock.enteredAtMs);
    for (const event of frame.events) {
      if (event.kind === 'browse') {
        const { event: browse } = event;
        // A cursor move slides the list by its step; a folder opened slides it one bar down, one closed one bar up.
        const delta =
          browse.kind === 'cursor'
            ? browse.delta
            : browse.kind === 'folder-opened'
              ? 1
              : browse.kind === 'folder-closed'
                ? -1
                : 0;
        if (delta !== 0) this.noteCursorChange(delta, event.atMs);
      } else if (event.kind === 'panel') {
        this.applyLR2Timers(
          resolveLR2SelectTimers({ kind: 'panel', panel: event.panel, open: event.open, at: event.atMs }),
        );
      } else {
        this.readme.scrollBy(event.delta);
      }
    }
    if (this.draggedListOffset !== undefined) {
      // The list stands where the slider is held, and eases to the cursor's bar once it is let go.
      this.listScrollOffset = this.draggedListOffset;
      if (this.heldSlider === undefined) this.draggedListOffset = undefined;
    }
    this.readme.show(frame.readText);
    this.perf.beginTick();
    this.pointer.advanceFling(this.nowMs);
    this.pointer.settleListPull(this.nowMs);
    this.perf.time('render', () => this.render(frame));
    const report = this.perf.endFrame(() => ({
      skin: this.skinLayer.children.length,
      charts: frame.library.charts.length,
    }));
    if (report) log.debug('perf', report);
  }

  /** The skin's search box on the canvas, in CSS pixels, or `undefined` when it has none (or nothing is drawn yet). */
  public searchFieldRect(): { x: number; y: number; width: number; height: number } | undefined {
    const rect = this.designSearchFieldRect();
    const viewport = this.lastViewport;
    if (rect === undefined || viewport === undefined) return undefined;
    return designRectToCanvas(rect, viewport);
  }

  /** The skin's design canvas and its size, for screenshots. */
  public getStageInfo(): { container: Container; width: number; height: number } {
    return { container: this.designRoot, width: this.kit.skin.width, height: this.kit.skin.height };
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // The frame
  // ---------------------------------------------------------------------------------------------------------------------

  private get entries(): readonly LibraryEntry[] {
    return this.frame?.entries ?? NO_ENTRIES;
  }

  private get cursor(): number {
    return this.frame?.cursor ?? 0;
  }

  private get library(): BrowserChartCollection {
    return this.frame?.library ?? EMPTY_LIBRARY;
  }

  private focusedChart(): LibraryChart | undefined {
    const entry = this.entries[this.cursor];
    return entry?.kind === 'chart' ? entry.chart : undefined;
  }

  private focusedCourse(): Extract<LibraryEntry, { kind: 'course' }>['course'] | undefined {
    const entry = this.entries[this.cursor];
    return entry?.kind === 'course' ? entry.course : undefined;
  }

  /**
   * Whether an element gated on `panel` draws, as LR2 gates them: `0` always, `-1` while no option panel is open, `1`-`9`
   * while that one is. An arrow, so it can be handed to the free helpers.
   */
  private readonly isPanelOpen = (panel: number): boolean => {
    if (panel === 0) return true;
    const open = this.frame?.panel;
    return panel === -1 ? open === undefined : open === panel;
  };

  /** Builds the scene graph under {@link root}, on the first attach. */
  private build(): void {
    this.built = true;
    this.root.label = 'select/scene';
    this.designRoot.label = 'select/root';
    this.viewportBackground.label = 'select/viewport-bg';
    this.background.label = 'select/background';
    this.skinLayer.label = 'select/skin';
    this.designClipMask.label = 'select/design-clip';
    this.root.addChild(this.viewportBackground, this.designRoot);
    this.designRoot.addChild(this.background, this.skinLayer, this.designClipMask);
    this.designRoot.mask = this.designClipMask;
  }

  /** Lays the design canvas into the screen and draws the skin's frame over the session's frame. */
  private render(frame: SelectFrame): void {
    const host = this.host!;
    const app = host.app;
    const skin = this.kit.skin;
    const screenWidth = app.screen.width || app.canvas.parentElement?.clientWidth || skin.width;
    const screenHeight = app.screen.height || app.canvas.parentElement?.clientHeight || skin.height;
    const viewport = resolveScaledViewport(screenWidth, screenHeight, skin.width, skin.height);
    setDesignTextResolution(
      resolveDesignTextResolution(
        Math.max(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale),
        app.renderer.resolution,
      ),
    );
    setDesignPixelRatio(
      Math.max(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale) * app.renderer.resolution,
    );
    // The rects are drawn again only when their sizes change: a `Graphics` rebuild every frame is not free.
    if (this.cachedScreenWidth !== screenWidth || this.cachedScreenHeight !== screenHeight) {
      this.viewportBackground.clear().rect(0, 0, screenWidth, screenHeight).fill(BG);
      this.cachedScreenWidth = screenWidth;
      this.cachedScreenHeight = screenHeight;
    }
    this.designRoot.position.set(viewport.x, viewport.y);
    this.designRoot.scale.set(viewport.scaleX ?? viewport.scale, viewport.scaleY ?? viewport.scale);
    this.lastViewport = viewport;
    host.setStageOrientation('landscape');
    if (this.cachedDesignWidth !== skin.width || this.cachedDesignHeight !== skin.height) {
      this.designClipMask.clear().rect(0, 0, skin.width, skin.height).fill(0xffffff);
      this.background.clear().rect(0, 0, skin.width, skin.height).fill(BG);
      this.cachedDesignWidth = skin.width;
      this.cachedDesignHeight = skin.height;
    }
    // The skin's sprites are built anew every frame; `disposeChildren` frees what Pixi keeps for the old ones.
    this.dialectCharts?.release();
    disposeChildren(this.skinLayer);
    // The slide eases back with a time constant of about 80 ms, frame-rate independent; steps in quick succession add
    // onto what is left of it.
    if (this.lastScrollUpdate === 0) this.lastScrollUpdate = this.nowMs;
    const dt = this.nowMs - this.lastScrollUpdate;
    this.lastScrollUpdate = this.nowMs;
    if (this.listScrollOffset !== 0 && this.draggedListOffset === undefined) {
      this.listScrollOffset *= Math.exp(-dt / 80);
      if (Math.abs(this.listScrollOffset) < 0.01) {
        this.listScrollOffset = 0;
        this.applyLR2Timers(resolveLR2SelectTimers({ kind: 'list-stop', at: this.nowMs }));
      }
    }
    this.syncCourseMakerTimers(frame);
    this.syncReadTextTimers(frame);
    // The state is resolved once per frame for every element: its ops reflect the focused chart's features (long
    // notes, BPM changes, BACKBMP, …) onto the frame's static elements, which LR2 skins gate with ops 70-195.
    this.frameRate.tick(frame.clock.nowMs);
    const state = this.perf.time('computeOps', () => this.computeState(skin, frame));
    this.perf.time('renderSkinFrame', () => this.renderSkinFrame(skin, frame, state));
    // With nothing loaded, a hint over the skin says what to drop.
    if (frame.library.charts.length === 0) {
      renderEmptyStateHint({ skinLayer: this.skinLayer, collection: frame.library }, skin.width, skin.height);
    }
  }

  /**
   * The LR2 state of the select screen for the bar under the cursor (`resolveLR2SelectState`): its ops, numbers, texts,
   * button cells and sliders. A course bar lights the course-bar op (3), the playable op (5) when every stage is in the
   * library, its best lamp (100-105), its stages' difficulties (700-745) and the course ops (290 and its kind's op).
   */
  private computeState(skin: LR2Skin, frame: SelectFrame): LR2SelectState {
    const focused = frame.entries[frame.cursor];
    const chartEntry = focused?.kind === 'chart' ? focused.chart : undefined;
    const courseRecord = focused?.kind === 'course' ? frame.records.course(focused.course) : undefined;
    const maker = frame.courseMaker;
    const state = resolveLR2SelectState({
      ...(focused !== undefined ? { focused } : {}),
      options: frame.playOptions,
      ...(chartEntry !== undefined ? this.chartFacts(frame, chartEntry) : {}),
      ...(courseRecord !== undefined ? { record: courseRecord } : {}),
      openPanels: frame.panel !== undefined ? [frame.panel] : [],
      customOps: skin.customOps,
      ...(frame.playerName !== undefined ? { playerName: frame.playerName } : {}),
      ...(chartEntry !== undefined ? { bpmRange: resolveChartBPMRange(chartEntry.chart) } : {}),
      // The search word is the typed query, left to the host's field while the player types in it.
      searchText: frame.searchEditing ? '' : frame.browse.searchText,
      listPosition: this.resolveListPosition(frame.entries.length),
      ...(maker !== undefined
        ? {
            courseMaker: {
              ...(maker.draft !== undefined ? { draft: maker.draft } : {}),
              defaultConnection: maker.defaultConnection,
              namePrompt: COURSE_NAME_PROMPT,
              ...(maker.randomMixSettings !== undefined ? { randomMixSettings: maker.randomMixSettings } : {}),
            },
          }
        : {}),
      clock: lr2ClockNow(),
      fps: this.frameRate.value,
    });
    if (skin.dialect !== 'beatoraja') return state;
    this.beatorajaIds ??= new SelectIds(skin);
    this.dialectCharts ??= new LR2DialectCharts(this.beatorajaIds.charts);
    return withBeatorajaIds(state, this.beatorajaIds.read(frame));
  }

  /**
   * What the player and the library have on `chart`, resolved once per change of the frame: listing its folder and
   * looking for its text file walk the library.
   */
  private chartFacts(frame: SelectFrame, chart: LibraryChart): SceneChartFacts {
    const cached = this.chartFactsCache;
    if (cached?.chart === chart && cached.revision === frame.revision) return cached.facts;
    const facts = resolveSceneChartFacts(frame.library, chart, {
      recordOf: (each) => frame.records.chart(each),
      replayExists: frame.replaySlots?.exists.includes(true) ?? false,
    });
    this.chartFactsCache = { chart, revision: frame.revision, facts };
    return facts;
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Timers
  // ---------------------------------------------------------------------------------------------------------------------

  /** Starts and stops the LR2 timers a moment of the screen changes (`resolveLR2SelectTimers`). */
  private applyLR2Timers(update: LR2TimerUpdate): void {
    for (const timer of update.stop) this.timerStartedAt.delete(timer);
    for (const [timer, at] of update.start) this.timerStartedAt.set(timer, at);
  }

  /**
   * The screen was entered at `atMs`: every timer starts again from there, so the skin's entrance (keyframes on timer 0)
   * and the bar slide-in (timer 11) play on every entry, as each LR2 scene change restarts them.
   */
  private startScene(atMs: number): void {
    this.enteredAtMs = atMs;
    this.timerStartedAt.clear();
    this.applyLR2Timers(resolveLR2SelectTimers({ kind: 'scene-start', at: atMs }));
    this.listScrollOffset = 0;
    this.lastScrollUpdate = 0;
  }

  /**
   * The cursor moved `delta` bars at `atMs`: the list timers (10, 11 and 12 / 13 by direction) start again, so the
   * keyframes anchored to them replay, and the bars slide from where they were.
   */
  private noteCursorChange(delta: number, atMs: number): void {
    this.applyLR2Timers(resolveLR2SelectTimers({ kind: 'cursor', delta, at: atMs }));
    this.listScrollOffset += delta;
  }

  /** Starts LR2's timer 17 when making a course begins (OpenLR2 L12151) and timer 18 when it ends (L11067, L11090). */
  private syncCourseMakerTimers(frame: SelectFrame): void {
    const making = frame.courseMaker?.draft !== undefined;
    if (making === this.makingCourse) return;
    this.makingCourse = making;
    this.applyLR2Timers(resolveLR2SelectTimers({ kind: 'course-making', making, at: this.nowMs }));
  }

  /** Starts LR2's timer 15 when the text file opens and timer 16 when it closes. */
  private syncReadTextTimers(frame: SelectFrame): void {
    const open = frame.readText !== undefined;
    if (open === this.readingText) return;
    this.readingText = open;
    this.applyLR2Timers(resolveLR2SelectTimers({ kind: 'read-text', open, at: this.nowMs }));
  }

  /** How long ago `timer` started, in ms, or 0 when it has not; timer 1 starts `#STARTINPUT` after the entry. */
  private readonly elapsedSinceTimer = (timer: number): number => {
    if (timer === LR2_TIMER.START_INPUT) {
      return Math.max(0, this.nowMs - (this.enteredAtMs + (this.kit.skin.timing.startInput ?? 0)));
    }
    const startedAt = this.timerStartedAt.get(timer);
    return startedAt === undefined ? 0 : Math.max(0, this.nowMs - startedAt);
  };

  /**
   * Whether `timer` runs, so the elements anchored to it draw (`isDestinationVisible`): timer 0 always, timer 1 after
   * `#STARTINPUT`, a panel's open timer (21-29) while it is open, and any other from when the screen starts it
   * (`resolveLR2SelectTimers`) until it stops it. The play timers never run here. An arrow, so it can be handed to the
   * free helpers.
   */
  private readonly timerActive = (timer: number): boolean => {
    if (timer === LR2_TIMER.SCENE_START) return true;
    if (timer === LR2_TIMER.START_INPUT) return this.nowMs - this.enteredAtMs >= (this.kit.skin.timing.startInput ?? 0);
    if (timer >= LR2_TIMER.PANEL1_OPEN && timer <= LR2_TIMER.PANEL9_OPEN) {
      return this.frame?.panel === timer - LR2_TIMER.PANEL1_OPEN + 1;
    }
    return this.timerStartedAt.has(timer);
  };

  // ---------------------------------------------------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------------------------------------------------

  /** Loads the skin's images and fonts; frames draw what has loaded. */
  private loadSkin(skin: LR2Skin): void {
    void this.skinTextures
      .preload(skin, collectSelectSkinTexturePaths(skin), () => !this.disposed && this.kit.skin === skin)
      .catch((error: unknown) => log.warn('skin textures failed to load', error));
    if (skin.lr2FontPaths.length === 0) return;
    void loadSkinBitmapFonts(skin.lr2FontPaths, skin.files)
      .then((fonts) => {
        if (!this.disposed && this.kit.skin === skin) this.bitmapFonts = fonts;
      })
      .catch((error: unknown) => log.warn('skin fonts failed to load', error));
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Pointer
  // ---------------------------------------------------------------------------------------------------------------------

  /**
   * The search box of the skin: the visible `#SRC_TEXT st=30`, where its text is drawn. Its DST often hugs the text and
   * collapses when empty, so a narrow one is widened (to the LR2 default theme's box on that theme). The default theme's
   * box stands in when no such text is visible.
   */
  private designSearchFieldRect(): { x: number; y: number; width: number; height: number } | undefined {
    const skin = this.kit.skin;
    const frame = this.frame;
    if (frame === undefined) return undefined;
    const state = this.computeState(skin, frame);
    const isDefaultTheme = skin.width === 1280 && skin.height === 720;
    for (const text of skin.texts) {
      if (text.st !== LR2_TEXT.SEARCH_WORD || !this.isPanelOpen(text.panel)) continue;
      const dst = this.destinationOf(state, text);
      if (dst === undefined) continue;
      const rect = normalizeRect(dst);
      const width = rect.w >= 40 ? rect.w : isDefaultTheme ? Math.max(40, 920 - rect.x) : 320;
      return { x: rect.x, y: rect.y, width, height: Math.max(rect.h, 16) };
    }
    return isDefaultTheme ? { x: 0, y: 540, width: 920, height: 42 } : undefined;
  }

  /**
   * A click at design point (`x`, `y`): the skin's buttons and search box first (on the LR2 default skin they sit next
   * to the bars), then the bars. A click on a bar moves the cursor onto it and takes it at once, opening its folder or
   * starting it; the keyboard keeps LR2's two steps (land on the bar, then decide).
   */
  private handlePointerDown(x: number, y: number): void {
    const skin = this.kit.skin;
    if (this.frame === undefined || this.handleSkinHitTest(skin, x, y)) return;
    const { available, center } = skin.barLayout;
    const bar = this.resolveBars(this.computeState(skin, this.frame)).find((each) =>
      containsPoint(each.restRect, x, y),
    );
    if (bar?.entryIndex === undefined) return;
    // A slot outside `#BAR_AVAILABLE` scrolls the list, twice as far as it lies from the range.
    const outside =
      available === undefined ? 0 : Math.min(0, bar.slot - available.from) + Math.max(0, bar.slot - available.to);
    if (outside !== 0) {
      this.emit?.({ type: 'browse', command: { type: 'move', delta: outside * 2 } });
      return;
    }
    if (bar.slot !== center) this.emit?.({ type: 'browse', command: { type: 'move', delta: bar.slot - center } });
    this.emit?.({ type: 'activate' });
  }

  /**
   * A press at design point (`x`, `y`) on a slider, which the pointer then drags. LR2 presses the buttons under it too
   * and leaves the bars alone; beatoraja gives a press to the topmost element that takes it.
   */
  private beginSliderDrag(x: number, y: number): boolean {
    const { frame } = this;
    if (frame === undefined || frame.readText !== undefined || frame.searchEditing) return false;
    const { skin } = this.kit;
    const state = this.computeState(skin, frame);
    const { dialect } = skin;
    const gripped = skin.sliders.flatMap((slider) => {
      const rest = this.destinationOf(state, slider);
      const value = rest && resolveLR2SliderGrip(slider, rest, { x, y }, { dialect });
      return value !== undefined ? [{ slider, value }] : [];
    });
    const top = gripped.at(-1);
    if (top === undefined) return false;
    if (dialect === 'beatoraja') {
      const button = this.buttonsAt(state, x, y).at(-1);
      if (button !== undefined && button.declarationOrder > top.slider.declarationOrder) return false;
      this.dragSlider(top.slider, top.value);
    } else {
      for (const { slider, value } of gripped) this.dragSlider(slider, value);
      this.handleSkinHitTest(skin, x, y);
    }
    this.heldSlider = top.slider;
    return true;
  }

  private moveSliderDrag(x: number, y: number): void {
    const { heldSlider: slider, frame } = this;
    if (slider === undefined || frame === undefined || !this.kit.skin.sliders.includes(slider)) return;
    const { dialect } = this.kit.skin;
    const rest = this.destinationOf(this.computeState(this.kit.skin, frame), slider);
    const value = rest && resolveLR2SliderGrip(slider, rest, { x, y }, { dialect, held: true });
    if (value !== undefined) this.dragSlider(slider, value);
  }

  /** Sends what `slider` sets at `value` (0..1) of its range. */
  private dragSlider(slider: LR2SliderElement, value: number): void {
    const frame = this.frame!;
    const change = resolveLR2SliderChange(
      slider.type,
      value,
      frame.playOptions,
      frame.entries.length,
      this.kit.skin.dialect,
    );
    if (change === undefined) return;
    if (change.kind === 'option') {
      if (frame.playOptions[change.key] !== change.value) {
        this.emit?.({ type: 'set-play-option', key: change.key, value: change.value });
      }
      return;
    }
    this.draggedListOffset = change.index - change.position;
    if (change.index !== frame.cursor) {
      this.emit?.({ type: 'browse', command: { type: 'jump', index: change.index } });
    }
  }

  /** The buttons that take a click at (`x`, `y`), in the order the skin declares them. */
  private buttonsAt(state: LR2SelectState, x: number, y: number): LR2ButtonElement[] {
    return this.kit.skin.buttons.filter((button) => {
      if (button.click !== 1 || !this.isPanelOpen(button.panel)) return false;
      const dst = this.destinationOf(state, button);
      return dst !== undefined && containsPoint(dst, x, y);
    });
  }

  /**
   * Hit-tests the skin's interactive elements at the click: a `#SRC_BUTTON` (`click = 1`) runs its action, the course
   * name (text 170) asks to name the course, the search word (text 30) or the LR2 default theme's search box asks to
   * type a search. Elements count only where they draw (their panel open, their DST visible, interpolated so a click
   * during a slide-in hits what the player sees). Returns whether the click was taken.
   */
  private handleSkinHitTest(skin: LR2Skin, x: number, y: number): boolean {
    const state = this.computeState(skin, this.frame!);
    for (const button of this.buttonsAt(state, x, y)) {
      // LR2's value buttons step up on their right half and down on their left half (`ButtonByInput`).
      const rect = normalizeRect(this.destinationOf(state, button)!);
      this.dispatchButtonClick(button, x >= rect.x + rect.w / 2 ? 1 : -1);
      return true;
    }
    if (this.frame?.courseMaker !== undefined && this.hitsCourseName(skin, state, x, y)) {
      this.emit?.({ type: 'course-maker', action: { kind: 'name' } });
      return true;
    }
    for (const text of skin.texts) {
      // Any `st = 30` text, not only an `edit = 1` one: the LR2 default theme draws its search box as an image with a
      // plain search-word text on it. A stray click on a search readout only opens the host's field.
      if (text.st !== LR2_TEXT.SEARCH_WORD || !this.isPanelOpen(text.panel)) continue;
      const dst = this.destinationOf(state, text);
      if (dst === undefined || !containsPoint(dst, x, y)) continue;
      this.emit?.({ type: 'search' });
      return true;
    }
    if (isInsideLR2DefaultSearchBox({ width: skin.width, height: skin.height, x, y })) {
      this.emit?.({ type: 'search' });
      return true;
    }
    return false;
  }

  /**
   * Runs a clicked `#SRC_BUTTON` as an intent: a course-maker button (`resolveLR2CourseMakerAction`), or its LR2 action
   * (`resolveLR2SelectButton`): toggle a panel, step the hi-speed (`plusOnly` picks the direction), step or set a play
   * option, play the focused bar (PLAY / AUTOPLAY on a course bar start the course) or show its text file. The key
   * config, skin select and replay buttons are not implemented: a click does nothing rather than the wrong thing.
   */
  private dispatchButtonClick(button: LR2ButtonElement, direction: 1 | -1): void {
    const emit = (intent: SelectIntent): void => this.emit?.(intent);
    const maker = resolveLR2CourseMakerAction(button.type);
    if (maker !== undefined && this.frame?.courseMaker !== undefined) {
      if (maker.kind === 'connection' || maker.kind === 'default-connection' || maker.kind === 'random-mix')
        emit({ type: 'course-maker', action: { ...maker, step: direction } });
      else emit({ type: 'course-maker', action: maker });
      return;
    }
    if (this.kit.skin.dialect === 'beatoraja' && this.frame !== undefined) {
      // beatoraja's `plusonly`: 1 steps on, 2 or a negative steps back, 0 by the half clicked.
      const { plusOnly } = button;
      const step = plusOnly === 2 || plusOnly < 0 ? -1 : plusOnly > 0 ? 1 : direction;
      const intents = beatorajaButtonIntents(button.type, step, this.frame);
      if (intents !== undefined) {
        for (const intent of intents) emit(intent);
        return;
      }
    }
    const action = resolveLR2SelectButton(button.type);
    if (action === undefined) return;
    switch (action.kind) {
      case 'panel':
        // Clickable without a focused chart: the LR2 default skin's OPTION launcher works before any is selected.
        emit({ type: 'panel', panel: action.panel });
        return;
      case 'hi-speed':
        // Both sides step the one hi-speed.
        emit({ type: 'play-option', key: 'hiSpeed', step: button.plusOnly === -1 ? -1 : 1 });
        return;
      case 'judge-timing': {
        // `plusOnly` fixes the direction; without it the half clicked picks it.
        const current = this.frame?.playOptions?.judgeTimingMs ?? 0;
        const next = stepLR2JudgeTiming(current, button.plusOnly > 0 ? 1 : button.plusOnly < 0 ? -1 : direction);
        if (next !== current) emit({ type: 'set-play-option', key: 'judgeTimingMs', value: next });
        return;
      }
      case 'cycle-option':
        if (action.option === 'gauge1P' || action.option === 'gauge2P') {
          // The button steps LR2's own cells: a source-qualified pick steps on from its gauge type, to a bare gauge.
          const gauge = gaugePickType(this.frame?.playOptions[action.option] ?? 'GROOVE');
          // The corrected gauge shares the skin's HAZARD cell, so the button steps from that cell.
          emit({
            type: 'set-play-option',
            key: action.option,
            value: nextChoice(LR2_GAUGE_TYPES, gauge === 'DEATH-CORRECTED' ? 'DEATH' : gauge),
          });
          return;
        }
        if (action.option === 'battleMode') {
          emit({
            type: 'set-play-option',
            key: 'battleMode',
            value: nextChoice(LR2_BATTLE_CYCLE, this.frame?.playOptions.battleMode ?? 'OFF', direction),
          });
          return;
        }
        if (action.option === 'judgeTimingAutoAdjust') {
          emit({
            type: 'set-play-option',
            key: 'judgeTimingAutoAdjust',
            value: nextChoice(
              LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE,
              this.frame?.playOptions.judgeTimingAutoAdjust ?? 'OFF',
              direction,
            ),
          });
          return;
        }
        if (action.option === 'random1P' || action.option === 'random2P') {
          // LR2's RANDOM buttons step LR2's own lane options only (ADR 0019); the Options dialog offers every source's.
          emit({
            type: 'set-play-option',
            key: action.option,
            value: stepLR2LaneOption(this.frame?.playOptions[action.option], direction),
          });
          return;
        }
        if (action.option === 'hsFix') {
          emit({
            type: 'set-play-option',
            key: 'hsFix',
            value: nextChoice(HS_FIX_CYCLE, this.frame?.playOptions.hsFix ?? 'OFF'),
          });
          return;
        }
        emit({ type: 'play-option', key: action.option, step: 1 });
        return;
      case 'set-difficulty-filter':
        emit({ type: 'set-play-option', key: 'difficultyFilter', value: action.value });
        return;
      case 'play':
        emit({ type: 'start', autoPlay: false });
        return;
      case 'autoplay':
        emit({ type: 'start', autoPlay: true });
        return;
      case 'read-text':
        emit({ type: 'readtext' });
        return;
      default:
        return;
    }
  }

  /** Whether a click lands on the course name (text 170) while it can be edited: making a course, or on one's own. */
  private hitsCourseName(skin: LR2Skin, state: LR2SelectState, x: number, y: number): boolean {
    if (this.frame?.courseMaker?.draft === undefined && this.focusedCourse()?.editable !== true) return false;
    return skin.texts.some((text) => {
      if (text.st !== LR2_TEXT.COURSE_TITLE || !this.isPanelOpen(text.panel)) return false;
      const dst = this.destinationOf(state, text);
      return dst !== undefined && containsPoint(dst, x, y);
    });
  }

  /** What the pointer input reads and drives: the last frame, the skin's canvas, and intents for what is asked. */
  private static createPointerContext(view: LR2SelectView): SelectPointerContext {
    const emit = (intent: SelectIntent): void => view.emit?.(intent);
    const size = (): SelectDesignSize => ({
      width: view.kit.skin.width,
      height: view.kit.skin.height,
    });
    return {
      get visible(): boolean {
        return view.attached;
      },
      get launchAt(): number | undefined {
        return view.frame?.startedAtMs;
      },
      get screen() {
        return view.host!.app.screen;
      },
      get themeDesignSize(): SelectDesignSize {
        return size();
      },
      get beMusicDesignSize(): SelectDesignSize {
        return size();
      },
      // A list pulled part of a row settles by the built-in skin's list window, as the LR2 select always did; the
      // skin's slots place the bars.
      get beMusicSelectLayout(): BeMusicSelectLayout {
        return LR2_SELECT_LIST_LAYOUT;
      },
      get selectedIndex(): number {
        return view.cursor;
      },
      get mouseX(): number {
        return view.mouseX;
      },
      set mouseX(value: number) {
        view.mouseX = value;
        view.mouseMovedAt = view.nowMs;
      },
      get mouseY(): number {
        return view.mouseY;
      },
      set mouseY(value: number) {
        view.mouseY = value;
        view.mouseMovedAt = view.nowMs;
      },
      resolveDesignSize: size,
      currentEntries: () => view.entries,
      moveCursorBy: (steps) => {
        const delta = steps > 0 ? 1 : -1;
        for (let step = 0; step < Math.abs(steps); step += 1)
          emit({ type: 'browse', command: { type: 'move', delta } });
      },
      stepCursor: (direction) => emit({ type: 'browse', command: { type: 'move', delta: direction } }),
      jumpCursor: (index) => emit({ type: 'browse', command: { type: 'jump', index } }),
      activateFocused: () => emit({ type: 'activate' }),
      handleThemePointerDown: (x, y) => view.handlePointerDown(x, y),
      beginThemeDrag: (x, y) => view.beginSliderDrag(x, y),
      moveThemeDrag: (x, y) => view.moveSliderDrag(x, y),
      endThemeDrag: () => {
        view.heldSlider = undefined;
      },
      startSelectBGM: async () => emit({ type: 'gesture' }),
    };
  }

  /** Where an element stands now, or `undefined` while it does not show. */
  private destinationOf(state: LR2SelectState, element: LR2DestinationElement): LR2DestinationRect | undefined {
    return resolveLR2SceneDestination({ ...this.sceneClock, state }, element);
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------------------------------------------------

  /** The clock of the skin's elements. */
  private get sceneClock(): Pick<LR2SelectContext, 'elapsedSinceTimer' | 'timerActive'> {
    return { elapsedSinceTimer: this.elapsedSinceTimer, timerActive: this.timerActive };
  }

  /** Draws the skin's elements and bar list in the order the skin declares them (a later one paints on top). */
  private renderSkinFrame(skin: LR2Skin, frame: SelectFrame, state: LR2SelectState): void {
    this.elements ??= listLR2SceneElements<LR2SelectContext>(skin, [
      ...listLR2SelectBarElements<LR2SelectContext>(skin.barLayout),
      ...listLR2DialectCharts<LR2SelectContext>(skin, () => this.dialectCharts),
      ...toLR2SceneElements<LR2SelectContext, (typeof skin.onMouseElements)[number]>(
        skin.onMouseElements,
        (ctx, layer, element, dst) => {
          if (!this.isPanelOpen(element.panel) || !isPointerOver(ctx.pointer, element, dst)) return;
          const sprite = makePictureSprite(ctx, element.source, dst, 'onmouse');
          if (sprite) layer.addChild(sprite);
        },
      ),
      ...toLR2SceneElements<LR2SelectContext, (typeof skin.mouseCursors)[number]>(
        skin.mouseCursors,
        (ctx, layer, cursor, dst) => {
          const { pointer } = ctx;
          if (pointer === undefined || ctx.mouseCursorAlpha <= 0) return;
          const at = { ...dst, x: dst.x + pointer.x, y: dst.y + pointer.y };
          const sprite = makePictureSprite(ctx, cursor.source, at, 'mouse-cursor');
          if (sprite === undefined) return;
          sprite.alpha *= ctx.mouseCursorAlpha;
          layer.addChild(sprite);
        },
      ),
    ]);
    const idleMs = this.nowMs - this.mouseMovedAt;
    const context: LR2SelectContext = {
      ...this.sceneClock,
      skin,
      state,
      textures: this.skinTextures.asReadonlyMap(),
      bitmapFonts: this.bitmapFonts,
      resolveSpecialGraphicTexture: this.resolveSpecialGraphicTexture,
      bars: this.resolveBars(state),
      entries: frame.entries,
      records: frame.records,
      pointer: this.mouseX >= 0 && this.mouseY >= 0 ? { x: this.mouseX, y: this.mouseY } : undefined,
      mouseCursorAlpha: Math.min(1, 1 - (idleMs - MOUSE_CURSOR_SHOWN_MS) / MOUSE_CURSOR_FADE_MS),
    };
    for (const element of this.elements) element.draw(context, this.skinLayer);
  }

  /** The bars of the list on this frame. */
  private resolveBars(state: LR2SelectState): LR2SelectBar[] {
    const { barLayout, dialect } = this.kit.skin;
    const scene = { ...this.sceneClock, state };
    return resolveLR2SelectBars({
      layout: barLayout,
      dialect,
      count: this.entries.length,
      position: this.listPosition,
      evaluate: (placement) => evaluateLR2BarSlot(scene, dialect, placement),
    });
  }

  /** The place in the list the focused slot shows now, with a fraction while the list moves after the cursor. */
  private get listPosition(): number {
    return this.cursor - this.listScrollOffset;
  }

  /**
   * Where the list stands for the list-position slider (`#SRC_SLIDER` type 1), 0..1: the knob moves with the bars, and
   * on a skin of beatoraja's dialect with the cursor.
   */
  private resolveListPosition(entryCount: number): number {
    const { dialect } = this.kit.skin;
    return resolveLR2ListSlider(dialect === 'beatoraja' ? this.cursor : this.listPosition, entryCount, dialect);
  }

  /**
   * The texture of one of LR2's chart-bound images (`*BANNER`, `*STAGEFILE`, `*BACKBMP`) for the focused chart; the
   * first miss starts loading it, and a later frame draws it.
   */
  private readonly resolveSpecialGraphicTexture = (path: LR2SpecialGraphic): Texture | undefined => {
    const chartEntry = this.focusedChart();
    return chartEntry && this.chartGraphicTextures.resolve(this.library, chartEntry, path, () => undefined);
  };
}

export interface LR2DefaultSearchBoxHitTestInput {
  width: number;
  height: number;
  x: number;
  y: number;
}

/**
 * Heuristic hit-test for the LR2 default theme's search box.
 *
 * The vanilla LR2 select skin draws the SEARCH chrome as a background `#SRC_IMAGE` plus an `#SRC_TEXT st=30` whose DST
 * rectangle hugs the value text rather than the whole box. Once the text is empty, the DST collapses to roughly zero
 * horizontal room, so the spec-driven text walk misses clicks on the chrome.
 *
 * To avoid hijacking custom layouts, the fallback is gated to the canonical 1280×720 LR2-default design size.
 */
export function isInsideLR2DefaultSearchBox(input: LR2DefaultSearchBoxHitTestInput): boolean {
  if (input.width !== 1280 || input.height !== 720) return false;
  return input.x >= 0 && input.x <= 920 && input.y >= 540 && input.y <= 582;
}

/** Whether the pointer is over an `#SRC_ONMOUSE`'s own rect, which its source places from the picture's top left. */
function isPointerOver(
  pointer: LR2SelectContext['pointer'],
  element: LR2OnMouseElement,
  dst: LR2DestinationRect,
): boolean {
  if (pointer === undefined) return false;
  const area = {
    x: dst.x + element.hitOffsetX,
    y: dst.y + element.hitOffsetY,
    w: element.hitWidth,
    h: element.hitHeight,
  };
  return containsPoint(area, pointer.x, pointer.y);
}

/** A sprite of a source's current cell at `dst`, animated by the source's own timer. */
function makePictureSprite(
  ctx: LR2SelectContext,
  source: LR2ImageRect,
  dst: LR2DestinationRect,
  label: string,
): Sprite | undefined {
  const texture = ctx.textures.get(source.imagePath);
  if (texture === undefined) return undefined;
  const cell = pickAnimatedCell(source, ctx.elapsedSinceTimer(source.timer), texture);
  return createLR2CellSprite(resolveLR2CellTexture(source.imagePath, texture, cell), dst, dst, label);
}

function containsPoint(rect: Pick<LR2DestinationRect, 'x' | 'y' | 'w' | 'h'>, x: number, y: number): boolean {
  const r = normalizeRect(rect);
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}
