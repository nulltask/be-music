// What the library service is given by the app around it, and what it is told of a load (`LibraryService`).

import type { SceneKind, SelectScene } from '@be-music/player-browser/host';
import type {
  BrowserDroppedFile,
  ChartCacheKeyBook,
  ChartFileHashes,
  CourseMaker,
  LoadProgressOptions,
} from '@be-music/player-browser/collection';
import type { BeatorajaThemeBundle, SkinFamilyId } from '@be-music/player-browser/skin';
import type { BestRecord } from '@be-music/player-engine/records';
import type { RulesetId } from '@be-music/player-engine/replay';
import type { BrowseSnapshot, LibraryChart, LibraryCategorySources } from '@be-music/player-scene-model';
import type { LR2PlaySkinMap, LR2Skin } from '@be-music/skin-lr2';
import type { LoadingOverlayElements } from '../loading-overlay.ts';
import type { PlayAppElements, SkinFamilyOverride } from '../types.ts';
import type { ChartDateBook } from './chart-additions.ts';
import type { ScoreboardCaches } from './scoreboard-caches.ts';

export interface LibraryServiceOptions {
  /** The loading overlay a URL load shows and every load reports its progress on, and the shell (`.playing`). */
  readonly elements: LoadingOverlayElements & Pick<PlayAppElements, 'shell'>;
  /** A chart's file hashes, cached per chart (`RecordsService`): course stages are matched by them. */
  readonly resolveChartHashes: (chartEntry: LibraryChart) => Promise<ChartFileHashes | undefined>;
  /**
   * Whether Bemuse server songs take their ReplayGain (Options → "Bemuse ReplayGain"); on when left out. After it
   * changes, {@link LibraryService.refreshBemuseReplayGain} applies it to the charts already loaded.
   */
  readonly bemuseReplayGain?: () => boolean;
  /** The course maker, whose saved courses are listed in their own folders. */
  readonly courseMaker: Pick<CourseMaker, 'courses'>;
  readonly showDiscovery: (offer: LibraryCategorySources['explore']) => void;
  /** The select screen the router keeps, on the stage or off it; `undefined` before the first. */
  readonly selectView: () => SelectScene | undefined;
  /** The kind of screen on the stage; `undefined` between screens. */
  readonly showing: () => SceneKind | undefined;
  readonly setStatus: (text: string) => void;
  /** Shows the select screen with the library as it is now. */
  readonly showSelect: () => Promise<void>;
  /** Takes the select screen off the stage while files load, when it is the one showing. */
  readonly leaveSelect: () => Promise<boolean>;
  /** Opens the select screen on `navigation` the next time it shows: a drop opens what it brought. */
  readonly browseTo: (navigation: BrowseSnapshot) => void;
  /** Starts replaying a dropped replay, once the drop's charts are listed. */
  readonly startReplayReplayFromFile: (file: BrowserDroppedFile) => Promise<void>;
  /** Loads a drop's LR2 theme files. */
  readonly loadTheme: (files: File[]) => Promise<void>;
  /** Loads a drop's beatoraja theme files. */
  readonly loadBeatorajaTheme: (files: File[]) => Promise<void>;
  /** The LR2 theme's play skins, per play variant, for the drop's log line. */
  readonly playSkins: () => LR2PlaySkinMap;
  /** The LR2 theme's select skin. */
  readonly selectSkin: () => LR2Skin | undefined;
  /** The LR2 theme's result skin. */
  readonly resultSkin: () => LR2Skin | undefined;
  /** The beatoraja theme. */
  readonly beatorajaTheme: () => BeatorajaThemeBundle | undefined;
  /** The skin family picked in the Options dialog. */
  readonly skinFamily: () => SkinFamilyOverride;
  /** Restores the selected family after a remembered folder loads. */
  readonly restoreSkin: (families: ReadonlySet<SkinFamilyId>) => Promise<void>;
  readonly confirmSkinDrop: (families: ReadonlySet<SkinFamilyId>) => Promise<SkinFamilyId | undefined>;
  /** What the Scoreboard's lists join, to hear of the player, their plays and the judge ruleset. */
  readonly scoreboardCaches: ScoreboardCaches;
  /** The judge ruleset in force, whose records the Scoreboard's lists compare; LR2 when left out. */
  readonly judgeRuleset?: () => RulesetId;
  /** A chart's best record on this device, as far as it is known without hashing the chart. */
  readonly bestRecord?: (chart: LibraryChart) => BestRecord | undefined;
  /** Applies the confirmed skin and releases the previous select scene before its replacement mounts. */
  readonly applyDroppedSkin: (family: SkinFamilyId) => void | Promise<void>;
}

export interface LibraryLoadOrigin {
  /** Time of an explicit import. Restoring a remembered folder does not count as an addition. */
  readonly addedAt?: number;
  readonly registryRows?: ReadonlyMap<string, string | undefined>;
  /** Refreshes an active select screen without interrupting other scenes. */
  readonly startup?: boolean;
  /**
   * A saved folder the player allowed to be read again: its skins return as at the start, without a prompt, and the
   * cursor stays where it is.
   */
  readonly reconnect?: boolean;
  readonly showLibraryRoot?: boolean;
  readonly entries?: readonly FileSystemEntry[];
  /** Publish this subset while the first background refresh parses the full folder. */
  firstBatch?: BrowserDroppedFile[];
  /** A direct folder drop can dismiss the initial prompt once its chart or skin content is recognized. */
  readonly droppedFolder?: { names: ReadonlySet<string>; onContent: () => void };
  readonly readFiles?: (signal?: AbortSignal) => Promise<BrowserDroppedFile[]>;
  /** The cache keys of the load's chart files, so the ones known unchanged are listed without being read. */
  readonly chartKeys?: ChartCacheKeyBook;
  /** When the load's chart files were first in the library, where the load is of a remembered folder. */
  readonly chartDates?: ChartDateBook;
  readonly onChartCacheMiss?: LoadProgressOptions['onChartCacheMiss'];
  readonly bemuseURL?: string;
  /** Opens course and skin files after the first select screen, outside the cached chart restore. */
  readonly readAuxiliaryAfter?: Promise<void>;
  /** The load's charts are in the library: after the first load, and after each time they are read again. */
  readonly onLoaded?: () => void;
}
