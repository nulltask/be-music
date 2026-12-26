/**
 * What the beatoraja select view's skin reads of the screen (`BeatorajaSelectView`), through
 * `@be-music/skin-beatoraja/scene`: the frame's select input (the focused bar and its chart's facts, the folder, the
 * search, the list's key-mode filter and sort, the player's LN MODE, the skin, the judge timing, the bar's best lamp, the
 * record, the folder's counts, the clock), the texts, numbers and image-set values resolved from it, and the active
 * ops: the skin's options and the focused bar's ops.
 *
 * The part reads the view's state through {@link BeatorajaSelectSkinStateContext}; the select view passes it.
 */

import { buildBaseOpSet } from '@be-music/skin-beatoraja';
import {
  beatorajaPlannedPlayStyle,
  beatorajaWallClockOf,
  resolveBeatorajaConstantOps,
  resolveBeatorajaSelectBarOps,
  resolveBeatorajaSelectNumber,
  resolveBeatorajaSelectRefValue,
  resolveBeatorajaSelectScreenOps,
  resolveBeatorajaSelectText,
  resolveBeatorajaOptionIndex,
  resolveBeatorajaPlayOptionIndex,
  type BeatorajaScreenNumberInput,
  type BeatorajaSelectInput,
  type BeatorajaSelectRecord,
} from '@be-music/skin-beatoraja/scene';
import type { ClearLamp } from '@be-music/player-engine/ruleset';
import {
  resolveLibraryChartPlayVariant,
  type LibraryChart,
  type LibraryEntry,
  type LibraryFolder,
  type PlayOptions,
  type ReplayAutoSaveRule,
} from '@be-music/player-scene-model';
import type { BeatorajaSceneKit } from '../../../skin/beatoraja/scene-kit.ts';
import { seededChartFileHashes } from '../../../collection/chart-hash.ts';
import type { SceneVolumes } from '../../types.ts';
import { showsChartBGA } from '../screen-clock.ts';
import { beatorajaVolumesOf } from '../volumes.ts';
import type { BeatorajaListOptions } from './buttons.ts';
import { selectChartFacts } from './chart-facts.ts';
import type { FolderStatus } from './folder-status.ts';

export const LONG_NOTE_MODE_INDICES: Readonly<Record<PlayOptions['longNoteMode'], 0 | 1 | 2>> = {
  LN: 0,
  CN: 1,
  HCN: 2,
};

/** What the skin state reads on the select view: its fields and methods of these names. */
export interface BeatorajaSelectSkinStateContext {
  /** The skin and the player's options for it. */
  readonly options: Pick<BeatorajaSceneKit, 'skinConfig'> & {
    readonly skin: Pick<BeatorajaSceneKit['skin'], 'name' | 'author'>;
  };
  /** The play options, which the skin's option buttons show and step. */
  readonly playOptions?: Partial<PlayOptions>;
  readonly entries: ReadonlyArray<LibraryEntry>;
  /** The cursor: `entries[currentIndex]` is the focused bar. */
  readonly currentIndex: number;
  /** The search as typed. */
  readonly searchQuery: string;
  /** The signed-in player's name. */
  readonly playerName?: string | undefined;
  /** The list's filters and sort (the MODE and SORT buttons and the difficulty filter's). */
  readonly list: BeatorajaListOptions;
  currentFolderLabel(): string;
  /** The best clear lamp of a chart or course bar, as its op (`beatorajaClearLampOp`); `undefined` for none. */
  lampOpOf(entry: LibraryEntry): number | undefined;
  /** The focused bar's replay slots and the one picked (`SelectFrame.replaySlots`), when the host keeps them. */
  readonly replaySlots?: { readonly exists: readonly boolean[]; readonly selected: number };
  /** The best record of a chart or course bar; none for a bar never played. */
  recordOf?(entry: LibraryEntry): BeatorajaSelectRecord | undefined;
  /** The rival with a score on a chart, and the rival's lamp on it. */
  rivalOf?(chart: LibraryChart): { readonly name: string; readonly lamp: ClearLamp } | undefined;
  /** The player's volumes, when the host has them. */
  readonly volumes?: SceneVolumes | undefined;
  /** The rule each replay slot is saved by after a play, when the host keeps replay slots. */
  readonly replayAutoSave?: readonly ReplayAutoSaveRule[] | undefined;
  /** Whether a play may better the record's score, when the host tells. */
  readonly savesScore?: boolean | undefined;
  /** Whether a chart and its music are favourites. */
  favoritesOf?(chart: LibraryChart): { readonly music: boolean; readonly chart: boolean };
  /** A folder's charts by lamp and by rank. */
  folderStatusOf?(folder: LibraryFolder): FolderStatus;
  /** The option panel open (1-3), or none. */
  readonly panel?: number;
  /** The wall clock, the time the page has run and the frame rate; the wall clock alone when absent. */
  readClock?(): Pick<BeatorajaScreenNumberInput, 'wallClock' | 'operatingMs' | 'fps'>;
}

