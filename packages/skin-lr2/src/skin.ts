import { basename } from '@be-music/shared-utils/core';
import { readFilesIntoBytesMap, readLR2SkinInformationType } from './file-lookup.ts';
import type { LR2SkinFileEntry, LR2SkinInputFile } from './file-lookup.ts';
import {
  informationTypeToKind,
  isBattleInformationType,
  LR2_SKIN_INFORMATION_TYPE,
  informationTypeToPlayVariant,
  isSkinPathOfKind,
  scoreSkinPath,
  type LR2PlayVariant,
  type LR2SkinKind,
} from './paths.ts';
import { LR2_OP } from './ids/ops.ts';
import { createBarLayout } from './skin/bar-layout.ts';
import { addDefaultGuideLines, createBeatorajaParseState, createDialectElements } from './skin/beatoraja-commands.ts';
import { listCustomOffsets, listPlayCustomOptions, pickJudgeDetailOp } from './skin/beatoraja-offsets.ts';
import { autoDetectCanvasFromObservedCoordinates } from './skin/canvas.ts';
import {
  createBarGraphElements,
  createBGAElements,
  createButtonElements,
  createGaugeChartElements,
  createGrooveGaugeElements,
  createImageElements,
  createJudgeElements,
  createJudgeLineElements,
  createMeasureLineElements,
  createMouseCursorElements,
  createNowComboElements,
  createNumberElements,
  createOnMouseElements,
  createReadmeElements,
  createScoreChartElements,
  createBeatorajaChartElements,
  createSliderElements,
  createTextElements,
  resolveImagePath,
} from './skin/elements.ts';
import type { LR2SkinConfig } from './skin/config.ts';
import type { ParseContext } from './skin/parse-context.ts';
import { applyBeatorajaDialect, applyFlipSide, dropUnreadConditions } from './skin/post-process.ts';
import { readLR2Path } from './skin/read.ts';
import type { LR2Skin, LR2SkinDialect, LR2SkinOrigin, LR2SkinResources } from './skin/types.ts';

export { readLR2HelpFile, resolveLR2AssetBytes } from './assets.ts';
export { LR2_SPECIAL_GRAPHIC, isLR2SpecialGraphic } from './special-graphic.ts';
export type { LR2SpecialGraphic } from './special-graphic.ts';
export type { LR2PlayVariant, LR2SkinKind } from './paths.ts';
export { autoDetectCanvasFromObservedCoordinates } from './skin/canvas.ts';
export { LR2_RANDOM_FILE } from './skin/read.ts';
export type * from './skin/types.ts';

export interface LoadLR2SkinOptions {
  /** Which kind of skin to load. Defaults to `'play'`. */
  kind?: LR2SkinKind;
  /** Resource slots from the previous scene, for #IMAGE / #LR2FONT CONTINUE. */
  resources?: LR2SkinResources;
  /**
   * For `kind: 'play'` only — biases the candidate scoring toward `play_<variant>.lr2skin`. Falls back to the default
   * scoring (7K-preferred) if no file matches the requested variant.
   */
  playVariant?: LR2PlayVariant;
  /**
   * Ops to hold true while the skin's `#IF` / `#ELSEIF` chains are evaluated, on top of the parse-time defaults. A
   * host that knows the scene's whole state reads the skin for it with {@link readLR2SkinForState} instead.
   */
  parseOps?: Iterable<number>;
  /** What the player picked for the skin. */
  config?: LR2SkinConfig;
  /** A number in [0, 1), for a `#CUSTOMFILE` on `RANDOM`; the first file without it. */
  random?: () => number;
}

export async function loadLR2SkinFromFiles(
  files: Iterable<LR2SkinInputFile>,
  options: LoadLR2SkinOptions = {},
): Promise<LR2Skin | undefined> {
  // Pooled parallel read instead of the textbook `for ... await arrayBuffer()` serial loop — the latter idles on disk
  // between every read on a large theme bundle. The dedicated theme loader already calls `loadLR2SkinFromSourceFiles`
  // directly with a pre-read map; this path remains for callers (and tests) that hand a file-like array over.
  const sourceFiles = await readFilesIntoBytesMap([...files]);
  return loadLR2SkinFromSourceFiles(sourceFiles, options);
}

