import type { FolderFilter, CourseView, PlayOptions, SkinPlayState } from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord, BeMusicChartScoreboard, LibraryChart, LibraryEntry } from './chart.ts';
import type { BeMusicResultData } from './result-data.ts';
import type { BeMusicSkinSettingValues } from './settings.ts';
import type {
  BeMusicEffectLevel,
  BeMusicGameplayFrame,
  BeMusicGameplayLayout,
  BeMusicGameplayRuntime,
  BeMusicPlayOptionChoices,
} from './types.ts';

/** A native DOM screen. Mount once, update without replacing focused elements, dispose once. */
export interface BeMusicDOMScreen<Frame> {
  update(frame: Frame): void;
  dispose(): void;
  /** Select screens may expose their native search field to host search shortcuts. */
  focusSearch?(): void;
}

/** The host owns the mount element; the skin owns its children and event listeners. No Pixi object crosses here. */
export type BeMusicDOMFactory<Frame, Actions, Screen extends BeMusicDOMScreen<Frame> = BeMusicDOMScreen<Frame>> = (
  container: HTMLElement,
  actions: Actions,
) => Screen;

/**
 * A gameplay screen. For a skin that sets `gameplay.drawsOnDOM`, the host hands it every frame's playfield through
 * {@link drawPlayfield} instead of drawing the skin on a Canvas surface, and allocates no surface for gameplay.
 */
export interface BeMusicDOMGameplayScreen extends BeMusicDOMScreen<BeMusicDOMGameplayFrame> {
  /** Called once per frame, before the player renders, with the lanes, notes and hit effects collected for it. */
  drawPlayfield?(frame: BeMusicGameplayFrame): void;
}

export interface BeMusicDOMPresentation {
  readonly settings: BeMusicSkinSettingValues;
  readonly effects: BeMusicEffectLevel;
}

export interface BeMusicDOMSelectFrame extends BeMusicDOMPresentation {
  readonly revision: number;
  readonly entries: readonly LibraryEntry[];
  readonly selectedIndex: number;
  readonly folderLabel: string | undefined;
  readonly searchQuery: string;
  /** Present on hosts with folder-local chart filters. Null means no active conditions. */
  readonly folderMenu?: boolean;
  readonly folderFilter?: FolderFilter | null;
  /** Matching charts hidden by the playability filter because they require a connection. */
  readonly hiddenOfflineCount?: number;
  /** Why the chart filter expression searched for (`?…`) does not parse; the list is not filtered meanwhile. */
  readonly searchError?: string;
  readonly playOptions: Readonly<PlayOptions>;
  readonly playOptionChoices: BeMusicPlayOptionChoices;
  /** Whether the chart under the cursor has a README (a `.txt` file beside it); the host shows it in its own dialog. */
  readonly hasReadme: boolean;
  /** As {@link BeMusicSelectFrame.chartBestRecord}; a new function whenever the records may have changed. */
  readonly chartBestRecord?: (chart: LibraryChart) => BeMusicChartBestRecord | undefined;
  /** As {@link BeMusicSelectFrame.chartScoreboard}; a new function whenever what it answers may have changed. */
  readonly chartScoreboard?: (chart: LibraryChart) => BeMusicChartScoreboard | undefined;
  readonly launching: boolean;
}

export interface BeMusicDOMSelectActions {
  focus(index: number): void;
  activate(): void;
  back(): void;
  search(query: string): void;
  filterFolder?(filter: FolderFilter | undefined): void;
  play(autoPlay?: boolean): void;
  setPlayOption<K extends keyof PlayOptions>(key: K, value: PlayOptions[K]): void;
  /** Opens the README of the chart under the cursor, or closes the one shown. */
  readText(): void;
  gesture(): void;
}

/** Small HUD state: note arrays, textures and rendering caches stay with the Canvas renderer. */
export interface BeMusicDOMGameplayFrame extends BeMusicDOMPresentation {
  /** Design stage, layout mode, lanes, lane bounds and BGA rect, for placing DOM controls clear of the playfield. */
  readonly layout: Pick<BeMusicGameplayLayout, 'mode' | 'stage' | 'orientation' | 'lanes' | 'playfield' | 'bga'>;
  readonly chart: LibraryChart | undefined;
  readonly state: Readonly<SkinPlayState>;
  /** The 2P player's play state of a two-player play (LR2 BATTLE); `runtime.secondPlayer` has its figures. */
  readonly state2P?: Readonly<SkinPlayState>;
  /** The same resource-free HUD values available to Canvas skins. */
  readonly runtime: Readonly<BeMusicGameplayRuntime>;
  readonly playOptions: Readonly<PlayOptions>;
  readonly emptyPoor: number;
  readonly course?: CourseView;
  readonly seconds: number;
  readonly bpm: number | undefined;
  readonly progress: number | undefined;
  readonly stage: 'loading' | 'intro' | 'playing' | 'paused' | 'ending';
  readonly autoPlay: boolean;
  readonly replay: boolean;
  /** Whether {@link BeMusicDOMGameplayActions.seek} moves the play now: an AUTO play, replay or opted-in manual practice play. */
  readonly seekable: boolean;
}

export interface BeMusicDOMGameplayActions {
  pause(): void;
  restart(): void;
  quit(): void;
  /** Moves the play to chart second `seconds` and plays on from there; ignored unless the frame is `seekable`. */
  seek(seconds: number): void;
}

export interface BeMusicDOMResultFrame extends BeMusicDOMPresentation {
  readonly result: BeMusicResultData;
  readonly inputReady: boolean;
}

export interface BeMusicDOMResultActions {
  continue(): void;
  retry(): void;
}

export interface BeMusicDOMDecideFrame extends BeMusicDOMPresentation {
  readonly chart: LibraryChart;
  /** Validated pre-play title artwork URL, owned by the host. Missing/undecodable images use the title text. */
  readonly titleImage?: string;
  readonly progress: number | undefined;
  readonly inputReady: boolean;
}

export interface BeMusicDOMDecideActions {
  continue(): void;
  cancel(): void;
}

/**
 * DOM replaces select/decide/result drawing when provided. Gameplay DOM accompanies the Canvas playfield, or replaces
 * it for a skin that sets `gameplay.drawsOnDOM`.
 */
export interface BeMusicDOMSkin {
  readonly select?: BeMusicDOMFactory<BeMusicDOMSelectFrame, BeMusicDOMSelectActions>;
  readonly decide?: BeMusicDOMFactory<BeMusicDOMDecideFrame, BeMusicDOMDecideActions>;
  readonly result?: BeMusicDOMFactory<BeMusicDOMResultFrame, BeMusicDOMResultActions>;
  readonly gameplay?: BeMusicDOMFactory<BeMusicDOMGameplayFrame, BeMusicDOMGameplayActions, BeMusicDOMGameplayScreen>;
}