/** What the skin reads of the screen. See the module comment. */
export class BeatorajaSelectSkinState {
  private readonly ctx: BeatorajaSelectSkinStateContext;

  constructor(ctx: BeatorajaSelectSkinStateContext) {
    this.ctx = ctx;
  }

  /**
   * Stable per-skin op set — `skin_config.option` picks plus any always-on flags. Cached because
   * `buildBaseOpSet` walks the option map; recompute only when a new kit invalidates the
   * cache. Live per-frame ops (focused-bar kind, chart keymode) are added on top in
   * {@link computeActiveOps}.
   */
  baseOps(): ReadonlySet<number> {
    if (this.cachedBaseOps !== undefined) return this.cachedBaseOps;
    this.cachedBaseOps = buildBaseOpSet(this.ctx.options.skinConfig?.option);
    return this.cachedBaseOps;
  }
  cachedBaseOps: ReadonlySet<number> | undefined;

  /**
   * Per-frame active op set: the stable base ops, the screen's and the focused bar's ops. Without the bar's ops the
   * info pane stays hidden: its destinations are gated on `op:[2]` (`SONGBAR`).
   */
  computeActiveOps(): ReadonlySet<number> {
    const base = this.baseOps();
    // The player's CONSTANT setting lights `OPTION_CONSTANT` on every bar: beatoraja reads the selected bar's play
    // config, and Be-Music keeps one for every key mode.
    const constantOps = resolveBeatorajaConstantOps(this.ctx.playOptions?.visualConstant);
    // The bar's ops: the folder, course or chart bar with its key mode, traits, difficulty, judge rank and clear lamp
    // (`resolveBeatorajaSelectBarOps`), none without a bar. The screen's own are lit on any.
    const input = this.selectInput();
    return new Set([
      ...base,
      ...constantOps,
      ...resolveBeatorajaSelectScreenOps(input),
      ...resolveBeatorajaSelectBarOps(input),
    ]);
  }

