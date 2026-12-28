/**
 * What the beatoraja decide and result views share: the skin drawn on a black backdrop with its canvas fitted into the
 * window ({@link BeatorajaSkinStage}), the chart's own images ({@link BeatorajaViewChartImages}), the scene timers read
 * off a frame, and the song and skin texts and timing fields they read off the skin.
 */

import { TIMER_RESULTGRAPH_BEGIN, TIMER_RESULTGRAPH_END, TIMER_RESULT_UPDATESCORE } from '@be-music/skin-beatoraja';
import {
  BEATORAJA_TEXT,
  normalizeBeatorajaSkinCustomOffsets,
  TIMER_FADEOUT,
  TIMER_PLAY,
  TIMER_READY,
  TIMER_SCENE_START,
  TIMER_STARTINPUT,
  type BeatorajaLuaInput,
  type BeatorajaSkin,
  type BeatorajaSkinConfig,
  type BeatorajaSkinOffsetValue,
} from '@be-music/skin-beatoraja';
import {
  resolveBeatorajaCourseText,
  resolveBeatorajaPlayerText,
  resolveBeatorajaScreenText,
  resolveBeatorajaChartText as resolveBeatorajaChartTextOf,
  type BeatorajaChartTextInput,
  type BeatorajaHostTextInput,
} from '@be-music/skin-beatoraja/scene';
import { resolveNonstopSongInfoState } from '@be-music/player-engine/course';
import type { CourseView, LibraryChart, PlayOptions } from '@be-music/player-scene-model';
import { Container, Graphics, type Texture } from 'pixi.js';
import { extractChartSubartist } from '../../chart/beatoraja/meta.ts';
import type { HostChartFacts } from '../../collection/chart-facts.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import { destroyTextureAndRevokeBlobURL } from '../../media/textures.ts';
import {
  destroyBeatorajaPomyuChara,
  loadBeatorajaPomyuChara,
  type BeatorajaPomyuChara,
} from '../../skin/beatoraja/pomyu-chara.ts';
import { beatorajaHostChartText } from './host-inputs.ts';
import type { BeatorajaPlaySkinView } from './skin-view.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import {
  loadBeatorajaChartImage,
  loadBeatorajaChartImages,
  resolveBeatorajaChartImage,
  type BeatorajaChartImages,
} from '../../skin/beatoraja/chart-images.ts';
import type { SceneClock } from '../types.ts';
import { BeatorajaSkinInput } from './skin-input.ts';
import type { LoadScreenPhase } from '../../chart/load-screen-images.ts';

export interface BeatorajaStageFitState {
  width: number;
  height: number;
}

interface BeatorajaStageView {
  readonly width: number;
  readonly height: number;
  readonly container: Container;
}

const SONG_TEXTS = new WeakMap<LibraryChart, { chart: LibraryChart['chart']; text: BeatorajaChartTextInput }>();

/**
 * What the player set the skin's custom offsets to (`BeatorajaSkinConfig.customOffset`), by the ids of its `offset[]`:
 * the axes each slot offers, so a destination that lists the id (`offsets: [50]`) moves. beatoraja applies them on every
 * screen (`MainState.applySkinOffsets`); the offsets every play skin has count on a play.
 */
export function resolveSkinCustomOffsets(kit: {
  readonly skin: { readonly type: number; readonly offset?: unknown };
  readonly skinConfig?: Pick<BeatorajaSkinConfig, 'customOffset'>;
}): ReadonlyMap<number, Readonly<BeatorajaSkinOffsetValue>> {
  const picks = kit.skinConfig?.customOffset;
  const offsets = new Map<number, BeatorajaSkinOffsetValue>();
  if (picks === undefined) return offsets;
  for (const slot of normalizeBeatorajaSkinCustomOffsets(kit.skin.offset, kit.skin.type) ?? []) {
    const axes = picks[slot.name];
    if (axes === undefined) continue;
    const value: BeatorajaSkinOffsetValue = { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 };
    for (const axis of ['x', 'y', 'w', 'h', 'r', 'a'] as const) if (slot[axis]) value[axis] = axes[axis] ?? 0;
    offsets.set(slot.id, value);
  }
  return offsets;
}

