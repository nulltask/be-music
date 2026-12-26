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
  beatorajaWallClockOf,
  resolveBeatorajaConstantOps,
  resolveBeatorajaSelectBarOps,
  resolveBeatorajaSelectNumber,
  resolveBeatorajaSelectRefValue,
  resolveBeatorajaSelectText,
  resolveBeatorajaOptionIndex,
  resolveBeatorajaPlayOptionIndex,
  type BeatorajaScreenNumberInput,
  type BeatorajaSelectInput,
  type BeatorajaSelectRecord,
} from '@be-music/skin-beatoraja/scene';
import type {
  BrowseListOptions,
  LibraryChart,
  LibraryEntry,
  LibraryFolder,
  PlayOptions,
} from '@be-music/player-scene-model';
import type { BeatorajaSceneKit } from '../../../skin/beatoraja/scene-kit.ts';
import type { HostChartFacts } from '../../../collection/chart-facts.ts';
import { beatorajaHostInputs } from '../host-inputs.ts';
import { showsChartBGA } from '../screen-clock.ts';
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
  /** The list's key-mode filter and sort (the MODE and SORT buttons). */
  readonly list: Pick<BrowseListOptions, 'keysFilter' | 'sort'>;
  currentFolderLabel(): string;
  /** The best clear lamp of a chart or course bar, as its op (`beatorajaClearLampOp`); `undefined` for none. */
  lampOpOf(entry: LibraryEntry): number | undefined;
  /** The focused bar's replay slots and the one picked (`SelectFrame.replaySlots`), when the host keeps them. */
  readonly replaySlots?: { readonly exists: readonly boolean[]; readonly selected: number };
  /** The best record of a chart or course bar; none for a bar never played. */
  recordOf?(entry: LibraryEntry): BeatorajaSelectRecord | undefined;
  /** What the host keeps of the focused chart and of the player; the player's alone on another bar. */
  readonly hostFacts?: HostChartFacts | undefined;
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
   * Per-frame active op set: the stable base ops and the focused bar's ops. Without the bar's ops the info pane stays
   * hidden: its destinations are gated on `op:[2]` (`SONGBAR`).
   */
  computeActiveOps(): ReadonlySet<number> {
    const base = this.baseOps();
    // The player's CONSTANT setting lights `OPTION_CONSTANT` on every bar: beatoraja reads the selected bar's play
    // config, and Be-Music keeps one for every key mode.
    const constantOps = resolveBeatorajaConstantOps(this.ctx.playOptions?.visualConstant);
    // Fast path: no active entry → just the base set (includes `skin_config.option` picks).
    const entry = this.ctx.entries[this.ctx.currentIndex];
    if (entry === undefined && constantOps.length === 0) return base;

    const ops = new Set(base);
    for (const op of constantOps) ops.add(op);
    if (entry === undefined) return ops;
    // The bar's ops: the screen's fixed state, and the folder, course or chart bar with its key mode, traits,
    // difficulty, judge rank and clear lamp (`resolveBeatorajaSelectBarOps`).
    for (const op of resolveBeatorajaSelectBarOps(this.selectInput())) ops.add(op);
    return ops;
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
    const { hostFacts } = ctx;
    const { host, playerTotals } = beatorajaHostInputs(hostFacts, ctx.playerName);
    return {
      focused: entry,
      position: { index: ctx.currentIndex, count: ctx.entries.length },
      ...(record !== undefined ? { record } : {}),
      ...(record?.lastPlayedAtMs !== undefined
        ? { lastPlayed: beatorajaWallClockOf(new Date(record.lastPlayedAtMs)) }
        : {}),
      host,
      ...(playerTotals !== undefined ? { playerTotals } : {}),
      ...(hostFacts?.ranking !== undefined ? { ranking: hostFacts.ranking } : {}),
      ...(hostFacts?.hashes !== undefined ? { hashes: hostFacts.hashes } : {}),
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
        ? { playConfig: playOptions, bga: showsChartBGA(playOptions.bga, playOptions.autoPlay === true) }
        : {}),
      ...(entry?.kind === 'chart' ? { chart: selectChartFacts(entry.chart) } : {}),
      folderLabel: this.ctx.currentFolderLabel(),
      searchText: this.ctx.searchQuery,
      ...(ctx.playerName !== undefined ? { playerName: ctx.playerName } : {}),
      list: { keysFilter: this.ctx.list.keysFilter, sort: this.ctx.list.sort },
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
    return (
      resolveBeatorajaOptionIndex(refOp, {
        ...(playOptions.longNoteMode !== undefined ? { longNoteMode: playOptions.longNoteMode } : {}),
        hsFix: playOptions.hsFix,
        lampOp: input.lampOp,
        // On select the lamp to compare with is the rival's.
        previousLamp: input.ranking?.rival?.lamp,
      }) ??
      resolveBeatorajaPlayOptionIndex(refOp, playOptions) ??
      resolveBeatorajaSelectRefValue(refOp, input)
    );
  }
}
