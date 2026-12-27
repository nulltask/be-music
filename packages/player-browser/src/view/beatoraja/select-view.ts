/**
 * The beatoraja family's select view: a beatoraja select skin (`header.type` 5, `select.json` / `selectmain.lua`) drawn
 * by `BeatorajaPlaySkinView`, its canvas fitted into the window, with the bar list (`select/rows.ts`) drawn into the
 * skin at its `songlist` anchor and the README dialog over it. It draws the select session's frames: what the skin reads
 * of the screen comes from the scene mapping of `@be-music/skin-beatoraja/scene` (`select/skin-state.ts`: the bar ops,
 * numbers, texts and image-set values over the focused bar, the list options and the records), the focused chart's
 * images and graphs from `select/chart-images.ts`, the search prompt from `select/search.ts`, and beatoraja's scene
 * timers from the frames: the scene (0) from the entry, the bar change (11) whenever the bar under the cursor changes.
 * The list glides to the cursor, the short way round a wrap.
 *
 * A click on a bar takes it, a finger's tap moves the cursor onto it first, and any other mouse button closes the
 * folder (`select/bar-pointer.ts`); the wheel moves the cursor a bar a notch. The skin's buttons come back as intents:
 * PLAY / AUTO / PRACTICE, READ TEXT, the song and chart favourites, and those of `select/buttons.ts`: the list's
 * filters and sort, the replays and their auto-save rules, the settings' dialogs and the option buttons, which step the
 * play options as beatoraja's select screen does; the JUDGE TIMING button steps the skin's timing offset. The sliders
 * of the list and of the volumes ask for the place in the list and the volume they are dragged to.
 */

import { LR2_OP, LR2_TIMER } from '@be-music/skin-lr2/ids';
import {
  BEATORAJA_BUTTON,
  TIMER_SCENE_START,
  TIMER_SONGBAR_CHANGE,
  type BeatorajaSkinConfig,
} from '@be-music/skin-beatoraja';
import {
  beatorajaClearLampOp,
  resolveBeatorajaFolderDistribution,
  resolveBeatorajaSelectFloat,
  resolveBeatorajaSelectGraphValue,
  resolveBeatorajaSelectSliderValue,
} from '@be-music/skin-beatoraja/scene';
import { isFavorite, type LibraryChart, type LibraryEntry } from '@be-music/player-scene-model';
import { Container } from 'pixi.js';
import { resolveChartSource } from '../../collection/collection.ts';
import { hasReadtextForChart } from '../../collection/readtext.ts';
import type { BrowserChartCollection } from '../../collection/types.ts';
import type { BeatorajaKit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaSkinAudio } from '../../skin/beatoraja/audio.ts';
import { loadBeatorajaChartImages, type BeatorajaChartImages } from '../../skin/beatoraja/chart-images.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import { SelectReadmeDialog } from '../shared/readme-dialog.ts';
import type { IntentSink, SelectFrame, SelectIntent, SelectView } from '../types.ts';
import { beatorajaSceneNowMs, BeatorajaSkinStage, resolveSkinCustomOffsets } from './scene-frame.ts';
import { FrameRate, readScreenClock } from './screen-clock.ts';
import { beatorajaRankingTimerOnScreen } from './host-inputs.ts';
import { BeatorajaSelectChartImages, type BeatorajaSelectChartImagesContext } from './select/chart-images.ts';
import { BeatorajaListWheel, resolveBeatorajaBarTap, type BeatorajaBarPointer } from './select/bar-pointer.ts';
import {
  resolveBeatorajaSelectButton,
  steppedBeatorajaListOptions,
  type BeatorajaListOptions,
} from './select/buttons.ts';
import { FolderStatusCache } from './select/folder-status.ts';
import { resolveListPosition, wrapListIndex } from './select/list-position.ts';
import { BeatorajaSelectRows, type BeatorajaSelectRowsContext } from './select/rows.ts';
import { BeatorajaSelectSearch, type BeatorajaSelectSearchContext } from './select/search.ts';
import {
  BeatorajaSelectSkinState,
  LONG_NOTE_MODE_INDICES,
  type BeatorajaSelectSkinStateContext,
} from './select/skin-state.ts';
import { beatorajaVolumeIntent } from './volumes.ts';

