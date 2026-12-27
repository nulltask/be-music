import { placeNonstopChartOptions, type NonstopChartOptionDiagnostic } from './chart-options.ts';
export type { NonstopChartOptionDiagnostic } from './chart-options.ts';
import type { ChartTextStage } from '../../core/chart-text.ts';
import {
  isHeldLongNote,
  buildChartTextTimeline,
  CHART_OPTION_PROGRAM_VERSION,
  type ChartOptionProgram,
  type ChartOptionStateCue,
  resolvePoorBGAMode,
  type PoorBGAMode,
  resolveChart,
  resolveBmsWAVResources,
  parseBMSExWAV,
  resolveBmsExWAVDeclarations,
  parseBmsWAVCmd,
  volWAVToLinearGain,
  type ResolvedChart,
  type ResolvedNote,
  type BGAOpacityTimelines,
  type KeyBoundBGACue,
  type BmsonBGAEventCue,
  isLongNoteMode,
} from '@be-music/chart-model';
import {
  createEmptyJSON,
  LRX_TICKS_PER_BEAT,
  resolveBMSBase,
  normalizeChannel,
  normalizeObjectKey,
  type BeMusicEvent,
  type BeMusicJSON,
  type LRXEventExtensions,
} from '@be-music/chart-source';
import type { NonstopConnection } from '../definition.ts';
import { encodeNonstopKey, NONSTOP_KEY_SPACE, NonstopKeyAllocator } from './ids.ts';
import {
  planNonstopCourse,
  resolveNonstopLastMeasure,
  type NonstopPlanOptions,
  type NonstopStagePlacement,
  type NonstopStageTiming,
} from './plan.ts';
import {
  resolveNonstopStageRanks,
  resolveNonstopTempo,
  type NonstopStageRank,
  type NonstopTempoPoint,
} from './readouts.ts';
import { createNonstopStageTiming } from './stage.ts';
import type { NonstopSongInfo } from './song-info.ts';
import { flattenNonstopBGAOpacity, hasBGAOpacity, placeNonstopBGAOpacity } from './bga-opacity.ts';
import { placeNonstopBmsonBGA } from './bmson-bga.ts';
import { placeNonstopKeyBoundBGA } from './key-bound-bga.ts';
import { createNonstopBMPAllocator } from './bga-resources.ts';
import { placeNonstopKeyframes } from './scroll-speed.ts';
import { scrollSeconds, thawStops, type StitchedStop } from './stops.ts';

/** One stage to stitch: its BMS or bmson chart with control flow resolved, and whether it is a `.pms` chart. */
/** A stage chart's song, as its metadata names it (blank names left out). */
function stageSongInfo(chart: BeMusicJSON): NonstopSongInfo {
  const info: NonstopSongInfo = {};
  for (const key of ['title', 'subtitle', 'artist', 'genre'] as const) {
    const value = chart.metadata[key]?.trim();
    if (value) info[key] = value;
  }
  return info;
}

export interface NonstopStageInput {
  chart: BeMusicJSON;
  pms?: boolean;
}

/**
 * The version of the stitching rules {@link stitchNonstopCourse} follows. A NONSTOP replay records it
 * (`ReplayNonstopRun.stitch`), so a stitched chart is rebuilt by the rules it was played on. Raise it whenever a change
 * moves a stitched note, sound, rank or timing, or changes gauge inputs; keep earlier rules reachable through `options.stitch`.
 */
export const NONSTOP_STITCH_VERSION = 6;

/** The stitching rule versions {@link stitchNonstopCourse} can follow. */
export const NONSTOP_STITCH_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6];

export interface StitchNonstopOptions extends NonstopPlanOptions {
  /** The stitching rules to follow ({@link NONSTOP_STITCH_VERSION} by default); one it does not know is refused. */
  stitch?: number;
  /** The connection after each stage but the last (`CourseDefinition.connections`); missing ones read as `fade`. */
  connections: readonly NonstopConnection[];
  /** The stitched chart's title, e.g. the course name. */
  title?: string;
  /**
   * The path a stitched resource is loaded from: a stage's WAV / BMP path as its chart names it. Hosts put each
   * stage's files under their own prefix (stage charts can come from different folders); defaults to the path itself.
   */
  assetPath?: (stage: number, kind: 'wav' | 'bmp', path: string) => string;
}

/** A sound or BGA fade, in stitched seconds: the level ramps from one end to the other over `[start, end]`. */
export interface NonstopFade {
  start: number;
  end: number;
}

/** What the host needs about one stage of a stitched chart. */
export interface NonstopStitchStage {
  placement: NonstopStagePlacement;
  /** The stitched seconds the stage owns: its notes, bar lines and STOPs fall in `[windowStart, windowEnd)`. */
  windowStart: number;
  windowEnd: number;
  /**
   * The stitched WAV / BMP keys that belong to this stage (those without a file included), for its sound bus and BGA
   * layer, and to tell which stage a note comes from.
   */
  wavKeys: string[];
  bmpKeys: string[];
  /** This stage’s miss-image mode; omitted means replacement. */
  poorBGAMode?: PoorBGAMode;
  /** Independent stage opacity/RGB histories, on the stitched clock, for BGA crossfades. Omitted means opaque white. */
  bgaOpacity?: BGAOpacityTimelines;
  /** Fades of the stage's background sound (LR2 fades the stage BGM channel; keysounds play at full level). */
  soundFadeIn?: NonstopFade;
  soundFadeOut?: NonstopFade;
  /** Crossfade of the stage's BGA layers (3 s at every boundary). */
  bgaFadeIn?: NonstopFade;
  bgaFadeOut?: NonstopFade;
  /** Whether LR2 announces the stage when it starts (ops 280-289, title text): only after a BLANK connection. */
  lr2StageMarker: boolean;
  /** The stage's song, as its chart names it, for the play screen ({@link resolveNonstopSongInfoState}). */
  songInfo?: NonstopSongInfo;
  /**
   * The stage's `#BACKBMP`, through `assetPath`, for the play screen to show while the stage is shown. The stitched
   * chart's own `#BACKBMP` is the first stage's.
   */
  backBMP?: string;
  /**
   * The stage's `#STAGEFILE` and `#BANNER`, through `assetPath`, and its `#PLAYLEVEL` and `#DIFFICULTY` (#1073). The
   * stitched chart's own are the first stage's, as its library entry is: LR2's loader reads none of them while it
   * stitches (OpenLR2 `ParseBMSFile`), so no stage's value is the source's.
   */
  stageFile?: string;
  banner?: string;
  playLevel?: BeMusicJSON['metadata']['playLevel'];
  difficulty?: number;
}

export interface NonstopStitchMap {
  /** Stage-owned effective option program on the course microsecond clock. */
  chartOptions?: ChartOptionProgram;
  /** Unsupported or malformed stage declarations with source/course provenance. */
  chartOptionDiagnostics?: NonstopChartOptionDiagnostic[];
  /** Source text programs with stage ownership and FIT time mapping. */
  chartText?: ChartTextStage[];
  /** Remapped input-bound BGA selections, with stage ownership windows on the stitched clock. */
  keyBoundBGA?: KeyBoundBGACue[];
  /** Resolved conditional animations, remapped to stage-owned resources and FIT time. */
  bmsonBGA?: BmsonBGAEventCue[];
  /**
   * The slot each stage's mines explode with (its own `#WAV00`, rule version 4), from its window on, for the engine's
   * `landmineSampleKeys` option; a cue without `sampleKey` is a stage without `#WAV00`. Omitted when no stage has one.
   */
  landmineSampleKeys?: { seconds: number; sampleKey?: string }[];
  stages: NonstopStitchStage[];
  /**
   * What the BPM readouts show over the play ({@link resolveNonstopTempo}, look it up with `nonstopBPMAt`): each
   * stage's own BPM, scaled by its FIT rate, where the stitched chart itself runs at 150 BPM.
   */
  tempo: NonstopTempoPoint[];
  /**
   * The judge rank changes after the first stage ({@link resolveNonstopStageRanks}), for the engine's `stageRanks`
   * option; the stitched chart's `#RANK` is the first stage's.
   */
  stageRanks: NonstopStageRank[];
}

export type StitchNonstopResult =
  | { ok: true; chart: BeMusicJSON; map: NonstopStitchMap }
  | {
      ok: false;
      reason:
        | 'bmson'
        | 'id-space'
        | 'no-stage'
        | 'stitch-version'
        | 'overlapping-free-zones'
        | 'generic-layout-mismatch'
        | 'lrx-mixed'
        | 'lrx-layout-mismatch';
      stage?: number;
    };