export function loadLR2SkinFromSourceFiles(
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  options: LoadLR2SkinOptions = {},
): LR2Skin | undefined {
  const kind = options.kind ?? 'play';
  // Index every `.lr2skin` payload's `#INFORMATION,<type>,...` declaration once, up front. The type is the canonical
  // way an authored skin tells LR2 which scene it belongs to (play/select/decide/result/…); filename conventions
  // (`play_7.lr2skin` / `select.lr2skin` / …) are a secondary signal that not every theme follows — LITONE4 ships
  // `AC7.lr2skin` for type=0, etc. Building the map once lets the filter + scorer both consult it without re-decoding
  // SJIS bytes per candidate.
  const lr2SkinPaths = [...sourceFiles.keys()].filter((path) => path.toLowerCase().endsWith('.lr2skin'));
  const skinTypeByPath = new Map<string, number>();
  for (const path of lr2SkinPaths) {
    const type = readLR2SkinInformationType(sourceFiles.get(path));
    if (type !== undefined) skinTypeByPath.set(path, type);
  }
  // Two-tier filter:
  //   1. The skin's declared `#INFORMATION` type matches the requested kind — strongest signal, used regardless of
  //      filename. Themes like LITONE4 land here.
  //   2. Filename / folder heuristic via {@link isSkinPathOfKind}. Used as a fallback for skins that omit
  //      `#INFORMATION` entirely (rare in practice) and as the universal path for the LR2 default theme (whose play
  //      skins also pass the heuristic on top of their declared type).
  // We unify both into a single Set so a skin that satisfies BOTH only counts once.
  const filtered = lr2SkinPaths.filter((path) => {
    const declaredType = skinTypeByPath.get(path);
    if (declaredType !== undefined && informationTypeToKind(declaredType) === kind) return true;
    // If a type was successfully parsed but it doesn't match the requested kind, the skin is definitively the wrong
    // scene — drop it rather than letting the filename heuristic accidentally re-include it (e.g. a `Play/`-folder
    // file that's actually a course-result skin).
    if (declaredType !== undefined) return false;
    return isSkinPathOfKind(path, kind);
  });
  // Only `play` falls back to a `.lr2skin` that says nothing of its scene: a single-skin bundle is most often a play
  // skin. One that declares another scene is never the play skin (a theme of a decide skin alone plays on the host's own
  // screen), and the other kinds return `undefined`, so the host shows its built-in one.
  const undeclared = kind === 'play' ? lr2SkinPaths.filter((path) => !skinTypeByPath.has(path)) : [];
  const candidates = filtered.length > 0 ? filtered : undeclared;
  const variant = kind === 'play' ? options.playVariant : undefined;
  const entryPath =
    candidates
      .filter((path) => variant === undefined || (skinTypeByPath.get(path) === 19) === (variant === 'fp'))
      .sort(
        (left, right) =>
          scoreSkinPath(left, kind, { variant, type: skinTypeByPath.get(left) }) -
            scoreSkinPath(right, kind, { variant, type: skinTypeByPath.get(right) }) || left.localeCompare(right, 'ja'),
      )[0] ??
    // A bundle of a play skin's CSV alone, without a `.lr2skin`.
    (kind === 'play' && lr2SkinPaths.length === 0
      ? [...sourceFiles.keys()].find((path) => path.toLowerCase().endsWith('.csv'))
      : undefined);
  if (!entryPath) {
    return undefined;
  }

  const informationType = skinTypeByPath.get(entryPath);
  const defaultOps = defaultParseOps(informationTypeToPlayVariant(informationType ?? -1) ?? variant);
  return readLR2SkinEntry(sourceFiles, {
    entryPath,
    ...(informationType !== undefined ? { informationType } : {}),
    ...(options.resources !== undefined ? { inherited: options.resources } : {}),
    stateOps: options.parseOps === undefined ? defaultOps : [...defaultOps, ...options.parseOps],
    ...(options.config !== undefined ? { config: options.config } : {}),
    ...(options.random !== undefined ? { pickRandomFile: randomFilePick(options.random) } : {}),
  });
}