const log = logger('beatoraja-select');

/**
 * Fraction of the gap between the list's glide and the cursor closed each 60 Hz frame: `0.25` lands inside ~150 ms,
 * responsive without looking jumpy. The glide snaps to the cursor once the gap drops below
 * {@link SCROLL_SNAP_THRESHOLD}, so it does not wander towards it forever.
 */
const SCROLL_TWEEN_RATE = 0.25;
const SCROLL_SNAP_THRESHOLD = 0.005;
/** One frame at 60 Hz, in ms: the glide's step. */
const FRAME_MS = 1000 / 60;

/** The JUDGE TIMING button's range (ms), as beatoraja's judge-offset slider. */
const JUDGE_TIMING_LIMIT_MS = 500;

/** The song list's slider (`FloatPropertyFactory.RateType` 1): its rate is the cursor's place in the list. */
const LIST_POSITION_RATE = 1;

/** What the view's parts read and drive on it. */
type BeatorajaSelectViewContext = BeatorajaSelectRowsContext &
  BeatorajaSelectSearchContext &
  BeatorajaSelectChartImagesContext &
  BeatorajaSelectSkinStateContext;

export interface BeatorajaSelectViewOptions {
  /** Where the skin's Lua sounds play (`main_state.audio_*`); they are silent without it. */
  readonly skinSounds?: BeatorajaSkinAudio;
  /**
   * The skin's JUDGE TIMING button (act 74) changed its options (`offset`): the host keeps them. The view draws with
   * them at once.
   */
  readonly onSkinConfigChange?: (config: BeatorajaSkinConfig) => void;
  /**
   * Decodes a chart's own images for the skin's synthetic slots; `loadBeatorajaChartImages` over the library's files
   * by default.
   */
  readonly loadChartImages?: (
    chartEntry: LibraryChart,
    library: BrowserChartCollection,
  ) => Promise<BeatorajaChartImages>;
}

/** The bar's own object (its chart, folder or course), which stays the same across the lists that show it. */
function barTarget(entry: LibraryEntry | undefined): object | undefined {
  if (entry === undefined) return undefined;
  return entry.kind === 'chart' ? entry.chart : entry.kind === 'folder' ? entry.folder : entry.course;
}