/** The stitched chart's tempo: LR2 scrolls a NONSTOP play at `realtime × 1.2` per 1920-unit measure, 150 BPM. */
const STITCHED_BPM = 150;
const MEASURE_SECONDS = 240 / STITCHED_BPM;
/** Positions are placed on a grid this fine per 150-BPM measure (~0.17 ms). */
const GRID_PER_MEASURE = 9600;
/** How far the scroll moves inside a STOP for an object there: two grid steps, so that rounding never closes the gap. */
const STOP_THAW_SECONDS = (2 * MEASURE_SECONDS) / GRID_PER_MEASURE;
/** Taken off a long note's length in pulses, so that no rounding puts an end on a STOP's position after that STOP. */
const LENGTH_SLACK = 1e-4;
/** A note of the next stage this close to the previous stage's last note becomes background sound (OpenLR2 L26988). */
const OVERLAP_SECONDS = 0.1;
const BGA_CHANNELS = new Set(['04', '06', '07', '0A']);
const FADES: Readonly<Record<NonstopConnection, { out?: number; in?: number }>> = {
  fade: { out: 10, in: 5 },
  'fade-fit': { in: 5 },
  cut: { out: 0.2, in: 0.2 },
  'cut-fit': { out: 0.2, in: 0.2 },
  blank1: { in: 5 },
  blank2: {},
};
const BGA_FADE_SECONDS = 3;

/** One object of the stitched chart before it is laid on the grid. */
interface StitchedObject {
  seconds: number;
  channel: string;
  value: string;
  stage: number;
  bmson?: BeMusicEvent['bmson'];
  /** An LRX stage's per-note values, carried into an LRX course (a long note's `length` is set on the grid). */
  lrx?: LRXEventExtensions;
  endSeconds?: number;
}

/**
 * Stitches a NONSTOP course into one BMS chart (bmson when any stage is bmson), placed by {@link planNonstopCourse}.
 *
 * LR2 scrolls a NONSTOP play by time (a constant 150-BPM scroll, OpenLR2 `LR2f.cpp` L26529 / L27067), so the stitched
 * chart runs at 150 BPM and each object sits where its stage's own timing puts it: notes keep their judge times
 * exactly (to the 9600th of a measure). Each stage owns a window from the previous boundary to its own:
 *
 * - its bar lines in the window become the stitched chart's measures (`#xxx02` lengths), so they show where they did;
 * - its STOPs in the window freeze the scroll there; STOPs outside it are dropped;
 * - its notes, invisible notes, mines, BGM and BGA keep their place wherever they fall.
 *
 * A note of a later stage that lands before the previous stage's last note, or within 0.1 s of it on a lane that
 * note's stage also used there, becomes background sound, as LR2 does at the seam; one that starts before another stage's
 * long note on its lane has ended is left out, as LR2 leaves it out of the lane (rule version 6). Keysound and BGA keys are renumbered
 * into one base-62 space (`#BASE 62`); bmson output uses longer keys. BMS output holds at most 3843 of either, so from
 * rule version 3 a course of BMS stages past that (four or five keysound-heavy charts often are) is stitched as bmson
 * instead, as one with CN / HCN long notes is; earlier versions refuse it (`id-space`). The chart's
 * judge rank is the first stage's (the map's `stageRanks` change it for later stages). LR2 keeps the last TOTAL
 * declaration across the stage loop, including when later stages omit it. Version 1 retains its former last-stage-only
 * TOTAL rule for existing replays. A stitching rule version it does not know is refused (`stitch-version`).
 */
export function stitchNonstopCourse(
  stages: readonly NonstopStageInput[],
  options: StitchNonstopOptions,
): StitchNonstopResult {
  const result = stitchNonstopCourseAs(stages, options, false);
  // A course BMS output cannot key is stitched as bmson: this changes no course that stitched before, so the replays of
  // earlier runs stitch as they did.
  if (!result.ok && result.reason === 'id-space' && (options.stitch ?? NONSTOP_STITCH_VERSION) >= 3)
    return stitchNonstopCourseAs(stages, options, true);
  return result;
}

/** {@link stitchNonstopCourse}, with bmson output forced by `bmsonOutput`. */
function stitchNonstopCourseAs(
  stages: readonly NonstopStageInput[],
  options: StitchNonstopOptions,
  bmsonOutput: boolean,
): StitchNonstopResult {
  const formats = checkStitchStageFormats(stages, options, bmsonOutput);
  if ('reason' in formats) return formats;
  const { lrxOutput, bmsonStage } = formats;
  const assetPath = options.assetPath ?? ((_stage, _kind, path) => path);
  let resolved = stages.map((stage) => {
    let source = stage.chart;
    if ((options.stitch ?? NONSTOP_STITCH_VERSION) < 5 && source.bms.keyMode) {
      const bms = { ...source.bms };
      delete bms.keyMode;
      source = { ...source, bms };
    }
    // Historical stitching predates HDX LONGMODE, including BMS stages in mixed bmson courses.
    if ((options.stitch ?? NONSTOP_STITCH_VERSION) < 3 && source.sourceFormat === 'bms') {
      const mode = source.bms.lnMode;
      if (!isLongNoteMode(mode)) source = { ...source, bms: { ...source.bms, lnMode: 1 } };
    }
    // It also predates bmson `up`, which then left the slice an ordinary judged note.
    if ((options.stitch ?? NONSTOP_STITCH_VERSION) < 3 && source.events.some((event) => event.bmson?.up === true)) {
      source = { ...source, events: source.events.map(withoutBmsonUp) };
    }
    return resolveChart(source, bmsonStage >= 0 && stage.pms === true ? { chartPath: '.pms' } : {});
  });
  if (resolved.some((chart) => chart.playVariant.startsWith('generic-'))) {
    const incompatible = resolved.findIndex((chart) => chart.playVariant !== resolved[0]!.playVariant);
    if (incompatible >= 0) return { ok: false, reason: 'generic-layout-mismatch', stage: incompatible };
  }
  const timings = stages.map((stage) => createNonstopStageTiming(stage.chart, { pms: stage.pms === true }));
  const placements = planNonstopCourse(timings, options.connections, options);
  const windows = placements.map((placement, index) => ({
    start: index === 0 ? Number.NEGATIVE_INFINITY : placements[index - 1]!.boundarySeconds,
    end: index === placements.length - 1 ? Number.POSITIVE_INFINITY : placement.boundarySeconds,
  }));
  const stageOpacity = resolved.map((source, index) => placeNonstopBGAOpacity(source, placements[index]!));

  // BMS has one global LNMODE. Version 3 uses per-note bmson types when a BMS stage needs CN/HCN.
  const asBmson =
    !lrxOutput &&
    (resolved[0]?.playVariant.startsWith('generic-') ||
      bmsonOutput ||
      bmsonStage >= 0 ||
      ((options.stitch ?? NONSTOP_STITCH_VERSION) >= 3 &&
        resolved.some((stage) => stage.notes.some((note) => isHeldLongNote(note) && note.lnMode !== 1))));
  if (asBmson && bmsonStage < 0)
    resolved = resolved.map((stage, index) =>
      resolveChart(stage.source, stages[index]!.pms === true ? { chartPath: '.pms' } : {}),
    );
  const state = createStitchState({
    stages,
    options,
    resolved,
    timings,
    placements,
    windows,
    stageOpacity,
    asBmson,
    assetPath,
  });
  for (let index = 0; index < stages.length; index += 1) {
    const failure = stitchStage(state, index);
    if (failure !== undefined) return failure;
  }
  placeDummyLongNotes(state);
  const controlsFailure = placeStitchedControls(state);
  if (controlsFailure !== undefined) return controlsFailure;
  const { chart, objects, stops, barLines, stopKeys } = state;
  convertSeamNotes(objects, stages.length);
  // Rule version 6 keeps an object inside another stage's STOP, and an end on a STOP, at its own time.
  const ownTimes = (options.stitch ?? NONSTOP_STITCH_VERSION) >= 6;
  if (ownTimes) dropNotesInsideLongNotes(objects, stages.length);
  layOnGrid(chart, objects, stops, barLines, stopKeys, ownTimes);
  if (chart.events.length === 0 && objects.length > 0) return { ok: false, reason: 'id-space' };
  if (lrxOutput) {
    chart.sourceFormat = 'lrx';
    const laneType = stages[0]!.chart.lrx?.laneType;
    chart.lrx = laneType !== undefined ? { laneType } : {};
  }

  const images = writeStitchedMetadata(state);
  return { ok: true, chart, map: buildStitchMap(state, resolveStitchedReadouts(state), images) };
}

/** A stitch that failed, and why. */
type StitchFailure = Extract<StitchNonstopResult, { ok: false }>;