/** A `RANDOM` file from `random`, which gives a number in [0, 1). */
function randomFilePick(random: () => number): ParseContext['pickRandomFile'] {
  return (_file, choices) => Math.min(Math.floor(random() * choices.length), choices.length - 1);
}

/**
 * The skin as the player's `config` has it: read again from the files it was loaded from. `random` (a number in [0, 1))
 * draws the files on `RANDOM`, which LR2 does as a screen starts. `resources` replaces the previous scene's slots, for a
 * previous scene that was read again too.
 */
export function readLR2SkinWithConfig(
  skin: LR2Skin,
  config: LR2SkinConfig,
  options: Pick<LoadLR2SkinOptions, 'random' | 'resources'> = {},
): LR2Skin {
  const loaded = loadedLR2Skin(skin);
  const { origin } = loaded;
  if (origin === undefined) return loaded;
  return readLR2SkinEntry(loaded.files, {
    ...entryOf(loaded, origin),
    ...(options.resources !== undefined ? { inherited: options.resources } : {}),
    config,
    ...(options.random !== undefined ? { pickRandomFile: randomFilePick(options.random) } : {}),
  });
}

function entryOf(loaded: LR2Skin, origin: LR2SkinOrigin): LR2SkinEntry {
  return {
    entryPath: origin.entryPath,
    ...(loaded.informationType !== undefined ? { informationType: loaded.informationType } : {}),
    ...(origin.inherited !== undefined ? { inherited: origin.inherited } : {}),
    stateOps: origin.stateOps,
    canvas: { width: loaded.width, height: loaded.height },
  };
}

/**
 * The skin as LR2 reads it for a scene in the state `stateOps`: the ops (below 900) that hold as the scene starts. LR2
 * reads a skin each time its scene starts and evaluates its `#IF` rows on the options, the chart and the result of that
 * moment, which decide the skin's elements, its timing and even the numbers of its images. Returns the skin as loaded
 * when every condition it was read with holds the same.
 */
export function readLR2SkinForState(skin: LR2Skin, stateOps: ReadonlySet<number>): LR2Skin {
  const loaded = loadedLR2Skin(skin);
  const { origin } = loaded;
  if (origin === undefined || [...origin.conditions].every(([op, held]) => stateOps.has(op) === held)) return loaded;
  const read = readLR2SkinEntry(loaded.files, {
    ...entryOf(loaded, origin),
    stateOps: [...stateOps],
    ...(loaded.config !== undefined ? { config: loaded.config } : {}),
    // A file on RANDOM stays the one drawn as the skin was loaded.
    pickRandomFile: (file, choices) => {
      const drawn = loaded.customFiles.find((entry) => entry.name === file && entry.random)?.value;
      return Math.max(0, drawn === undefined ? 0 : choices.indexOf(drawn));
    },
  });
  const config = skin.config ?? loaded.config;
  return { ...read, origin: { ...origin, loaded }, ...(config !== undefined ? { config } : {}) };
}

/** The skin `skin` was loaded as, before {@link readLR2SkinForState} read it for a scene: two readings share it. */
export function loadedLR2Skin(skin: LR2Skin): LR2Skin {
  return skin.origin?.loaded ?? skin;
}

/** One `.lr2skin` to read, and the state its `#IF` rows are evaluated in. */
interface LR2SkinEntry extends Omit<LR2SkinOrigin, 'conditions' | 'loaded'> {
  readonly informationType?: number;
  /**
   * The canvas the skin was loaded with, on one read again: LR2's screen keeps its size, and the destinations of one
   * state alone may not show it.
   */
  readonly canvas?: { readonly width: number; readonly height: number };
  readonly config?: LR2SkinConfig;
  /** Which file a `#CUSTOMFILE` on `RANDOM` takes; the first without it. */
  readonly pickRandomFile?: ParseContext['pickRandomFile'];
}

