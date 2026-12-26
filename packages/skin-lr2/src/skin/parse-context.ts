import type { BeatorajaChartEntry } from './beatoraja-charts.ts';
import type { BeatorajaParseState } from './beatoraja-commands.ts';
import type { BeatorajaDigitColumns, BeatorajaGaugeEntry } from './beatoraja-dialect.ts';
import type { LR2SkinConfig } from './config.ts';
import type {
  LR2BarBodyKind,
  LR2BarGraphMuki,
  LR2CustomFile,
  LR2CustomOption,
  LR2DestinationRect,
  LR2NumberAlignment,
  LR2NumberRange,
  LR2ScratchFlip,
  LR2SkinDialect,
  LR2SkinTiming,
  LR2SliderMuki,
  LR2SystemFont,
  LR2TextAlignment,
} from './types.ts';

export interface SourceRect {
  gr: number;
  x: number;
  y: number;
  w: number;
  h: number;
  divx: number;
  divy: number;
  cycle: number;
  timer: number;
}

/**
 * One slot of a command that takes an index (`#SRC_NOWJUDGE_1P,5`, `#DST_BAR_LAMP,3`). LR2 keeps a source and a
 * destination per index: a second source replaces the first, and every destination row joins the same chain.
 */
export interface IndexedSlot<T> {
  source?: T;
  destinations: LR2DestinationRect[];
}

interface NumberSourceEntry extends DigitsSourceEntry {
  num: number;
}

interface GrooveGaugeSourceEntry {
  source: SourceRect;
  addX: number;
  addY: number;
}

interface NowJudgeSourceEntry {
  source: SourceRect;
  noShift: boolean;
}

/** A digit sheet with its alignment and digit count: `#SRC_NUMBER`, `#SRC_NOWCOMBO_*` and `#SRC_BAR_LEVEL`. */
export interface DigitsSourceEntry {
  source: SourceRect;
  alignment: LR2NumberAlignment;
  padding: number;
  /** What beatoraja reads after `padding`. LR2 has no such columns. */
  beatorajaColumns: BeatorajaDigitColumns;
}

interface BGASourceEntry {
  noBase: boolean;
  noLayer: boolean;
  noPoor: boolean;
}

/** beatoraja's `#SRC_BAR_GRAPH`: the cells of a folder's distribution and what it counts. */
export interface FolderGraphSourceEntry {
  source: SourceRect;
  distribution: 'lamp' | 'rank';
}

interface TextSourceEntry {
  font: number;
  st: number;
  alignment: LR2TextAlignment;
  edit: number;
  panel: number;
}

interface BarGraphSourceEntry {
  source: SourceRect;
  type: number;
  muki: LR2BarGraphMuki;
  numberRange?: LR2NumberRange;
}

interface SliderSourceEntry {
  source: SourceRect;
  type: number;
  muki: LR2SliderMuki;
  range: number;
  disabled: boolean;
  numberRange?: LR2NumberRange;
}

interface ChartSourceEntry {
  source: SourceRect;
  fieldWidth: number;
  fieldHeight: number;
  start: number;
  end: number;
}

interface ButtonSourceEntry {
  source: SourceRect;
  type: number;
  click: number;
  panel: number;
  plusOnly: number;
  /** beatoraja's `length` column: how many states the cells are split into; 0 for one a cell. */
  length: number;
}

interface OnMouseSourceEntry {
  source: SourceRect;
  panel: number;
  hitOffsetX: number;
  hitOffsetY: number;
  hitWidth: number;
  hitHeight: number;
}

interface ReadmeSourceEntry {
  font: number;
  lineSpacing: number;
}

export interface BarBodySourceEntry {
  kind: LR2BarBodyKind;
  source: SourceRect;
}

interface BarTitleSourceEntry {
  font: number;
  alignment: LR2TextAlignment;
}

/** One `#CUSTOMFILE` the skin offers: the path it stands for, and the name chosen for its `*`. */
export interface CustomFileEntry {
  /** The normalized path up to the end of the declared pattern, in lowercase. */
  pattern: string;
  /** What replaces the `*`. */
  value: string;
  /** The file the pattern resolved to. */
  path: string;
}

/** A value for each of the two players, as `_1P` / `_2P` commands declare. */
export interface PerSide<T> {
  '1P': T;
  '2P': T;
}

/** {@link PerSide}, with the third place beatoraja's 9-key skins show judgments in. */
export interface PerJudgeRegion<T> extends PerSide<T> {
  '3P': T;
}