/** Refuses a course the stitching rules cannot output; otherwise whether it stitches as LRX and its first bmson stage. */
function checkStitchStageFormats(
  stages: readonly NonstopStageInput[],
  options: StitchNonstopOptions,
  bmsonOutput: boolean,
): StitchFailure | { lrxOutput: boolean; bmsonStage: number } {
  if (!NONSTOP_STITCH_VERSIONS.includes(options.stitch ?? NONSTOP_STITCH_VERSION)) {
    return { ok: false, reason: 'stitch-version' };
  }
  if (stages.length === 0) return { ok: false, reason: 'no-stage' };
  // A course of LRX stages stitches into an LRX chart, which keeps each note's own values. LRX does not mix with BMS
  // or bmson: neither output could carry them.
  const lrxOutput = stages.every((stage) => stage.chart.sourceFormat === 'lrx');
  const lrxStage = stages.findIndex((stage) => stage.chart.sourceFormat === 'lrx');
  if (!lrxOutput && lrxStage >= 0) return { ok: false, reason: 'lrx-mixed', stage: lrxStage };
  if (lrxOutput) {
    const laneType = stages[0]!.chart.lrx?.laneType;
    const other = stages.findIndex((stage) => stage.chart.lrx?.laneType !== laneType);
    if (other >= 0) return { ok: false, reason: 'lrx-layout-mismatch', stage: other };
    if (bmsonOutput) return { ok: false, reason: 'id-space' };
  }
  const unsupported = stages.findIndex(
    (stage) =>
      stage.chart.sourceFormat !== 'bms' && stage.chart.sourceFormat !== 'bmson' && stage.chart.sourceFormat !== 'lrx',
  );
  if (unsupported >= 0) return { ok: false, reason: 'bmson', stage: unsupported };
  const bmsonStage = stages.findIndex((stage) => stage.chart.sourceFormat === 'bmson');
  if (bmsonStage >= 0 && options.placement === 'lr2') return { ok: false, reason: 'bmson', stage: bmsonStage };
  return { lrxOutput, bmsonStage };
}

/** What the stitching steps share: the course's stages and placement, and the stitched chart they build. */
interface StitchState {
  stages: readonly NonstopStageInput[];
  options: StitchNonstopOptions;
  resolved: ResolvedChart[];
  timings: NonstopStageTiming[];
  placements: NonstopStagePlacement[];
  /** The stitched seconds each stage owns. */
  windows: { start: number; end: number }[];
  stageOpacity: BGAOpacityTimelines[];
  asBmson: boolean;
  perStageRules: boolean;
  /** Rule version 5 keeps each stage's judged FREE ZONEs. */
  keepZones: boolean;
  /** Where the last judged FREE ZONE placed on each lane ends, in stitched seconds. */
  zoneEnds: Map<string, number>;
  /** Each stage's dummy long notes, for {@link placeDummyLongNotes} once every stage is placed. */
  dummyLongNotes: (StitchedObject & { endSeconds: number })[];
  /** The stage whose TOTAL the stitched chart takes; negative when none declares one. */
  totalStage: number;
  assetPath: NonNullable<StitchNonstopOptions['assetPath']>;
  stitchedSeconds: (stage: number, seconds: number) => number;
  chart: BeMusicJSON;
  wavKeys: NonstopKeyAllocator;
  bmpKeys: NonstopKeyAllocator;
  stopKeys: NonstopKeyAllocator;
  bpmKeys: NonstopKeyAllocator;
  keyBoundBGA: KeyBoundBGACue[];
  bmsonBGA: BmsonBGAEventCue[];
  chartText: ChartTextStage[];
  chartOptionCues: ChartOptionStateCue[];
  chartOptionDiagnostics: NonstopChartOptionDiagnostic[];
  hasChartOptions: boolean;
  reversal: { seconds: number; stage: number } | undefined;
  volumeChannels: Set<string>;
  keyframeChannels: Set<string>;
  keyframeKeys: Record<
    'SC' | 'SP',
    { allocator: NonstopKeyAllocator; byValue: Map<number, string>; table: Record<string, number> }
  >;
  landmineSampleKeys: { seconds: number; sampleKey?: string }[];
  exRankChanges: { seconds: number; exRank: number }[][];
  objects: StitchedObject[];
  stops: StitchedStop[];
  barLines: number[];
  stageWAV: string[][];
  stageBMP: string[][];
}

/** The stitched chart's empty tables and key spaces, and the course facts the stitching steps read. */
function createStitchState(
  course: Pick<
    StitchState,
    'stages' | 'options' | 'resolved' | 'timings' | 'placements' | 'windows' | 'stageOpacity' | 'asBmson' | 'assetPath'
  >,
): StitchState {
  const { stages, options, resolved, placements, asBmson } = course;
  const stitchedSeconds = (stage: number, seconds: number): number =>
    placements[stage]!.offsetSeconds + seconds / placements[stage]!.rate;
  const wavKeys = new NonstopKeyAllocator(asBmson);
  const bmpKeys = new NonstopKeyAllocator(asBmson);
  const keyBoundBGA: KeyBoundBGACue[] = [];
  const bmsonBGA: BmsonBGAEventCue[] = [];
  const chartText: ChartTextStage[] = [];
  const chartOptionCues: ChartOptionStateCue[] = [];
  const chartOptionDiagnostics: NonstopChartOptionDiagnostic[] = [];
  const stopKeys = new NonstopKeyAllocator(asBmson);
  const chart = createEmptyJSON(asBmson ? 'bmson' : 'bms');
  // Rule version 4 keeps more of each stage's own rules: per-slot BMS playback and BGA keying in bmson output,
  // `#DEFEXRANK` in BMS output, `#EXRANKxx`, 97 / 98 volume, SCROLL and SPEED changes, each stage's `#WAV00`, and a
  // negative-BPM reversal, which freezes the rest of the play as it does in LR2.
  const perStageRules = (options.stitch ?? NONSTOP_STITCH_VERSION) >= 4;
  const bpmKeys = new NonstopKeyAllocator(asBmson);
  const volumeChannels = new Set<string>();
  // SCROLL (`SC`) and SPEED (`SP`): the channels an earlier stage set, and one key per distinct value.
  const keyframeChannels = new Set<string>();
  const keyframeKeys = {
    SC: { allocator: new NonstopKeyAllocator(asBmson), byValue: new Map<number, string>(), table: chart.bms.scroll },
    SP: { allocator: new NonstopKeyAllocator(asBmson), byValue: new Map<number, string>(), table: chart.bms.speed },
  };
  const landmineSampleKeys: { seconds: number; sampleKey?: string }[] = [];
  const exRankChanges: { seconds: number; exRank: number }[][] = stages.map(() => []);
  let totalStage = stages.length - 1;
  if ((options.stitch ?? NONSTOP_STITCH_VERSION) >= 2)
    while (totalStage >= 0 && stages[totalStage]!.chart.metadata.total === undefined) totalStage--;
  if (asBmson) {
    chart.bmson.info.resolution = 2400;
    const variant = resolved[0]!.playVariant;
    chart.bmson.info.modeHint = variant.startsWith('generic-')
      ? `${variant}keys`
      : (
          {
            '5': 'beat-5k',
            '7': 'beat-7k',
            '9': 'popn-9k',
            '10': 'beat-10k',
            '14': 'beat-14k',
            '24': 'keyboard-24k',
            '48': 'keyboard-24k-double',
          } as const
        )[variant as '5' | '7' | '9' | '10' | '14' | '24' | '48'];
    // A bmson chart has no foot pedal of its own: keep what channel 26 is in the BMS stages, as BMS output does.
    if ((options.stitch ?? NONSTOP_STITCH_VERSION) >= 5 && resolved.some((stage) => stage.footPedalChannel === '26')) {
      chart.bms.channel26Role = 'pedal';
    }
    chart.bmson.info.totalUnit = resolved[totalStage < 0 ? stages.length - 1 : totalStage]!.total.unit;
  }
  chart.bms.base = 62;
  const objects: StitchedObject[] = [];
  const stops: StitchedStop[] = [];
  const barLines: number[] = [];
  const stageWAV: string[][] = stages.map(() => []);
  const stageBMP: string[][] = stages.map(() => []);

  return {
    ...course,
    perStageRules,
    keepZones: (options.stitch ?? NONSTOP_STITCH_VERSION) >= 5,
    zoneEnds: new Map(),
    dummyLongNotes: [],
    totalStage,
    stitchedSeconds,
    chart,
    wavKeys,
    bmpKeys,
    stopKeys,
    bpmKeys,
    keyBoundBGA,
    bmsonBGA,
    chartText,
    chartOptionCues,
    chartOptionDiagnostics,
    hasChartOptions: false,
    reversal: undefined,
    volumeChannels,
    keyframeChannels,
    keyframeKeys,
    landmineSampleKeys,
    exRankChanges,
    objects,
    stops,
    barLines,
    stageWAV,
    stageBMP,
  };
}