/** What a beatoraja skin's song texts read of a library chart, read once for each parsed chart its entry takes. */
export function beatorajaChartTextOf(chartEntry: LibraryChart | undefined): BeatorajaChartTextInput | undefined {
  if (chartEntry === undefined) return undefined;
  const kept = SONG_TEXTS.get(chartEntry);
  let text = kept?.chart === chartEntry.chart ? kept.text : undefined;
  if (text === undefined) {
    text = {
      title: chartEntry.title,
      subtitle: chartEntry.subtitle,
      genre: chartEntry.genre,
      artist: chartEntry.artist,
      subartist: extractChartSubartist(chartEntry.chart),
    };
    SONG_TEXTS.set(chartEntry, { chart: chartEntry.chart, text });
  }
  return text;
}

/** The song texts of the course stage about to be played that its entry in the course has; none without a stage. */
function courseStageText(
  course: CourseView | undefined,
): Pick<BeatorajaChartTextInput, 'subtitle' | 'genre' | 'artist'> {
  const { subtitle, genre, artist } = course?.stages[course.stageIndex ?? -1] ?? {};
  return {
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(genre !== undefined ? { genre } : {}),
    ...(artist !== undefined ? { artist } : {}),
  };
}

/**
 * The texts of the decide screen (`@be-music/skin-beatoraja/scene`): the player's name, the song's, the skin's own and
 * the options', and the host's. Before a course stage the title and the full title are the course's and 150-159 its
 * stages', while the subtitle, the genre and the artist stay the stage's, as beatoraja's `MusicDecide` shows them: they
 * are read off the course, since the host may name the song after the course alone, as LR2 shows it.
 */
export function resolveBeatorajaChartText(
  refOp: number,
  options: {
    chart?: LibraryChart;
    skin: Pick<BeatorajaSkin, 'name' | 'author'>;
    playerName?: string;
    playOptions?: PlayOptions;
    course?: CourseView;
    hostFacts?: HostChartFacts;
    host?: BeatorajaHostTextInput;
  },
): string | undefined {
  if (options.course !== undefined) {
    if (refOp === BEATORAJA_TEXT.TITLE || refOp === BEATORAJA_TEXT.FULLTITLE) return options.course.title;
    const stageTitle = resolveBeatorajaCourseText(refOp, options.course);
    if (stageTitle !== undefined) return stageTitle;
  }
  return (
    resolveBeatorajaPlayerText(refOp, options) ??
    resolveBeatorajaChartTextOf(refOp, {
      ...beatorajaChartTextOf(options.chart),
      ...courseStageText(options.course),
      ...beatorajaHostChartText(options.hostFacts),
    }) ??
    resolveBeatorajaScreenText(refOp, { skin: options.skin, options: options.playOptions, host: options.host })
  );
}

/** `OFFSET_ALL`: a move of the whole skin, and by how much it grows from its bottom left, in percent of its canvas. */
export type BeatorajaOverallOffset = Readonly<Pick<BeatorajaSkinOffsetValue, 'x' | 'y' | 'w' | 'h'>>;

/** Scales the skin's canvas to fit the screen and centres it, moved by the player's `overall` offset (`Skin.transform`). */
export function fitBeatorajaViewToStage(
  host: PixiSceneHost | undefined,
  view: BeatorajaStageView,
  backdrop: Graphics,
  previous: BeatorajaStageFitState,
  overall: BeatorajaOverallOffset = { x: 0, y: 0, w: 0, h: 0 },
): BeatorajaStageFitState | undefined {
  if (!host) return undefined;
  const { width, height } = host.app.screen;
  if (width === previous.width && height === previous.height) return undefined;
  if (width <= 0 || height <= 0) return undefined;
  const scale = Math.min(width / view.width, height / view.height);
  if (!Number.isFinite(scale) || scale <= 0) return undefined;
  const c = view.container;
  c.scale.set((scale * (100 + overall.w)) / 100, (scale * (100 + overall.h)) / 100);
  c.x = (width - view.width * scale) / 2 + (view.width * scale * overall.x) / 100;
  c.y = (height - view.height * scale) / 2 - (view.height * scale * (overall.y + overall.h)) / 100;
  backdrop.clear().rect(0, 0, width, height).fill(0x000000);
  return { width, height };
}