/** The beatoraja select view. See the module comment. */
export class BeatorajaSelectView implements SelectView {
  public readonly family = 'beatoraja' as const;
  /** A beatoraja skin has no launch outro: a started chart is handed on at once. */
  public readonly launchOutroMs = 0;
  public readonly root: Container = new Container();
  private kit: BeatorajaKit;
  /** The player's custom offsets of the skin. */
  private offsets: ReturnType<typeof resolveSkinCustomOffsets>;
  private readonly options: BeatorajaSelectViewOptions;
  /** The bar list, inside the skin's container at its `songlist` anchor. */
  private readonly listLayer: Container = new Container();
  private readonly readme: SelectReadmeDialog = new SelectReadmeDialog();
  /** This view as its parts read and drive it (see {@link createContext}). */
  private readonly context: BeatorajaSelectViewContext = BeatorajaSelectView.createContext(this);
  private readonly rows: BeatorajaSelectRows = new BeatorajaSelectRows(this.context);
  private readonly search: BeatorajaSelectSearch = new BeatorajaSelectSearch(this.context);
  private readonly chartImages: BeatorajaSelectChartImages = new BeatorajaSelectChartImages(this.context);
  private readonly skinState: BeatorajaSelectSkinState = new BeatorajaSelectSkinState(this.context);
  private stage: BeatorajaSkinStage;
  private host: PixiSceneHost | undefined;
  private emit: IntentSink<SelectIntent> | undefined;
  private disposed = false;
  /** The frame being drawn, or the last one: what the parts, the clicks and the buttons read. */
  private frame: SelectFrame | undefined;
  /** The option panel shown, for its timers and ops. */
  private shownPanel: number | undefined;
  /** When the scene was last entered, on the host clock: the scene timers count from it. */
  private enteredAtMs = Number.NaN;
  private lastDrawMs: number | undefined;
  /**
   * The list's glide: a fractional cursor chasing the frame's cursor, which the rows are laid out around, so a jump
   * glides instead of teleporting. Shifted by the list's length on a wrap, so the glide takes the short way round.
   */
  private scrollPosition = 0;
  /** The list the glide follows; a new one (a folder opened, a filter changed) snaps the glide to the cursor. */
  private shownEntries: readonly LibraryEntry[] | undefined;
  /** The focused bar's own object, to start the bar-change timer when it changes. */
  private focusedTarget: object | undefined;
  private readonly frameRate = new FrameRate();
  private readonly folderStatus = new FolderStatusCache();
  /** The scene timers started, on the screen's own clock (ms since the entry); a timer not in it has not started. */
  private readonly timerStartedAt = new Map<number, number>();
  /**
   * The list's filters and sort the buttons step from: the frame's, or what the view last asked for until the next
   * frame shows the session's, so a second press before that frame steps on rather than asking for the same again.
   */
  private listAsked: BeatorajaListOptions | undefined;
  private readonly wheel = new BeatorajaListWheel();

  public constructor(kit: BeatorajaKit, options: BeatorajaSelectViewOptions = {}) {
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.options = options;
    // `passive`, not `static`: Pixi hit-tests the children of an interactive container as interactive too, so the row
    // label above a row's hit sprite would take a click on the title text and hand it to this (listener-less) layer.
    // Passive leaves each child to its own mode: only the row hit sprites are hit.
    this.listLayer.eventMode = 'passive';
    this.stage = this.buildStage();
    this.root.addChild(this.stage.root);
  }

  /**
   * Takes another kit: the player's new options for the skin, or another select skin. The skin view, the bar list and
   * the search prompt are built again for it; the place in the list, the chart images and the LNMODE choice stay.
   */
  public updateKit(kit: BeatorajaKit): void {
    // The entry as loaded before (the host hands it again on every return to the screen): nothing to build.
    if (this.disposed || kit.kit === this.kit.kit) return;
    this.kit = kit;
    this.offsets = resolveSkinCustomOffsets(kit.kit);
    this.search.destroySearchPrompt();
    this.skinState.cachedBaseOps = undefined;
    this.rows.destroy();
    // The old skin view's container lets go of its children as it is destroyed: the list layer moves into the new one.
    this.stage.dispose();
    this.stage = this.buildStage();
    this.root.addChild(this.stage.root);
    if (this.host !== undefined) this.stage.fitTo(this.host);
  }