/** Places stage `index` on the stitched chart: its sounds, BGA, objects, per-stage rules, STOPs and bar lines. */
function stitchStage(state: StitchState, index: number): StitchFailure | undefined {
  const { stages, resolved, windows, placements, chart, objects, asBmson, assetPath, stitchedSeconds } = state;
  const { bmpKeys, stageBMP, chartOptionCues, chartOptionDiagnostics, chartText, keyBoundBGA, bmsonBGA } = state;
  const source = stages[index]!.chart;
  const wavResources = resolveBmsWAVResources(source);
  const wavCommands = source.bms.wavCmds.map((line) => parseBmsWAVCmd(line, resolveBMSBase(source)));
  const chartIndex = resolved[index]!;
  const window = windows[index]!;
  const wav = createStageWAVAllocator(state, index, wavResources, wavCommands);
  const bmp = createNonstopBMPAllocator({
    source,
    target: chart,
    stage: index,
    keys: bmpKeys,
    stageKeys: stageBMP[index]!,
    assetPath: (path) => assetPath(index, 'bmp', path),
  });
  const push = (
    seconds: number,
    channel: string,
    value: string | undefined,
    bmson?: BeMusicEvent['bmson'],
    endSeconds?: number,
    lrx?: LRXEventExtensions,
  ): boolean => {
    if (value === undefined) return false;
    objects.push({
      seconds: stitchedSeconds(index, seconds),
      channel,
      value,
      stage: index,
      ...(bmson !== undefined ? { bmson } : {}),
      ...(lrx !== undefined ? { lrx } : {}),
      ...(endSeconds !== undefined ? { endSeconds: stitchedSeconds(index, endSeconds) } : {}),
    });
    return true;
  };

  const placedOptions = placeNonstopChartOptions(chartIndex, placements[index]!, window, index);
  for (const cue of placedOptions.cues) chartOptionCues.push(cue);
  for (const diagnostic of placedOptions.diagnostics) chartOptionDiagnostics.push(diagnostic);
  state.hasChartOptions ||= placedOptions.hasOperations;
  chartText.push({
    startSeconds: Math.max(0, window.start),
    endSeconds: window.end,
    offsetSeconds: placements[index]!.offsetSeconds,
    rate: placements[index]!.rate,
    timeline: buildChartTextTimeline(chartIndex.source, chartIndex.timing),
    ...(chartIndex.reversal ? { freezeSeconds: chartIndex.reversal.seconds } : {}),
  });
  const keyBound = placeNonstopKeyBoundBGA(chartIndex, placements[index]!, window, index, bmp);
  if (!keyBound) return { ok: false, reason: 'id-space', stage: index };
  for (const event of keyBound) keyBoundBGA.push(event);
  const bmson = placeNonstopBmsonBGA(chartIndex, placements[index]!, window, index, bmp);
  if (!bmson) return { ok: false, reason: 'id-space', stage: index };
  for (const event of bmson) bmsonBGA.push(event);
  const zones = state.keepZones ? claimStageZones(state, index) : new Set<ResolvedNote>();
  if (zones === undefined) return { ok: false, reason: 'overlapping-free-zones', stage: index };
  if (!addStageObjects(chartIndex, push, wav, bmp, asBmson, zones))
    return { ok: false, reason: 'id-space', stage: index };
  if ((state.options.stitch ?? NONSTOP_STITCH_VERSION) >= 6) placeStageExtensionNotes(state, index);
  if (state.perStageRules) {
    const failure = placeStageRules(state, index, wav, wavResources);
    if (failure !== undefined) return failure;
  }
  placeStageStopsAndBarLines(state, index);
  return undefined;
}

/**
 * The judged FREE ZONEs of stage `index` the stitched chart keeps, whose ends it records; `undefined` when two of them
 * overlap on a lane. SG / SI pair consecutive endpoints, so interleaving two intervals would silently change both
 * judgments. At a seam the later stage gives way, as its notes do ({@link convertSeamNotes}): a zone that starts before
 * the earlier stages' last one on its lane ends is left out, and the taps inside it play as plain notes.
 */
function claimStageZones(
  { resolved, zoneEnds, stitchedSeconds }: StitchState,
  index: number,
): ReadonlySet<ResolvedNote> | undefined {
  const kept = new Set<ResolvedNote>();
  const ends = new Map<string, number>();
  for (const note of resolved[index]!.notes) {
    if (!note.judgedZone || note.endSeconds === undefined) continue;
    const start = stitchedSeconds(index, note.seconds);
    if (start < (ends.get(note.channel) ?? -Infinity)) return undefined;
    ends.set(note.channel, stitchedSeconds(index, note.endSeconds));
    if (start >= (zoneEnds.get(note.channel) ?? -Infinity)) kept.add(note);
  }
  for (const note of kept) zoneEnds.set(note.channel, ends.get(note.channel)!);
  return kept;
}

/**
 * Places stage `index`'s KaleidBeat potions and dummy notes (rule version 6), wherever they fall, as its mines are; its
 * dummy long notes wait for {@link placeDummyLongNotes}.
 */
function placeStageExtensionNotes(state: StitchState, index: number): void {
  const { resolved, objects, dummyLongNotes, asBmson, stitchedSeconds } = state;
  const objectOf = (note: ResolvedNote, families: string, value: string): StitchedObject => ({
    seconds: stitchedSeconds(index, note.seconds),
    channel: `${families[note.channel[0] === '2' ? 1 : 0]}${note.channel[1]}`,
    value,
    stage: index,
  });
  for (const potion of resolved[index]!.potions) {
    // The value is the recovery in the stitched chart's base 62; bmson output also keeps a fraction of it.
    const recovery = potion.recovery ?? 0;
    const value = encodeNonstopKey(Math.min(NONSTOP_KEY_SPACE, Math.ceil(recovery)));
    objects.push({ ...objectOf(potion, 'FG', value), ...(asBmson ? { bmson: { recovery } } : {}) });
  }
  for (const note of resolved[index]!.dummyNotes) {
    // Nothing reads a dummy's value: it only must not be a rest.
    if (note.kind === 'ln' && note.endSeconds !== undefined) {
      dummyLongNotes.push({
        ...objectOf(note, 'JK', '01'),
        ...(asBmson ? { bmson: { t: note.lnMode } } : {}),
        endSeconds: stitchedSeconds(index, note.endSeconds),
      });
    } else {
      objects.push(objectOf(note, note.kind === 'mine' ? 'LM' : note.kind === 'potion' ? 'NO' : 'HI', '01'));
    }
  }
}

/**
 * Places the dummy long notes: a start and an end object in a row on their lane, so one that starts before another
 * stage's has ended is left out, as {@link dropNotesInsideLongNotes} leaves out a judged one.
 */
function placeDummyLongNotes({ objects, dummyLongNotes }: StitchState): void {
  const ends = new Map<string, number>();
  for (const { endSeconds, ...start } of dummyLongNotes.sort((left, right) => left.seconds - right.seconds)) {
    if (start.seconds < (ends.get(start.channel) ?? Number.NEGATIVE_INFINITY)) continue;
    ends.set(start.channel, endSeconds);
    objects.push(start, { seconds: endSeconds, channel: start.channel, value: start.value, stage: start.stage });
  }
}

/**
 * Stage `index`'s keysound allocator: maps a source key to its stitched key, carrying the slot's file, gain, EXWAV and
 * `#WAVCMD` lines over the first time the key is met.
 */