export function resolveBeatorajaSkinTimingMs(
  value: number | undefined,
  fallbackMs: number,
  options: { min?: number } = {},
): number {
  const min = options.min ?? Number.NEGATIVE_INFINITY;
  if (typeof value === 'number' && Number.isFinite(value) && value >= min) {
    return value;
  }
  return fallbackMs;
}

/**
 * Default fadeout window when the skin omits the field. A beatoraja screen leaves over upstream's `TIMER_FADEOUT` +
 * `Skin.getFadeout()` pattern (`MusicDecide.render` / `MusicResult.render` / `BMSPlayer.render`'s STATE_FINISHED
 * branch): a trigger starts timer 2, the skin's elements gated on it animate from then, and the screen hands over once
 * `Skin.fadeout` ms have passed. Upstream's `Skin` declares `private int fadeout` with no initializer (Java's 0, an
 * instant transition), but every reference skin (`select.json`, `decidemain.lua`, `resultmain.lua`) ships 500, so
 * an unauthored skin or a hand-rolled test fixture falls back to that.
 */
export const DEFAULT_BEATORAJA_FADEOUT_MS = 500;

/** A beatoraja screen's fade-out: the skin's `fadeout`, else {@link DEFAULT_BEATORAJA_FADEOUT_MS}. */
export function resolveBeatorajaFadeOutMs(fadeout: number | undefined): number {
  if (typeof fadeout === 'number' && Number.isFinite(fadeout) && fadeout >= 0) return fadeout;
  return DEFAULT_BEATORAJA_FADEOUT_MS;
}

/** A beatoraja screen's own clock: the ms since it was entered. */
export function beatorajaSceneNowMs(clock: SceneClock): number {
  return clock.nowMs - clock.enteredAtMs;
}

/**
 * The beatoraja timers of a decide or result frame, on the screen's own clock ({@link beatorajaSceneNowMs}): the scene
 * (0) from the entry, input (1) from when input opens, READY (40) and PLAY (41) from when input opens or from the entry
 * (`readyAt`), and the fade-out (2) from when the screen started leaving.
 */
export function resolveBeatorajaSceneTimers(
  frame: {
    readonly clock: SceneClock;
    readonly inputOpenAtMs: number;
    readonly leaving?: { readonly atMs: number };
  },
  readyAt: 'input' | 'entry',
  scene?: 'result',
): Map<number, number> {
  const inputAtMs = frame.inputOpenAtMs - frame.clock.enteredAtMs;
  const readyAtMs = readyAt === 'input' ? inputAtMs : 0;
  const timers = new Map<number, number>([
    [TIMER_SCENE_START, 0],
    [TIMER_STARTINPUT, inputAtMs],
    [TIMER_READY, readyAtMs],
    [TIMER_PLAY, readyAtMs],
  ]);
  if (scene === 'result') {
    // JSON/Lua result skins leave MusicResultSkin.ranktime at its upstream zero default.
    timers.set(TIMER_RESULTGRAPH_BEGIN, 0);
    timers.set(TIMER_RESULTGRAPH_END, 0);
    timers.set(TIMER_RESULT_UPDATESCORE, 0);
  }
  if (frame.leaving !== undefined) timers.set(TIMER_FADEOUT, frame.leaving.atMs - frame.clock.enteredAtMs);
  return timers;
}

/**
 * A beatoraja skin view on a black backdrop, its canvas scaled to fit the window and centred: what a beatoraja family
 * view puts on the stage.
 */