  /**
   * What the skin reads of the screen (`@be-music/skin-beatoraja/scene`): the focused bar and its chart's facts, the
   * folder, the search, the list's key-mode filter and sort, the player's LN MODE, the skin, the play options, the
   * bar's record, lamp and replay slots, a folder's counts, the favourites and the clock. Built once per frame by the
   * view's draw; read through it for every value, text and image of the frame.
   */
  selectInput(): BeatorajaSelectInput {
    if (this.frameInput !== undefined) return this.frameInput;
    const entry = this.ctx.entries[this.ctx.currentIndex];
    const { ctx } = this;
    const { playOptions } = ctx;
    const offset = playOptions?.judgeTimingMs ?? ctx.options.skinConfig?.offset;
    // A random course bar has no record.
    const lampOp =
      entry === undefined || (entry.kind === 'course' && entry.course.random !== undefined)
        ? undefined
        : entry.kind === 'folder'
          ? undefined
          : this.ctx.lampOpOf(entry);
    const record = entry !== undefined && entry.kind !== 'folder' ? ctx.recordOf?.(entry) : undefined;
    const folder = entry?.kind === 'folder' ? entry.folder : undefined;
    const chart = entry?.kind === 'chart' ? entry.chart : undefined;
    const rivalName = chart !== undefined ? ctx.rivalOf?.(chart)?.name : undefined;
    const chartHashes = chart !== undefined ? seededChartFileHashes(chart.chart) : undefined;
    return {
      focused: entry,
      position: { index: ctx.currentIndex, count: ctx.entries.length },
      ...(record !== undefined ? { record } : {}),
      // Counted when the skin asks: a folder can hold the whole library. Getters of the input itself, as a spread would
      // read them.
      get folderLamps() {
        return folder === undefined ? undefined : ctx.folderStatusOf?.(folder).lamps;
      },
      get folderRanks() {
        return folder === undefined ? undefined : ctx.folderStatusOf?.(folder).ranks;
      },
      ...(entry?.kind === 'chart' && ctx.favoritesOf !== undefined ? { favorites: ctx.favoritesOf(entry.chart) } : {}),
      ...(playOptions !== undefined
        ? {
            playConfig: playOptions,
            options: playOptions,
            bga: showsChartBGA(playOptions.bga, playOptions.autoPlay === true),
          }
        : {}),
      ...(chart !== undefined ? { chart: selectChartFacts(chart) } : {}),
      playStyle: beatorajaPlannedPlayStyle(
        chart !== undefined ? resolveLibraryChartPlayVariant(chart) : undefined,
        playOptions?.battleMode,
      ),
      ...(rivalName !== undefined ? { rivalName } : {}),
      ...(chartHashes !== undefined ? { chartHashes } : {}),
      ...(ctx.replayAutoSave !== undefined ? { replayAutoSave: ctx.replayAutoSave } : {}),
      ...(ctx.savesScore !== undefined ? { savesScore: ctx.savesScore } : {}),
      volumes: beatorajaVolumesOf(ctx.volumes),
      folderLabel: this.ctx.currentFolderLabel(),
      searchText: this.ctx.searchQuery,
      ...(ctx.playerName !== undefined ? { playerName: ctx.playerName } : {}),
      list: this.ctx.list,
      ...(this.ctx.playOptions?.longNoteMode !== undefined
        ? { lnMode: LONG_NOTE_MODE_INDICES[this.ctx.playOptions.longNoteMode] }
        : {}),
      skin: { name: this.ctx.options.skin.name, author: this.ctx.options.skin.author },
      judgeTiming: typeof offset === 'number' && Number.isFinite(offset) ? offset : 0,
      ...(lampOp !== undefined ? { lampOp } : {}),
      ...(this.ctx.replaySlots !== undefined
        ? { replaySlots: this.ctx.replaySlots.exists, selectedReplaySlot: this.ctx.replaySlots.selected }
        : {}),
      ...(ctx.readClock?.() ?? { wallClock: beatorajaWallClockOf(new Date()) }),
    };
  }

  /** The frame's {@link selectInput}, while the view draws it. */
  frameInput: BeatorajaSelectInput | undefined;

  resolveSelectionText(refOp: number): string | undefined {
    return resolveBeatorajaSelectText(refOp, this.selectInput());
  }

  resolveSelectionNumber(refOp: number): number | undefined {
    return resolveBeatorajaSelectNumber(refOp, this.selectInput());
  }

  resolveSelectionRefValue(refOp: number): number {
    const input = this.selectInput();
    // beatoraja's select screen shows the player's LN MODE on the LNMODE image, not the focused chart's.
    const playOptions = this.ctx.playOptions ?? {};
    // The option panels 1-7 (`IndexType.panel1`-`panel7`): whether each is open.
    if (refOp >= 1 && refOp <= 7) return this.ctx.panel === refOp ? 1 : 0;
    const chart = input.focused?.kind === 'chart' ? input.focused.chart : undefined;
    const rivalLamp = chart !== undefined ? this.ctx.rivalOf?.(chart)?.lamp : undefined;
    return (
      resolveBeatorajaOptionIndex(refOp, {
        ...(playOptions.longNoteMode !== undefined ? { longNoteMode: playOptions.longNoteMode } : {}),
        hsFix: playOptions.hsFix,
        lampOp: input.lampOp,
        // The clear to compare with (371) is the rival's on this screen.
        ...(rivalLamp !== undefined ? { previousLamp: rivalLamp } : {}),
      }) ??
      resolveBeatorajaPlayOptionIndex(refOp, playOptions) ??
      resolveBeatorajaSelectRefValue(refOp, input)
    );
  }
}