function createStageWAVAllocator(
  state: StitchState,
  index: number,
  wavResources: Record<string, string>,
  wavCommands: ReturnType<typeof parseBmsWAVCmd>[],
): (key: string) => string | undefined {
  const { stages, chart, wavKeys, stageWAV, perStageRules, asBmson, assetPath } = state;
  const source = stages[index]!.chart;
  // Every source key gets its own stitched key, even one without a file (it then stays silent), so two stages'
  // keys never meet.
  const known = new Set<string>();
  return (key: string): string | undefined => {
    const stitched = wavKeys.keyFor(index, key);
    if (stitched === undefined) return undefined;
    if (!known.has(`w${stitched}`)) {
      known.add(`w${stitched}`);
      stageWAV[index]!.push(stitched);
      // A BMS stage's slot keeps BMS playback (one voice per slot) in bmson output.
      if (perStageRules && asBmson && source.sourceFormat === 'bms')
        (chart.resources.wavSourceFormat ??= {})[stitched] = 'bms';
      const path = wavResources[key];
      if (path !== undefined) chart.resources.wav[stitched] = assetPath(index, 'wav', path);
      const intrinsicGain = (source.resources.wavGain?.[key] ?? 1) * volWAVToLinearGain(source.bms.volWAV);
      if (!Number.isFinite(intrinsicGain) || intrinsicGain < 0) throw new RangeError(`Invalid stage WAV gain: ${key}`);
      if (intrinsicGain !== 1) (chart.resources.wavGain ??= {})[stitched] = intrinsicGain;
      // Only an EXWAV no later #WAV of the slot redefined carries over (#1197).
      const rawExWAV = resolveBmsExWAVDeclarations(source)[key];
      const exWAV = rawExWAV === undefined ? undefined : parseBMSExWAV(rawExWAV);
      if (exWAV && rawExWAV !== undefined) {
        const parameters = [
          ['p', exWAV.pan],
          ['v', exWAV.volumeMillibels],
          ['f', exWAV.frequencyHz],
          ['r', exWAV.rate],
        ].filter((entry) => entry[1] !== undefined);
        chart.bms.exWAV[stitched] =
          `${parameters.map(([flag]) => flag).join('')} ${parameters.map(([, value]) => value).join(' ')} ${assetPath(index, 'wav', exWAV.filename)}`;
      }
      for (const command of wavCommands) {
        if (command?.slot !== key) continue;
        const parameter = command.param === 'pitch' ? '00' : command.param === 'volume' ? '01' : '02';
        chart.bms.wavCmds.push(`${parameter} ${stitched} ${command.value}`);
      }
    }
    return stitched;
  };
}

/**
 * Rule version 4's per-stage rules for stage `index`: its `#WAV00` mine sound, `#EXRANKxx`, 97 / 98 volume, SCROLL and
 * SPEED changes, and a negative-BPM reversal.
 */
function placeStageRules(
  state: StitchState,
  index: number,
  wav: (key: string) => string | undefined,
  wavResources: Record<string, string>,
): StitchFailure | undefined {
  const { options, resolved, windows, placements, objects, stitchedSeconds } = state;
  const { landmineSampleKeys, exRankChanges, volumeChannels, keyframeChannels, keyframeKeys } = state;
  const chartIndex = resolved[index]!;
  const window = windows[index]!;
  const inWindow = (seconds: number): boolean => seconds >= window.start && seconds < window.end;
  const explosion = wavResources['00'] !== undefined ? wav('00') : undefined;
  if (wavResources['00'] !== undefined && explosion === undefined)
    return { ok: false, reason: 'id-space', stage: index };
  landmineSampleKeys.push({
    seconds: Math.max(0, window.start),
    ...(explosion !== undefined ? { sampleKey: explosion } : {}),
  });
  for (const change of chartIndex.judgeRank.changes) {
    const seconds = stitchedSeconds(index, change.seconds);
    if (inWindow(seconds)) exRankChanges[index]!.push({ seconds, exRank: change.exRankValue });
  }
  const volumeChanges = placeNonstopVolumeChanges(
    chartIndex,
    window,
    (seconds) => stitchedSeconds(index, seconds),
    index,
    volumeChannels,
  );
  for (const change of volumeChanges) objects.push(change);
  for (const [channel, timeline, interpolate] of [
    ['SC', chartIndex.scroll, false],
    ['SP', chartIndex.speed, true],
  ] as const) {
    const own = timeline.map((point) => ({
      seconds: stitchedSeconds(index, chartIndex.timing.beatToSeconds(point.beat)),
      value: point.speed,
    }));
    const keys = keyframeKeys[channel];
    for (const keyframe of placeNonstopKeyframes(own, window, {
      interpolate,
      carried: keyframeChannels.has(channel),
      origin: placements[index]!.offsetSeconds,
    })) {
      let key = keys.byValue.get(keyframe.value);
      if (key === undefined) {
        key = keys.allocator.fresh();
        if (key === undefined) return { ok: false, reason: 'id-space', stage: index };
        keys.table[key] = keyframe.value;
        keys.byValue.set(keyframe.value, key);
      }
      objects.push({ seconds: keyframe.seconds, channel, value: key, stage: index });
      keyframeChannels.add(channel);
    }
  }
  // LR2 freezes its event pump at a negative BPM for the rest of the play, later stages included (OpenLR2
  // `LR2f.cpp` L12610, L12717-L12723). Like the stage's other BPM changes, it counts only in the stage's window
  // (LR2 drops those from the last-measure line on, L26970-L26976).
  if (chartIndex.reversal !== undefined) {
    const seconds = stitchedSeconds(index, chartIndex.reversal.seconds);
    const counts = options.placement === 'lr2' ? seconds < window.end : inWindow(seconds);
    if (counts && (state.reversal === undefined || seconds < state.reversal.seconds))
      state.reversal = { seconds, stage: index };
  }
  return undefined;
}

/** Stage `index`'s STOPs and bar lines inside its window. */
function placeStageStopsAndBarLines(state: StitchState, index: number): void {
  const { resolved, windows, placements, timings, stops, barLines, stitchedSeconds } = state;
  const chartIndex = resolved[index]!;
  const window = windows[index]!;
  for (const stop of chartIndex.timing.stopPoints) {
    // A negative STOP (LR2's negative `#STOPxx`) only moves later objects earlier, which their stitched times
    // already carry; it has no pause to write.
    if (!(stop.seconds > 0)) continue;
    // `beatToSeconds` at a STOP's own beat is its start (the STOP counts from just after it).
    const seconds = stitchedSeconds(index, chartIndex.timing.beatToSeconds(stop.beat));
    if (seconds >= window.start && seconds < window.end) {
      stops.push({ seconds, duration: stop.seconds / placements[index]!.rate });
    }
  }
  const timing = timings[index]!;
  // A later stage shows its bar lines from the one nearest its first note (OpenLR2 L26476-L26485, L26979).
  const firstLine = index === 0 ? 0 : resolveNonstopLastMeasure(timing.firstNote);
  // Up to a measure past the last note: the grid extends itself past the last object.
  const lastLine = Math.min(999, Math.ceil(timing.lastNote) + 1);
  for (let measure = firstLine; measure <= lastLine; measure += 1) {
    const seconds = stitchedSeconds(index, timing.secondsAt(measure));
    if (seconds >= window.end) break;
    if (seconds >= window.start) barLines.push(seconds);
  }
}

/**
 * The stitched chart's controls after every stage is placed: the BGA opacity planes, the reversal's negative BPM and,
 * in bmson output, BMS stages' BGA keying.
 */
function placeStitchedControls(state: StitchState): StitchFailure | undefined {
  const { stages, windows, stageOpacity, asBmson, perStageRules, chart, objects, bpmKeys, stageBMP } = state;
  const planeControls = flattenNonstopBGAOpacity(
    stageOpacity.map((opacity, index) => ({
      opacity,
      windowStart: windows[index]!.start,
      windowEnd: windows[index]!.end,
    })),
  );
  const argbKeys = new NonstopKeyAllocator(asBmson);
  const argbValues = new Map<string, string>();
  for (const control of planeControls) {
    if (control.channel.startsWith('A')) {
      let key = argbValues.get(control.value);
      if (key === undefined) {
        do {
          key = argbKeys.fresh();
        } while (key !== undefined && chart.bms.argb[key] !== undefined);
        if (key === undefined) return { ok: false, reason: 'id-space', stage: control.stage };
        chart.bms.argb[key] = control.value;
        argbValues.set(control.value, key);
      }
      control.value = key;
    }
    objects.push(control);
  }
  if (state.reversal !== undefined) {
    // `|BPM|` keeps the 150-BPM scroll; the sign arms the reversal.
    const key = bpmKeys.fresh();
    if (key === undefined) return { ok: false, reason: 'id-space', stage: state.reversal.stage };
    chart.resources.bpm[key] = -STITCHED_BPM;
    objects.push({ seconds: state.reversal.seconds, channel: '08', value: key, stage: state.reversal.stage });
  }
  if (perStageRules && asBmson) {
    stages.forEach((stage, index) => {
      if (stage.chart.sourceFormat !== 'bms') return;
      for (const key of stageBMP[index]!) (chart.resources.bmpSourceFormat ??= {})[key] = 'bms';
    });
  }
  return undefined;
}