export class BeatorajaSkinStage {
  public readonly root: Container = new Container();
  public readonly view: BeatorajaPlaySkinView;
  private readonly overallOffset: BeatorajaOverallOffset | undefined;
  private readonly backdrop: Graphics = new Graphics();
  /** Hears every pointer move over the screen and is never hit itself: it has nothing to draw and no hit area. */
  private readonly pointerListener = new Container({ label: 'pointer-listener', eventMode: 'static' });
  private pointerPosition = { x: -1, y: -1 };
  private readonly skinInput = new BeatorajaSkinInput();
  private fit: BeatorajaStageFitState = { width: 0, height: 0 };
  private disposed = false;

  public constructor(view: BeatorajaPlaySkinView, overallOffset?: BeatorajaOverallOffset) {
    this.view = view;
    this.overallOffset = overallOffset;
    this.pointerListener.on('globalpointermove', (event) => {
      const { x, y } = view.container.toLocal(event.global);
      this.pointerPosition = { x, y };
      this.skinInput.movePointer(event.global, { x, y: view.height - y });
    });
    this.root.addChild(this.pointerListener, this.backdrop, view.container);
  }

  /**
   * The pointer on the skin's canvas, for the destinations drawn under it alone (`mouseRect`). Off the canvas until it
   * first moves, so nothing shows as pointed at on a screen no pointer has touched.
   */
  public get pointer(): { readonly x: number; readonly y: number } {
    return this.pointerPosition;
  }

  /** The keyboard and the pointer in the frame being drawn, for the skin's Lua. */
  public get input(): BeatorajaLuaInput {
    return this.skinInput;
  }

  /** Starts a frame: fits the skin's canvas to `host`'s screen, when its size changed, and takes the frame's input. */
  public fitTo(host: PixiSceneHost): void {
    if (typeof window !== 'undefined') this.skinInput.listen(window, host.app.canvas);
    this.skinInput.nextFrame();
    const fitted = fitBeatorajaViewToStage(host, this.view, this.backdrop, this.fit, this.overallOffset);
    if (fitted !== undefined) this.fit = fitted;
  }

  /** The skin's canvas and its authored size, for screenshots. */
  public getStageInfo(): { container: Container; width: number; height: number } {
    return { container: this.view.container, width: this.view.width, height: this.view.height };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.skinInput.dispose();
    this.root.parent?.removeChild(this.root);
    this.view.dispose();
    if (!this.pointerListener.destroyed) this.pointerListener.destroy();
    if (!this.backdrop.destroyed) this.backdrop.destroy({ children: false, context: true });
    if (!this.root.destroyed) this.root.destroy({ children: false });
  }
}

/**
 * The chart's own images a beatoraja view shows in the skin's synthetic slots (-100 to -102): loaded once, before the
 * view's first frame, and destroyed with the view.
 */
export class BeatorajaViewChartImages {
  private readonly chart: Pick<LibraryChart, 'chart' | 'chartPath'> | undefined;
  private readonly source: BrowserAssetSource | undefined;
  private readonly nonstop: BeatorajaNonstopBackBMP | undefined;
  /** Only the play screen draws the chart's character. */
  private readonly withChara: boolean;
  private images: BeatorajaChartImages = {};
  /** Each stitched NONSTOP stage's `#BACKBMP`, when a stage has one (`nonstop`). */
  private stageBackBMPs: (Texture | undefined)[] | undefined;
  private chara: BeatorajaPomyuChara | undefined;
  private loading: Promise<void> | undefined;
  private disposed = false;
  /** Where the play is, for KaleidBeat's load-screen images in the stage file's slot (a play only). */
  private readonly loadScreenPhase: (() => LoadScreenPhase) | undefined;