function readLR2SkinEntry(
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  { entryPath, informationType, inherited, stateOps, canvas, config, pickRandomFile = () => 0 }: LR2SkinEntry,
): LR2Skin {
  const heldOps = (dialect: LR2SkinDialect): Set<number> => {
    const ops = new Set<number>();
    for (const op of stateOps) if (op < 900) ops.add(op);
    if (dialect === 'beatoraja') ops.add(pickJudgeDetailOp(config ?? {}));
    return ops;
  };
  const createContext = (dialect: LR2SkinDialect): ParseContext => ({
    imagePaths: [],
    helpFiles: [],
    lr2FontPaths: [],
    systemFonts: [],
    imageSources: [],
    imageDstGroups: [],
    noteSources: new Map(),
    nowJudges: { '1P': [], '2P': [], '3P': [] },
    numberSources: [],
    numberDstGroups: [],
    grooveGauges: [],
    beatorajaGauges: [],
    nowCombos: { '1P': [], '2P': [], '3P': [] },
    judgeLines: [],
    measureLines: [],
    bgaSources: [],
    bgaDstGroups: [],
    textSources: [],
    textDstGroups: [],
    bargraphSources: [],
    bargraphDstGroups: [],
    sliderSources: [],
    sliderDstGroups: [],
    gaugeCharts: { '1P': [], '2P': [] },
    scoreCharts: [],
    beatorajaCharts: [],
    beatoraja: createBeatorajaParseState(),
    buttonSources: [],
    buttonDstGroups: [],
    onMouseSources: [],
    onMouseDstGroups: [],
    readmes: [],
    mouseCursorSources: [],
    mouseCursorDstGroups: [],
    barFlash: { destinations: [] },
    barRivals: [],
    barMyLamps: [],
    barRivalLamps: [],
    barLabels: [],
    barTrophies: [],
    barGraph: { destinations: [] },
    barBodySources: [],
    barBodyOffDstGroups: [],
    barBodyOnDstGroups: [],
    barCenter: 0,
    barAvailable: undefined,
    barTitles: [],
    barLevels: [],
    barLamps: [],
    barRanks: [],
    laneRects: [],
    config: config ?? {},
    pickRandomFile,
    customOptions: [],
    customFiles: [],
    customFileEntries: [],
    trueOps: heldOps(dialect),
    stateConditions: new Map(),
    ownOps: new Set(),
    timing: {},
    scratchFlip: {
      scratchSide1P: 0,
      scratchSide2P: 1,
      flipSide: false,
      reloadBanner: false,
    },
    noBGA: false,
    dialect,
    name: basename(entryPath),
    width: 640,
    height: 480,
    explicitResolution: false,
    observedDstCorners: [],
    observedOriginSizes: [],
    nextDeclarationOrder: 0,
    destinationOrders: new Map(),
  });
  let context = createContext('lr2');
  readLR2Path(sourceFiles, entryPath, context);
  if (context.dialect === 'beatoraja') {
    // The dialect shows only as the rows are read, and the two read a negated `#IF` differently.
    context = createContext('beatoraja');
    readLR2Path(sourceFiles, entryPath, context);
  }
  const playSkin = informationType !== undefined && informationTypeToKind(informationType) === 'play';
  if (context.scratchFlip.flipSide) {
    // beatoraja swaps the players in a two-player BATTLE alone.
    if (context.dialect === 'beatoraja' && !isBattleInformationType(informationType)) {
      context.scratchFlip.flipSide = false;
    } else {
      applyFlipSide(context);
    }
  }
  if (context.dialect === 'beatoraja') {
    addDefaultGuideLines(context);
    applyBeatorajaDialect(context);
  } else {
    dropUnreadConditions(context);
  }
  // CONTINUE keeps the previous scene's resource at the same slot; it is never a filename.
  for (const [paths, before] of [
    [context.imagePaths, inherited?.images],
    [context.lr2FontPaths, inherited?.fonts],
  ] as const) {
    const declared = paths.length;
    for (let index = 0; index < Math.max(declared, before?.length ?? 0); index += 1) {
      if (index >= declared || paths[index]?.toUpperCase() === 'CONTINUE') paths[index] = before?.[index] ?? '';
    }
  }
  // Auto-detect the design canvas when the skin omits `#RESOLUTION`. LITONE4 (and many other 1280×720 / 1920×1080
  // era LR2 themes) ship the directive empty, leaving the design space at the legacy 640×480 default — at which
  // point every DST coordinate overflows and the chrome appears clipped. The detector ignores aspect-ratio nuance
  // and just snaps to the smallest standard canvas (640×480, 1280×720, 1920×1080, 2560×1440) that contains the
  // 90 % percentile of observed DST corner coordinates. See {@link autoDetectCanvasFromObservedCoordinates}.
  if (!context.explicitResolution) {
    const detected =
      canvas ?? autoDetectCanvasFromObservedCoordinates(context.observedDstCorners, context.observedOriginSizes);
    if (detected !== undefined) {
      context.width = detected.width;
      context.height = detected.height;
    }
  }

  const dialectElements = context.dialect === 'beatoraja' ? createDialectElements(context, playSkin) : undefined;
  return {
    informationType,
    origin: {
      entryPath,
      ...(inherited !== undefined ? { inherited } : {}),
      stateOps,
      conditions: context.stateConditions,
    },
    name: context.name,
    resources: { images: [...context.imagePaths], fonts: [...context.lr2FontPaths] },
    width: context.width,
    height: context.height,
    dialect: context.dialect,
    helpFiles: context.helpFiles,
    images: createImageElements(context),
    laneRects: context.laneRects,
    noteDeclarationOrder: context.noteDeclarationOrder,
    notes: Object.fromEntries(
      [...context.noteSources.entries()].map(([kind, sources]) => [
        kind,
        sources.map((source) => ({
          ...source,
          imagePath: resolveImagePath(context, source.gr) ?? '',
        })),
      ]),
    ) as LR2Skin['notes'],
    judges: createJudgeElements(context, '1P'),
    judges2P: createJudgeElements(context, '2P'),
    judges3P: createJudgeElements(context, '3P'),
    numbers: createNumberElements(context),
    grooveGauges: createGrooveGaugeElements(context, informationType === LR2_SKIN_INFORMATION_TYPE.PLAY_9KEYS),
    nowCombos: createNowComboElements(context),
    judgeLines: createJudgeLineElements(context),
    measureLines: createMeasureLineElements(context),
    bgas: createBGAElements(context),
    noBGA: context.noBGA,
    texts: createTextElements(context),
    bargraphs: createBarGraphElements(context),
    sliders: createSliderElements(context),
    gaugeCharts: createGaugeChartElements(context),
    scoreCharts: createScoreChartElements(context),
    ...(dialectElements !== undefined
      ? { beatorajaCharts: createBeatorajaChartElements(context), dialectElements }
      : {}),
    buttons: createButtonElements(context),
    onMouseElements: createOnMouseElements(context),
    readmes: createReadmeElements(context),
    mouseCursors: createMouseCursorElements(context),
    timing: { ...context.timing },
    scratchFlip: { ...context.scratchFlip },
    barLayout: createBarLayout(context),
    customOptions: [
      ...(dialectElements !== undefined ? listPlayCustomOptions(dialectElements.builtInOptions, context.config) : []),
      ...context.customOptions,
    ],
    customOps: [...context.trueOps].filter((op) => op >= 900 && op < 1000).sort((left, right) => left - right),
    customFiles: context.customFiles,
    customOffsets: context.dialect === 'beatoraja' ? listCustomOffsets(context.beatoraja.customOffsets, playSkin) : [],
    ...(config !== undefined ? { config } : {}),
    lr2FontPaths: context.lr2FontPaths,
    systemFonts: context.systemFonts,
    transparentColor: context.dialect === 'lr2' ? (context.transparentColor ?? { r: 0, g: 255, b: 0 }) : undefined,
    files: sourceFiles,
  };
}