/** The stitched chart's metadata, from its first stage; returns each stage's images for the stitch map. */
function writeStitchedMetadata(state: StitchState): {
  backBMPs: (string | undefined)[];
  stageFiles: (string | undefined)[];
  banners: (string | undefined)[];
} {
  const { stages, options, chart, perStageRules, asBmson, assetPath, totalStage } = state;
  const first = stages[0]!.chart.metadata;
  chart.metadata.bpm = STITCHED_BPM;
  if (options.title !== undefined) chart.metadata.title = options.title;
  if (first.rank !== undefined) chart.metadata.rank = first.rank;
  const backBMPs = stages.map((stage, index) => {
    const path = stage.chart.metadata.backBMP?.trim();
    return path ? assetPath(index, 'bmp', path) : undefined;
  });
  if (backBMPs[0] !== undefined) chart.metadata.backBMP = backBMPs[0];
  // The decide and play screens read these from the chart; the stitched one takes the first stage's, as #BACKBMP.
  const stageImage = (index: number, path: string | undefined): string | undefined => {
    const trimmed = path?.trim();
    return trimmed ? assetPath(index, 'bmp', trimmed) : undefined;
  };
  const stageFiles = stages.map((stage, index) => stageImage(index, stage.chart.metadata.stageFile));
  const banners = stages.map((stage, index) => stageImage(index, stage.chart.metadata.banner));
  if (stageFiles[0] !== undefined) chart.metadata.stageFile = stageFiles[0];
  if (banners[0] !== undefined) chart.metadata.banner = banners[0];
  if (first.playLevel !== undefined) chart.metadata.playLevel = first.playLevel;
  if (first.difficulty !== undefined) chart.metadata.difficulty = first.difficulty;
  if (perStageRules && !asBmson && stages[0]!.chart.bms.defExRank !== undefined)
    chart.bms.defExRank = stages[0]!.chart.bms.defExRank;
  const total = stages[totalStage]?.chart.metadata.total;
  if (total !== undefined) chart.metadata.total = total;

  return { backBMPs, stageFiles, banners };
}

/** The stages' BPM and rank readouts and the judge rank changes after the first stage. */
function resolveStitchedReadouts(state: StitchState): {
  readouts: Parameters<typeof resolveNonstopTempo>[0];
  stageRanks: NonstopStageRank[];
} {
  const { stages, options, resolved, placements, chart, objects, asBmson, perStageRules, exRankChanges } = state;
  const readouts = stages.map((stage, index) => ({
    ...stageNoteHeads(objects, index),
    tempo: resolved[index]!.timing.tempoPoints.map((point) => ({
      seconds: point.seconds,
      bpm: point.displayBPM ?? point.bpm,
    })),
    headerBPM: stage.chart.metadata.bpm,
    ...(stage.chart.metadata.rank !== undefined ? { rank: stage.chart.metadata.rank } : {}),
    exRankChanges: exRankChanges[index]!,
    ...(asBmson || perStageRules
      ? {
          sourceFormat: stage.chart.sourceFormat === 'bmson' ? ('bmson' as const) : ('bms' as const),
          ...(stage.chart.bms.defExRank !== undefined ? { exRank: stage.chart.bms.defExRank } : {}),
          ...(stage.chart.bmson.info.judgeRank !== undefined
            ? { bmsonJudgeRank: stage.chart.bmson.info.judgeRank }
            : {}),
        }
      : {}),
  }));

  const stageRanks = resolveNonstopStageRanks(readouts, placements, options);
  if (asBmson) {
    const firstStage = stages[0]!.chart;
    const table =
      firstStage.sourceFormat === 'bmson' ? 'bmson' : firstStage.bms.defExRank !== undefined ? 'bms-exrank' : 'chart';
    const rank =
      table === 'bmson'
        ? (firstStage.bmson.info.judgeRank ?? 100)
        : table === 'bms-exrank'
          ? firstStage.bms.defExRank!
          : (firstStage.metadata.rank ?? 2);
    stageRanks.unshift({ seconds: 0, rank, table });
    chart.bmson.info.judgeRank = firstStage.sourceFormat === 'bmson' ? (firstStage.bmson.info.judgeRank ?? 100) : 100;
  }
  return { readouts, stageRanks };
}

/** The stitch map the host plays the stitched chart with. */
function buildStitchMap(
  state: StitchState,
  { readouts, stageRanks }: ReturnType<typeof resolveStitchedReadouts>,
  { backBMPs, stageFiles, banners }: ReturnType<typeof writeStitchedMetadata>,
): NonstopStitchMap {
  const { stages, options, placements, windows, stageOpacity, stageWAV, stageBMP } = state;
  const { chartOptionCues, chartOptionDiagnostics, chartText, keyBoundBGA, bmsonBGA, landmineSampleKeys } = state;
  const { hasChartOptions } = state;
  return {
    ...(hasChartOptions
      ? {
          chartOptions: {
            version: chartOptionCues.some(({ state }) => state.bgaMode !== undefined)
              ? CHART_OPTION_PROGRAM_VERSION
              : 3,
            initial: { ...chartOptionCues[0]?.state },
            cues: chartOptionCues.slice(1),
          },
        }
      : {}),
    ...(chartOptionDiagnostics.length > 0 ? { chartOptionDiagnostics } : {}),
    ...(chartText.some((stage) => stage.timeline.cues.length > 0 || stage.timeline.missText !== undefined)
      ? { chartText }
      : {}),
    ...(keyBoundBGA.length > 0 ? { keyBoundBGA } : {}),
    ...(bmsonBGA.some((cue) => cue.sequences.length > 0) ? { bmsonBGA } : {}),
    ...(landmineSampleKeys.some((cue) => cue.sampleKey !== undefined) ? { landmineSampleKeys } : {}),
    tempo: resolveNonstopTempo(readouts, placements, options),
    stageRanks,
    stages: placements.map((placement, index) => {
      const after = index < placements.length - 1 ? (options.connections[index] ?? 'fade') : undefined;
      const before = index > 0 ? (options.connections[index - 1] ?? 'fade') : undefined;
      const boundary = placement.boundarySeconds;
      const previousBoundary = index > 0 ? placements[index - 1]!.boundarySeconds : 0;
      const fadeOut = after !== undefined ? FADES[after].out : undefined;
      const fadeIn = before !== undefined ? FADES[before].in : undefined;
      return {
        placement,
        windowStart: Math.max(0, windows[index]!.start),
        windowEnd: windows[index]!.end,
        wavKeys: stageWAV[index]!,
        bmpKeys: stageBMP[index]!,
        ...(hasBGAOpacity(stageOpacity[index]!) ? { bgaOpacity: stageOpacity[index]! } : {}),
        ...(resolvePoorBGAMode(stages[index]!.chart.bms.poorBGA) !== 0
          ? { poorBGAMode: resolvePoorBGAMode(stages[index]!.chart.bms.poorBGA) }
          : {}),
        ...(fadeOut !== undefined ? { soundFadeOut: { start: boundary, end: boundary + fadeOut } } : {}),
        ...(fadeIn !== undefined ? { soundFadeIn: { start: previousBoundary - fadeIn, end: previousBoundary } } : {}),
        ...(after !== undefined ? { bgaFadeOut: { start: boundary, end: boundary + BGA_FADE_SECONDS } } : {}),
        ...(before !== undefined
          ? { bgaFadeIn: { start: previousBoundary - BGA_FADE_SECONDS, end: previousBoundary } }
          : {}),
        lr2StageMarker: before === 'blank1' || before === 'blank2',
        songInfo: stageSongInfo(stages[index]!.chart),
        ...(backBMPs[index] !== undefined ? { backBMP: backBMPs[index] } : {}),
        ...(stageFiles[index] !== undefined ? { stageFile: stageFiles[index] } : {}),
        ...(banners[index] !== undefined ? { banner: banners[index] } : {}),
        ...(stages[index]!.chart.metadata.playLevel !== undefined
          ? { playLevel: stages[index]!.chart.metadata.playLevel }
          : {}),
        ...(stages[index]!.chart.metadata.difficulty !== undefined
          ? { difficulty: stages[index]!.chart.metadata.difficulty }
          : {}),
      };
    }),
  };
}

/**
 * Collects a stage's objects at their stage-local seconds: judged notes (long notes as `#LNTYPE 1` pairs on `5x` /
 * `6x`), shadowed duplicates as BGM, invisible notes, mines (their value is the damage, kept as is), BGM and BGA.
 * Returns false when the stitched key space runs out.
 */