export interface ParseContext {
  imagePaths: string[];
  /** `#HELPFILE` paths as authored, the first ten. */
  helpFiles: string[];
  /** Declared `#LR2FONT` paths (declaration index = font index). */
  lr2FontPaths: string[];
  /** Declared `#FONT,size` sizes for system-font fallback. */
  systemFonts: LR2SystemFont[];
  imageSources: SourceRect[];
  imageDstGroups: LR2DestinationRect[][];
  noteSources: Map<string, SourceRect[]>;
  /** `#SRC_NOWJUDGE_*` / `#DST_NOWJUDGE_*` by judge index: 0..5, and beatoraja's 6. */
  nowJudges: PerJudgeRegion<IndexedSlot<NowJudgeSourceEntry>[]>;
  numberSources: NumberSourceEntry[];
  numberDstGroups: LR2DestinationRect[][];
  /** `#SRC_GROOVEGAUGE` by player. */
  grooveGauges: IndexedSlot<GrooveGaugeSourceEntry>[];
  /** `#SRC_GROOVEGAUGE(_EX)` with its destination, in order, as beatoraja reads them. */
  beatorajaGauges: BeatorajaGaugeEntry[];
  /** `#SRC_NOWCOMBO_*` by judge index: 0..5, and beatoraja's 6. */
  nowCombos: PerJudgeRegion<IndexedSlot<DigitsSourceEntry>[]>;
  /** `#SRC_JUDGELINE` by player. */
  judgeLines: IndexedSlot<SourceRect>[];
  /** `#SRC_LINE` by player. */
  measureLines: IndexedSlot<SourceRect>[];
  bgaSources: BGASourceEntry[];
  bgaDstGroups: LR2DestinationRect[][];
  textSources: TextSourceEntry[];
  textDstGroups: LR2DestinationRect[][];
  bargraphSources: BarGraphSourceEntry[];
  bargraphDstGroups: LR2DestinationRect[][];
  sliderSources: SliderSourceEntry[];
  sliderDstGroups: LR2DestinationRect[][];
  /** `#SRC_GAUGECHART_*` by gauge kind (0 green, 1 red). */
  gaugeCharts: PerSide<IndexedSlot<ChartSourceEntry>[]>;
  /** `#SRC_SCORECHART` by line (0 this play, 1 personal best, 2 target). */
  scoreCharts: IndexedSlot<ChartSourceEntry>[];
  /** The graphs only beatoraja draws, in order, with their destinations. */
  beatorajaCharts: BeatorajaChartEntry[];
  /** The rest of what only beatoraja reads. */
  beatoraja: BeatorajaParseState;
  buttonSources: ButtonSourceEntry[];
  buttonDstGroups: LR2DestinationRect[][];
  onMouseSources: OnMouseSourceEntry[];
  onMouseDstGroups: LR2DestinationRect[][];
  /** `#SRC_README` by index (0 the text, 1 the second viewer). */
  readmes: IndexedSlot<ReadmeSourceEntry>[];
  mouseCursorSources: SourceRect[];
  mouseCursorDstGroups: LR2DestinationRect[][];
  /** `#SRC_BAR_FLASH` / `#DST_BAR_FLASH`. */
  barFlash: IndexedSlot<SourceRect>;
  /** `#SRC_BAR_RIVAL` by outcome. */
  barRivals: IndexedSlot<SourceRect>[];
  /** `#SRC_BAR_MY_LAMP` by clear lamp. */
  barMyLamps: IndexedSlot<SourceRect>[];
  /** `#SRC_BAR_RIVAL_LAMP` by clear lamp. */
  barRivalLamps: IndexedSlot<SourceRect>[];
  /** beatoraja's `#SRC_BAR_LABEL` by label. */
  barLabels: IndexedSlot<SourceRect>[];
  /** beatoraja's `#SRC_BAR_TROPHY` by trophy. */
  barTrophies: IndexedSlot<SourceRect>[];
  /** beatoraja's `#SRC_BAR_GRAPH` / `#DST_BAR_GRAPH`; the last source counts. */
  barGraph: IndexedSlot<FolderGraphSourceEntry>;
  /**
   * Song-select bar `#SRC_BAR_BODY` definitions (one per kind id 0..9). Sparse — only kinds the skin actually defines
   * have an entry.
   */
  barBodySources: BarBodySourceEntry[];
  /**
   * `#DST_BAR_BODY_OFF` keyframes per slot index 0..29. Sparse like the play-skin DST groups — slot 0 is the topmost
   * off-state position.
   */
  barBodyOffDstGroups: LR2DestinationRect[][];
  /** `#DST_BAR_BODY_ON` keyframes per slot index 0..29 (focus-state). */
  barBodyOnDstGroups: LR2DestinationRect[][];
  /** `#BAR_CENTER` value (clamped to slot range at finalization). */
  barCenter: number;
  /** `#BAR_AVAILABLE,from,to`: the slots a click can move the focus to. */
  barAvailable: { from: number; to: number } | undefined;
  /** `#SRC_BAR_TITLE` by index (0 a chart's title, 1 a newly added chart's, 2-10 beatoraja's kinds of bar). */
  barTitles: IndexedSlot<BarTitleSourceEntry>[];
  /** `#SRC_BAR_LEVEL` by difficulty. */
  barLevels: IndexedSlot<DigitsSourceEntry>[];
  /** `#SRC_BAR_LAMP` by clear lamp. */
  barLamps: IndexedSlot<SourceRect>[];
  /** `#SRC_BAR_RANK` by rank. */
  barRanks: IndexedSlot<SourceRect>[];
  laneRects: LR2DestinationRect[];
  /** Declaration index of the first `#DST_NOTE`. */
  noteDeclarationOrder?: number;
  /** What the player picked for the skin. */
  config: LR2SkinConfig;
  /** Which of `count` files the `RANDOM` of `file` takes. */
  pickRandomFile: (file: string, choices: readonly string[]) => number;
  customOptions: LR2CustomOption[];
  customFiles: LR2CustomFile[];
  /** Every resolved `#CUSTOMFILE`, in declaration order. */
  customFileEntries: CustomFileEntry[];
  transparentColor?: { r: number; g: number; b: number };
  trueOps: Set<number>;
  /** The scene's ops the `#IF` rows asked for, and whether each held; see `LR2SkinOrigin.conditions`. */
  stateConditions: Map<number, boolean>;
  /** The ops below 900 the skin set by itself, which no longer say anything of the scene. */
  ownOps: Set<number>;
  timing: LR2SkinTiming;
  scratchFlip: LR2ScratchFlip;
  /** `#NOBGA`: the skin has no place for the BGA. */
  noBGA: boolean;
  /** Which program's reading of the shared CSV format the skin was written for. */
  dialect: LR2SkinDialect;
  name: string;
  width: number;
  height: number;
  /**
   * `true` once the parser has seen a valid `#RESOLUTION,<index>` or `#RESOLUTION,<w>,<h>` directive, or an
   * `#INFORMATION` row with the screen's size. When the skin omits both we leave this `false` and {@link autoDetectCanvasFromObservedCoordinates} kicks in at the end of the
   * parse, snapping {@link width} / {@link height} to the smallest standard canvas that contains the bulk of the
   * skin's authored DST coordinates. LR2 themes from the 1280×720 / 1920×1080 era frequently ship without
   * `#RESOLUTION` (LITONE4 is the smoking gun — every coord is in 1920×1080 space, header is empty), so the
   * post-parse detection is what keeps the chrome from getting clipped to the legacy 640×480 default canvas.
   */
  explicitResolution: boolean;
  /**
   * Right-bottom corner `(x + w, y + h)` of every `#DST_*` keyframe parsed in this skin. Used by the canvas
   * auto-detector to find the design resolution when `#RESOLUTION` is omitted. We push from
   * {@link appendDestinationKeyframe} so EVERY `#DST_*` lineage contributes — image / number / text / slider / bar
   * body / etc. all share the same canvas. Entries with negative `x` or `y` (animation slide-in / slide-out
   * starting points that arrive from / depart to off-screen) are excluded; including them would skew the
   * percentile-based detection toward the animation reach instead of the rendered canvas.
   */
  observedDstCorners: Array<readonly [number, number]>;
  /** The sizes of the destinations at the origin, where a background covers the canvas. */
  observedOriginSizes: Array<readonly [number, number]>;
  /**
   * Counter for {@link destinationOrders}. `#INCLUDE`d files count on from the including one, so a later value always
   * means a later line of the skin.
   */
  nextDeclarationOrder: number;
  /**
   * The order of each destination chain's first row. LR2 draws everything it queued for a frame sorted by the line of
   * the `#DST_*` row it came from, whatever kind of element it is and wherever its `#SRC_*` stands.
   */
  destinationOrders: Map<readonly LR2DestinationRect[], number>;
}

/** The slot of `index`, created when this is its first command; `undefined` outside the range LR2 accepts. */
export function indexedSlot<T>(slots: IndexedSlot<T>[], index: number, count: number): IndexedSlot<T> | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    return undefined;
  }
  return (slots[index] ??= { destinations: [] });
}