const DEFAULT_PARSE_OPS = new Map<LR2PlayVariant, readonly number[]>();

/** {@link listDefaultParseOps}, listed once for each variant. */
function defaultParseOps(variant: LR2PlayVariant = '7'): readonly number[] {
  let ops = DEFAULT_PARSE_OPS.get(variant);
  if (ops === undefined) DEFAULT_PARSE_OPS.set(variant, (ops = listDefaultParseOps(variant)));
  return ops;
}

/**
 * Static ops that are conventionally true at parse time so that `#IF` / `#ELSEIF` chains in the LR2 default skins
 * resolve to a sensible default branch. The runtime renderer overrides specific values (key mode, autoplay, etc.) at
 * play time, but they need to be true HERE so the parser doesn't silently drop entire `#INCLUDE` chains gated on them.
 *
 * Includes the selected skin's key mode and autoplay-off, so their #IF blocks survive parsing before runtime state
 * is available.
 */
function listDefaultParseOps(variant: LR2PlayVariant): readonly number[] {
  return [
    LR2_OP.PLAYABLE_BAR,
    LR2_OP.AUTOPLAY_OFF,
    // Result-screen clear / fail flags. These are runtime-resolved (the parser doesn't know whether the player
    // cleared), but the LR2 default `Result/result_normal.csv` gates `#IF,90` / `#IF,91` blocks around the **`#IMAGE`
    // declarations themselves** (parts.tga vs parts_fail.tga). Without both ops marked true at parse time, one of the
    // two atlases never reaches `skin.images` — and the runtime op gate downstream is moot because there's no DST/SRC
    // pointing at the missing texture. Setting both makes the parser load both atlases; runtime DST gating on op 90 vs
    // 91 then picks which one is drawn on a per-frame basis.
    LR2_OP.RESULT_CLEAR,
    LR2_OP.RESULT_FAIL,
    LR2_OP.GHOST_OFF,
    LR2_OP.SCORE_GRAPH_OFF,
    LR2_OP.BGA_NORMAL,
    LR2_OP.BGA_OFF,
    LR2_OP.GAUGE_1P_NORMAL,
    LR2_OP.GAUGE_2P_NORMAL,
    LR2_OP.DIFFICULTY_FILTER_OFF,
    LR2_OP.OFFLINE,
    LR2_OP.AUTO_SCRATCH_1P_OFF,
    LR2_OP.AUTO_SCRATCH_2P_OFF,
    LR2_OP.SCORE_SAVE_ON,
    // LR2 reads a skin before the chart has loaded, and holds this op on every other screen.
    LR2_OP.LOADING,
    LR2_OP.REPLAY_OFF,
    // Includes can be gated by the skin's key mode (WMIX has distinct SP and DP layouts).
    LR2_OP[`KEYS_${variant === 'fp' ? '9' : variant === '7-battle' ? '7' : variant === '5-battle' ? '5' : variant}`],
    LR2_OP.NO_BGA,
    LR2_OP.NO_LN,
    LR2_OP.NO_TEXT,
    LR2_OP.NO_BPM_CHANGE,
    LR2_OP.NO_RANDOM,
    LR2_OP.JUDGE_NORMAL,
    // Skins typically gate the STAGEFILE / BANNER / BACKBMP display block on the "present" op (191 / 193 / 195), so we
    // mark those true at parse time even though the chart-level state is unknown until runtime. Without them the
    // load-screen branch never gets included by `#IF`, so the runtime renderer wouldn't have the SRC/DST entries to
    // draw at all.
    LR2_OP.HAS_STAGEFILE,
    LR2_OP.HAS_BANNER,
    LR2_OP.HAS_BACKBMP,
    LR2_OP.NO_REPLAY,
  ];
}