function addStageObjects(
  chart: ResolvedChart,
  push: (
    seconds: number,
    channel: string,
    value: string | undefined,
    bmson?: BeMusicEvent['bmson'],
    endSeconds?: number,
    lrx?: LRXEventExtensions,
  ) => boolean,
  wav: (key: string) => string | undefined,
  bmp: (key: string) => string | undefined,
  asBmson: boolean,
  zones: ReadonlySet<ResolvedNote>,
): boolean {
  let ok = true;
  if (chart.sourceFormat === 'lrx') return addLRXStageObjects(chart, push, wav, bmp);
  const triggers = asBmson ? new Map(chart.sampleTriggers.map((trigger) => [trigger.event, trigger])) : undefined;
  const add = (
    seconds: number,
    channel: string,
    value: string | undefined,
    event?: BeMusicEvent,
    endSeconds?: number,
    lnMode?: number,
  ): void => {
    const trigger = event !== undefined ? triggers?.get(event) : undefined;
    const bmson =
      asBmson && event !== undefined
        ? {
            ...event.bmson,
            c: event.bmson?.c === true,
            sampleOffsetSeconds: trigger?.sampleOffsetSeconds ?? 0,
            ...(trigger?.sampleDurationSeconds !== undefined
              ? { sampleDurationSeconds: trigger.sampleDurationSeconds }
              : {}),
            ...(lnMode !== undefined ? { t: lnMode } : {}),
          }
        : undefined;
    if (!push(seconds, channel, value, bmson, endSeconds)) ok = false;
  };
  for (const note of chart.notes) {
    // A FREE ZONE of `17` / `27` is left out: nobody judges it, and its fixed beat has another length on the course grid.
    if (note.freeZone === true) continue;
    if (note.judgedZone === true) {
      // A beat on the fixed course grid need not last a stage beat. Place both resolved endpoints.
      if (zones.has(note) && note.endSeconds !== undefined) {
        const channel = note.channel === '17' ? 'SG' : 'SI';
        add(note.seconds, channel, '01');
        add(note.endSeconds, channel, '01');
      }
      continue;
    }
    const key = wav(note.sampleKey);
    if (asBmson) {
      for (const event of note.soundEvents ?? [note.event])
        add(note.seconds, note.channel, wav(event.value), event, note.endSeconds, note.lnMode);
      if (note.endSoundEvent && note.endSeconds !== undefined)
        add(note.endSeconds, note.channel, wav(note.endSoundEvent.value), note.endSoundEvent);
    } else if (note.kind === 'ln' && note.endSeconds !== undefined) {
      const lane = `${note.channel[0] === '2' ? '6' : '5'}${note.channel[1]}`;
      add(note.seconds, lane, key);
      add(note.endSeconds, lane, key);
    } else {
      add(note.seconds, note.channel, key);
    }
  }
  if (chart.sourceFormat !== 'bmson')
    for (const note of chart.shadowedNotes) add(note.seconds, '01', wav(note.sampleKey), note.event);
  for (const note of chart.invisibleNotes)
    add(note.seconds, normalizeChannel(note.event.channel), wav(note.sampleKey), note.event);
  for (const mine of chart.mines) {
    if (asBmson) {
      if (
        !push(
          mine.seconds,
          normalizeChannel(mine.event.channel),
          wav(chart.sourceFormat === 'bmson' ? mine.sampleKey : '00'),
          { damage: mine.damage },
        )
      )
        ok = false;
    } else add(mine.seconds, normalizeChannel(mine.event.channel), mine.event.value.toUpperCase());
  }
  for (const event of chart.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const value = normalizeObjectKey(event.value, chart.idBase, chart.sourceFormat === 'bmson');
    if (channel === '01') add(chart.timing.eventToSeconds(event), '01', wav(value), event);
    else if (!asBmson && BGA_CHANNELS.has(channel)) add(chart.timing.eventToSeconds(event), channel, bmp(value));
  }
  if (asBmson) {
    for (const [layer, channel] of [
      ['base', '04'],
      ['layer', '07'],
      ['layer2', '0A'],
      ['poor', '06'],
    ] as const) {
      for (const cue of chart.bga[layer]) {
        // An explicit zero clears the layer without consuming a resource key.
        add(cue.seconds, channel, cue.key === undefined ? '00' : bmp(cue.key));
      }
    }
  }
  return ok;
}

/**
 * {@link addStageObjects} for an LRX stage stitched into an LRX course: judged notes on their lanes (a long note keeps
 * its end, and gets its tick `length` on the grid), every background sound with its LRX values (chain and hidden notes
 * keep their lane, so chart-model ties them again), and BGA. Its hidden notes are background sounds already, so their
 * invisible-note copies add nothing.
 */
function addLRXStageObjects(
  chart: ResolvedChart,
  push: (
    seconds: number,
    channel: string,
    value: string | undefined,
    bmson?: BeMusicEvent['bmson'],
    endSeconds?: number,
    lrx?: LRXEventExtensions,
  ) => boolean,
  wav: (key: string) => string | undefined,
  bmp: (key: string) => string | undefined,
): boolean {
  let ok = true;
  const values = (event: BeMusicEvent): LRXEventExtensions | undefined => {
    if (event.lrx === undefined) return undefined;
    const { length: _length, ...rest } = event.lrx;
    return Object.keys(rest).length > 0 ? rest : undefined;
  };
  for (const note of chart.notes) {
    const endSeconds = note.kind === 'ln' ? note.endSeconds : undefined;
    // A long note always carries an LRX block, for the grid to give it its length.
    const lrx = endSeconds !== undefined ? (values(note.event) ?? {}) : values(note.event);
    if (!push(note.seconds, note.channel, wav(note.sampleKey), undefined, endSeconds, lrx)) ok = false;
  }
  for (const event of chart.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const value = normalizeObjectKey(event.value, chart.idBase, false);
    const seconds = chart.timing.eventToSeconds(event);
    if (channel === '01') {
      if (!push(seconds, '01', wav(value), undefined, undefined, values(event))) ok = false;
    } else if (BGA_CHANNELS.has(channel) && !push(seconds, channel, bmp(value))) ok = false;
  }
  return ok;
}

/**
 * A stage's 97 / 98 volume changes (rule version 4), at stitched seconds: inside its window as they are; at its start
 * the volume in force there (its own last change before, or full volume when an earlier stage changed it), so a stage
 * plays at the volumes it would alone. Changes past the window are dropped, as they would set the next stage's volume.
 */
function placeNonstopVolumeChanges(
  chart: ResolvedChart,
  window: { start: number; end: number },
  stitchedSeconds: (seconds: number) => number,
  stage: number,
  changedChannels: Set<string>,
): StitchedObject[] {
  const own = chart.volumeChanges.map((change) => ({
    seconds: stitchedSeconds(change.seconds),
    channel: normalizeChannel(change.event.channel),
    value: change.event.value.toUpperCase(),
    stage,
  }));
  const placed: StitchedObject[] = [];
  for (const channel of ['97', '98']) {
    const before = own.filter((change) => change.channel === channel && change.seconds <= window.start).at(-1);
    if (before !== undefined) placed.push({ ...before, seconds: window.start });
    else if (changedChannels.has(channel)) placed.push({ seconds: window.start, channel, value: 'FF', stage });
  }
  for (const change of own) if (change.seconds > window.start && change.seconds < window.end) placed.push(change);
  for (const object of placed) changedChannels.add(object.channel);
  return placed;
}

/** The judged lanes a seam note is compared on: a tap or long-note head on `1x` / `2x`, or `5x` / `6x` heads. */
function laneOf(object: StitchedObject): string | undefined {
  const bank = object.channel[0];
  if (bank === '1' || bank === '2') return object.channel;
  if (bank === '5') return `1${object.channel[1]}`;
  if (bank === '6') return `2${object.channel[1]}`;
  return undefined;
}

/**
 * LR2's seam rule (OpenLR2 L26988-L27010): a later stage's note before the previous stage's last note (by more than
 * 0.1 s), or within 0.1 s of it on a lane the earlier stages also used within that time, becomes background sound. A
 * long note so converted keeps only its head's sound.
 */
function convertSeamNotes(objects: StitchedObject[], stageCount: number): void {
  for (let stage = 1; stage < stageCount; stage += 1) {
    const previous = noteHeads(objects, stage - 1);
    if (previous.size === 0) continue;
    // LR2 measures from the previous stage's last note head (ops 10-29), not a long-note tail.
    const previousLast = headSpan(previous.keys())!.last;
    const earlier = [...objects].filter((object) => object.stage < stage && laneOf(object) !== undefined);
    const converts = (object: StitchedObject): boolean => {
      if (object.seconds > previousLast + OVERLAP_SECONDS) return false;
      if (Math.abs(object.seconds - previousLast) >= OVERLAP_SECONDS) return object.seconds < previousLast;
      const lane = laneOf(object);
      return earlier.some((other) => laneOf(other) === lane && other.seconds >= previousLast - OVERLAP_SECONDS);
    };
    const dropped = new Set<StitchedObject>();
    for (const [head, tail] of noteHeads(objects, stage)) {
      if (!converts(head)) continue;
      head.channel = '01';
      if (tail !== undefined) dropped.add(tail);
    }
    for (let index = objects.length - 1; index >= 0; index -= 1) {
      if (dropped.has(objects[index]!)) objects.splice(index, 1);
    }
  }
}