  public attach(host: PixiSceneHost, emit: IntentSink<SelectIntent>): void {
    if (this.disposed) return;
    this.host = host;
    this.emit = emit;
    this.readme.attach(
      () => host.domRoot,
      () => this.emit?.({ type: 'readtext' }),
      (index) => this.emit?.({ type: 'readtext-tab', index }),
    );
    host.app.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    host.app.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  public detach(): void {
    this.readme.detach();
    this.host?.app.canvas.removeEventListener('wheel', this.onWheel);
    this.host?.app.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.host = undefined;
    this.emit = undefined;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.detach();
    this.disposed = true;
    this.search.destroySearchPrompt();
    this.rows.destroy();
    this.listLayer.parent?.removeChild(this.listLayer);
    if (!this.listLayer.destroyed) this.listLayer.destroy({ children: true });
    this.stage.dispose();
    this.chartImages.dispose();
    this.root.parent?.removeChild(this.root);
    if (!this.root.destroyed) this.root.destroy({ children: false });
  }

  public getStageInfo(): { container: Container; width: number; height: number } {
    return this.stage.getStageInfo();
  }

  /** A beatoraja skin's search word is drawn by the skin: the host's text field is not laid over it. */
  public searchFieldRect(): undefined {
    return undefined;
  }

  public draw(frame: SelectFrame): void {
    const host = this.host;
    if (host === undefined || this.disposed) return;
    this.stage.fitTo(host);
    if (frame.clock.enteredAtMs !== this.enteredAtMs) this.startScene(frame);
    this.followList(frame);
    this.followPanel(frame);
    this.frame = frame;
    this.frameRate.tick(frame.clock.nowMs);
    this.listAsked = undefined;
    for (const event of frame.events) {
      if (event.kind === 'readtext-scroll') this.readme.scrollBy(event.delta);
    }
    this.readme.show(frame.readText);
    const view = this.stage.view;
    this.skinState.frameInput = undefined;
    this.skinState.frameInput = this.skinState.selectInput();
    const focused = frame.entries[frame.cursor];
    this.chartImages.refreshChartImagesForFocus(focused?.kind === 'chart' ? focused.chart : undefined);
    this.search.refreshSearchPrompt();
    const skinSounds = this.options.skinSounds;
    const context: BeatorajaRenderContext = {
      activeOps: this.withPanelOps(this.skinState.computeActiveOps()),
      // A timer that has not started reads `undefined`, which hides what is gated on it (the fade-out's black cover).
      getTimerStart: (timerId) =>
        this.timerStartedAt.get(timerId) ??
        beatorajaRankingTimerOnScreen(timerId, this.skinState.selectInput().ranking, 'select', frame.clock),
      nowMs: beatorajaSceneNowMs(frame.clock),
      mousePosition: this.stage.pointer,
      input: this.stage.input,
      resolveOffset: (id) => this.offsets.get(id),
      audioPlay: skinSounds === undefined ? undefined : (path, volume) => skinSounds.play(path, volume),
      audioLoop: skinSounds === undefined ? undefined : (path, volume) => skinSounds.loop(path, volume),
      audioStop: skinSounds === undefined ? undefined : (path) => skinSounds.stop(path),
    };
    view.update(context);
    // With the ops, timers and Lua context the skin's own destinations were just drawn with.
    this.folderStatus.startFrame();
    this.rows.draw(view.frameContext ?? context);
    this.skinState.frameInput = undefined;
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // The skin
  // ---------------------------------------------------------------------------------------------------------------------

  /** The skin view of the kit on its stage, with the bar list built for its `songlist`. */
  private buildStage(): BeatorajaSkinStage {
    const { skin, textures, fonts } = this.kit.kit;
    const view = new BeatorajaPlaySkinView({
      skin,
      textures,
      // The skin options' ops pick the layout variants of a select skin's destinations (ModernChic's per-option rects).
      skinConfigOps: this.skinState.baseOps(),
      // The texts and numbers follow the focused bar, as beatoraja's select screen does.
      resolveTextContent: (ref) => this.skinState.resolveSelectionText(ref),
      resolveNumberValue: (ref) => this.skinState.resolveSelectionNumber(ref),
      // The image sets with a `ref`: the MODE, SORT and LNMODE buttons' labels, the lamp.
      resolveRefValue: (ref) => this.skinState.resolveSelectionRefValue(ref),
      resolveGraphValue: (type) => resolveBeatorajaSelectGraphValue(type, this.skinState.selectInput()),
      resolveSliderValue: (type) => resolveBeatorajaSelectSliderValue(type, this.skinState.selectInput()),
      resolveFloatValue: (id) => resolveBeatorajaSelectFloat(id, this.skinState.selectInput()),
      resolveFolderDistribution: (kind) => resolveBeatorajaFolderDistribution(kind, this.skinState.selectInput()),
      screenSize: () => this.host?.app.screen,
      onButtonAction: (act, modifiers) => this.handleButtonAction(act, modifiers?.shift === true),
      onSetRate: (id, value) => this.setRate(id, value),
      resolveFontFamily: fonts !== undefined ? (id) => fonts.family(id) : undefined,
      resolveFontKind: fonts !== undefined ? (id) => fonts.kind(id) : undefined,
      // The focused chart's `#STAGEFILE` / `#BACKBMP` / `#BANNER` (-100 / -101 / -102), its BPM and notes graphs.
      chartImageProvider: (id) => this.chartImages.resolveChartImageForFocus(id),
      resolveBPMGraphData: () => this.chartImages.resolveBPMGraphDataForFocus(),
      resolveNoteDistribution: () => this.chartImages.resolveNoteDistributionForFocus(),
    });
    const stage = new BeatorajaSkinStage(view);
    // The rows lay themselves out on the stage's canvas.
    this.stage = stage;
    // At the skin's `songlist` anchor in its destinations: what the skin declares before it draws behind the bars,
    // what it declares after on top.
    view.container.addChildAt(this.listLayer, view.songListLayerInsertIndex);
    // Another skin can lay the bars out otherwise (another `liston[]` length): the rows are built again for it.
    this.rows.build(fonts, this.skinState.baseOps());
    return stage;
  }

  /** The screen entered: its timers start, and the list shows the cursor at once. */
  private startScene(frame: SelectFrame): void {
    this.enteredAtMs = frame.clock.enteredAtMs;
    this.timerStartedAt.clear();
    this.timerStartedAt.set(TIMER_SCENE_START, 0);
    this.timerStartedAt.set(TIMER_SONGBAR_CHANGE, 0);
    this.shownPanel = undefined;
    this.scrollPosition = frame.cursor;
    this.shownEntries = frame.entries;
    this.folderStatus.startList();
    this.focusedTarget = barTarget(frame.entries[frame.cursor]);
    this.lastDrawMs = undefined;
  }

  /**
   * Follows the frame's list: a new list snaps the glide to the cursor; a cursor move keeps the list where it shows now
   * relative to the bar left, so the glide takes the move's own steps to the new bar (the short way round a wrap). The
   * bar-change timer starts whenever the bar under the cursor changes or the list moves. Then the glide closes on the
   * cursor, at the same speed whatever the frame rate.
   */
  private followList(frame: SelectFrame): void {
    let moved = false;
    if (frame.entries !== this.shownEntries) {
      this.shownEntries = frame.entries;
      this.folderStatus.startList();
      this.scrollPosition = frame.cursor;
      moved = true;
    } else {
      for (const event of frame.events) {
        if (event.kind !== 'browse' || event.event.kind !== 'cursor') continue;
        const { from, to, delta } = event.event;
        this.scrollPosition += to - delta - from;
        moved = true;
      }
    }
    const target = barTarget(frame.entries[frame.cursor]);
    if (target !== this.focusedTarget) {
      this.focusedTarget = target;
      moved = true;
    }
    if (moved) this.timerStartedAt.set(TIMER_SONGBAR_CHANGE, beatorajaSceneNowMs(frame.clock));
    const steps = this.lastDrawMs === undefined ? 1 : Math.max(0, frame.clock.nowMs - this.lastDrawMs) / FRAME_MS;
    this.lastDrawMs = frame.clock.nowMs;
    const gap = frame.cursor - this.scrollPosition;
    if (Math.abs(gap) < SCROLL_SNAP_THRESHOLD) {
      this.scrollPosition = frame.cursor;
    } else {
      this.scrollPosition += gap * (1 - Math.pow(1 - SCROLL_TWEEN_RATE, steps));
    }
  }

  /**
   * The option panel the session has open (START, SELECT, or both, held), as beatoraja's `MusicSelector` shows it: the
   * panel's open timer (21-23) starts as it opens and its close timer (31-33) as it closes, which the skin's panel
   * images animate on.
   */
  private followPanel(frame: SelectFrame): void {
    if (frame.panel === this.shownPanel) return;
    const nowMs = beatorajaSceneNowMs(frame.clock);
    const previous = this.shownPanel;
    if (previous !== undefined) {
      this.timerStartedAt.delete(LR2_TIMER.PANEL1_OPEN + previous - 1);
      this.timerStartedAt.set(LR2_TIMER.PANEL1_CLOSE + previous - 1, nowMs);
    }
    if (frame.panel !== undefined) {
      this.timerStartedAt.delete(LR2_TIMER.PANEL1_CLOSE + frame.panel - 1);
      this.timerStartedAt.set(LR2_TIMER.PANEL1_OPEN + frame.panel - 1, nowMs);
    }
    this.shownPanel = frame.panel;
  }

  /** The skin's ops with the open panel's (`OPTION_PANEL1`-`3`), or no panel's (20). */
  private withPanelOps(ops: ReadonlySet<number>): ReadonlySet<number> {
    const withPanel = new Set(ops);
    withPanel.add(this.shownPanel === undefined ? LR2_OP.NO_PANEL : LR2_OP.PANEL1 + this.shownPanel - 1);
    return withPanel;
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------------------------------------------------

  /** A slider dragged to `value`, or a volume the skin's Lua sets. */
  private setRate(id: number, value: number): void {
    if (this.disposed) return;
    const intent: SelectIntent | undefined =
      id === LIST_POSITION_RATE ? { type: 'scroll-to', ratio: value } : beatorajaVolumeIntent(id, value);
    if (intent !== undefined) this.emit?.(intent);
  }

  /** The wheel moves the cursor, not while an option panel is over the list (`MusicSelectorInputProcessor`). */
  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (this.disposed || this.frame === undefined || this.frame.panel !== undefined) return;
    const delta = this.wheel.step(event);
    if (delta !== 0) this.emit?.({ type: 'browse', command: { type: 'move', delta } });
  };

  /** The right button closes the folder: the browser's menu stays shut. */
  private readonly onContextMenu = (event: Event): void => event.preventDefault();

  /**
   * A tap on visible row `rowOffset`: what `resolveBeatorajaBarTap` says for the bar shown there (around the glide,
   * wrapped). The cursor moves onto it by the rows between, so the list glides the way the player clicked. Nothing
   * while an option panel is open, as beatoraja's bars take no click then.
   */
  private handleRowPointerTap(rowOffset: number, pointer: BeatorajaBarPointer): void {
    const frame = this.frame;
    if (frame === undefined || this.disposed || frame.panel !== undefined) return;
    const total = frame.entries.length;
    if (total === 0) return;
    const { base } = resolveListPosition(this.scrollPosition, frame.cursor);
    const raw = base + (rowOffset - this.rows.centreRowIndex);
    const delta = wrapListIndex(raw, total) === frame.cursor ? 0 : raw - frame.cursor;
    for (const intent of resolveBeatorajaBarTap(pointer, delta)) this.emit?.(intent);
  }

  /**
   * A click on one of the skin's buttons (`image[].act`), as an intent. `back` steps back: Shift held, or the half of
   * the button that does (`skin-view/buttons.ts`).
   */
  private handleButtonAction(act: number, back: boolean): void {
    if (this.disposed) return;
    const emit = this.emit;
    const frame = this.frame;
    if (emit === undefined || frame === undefined) return;
    const step = back ? -1 : 1;
    switch (act) {
      // PLAY and PRACTICE pick the mode they start in, as beatoraja's do (`BMSPlayerMode.PLAY` / `PRACTICE`).
      case BEATORAJA_BUTTON.PLAY:
      case BEATORAJA_BUTTON.PRACTICE: {
        const practice = act === BEATORAJA_BUTTON.PRACTICE;
        if ((frame.playOptions.practice ?? false) !== practice)
          emit({ type: 'set-play-option', key: 'practice', value: practice });
        emit({ type: 'start', autoPlay: false });
        return;
      }
      case BEATORAJA_BUTTON.AUTOPLAY:
        emit({ type: 'start', autoPlay: true });
        return;
      case BEATORAJA_BUTTON.READTEXT:
        emit({ type: 'readtext' });
        return;
      case BEATORAJA_BUTTON.FAVORITTE_SONG:
        emit({ type: 'browse', command: { type: 'favorite', list: 'music' } });
        return;
      case BEATORAJA_BUTTON.FAVORITTE_CHART:
        emit({ type: 'browse', command: { type: 'favorite', list: 'charts' } });
        return;
      case BEATORAJA_BUTTON.JUDGE_TIMING:
        this.stepJudgeTiming(step);
        return;
      case BEATORAJA_BUTTON.OPEN_IR_WEBSITE:
        openIRWebsite();
        return;
      default: {
        const list = this.listAsked ?? frame.browse.list;
        const { entries, cursor, playOptions } = frame;
        const intents = resolveBeatorajaSelectButton(act, step, { entries, cursor, playOptions, browse: { list } });
        // What Be-Music has nothing for (the equalizer and the effects, the ranking's scroll, …) does nothing.
        if (intents === undefined) log.debug('button not implemented', { act });
        this.listAsked = { ...list, ...steppedBeatorajaListOptions(act, step, list) };
        for (const intent of intents ?? []) emit(intent);
        return;
      }
    }
  }

  /**
   * Steps the skin's judge timing offset (number 12) by 1 ms within ±500 ms, and hands the options to the host to keep.
   * The view draws with them at once.
   */
  private judgeTimingAsked: { revision: number; value: number } | undefined;

  private stepJudgeTiming(step: number): void {
    const frame = this.frame;
    if (!frame) return;
    const current =
      this.judgeTimingAsked?.revision === frame.revision
        ? this.judgeTimingAsked.value
        : frame.playOptions.judgeTimingMs;
    const next = Math.max(-JUDGE_TIMING_LIMIT_MS, Math.min(JUDGE_TIMING_LIMIT_MS, current + step));
    if (next === current) return;
    this.judgeTimingAsked = { revision: frame.revision, value: next };
    this.emit?.({ type: 'set-play-option', key: 'judgeTimingMs', value: next });
  }

  /** Whether a chart's folder has a text file. Asked every frame, and looking for one walks the files of the library. */
  private hasReadme(chart: LibraryChart): boolean {
    const { library, revision } = this.frame!;
    const known = this.readmeOf;
    if (known?.chart === chart && known.revision === revision) return known.readme;
    const readme = hasReadtextForChart(library, chart);
    this.readmeOf = { chart, revision, readme };
    return readme;
  }
  private readmeOf: { chart: LibraryChart; revision: number; readme: boolean } | undefined;

  /** Decodes a chart's own images, over the files of the library drawn. */
  private decodeChartImages(chartEntry: LibraryChart): Promise<BeatorajaChartImages> {
    const library = this.frame?.library;
    if (library === undefined) return Promise.resolve({});
    const load = this.options.loadChartImages;
    return load !== undefined
      ? load(chartEntry, library)
      : loadBeatorajaChartImages(chartEntry, resolveChartSource(library, chartEntry));
  }

  /**
   * The view as its parts read and drive it: getters over its state and the frame drawn, and arrow methods over its
   * own, so the parts reach what they need while it stays private to the view.
   */
  private static createContext(view: BeatorajaSelectView): BeatorajaSelectViewContext {
    return {
      get view(): BeatorajaPlaySkinView {
        return view.stage.view;
      },
      get options() {
        return view.kit.kit;
      },
      get listLayer(): Container {
        return view.listLayer;
      },
      get entries(): ReadonlyArray<LibraryEntry> {
        return view.frame?.entries ?? [];
      },
      get currentIndex(): number {
        return view.frame?.cursor ?? 0;
      },
      get scrollPosition(): number {
        return view.scrollPosition;
      },
      handleRowPointerTap: (rowOffset, pointer) => view.handleRowPointerTap(rowOffset, pointer),
      get searchQuery(): string {
        return view.frame?.browse.searchText ?? '';
      },
      get playerName() {
        return view.frame?.playerName;
      },
      get list() {
        return view.frame?.browse.list ?? { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' };
      },
      get playOptions() {
        const options = view.frame?.playOptions;
        return options && view.judgeTimingAsked && view.judgeTimingAsked.revision === view.frame?.revision
          ? { ...options, judgeTimingMs: view.judgeTimingAsked.value }
          : options;
      },
      currentFolderLabel: () => view.frame?.browse.path.at(-1)?.label ?? '',
      lampOpOf: (entry) => {
        const records = view.frame?.records;
        if (records === undefined) return undefined;
        const record =
          entry.kind === 'chart'
            ? records.chart(entry.chart)
            : entry.kind === 'course'
              ? records.course(entry.course)
              : undefined;
        return record !== undefined ? beatorajaClearLampOp(record.lamp) : undefined;
      },
      get replaySlots() {
        return view.frame?.replaySlots;
      },
      get replayAutoSave() {
        return view.frame?.replayAutoSave;
      },
      get volumes() {
        return view.frame?.volumes;
      },
      get savesScore() {
        return view.frame?.savesScore;
      },
      rivalLampOf: (chart) => view.frame?.records.scoreboard?.(chart)?.rival?.lamp,
      recordOf: (entry) => {
        const records = view.frame?.records;
        if (entry.kind === 'chart') return records?.chart(entry.chart);
        return entry.kind === 'course' ? records?.course(entry.course) : undefined;
      },
      favoritesOf: (chart) => {
        const browse = view.frame?.browse;
        return {
          music: browse !== undefined && isFavorite(browse, chart.id, 'music'),
          chart: browse !== undefined && isFavorite(browse, chart.id, 'charts'),
        };
      },
      get lnMode(): 0 | 1 | 2 {
        return LONG_NOTE_MODE_INDICES[view.frame?.playOptions.longNoteMode ?? 'LN'];
      },
      barRecordOf: (entry) => {
        const records = view.frame?.records;
        return entry.kind === 'chart' ? records?.chart(entry.chart) : records?.course(entry.course);
      },
      listedFolderStatusOf: (folder) =>
        view.folderStatus.readListed(folder, view.frame?.browse.list.keysFilter ?? 'ALL', (chart) =>
          view.frame?.records.chart(chart),
        ),
      folderStatusOf: (folder) =>
        view.folderStatus.read(
          folder,
          view.frame?.browse.list.keysFilter ?? 'ALL',
          view.frame?.revision ?? 0,
          (chart) => view.frame?.records.chart(chart),
        ),
      get hostFacts() {
        const { frame } = view;
        const focused = frame?.entries[frame.cursor];
        const chart = focused?.kind === 'chart' ? focused.chart : undefined;
        const facts = frame?.records.hostFacts?.(chart);
        return chart === undefined ? facts : { ...facts, readme: view.hasReadme(chart) };
      },
      get panel(): number | undefined {
        return view.shownPanel;
      },
      readClock: () => readScreenClock(view.frameRate),
      get decodeChartImages() {
        return (chartEntry: LibraryChart) => view.decodeChartImages(chartEntry);
      },
      get disposed(): boolean {
        return view.disposed;
      },
    };
  }
}

/**
 * Opens the IR (Internet Ranking) website in a new tab (OPEN_IR_WEBSITE, act 210): the LR2IR-compatible ranking most
 * beatoraja players use. The chart's MD5 is not worked out, so it opens the site's ranking page for the player to
 * search; `noopener` keeps the site from reaching back into the player.
 */
function openIRWebsite(): void {
  if (typeof window === 'undefined') return;
  window.open('http://www.dream-pro.info/~lavalse/LR2IR/search.cgi?mode=ranking', '_blank', 'noopener,noreferrer');
}