  public constructor(
    chart: Pick<LibraryChart, 'chart' | 'chartPath'> | undefined,
    source: BrowserAssetSource | undefined,
    nonstop?: BeatorajaNonstopBackBMP,
    options: { readonly pomyuChara?: boolean; readonly loadScreenPhase?: () => LoadScreenPhase } = {},
  ) {
    this.withChara = options.pomyuChara === true && nonstop === undefined;
    this.loadScreenPhase = options.loadScreenPhase;
    this.chart = chart;
    this.source = source;
    this.nonstop = nonstop?.stages.some((stage) => stage.backBMP !== undefined) === true ? nonstop : undefined;
  }

  /** Loads the images, the first time it is called; nothing loads without a chart. */
  public load(): Promise<void> {
    this.loading ??= this.loadOnce();
    return this.loading;
  }

  /**
   * The image of a synthetic slot, once loaded. In a stitched NONSTOP play the back image (-101) is the `#BACKBMP` of
   * the stage shown, which moves at each stage's window as the song info does; a stage without one hides it.
   */
  public resolve(syntheticId: number): Texture | undefined {
    if (syntheticId === -101 && this.nonstop !== undefined) {
      const { stage } = resolveNonstopSongInfoState(this.nonstop.stages, this.nonstop.currentSeconds(), 0);
      return this.stageBackBMPs?.[stage];
    }
    return resolveBeatorajaChartImage(this.images, syntheticId, this.loadScreenPhase?.());
  }

  /** Include later NONSTOP stages and character motions that the opening frame doesn't show. */
  public *textures(): Iterable<Texture | undefined> {
    yield this.images.stageFile;
    yield this.images.backBMP;
    yield this.images.banner;
    yield this.images.loadingFile;
    yield this.images.readyFile;
    if (this.stageBackBMPs) yield* this.stageBackBMPs;
    if (this.chara) yield* this.chara.textures.values();
  }

  /** The chart's POMYU character (`#CHARFILE`), once loaded; a stitched NONSTOP play shows none. */
  public pomyuChara(): BeatorajaPomyuChara | undefined {
    return this.chara;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    destroyBeatorajaPomyuChara(this.chara);
    this.chara = undefined;
    destroyChartImages(this.images);
    this.images = {};
    destroyStageBackBMPs(this.stageBackBMPs);
    this.stageBackBMPs = undefined;
  }

  private async loadOnce(): Promise<void> {
    if (this.chart === undefined) return;
    const chart = this.chart;
    const source = this.source;
    const [images, chara, stageBackBMPs] = await Promise.all([
      loadBeatorajaChartImages(chart, source, { loadScreens: this.loadScreenPhase !== undefined }),
      this.withChara ? loadBeatorajaPomyuChara(chart.chartPath, chart.chart.bms.charFile, source) : undefined,
      this.nonstop === undefined || source === undefined
        ? Promise.resolve(undefined)
        : Promise.all(
            this.nonstop.stages.map((stage) => loadBeatorajaChartImage(chart.chartPath, stage.backBMP, source)),
          ),
    ]);
    if (this.disposed) {
      destroyBeatorajaPomyuChara(chara);
      destroyChartImages(images);
      destroyStageBackBMPs(stageBackBMPs);
    } else {
      this.images = images;
      this.chara = chara;
      this.stageBackBMPs = stageBackBMPs;
    }
  }
}

/** The stages of a stitched NONSTOP play whose `#BACKBMP` a beatoraja view shows, and the play's stitched time. */
export interface BeatorajaNonstopBackBMP {
  readonly stages: ReadonlyArray<{ readonly windowStart: number; readonly backBMP?: string }>;
  readonly currentSeconds: () => number;
}

function destroyStageBackBMPs(textures: readonly (Texture | undefined)[] | undefined): void {
  for (const texture of textures ?? []) if (texture !== undefined) destroyTextureAndRevokeBlobURL(texture, true);
}

function destroyChartImages(images: BeatorajaChartImages): void {
  for (const texture of [images.stageFile, images.backBMP, images.banner, images.loadingFile, images.readyFile]) {
    if (texture !== undefined) destroyTextureAndRevokeBlobURL(texture, true);
  }
}