/**
 * LR2's lane rule at a seam (rule version 6): a lane takes a note only when it starts after the note before it on the
 * lane has ended (OpenLR2's note load, `realTiming > realTiming_ln`). A note that starts inside another stage's long
 * note is left out: not judged, counted or sounded. Two long notes there would also pair each other's ends in BMS
 * output. What a stage's own notes do to each other is its chart's business.
 */
function dropNotesInsideLongNotes(objects: StitchedObject[], stageCount: number): void {
  const notes: { head: StitchedObject; tail: StitchedObject | undefined; end: number }[] = [];
  for (let stage = 0; stage < stageCount; stage += 1) {
    for (const [head, tail] of noteHeads(objects, stage)) {
      // The release sound of a bmson long note goes with that long note.
      if (head.bmson?.up !== true) notes.push({ head, tail, end: tail?.seconds ?? head.endSeconds ?? head.seconds });
    }
  }
  notes.sort((left, right) => left.head.seconds - right.head.seconds);
  const held = new Map<string, { end: number; stage: number }>();
  const dropped = new Set<StitchedObject>();
  const droppedEnds = new Set<string>();
  for (const { head, tail, end } of notes) {
    const lane = laneOf(head)!;
    const before = held.get(lane);
    if (before !== undefined && before.stage !== head.stage && head.seconds <= before.end) {
      dropped.add(head);
      if (tail !== undefined) dropped.add(tail);
      if (head.endSeconds !== undefined) droppedEnds.add(`${head.stage}:${lane}:${head.endSeconds}`);
    } else if (end > head.seconds && (before === undefined || end > before.end)) {
      held.set(lane, { end, stage: head.stage });
    }
  }
  if (dropped.size === 0) return;
  let kept = 0;
  for (const object of objects) {
    if (dropped.has(object)) continue;
    if (object.bmson?.up === true && droppedEnds.has(`${object.stage}:${laneOf(object)}:${object.seconds}`)) continue;
    objects[kept] = object;
    kept += 1;
  }
  objects.length = kept;
}

/** Stitched seconds of a stage's first and last judged note heads (after the seam rule), when it has any. */
function stageNoteHeads(
  objects: readonly StitchedObject[],
  stage: number,
): { noteHeads?: { first: number; last: number } } {
  const span = headSpan(noteHeads(objects, stage).keys());
  return span !== undefined ? { noteHeads: span } : {};
}

/** The times of the first and last of `heads`, or `undefined` for none. A stage can have more than a call can take. */
function headSpan(heads: Iterable<StitchedObject>): { first: number; last: number } | undefined {
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const { seconds } of heads) {
    first = Math.min(first, seconds);
    last = Math.max(last, seconds);
  }
  return last >= first ? { first, last } : undefined;
}

/** A stage's judged note heads (taps and long-note heads), each with its long-note tail, in time order. */
function noteHeads(objects: readonly StitchedObject[], stage: number): Map<StitchedObject, StitchedObject | undefined> {
  const heads = new Map<StitchedObject, StitchedObject | undefined>();
  const open = new Map<string, StitchedObject>();
  const own = objects
    .filter((object) => object.stage === stage && laneOf(object) !== undefined)
    .sort((left, right) => left.seconds - right.seconds);
  for (const object of own) {
    const long = object.channel[0] === '5' || object.channel[0] === '6';
    const head = long ? open.get(object.channel) : undefined;
    if (head !== undefined) {
      heads.set(head, object);
      open.delete(object.channel);
      continue;
    }
    heads.set(object, undefined);
    if (long) open.set(object.channel, object);
  }
  return heads;
}

/**
 * Lays the stitched objects on a 150-BPM grid: measures run between the kept bar lines, each object goes to the
 * position its scroll time gives, and each STOP becomes a `#STOP` of its exact length (in 1/192 of a 150-BPM measure).
 * With `ownTimes`, a STOP with another stage's objects inside becomes several ({@link thawStops}), and a long note's
 * length runs between the grid positions of its ends.
 */
function layOnGrid(
  chart: BeMusicJSON,
  objects: readonly StitchedObject[],
  stageStops: readonly StitchedStop[],
  barLineSeconds: readonly number[],
  stopKeys: NonstopKeyAllocator,
  ownTimes: boolean,
): void {
  let stops = [...stageStops].sort((left, right) => left.seconds - right.seconds);
  if (ownTimes && stops.length > 0) stops = thawStops(stops, objectTimes(objects), STOP_THAW_SECONDS);
  const toMeasures = (seconds: number): number => Math.max(0, scrollSeconds(seconds, stops)) / MEASURE_SECONDS;
  const lines = [0];
  for (const seconds of [...barLineSeconds].sort((left, right) => left - right)) {
    const at = toMeasures(seconds);
    if (at - lines.at(-1)! > 1e-6) lines.push(at);
  }
  let lastObject = 0;
  for (const seconds of objectTimes(objects)) lastObject = Math.max(lastObject, toMeasures(seconds));
  while (lines.at(-1)! <= lastObject) lines.push(lines.at(-1)! + 1);
  for (let index = 0; index < lines.length - 1; index += 1) {
    const length = lines[index + 1]! - lines[index]!;
    if (Math.abs(length - 1) > 1e-9) chart.measures.push({ index, length });
  }
  const place = (seconds: number): Pick<BeMusicEvent, 'measure' | 'position'> => {
    const at = toMeasures(seconds);
    let measure = 0;
    while (measure < lines.length - 2 && lines[measure + 1]! <= at) measure += 1;
    const length = lines[measure + 1]! - lines[measure]!;
    const grid = Math.max(1, Math.round(length * GRID_PER_MEASURE));
    const step = Math.min(grid - 1, Math.round(((at - lines[measure]!) / length) * grid));
    return { measure, position: reduce(Math.max(0, step), grid) };
  };
  const placedMeasures = (seconds: number): number => {
    const { measure, position } = place(seconds);
    return lines[measure]! + ((lines[measure + 1]! - lines[measure]!) * position[0]) / position[1];
  };
  /** A long note's length in pulses. */
  const lengthOf = (seconds: number, endSeconds: number, pulsesPerBeat: number): number =>
    ownTimes
      ? Math.max(
          LENGTH_SLACK,
          (placedMeasures(endSeconds) - placedMeasures(seconds)) * 4 * pulsesPerBeat - LENGTH_SLACK,
        )
      : (toMeasures(endSeconds) - toMeasures(seconds)) * 4 * pulsesPerBeat;
  for (const object of objects) {
    const bmson = object.bmson !== undefined ? { ...object.bmson } : undefined;
    if (bmson !== undefined && object.endSeconds !== undefined && laneOf(object) !== undefined) {
      bmson.l = Math.max(0, lengthOf(object.seconds, object.endSeconds, chart.bmson.info.resolution ?? 240));
    } else if (bmson !== undefined) delete bmson.l;
    // An LRX long note's end is its length in LRX ticks, 480 to a quarter of the 150-BPM measure grid.
    const lrx =
      object.lrx !== undefined
        ? {
            ...object.lrx,
            ...(object.endSeconds !== undefined && laneOf(object) !== undefined
              ? {
                  length: ownTimes
                    ? lengthOf(object.seconds, object.endSeconds, LRX_TICKS_PER_BEAT)
                    : Math.max(1, Math.round(lengthOf(object.seconds, object.endSeconds, LRX_TICKS_PER_BEAT))),
                }
              : {}),
          }
        : undefined;
    chart.events.push({
      ...place(object.seconds),
      channel: object.channel,
      value: object.value,
      ...(bmson !== undefined ? { bmson } : {}),
      ...(lrx !== undefined ? { lrx } : {}),
    });
  }
  for (const stop of stops) {
    const key = stopKeys.fresh();
    if (key === undefined) {
      chart.events.length = 0;
      return;
    }
    chart.resources.stop[key] = (stop.duration / MEASURE_SECONDS) * 192;
    chart.events.push({ ...place(stop.seconds), channel: '09', value: key });
  }
  chart.events.sort(
    (left, right) =>
      left.measure - right.measure ||
      left.position[0] / left.position[1] - right.position[0] / right.position[1] ||
      left.channel.localeCompare(right.channel),
  );
}

/** The seconds of every object and of every long note's end. */
function* objectTimes(objects: readonly StitchedObject[]): Generator<number> {
  for (const object of objects) {
    yield object.seconds;
    if (object.endSeconds !== undefined) yield object.endSeconds;
  }
}

function reduce(numerator: number, denominator: number): [number, number] {
  let a = numerator;
  let b = denominator;
  while (b !== 0) [a, b] = [b, a % b];
  return numerator === 0 ? [0, 1] : [numerator / a, denominator / a];
}

function withoutBmsonUp(event: BeMusicEvent): BeMusicEvent {
  if (event.bmson?.up === undefined) return event;
  const { up: _up, ...bmson } = event.bmson;
  return { ...event, bmson };
}
