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
  resolveChartMIDIFile,
  resolveChartVideoFile,
  type ChartMIDIFile,
  type ChartVideoFile,
  resolveBmsWAVResources,
  type ResolvedChart,
  type ResolvedNote,
  type BGAOpacityTimelines,
  type KeyBoundBGACue,
  type BmsonBGAEventCue,
} from '@be-music/chart-model';
import {
  createEmptyJSON,
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  normalizeObjectKey,
  type BeMusicEvent,
  type BeMusicJSON,
  type LRXEventExtensions,
} from '@be-music/chart-source';
import { withoutUndefined } from '@be-music/shared-utils/core';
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
import { stitchedLongNoteMode, writeLongNoteModes } from './long-note-modes.ts';
import { placeNonstopKeyframes } from './scroll-speed.ts';
import {
  convertSeamNotes,
  dropNotesInsideLongNotes,
  laneOf,
  stageNoteHeads,
  type AddStageObject,
  type StageObjectFields,
  type StitchedObject,
} from './seams.ts';
import { createNonstopWAVAllocator, type StageSampleKey } from './stage-sounds.ts';
import { carryFirstStageFields, STITCHED_BMS_FIELDS, STITCHED_METADATA_FIELDS } from './stitched-fields.ts';
import { createScrollClock, lastIndexReached, thawStops, type StitchedStop } from './stops.ts';

/** A stage chart's song, as its metadata names it (blank names left out). */
function stageSongInfo(chart: BeMusicJSON): NonstopSongInfo {
  const info: NonstopSongInfo = {};
  for (const key of ['title', 'subtitle', 'artist', 'genre'] as const) {
    const value = chart.metadata[key]?.trim();
    if (value) info[key] = value;
  }
  return info;
}

/** One stage to stitch: its BMS or bmson chart with control flow resolved, and whether it is a `.pms` chart. */
export interface NonstopStageInput {
  chart: BeMusicJSON;
  pms?: boolean;
}

export interface StitchNonstopOptions extends NonstopPlanOptions {
  /** The connection after each stage but the last (`CourseDefinition.connections`); missing ones read as `fade`. */
  connections: readonly NonstopConnection[];
  /** The stitched chart's title, e.g. the course name. */
  title?: string;
  /**
   * The path a stitched resource is loaded from: a stage's WAV, BMP, MIDI or SoundFont path as its chart names it. Hosts
   * put each stage's files under their own prefix (stage charts can come from different folders); defaults to the path
   * itself.
   */
  assetPath?: (stage: number, kind: 'wav' | 'bmp' | 'midi' | 'soundfont', path: string) => string;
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
  /**
   * The stage's `#MIDIFILE` and the `#SOUNDFONT` beside it, through `assetPath`. It starts where the stage's own time 0
   * falls ({@link NonstopStagePlacement.offsetSeconds}); the stitched chart names none, so it changes no object of it.
   */
  midiFile?: ChartMIDIFile;
  /**
   * The stage's `#VIDEOFILE` or `#MOVIE`, through `assetPath` as a BMP. It starts where the MIDI file does, and at the
   * stage's {@link NonstopStagePlacement.rate}.
   */
  videoFile?: ChartVideoFile;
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
   * The slot each stage's mines explode with (its own `#WAV00`), from its window on, for the engine's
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
        | 'overlapping-free-zones'
        | 'generic-layout-mismatch'
        | 'lrx-mixed'
        | 'lrx-layout-mismatch';
      stage?: number;
    };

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
 * long note on its lane has ended is left out, as LR2 leaves it out of the lane. Keysound and BGA keys are renumbered
 * into one base-62 space (`#BASE 62`); bmson output uses longer keys. BMS output holds at most 3843 of either, so a
 * course of BMS stages past that (four or five keysound-heavy charts often are) is stitched as bmson instead, as one
 * with CN / HCN long notes is. The chart's judge rank is the first stage's (the map's `stageRanks` change it for later
 * stages). LR2 keeps the last TOTAL declaration across the stage loop, including when later stages omit it.
 */
export function stitchNonstopCourse(
  stages: readonly NonstopStageInput[],
  options: StitchNonstopOptions,
): StitchNonstopResult {
  const result = stitchNonstopCourseAs(stages, options, false);
  // A course BMS output cannot key is stitched as bmson.
  if (!result.ok && result.reason === 'id-space') return stitchNonstopCourseAs(stages, options, true);
  return result;
}

/** The stitched chart's tempo: LR2 scrolls a NONSTOP play at `realtime × 1.2` per 1920-unit measure, 150 BPM. */
const STITCHED_BPM = 150;
const MEASURE_SECONDS = 240 / STITCHED_BPM;
/** The most measures a stitched chart may have: more than two days. */
const MAX_STITCHED_MEASURES = 100_000;
/** Positions are placed on a grid this fine per 150-BPM measure (~0.17 ms). */
const GRID_PER_MEASURE = 9600;
/** How far the scroll moves inside a STOP for an object there: two grid steps, so that rounding never closes the gap. */
const STOP_THAW_SECONDS = (2 * MEASURE_SECONDS) / GRID_PER_MEASURE;
/** Taken off a long note's length in pulses, so that no rounding puts an end on a STOP's position after that STOP. */
const LENGTH_SLACK = 1e-4;
/**
 * A stage with every mine its chart has. The stitched chart then leaves out those a note takes the place of like any
 * other chart. The notes its long notes cover are left out as in the stage alone.
 */
function resolveStage(source: BeMusicJSON, pms: boolean): ResolvedChart {
  return resolveChart(source, { keepCoveredMines: true, ...(pms ? { chartPath: '.pms' } : {}) });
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
  let resolved = stages.map((stage) => resolveStage(stage.chart, bmsonStage >= 0 && stage.pms === true));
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

  // A course with a CN or an HCN is stitched as bmson, whose notes each have a type: BMS has one LNMODE for all of them.
  const asBmson =
    !lrxOutput &&
    (resolved[0]?.playVariant.startsWith('generic-') ||
      bmsonOutput ||
      bmsonStage >= 0 ||
      resolved.some((stage) => stage.notes.some((note) => isHeldLongNote(note) && note.lnMode !== 1)));
  if (asBmson && bmsonStage < 0)
    resolved = resolved.map((stage, index) => resolveStage(stage.source, stages[index]!.pms === true));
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
  dropNotesInsideLongNotes(objects, stages.length);
  writeLongNoteModes(chart, objects);
  layOnGrid(chart, objects, stops, barLines, stopKeys);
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
  const { stages, resolved, placements, asBmson } = course;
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
  const bpmKeys = new NonstopKeyAllocator(asBmson);
  const volumeChannels = new Set<string>();
  // SCROLL (`SC`) and SPEED (`SP`): the channels an earlier stage set, and one key per distinct value.
  const keyframeChannels = new Set<string>();
  const keyframeKeys = {
    SC: {
      allocator: new NonstopKeyAllocator(asBmson),
      byValue: new Map<number, string>(),
      table: chart.resources.scroll,
    },
    SP: {
      allocator: new NonstopKeyAllocator(asBmson),
      byValue: new Map<number, string>(),
      table: chart.resources.speed,
    },
  };
  const landmineSampleKeys: { seconds: number; sampleKey?: string }[] = [];
  const exRankChanges: { seconds: number; exRank: number }[][] = stages.map(() => []);
  let totalStage = stages.length - 1;
  while (totalStage >= 0 && resolved[totalStage]!.total.value === undefined) totalStage--;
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
    if (resolved.some((stage) => stage.footPedalChannel === '26')) {
      (chart.prepared ??= {}).channel26Role = 'pedal';
    }
  }
  chart.idBase = 62;
  const objects: StitchedObject[] = [];
  const stops: StitchedStop[] = [];
  const barLines: number[] = [];
  const stageWAV: string[][] = stages.map(() => []);
  const stageBMP: string[][] = stages.map(() => []);

  return {
    ...course,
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
  const chartIndex = resolved[index]!;
  const window = windows[index]!;
  const wav = createNonstopWAVAllocator({
    resolved: chartIndex,
    target: chart,
    stage: index,
    keys: state.wavKeys,
    stageKeys: state.stageWAV[index]!,
    assetPath: (kind, path) => assetPath(index, kind, path),
    rate: placements[index]!.rate,
    keepsBMSPlayback: asBmson && source.sourceFormat === 'bms',
  });
  const bmp = createNonstopBMPAllocator({
    source,
    target: chart,
    stage: index,
    keys: bmpKeys,
    stageKeys: stageBMP[index]!,
    assetPath: (path) => assetPath(index, 'bmp', path),
  });
  const push: AddStageObject = (seconds, channel, value, fields = {}) => {
    if (value === undefined) return false;
    const { endSeconds, ...rest } = fields;
    objects.push({
      ...rest,
      seconds: stitchedSeconds(index, seconds),
      channel,
      value,
      stage: index,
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
  const zones = claimStageZones(state, index);
  if (zones === undefined) return { ok: false, reason: 'overlapping-free-zones', stage: index };
  if (!addStageObjects(chartIndex, push, wav, bmp, { asBmson, zones }))
    return { ok: false, reason: 'id-space', stage: index };
  placeStageExtensionNotes(state, index);
  const failure = placeStageRules(state, index, wav);
  if (failure !== undefined) return failure;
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
 * Places stage `index`'s KaleidBeat potions and dummy notes, wherever they fall, as its mines are; its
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
        longNoteMode: stitchedLongNoteMode(resolved[index]!.source, note),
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
 * The rules stage `index` keeps of its own: its `#WAV00` mine sound, `#EXRANKxx`, 97 / 98 volume, SCROLL and
 * SPEED changes, and a negative-BPM reversal.
 */
function placeStageRules(state: StitchState, index: number, wav: StageSampleKey): StitchFailure | undefined {
  const { options, resolved, windows, objects, stitchedSeconds } = state;
  const { landmineSampleKeys, exRankChanges, volumeChannels, keyframeChannels, keyframeKeys } = state;
  const chartIndex = resolved[index]!;
  const window = windows[index]!;
  const inWindow = (seconds: number): boolean => seconds >= window.start && seconds < window.end;
  const hasExplosion = resolveBmsWAVResources(chartIndex.source)['00'] !== undefined;
  const explosion = hasExplosion ? wav('00') : undefined;
  if (hasExplosion && explosion === undefined) return { ok: false, reason: 'id-space', stage: index };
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
  const { stages, windows, stageOpacity, asBmson, chart, objects, bpmKeys, stageBMP } = state;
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
  if (asBmson) {
    stages.forEach((stage, index) => {
      if (stage.chart.sourceFormat !== 'bms') return;
      for (const key of stageBMP[index]!) ((chart.prepared ??= {}).bmpSourceFormat ??= {})[key] = 'bms';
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
  const { stages, options, resolved, chart, asBmson, assetPath, totalStage } = state;
  const first = stages[0]!.chart;
  chart.metadata.bpm = STITCHED_BPM;
  if (options.title !== undefined) chart.metadata.title = options.title;
  const imagesOf = (field: 'backBMP' | 'stageFile' | 'banner'): (string | undefined)[] =>
    stages.map((stage, index) => {
      const path = stage.chart.metadata[field]?.trim();
      return path ? assetPath(index, 'bmp', path) : undefined;
    });
  const backBMPs = imagesOf('backBMP');
  const stageFiles = imagesOf('stageFile');
  const banners = imagesOf('banner');
  const firstImage = (path: string): string => assetPath(0, 'bmp', path);
  carryFirstStageFields(chart.metadata, first.metadata, STITCHED_METADATA_FIELDS, firstImage);
  carryFirstStageFields(chart.bms, first.bms, STITCHED_BMS_FIELDS, firstImage);
  if (!asBmson && first.bms.defExRank !== undefined) chart.bms.defExRank = first.bms.defExRank;
  const total = resolved[totalStage]?.total;
  if (total?.value !== undefined) chart.metadata.total = { value: total.value, unit: total.unit };

  return { backBMPs, stageFiles, banners };
}

/** The stages' BPM and rank readouts and the judge rank changes after the first stage. */
function resolveStitchedReadouts(state: StitchState): {
  readouts: Parameters<typeof resolveNonstopTempo>[0];
  stageRanks: NonstopStageRank[];
} {
  const { stages, options, resolved, placements, objects, asBmson, exRankChanges } = state;
  const readouts = stages.map((stage, index) => ({
    ...stageNoteHeads(objects, index),
    tempo: resolved[index]!.timing.tempoPoints.map((point) => ({
      seconds: point.seconds,
      bpm: point.displayBPM ?? point.bpm,
    })),
    headerBPM: stage.chart.metadata.bpm,
    ...(stage.chart.metadata.rank !== undefined
      ? { [stage.chart.metadata.rank.unit === 'index' ? 'rank' : 'bmsonJudgeRank']: stage.chart.metadata.rank.value }
      : {}),
    exRankChanges: exRankChanges[index]!,
    sourceFormat: stage.chart.sourceFormat === 'bmson' ? ('bmson' as const) : ('bms' as const),
    ...(stage.chart.bms.defExRank !== undefined ? { exRank: stage.chart.bms.defExRank } : {}),
  }));

  const stageRanks = resolveNonstopStageRanks(readouts, placements, options);
  if (asBmson) {
    const firstStage = stages[0]!.chart;
    const table =
      firstStage.sourceFormat === 'bmson' ? 'bmson' : firstStage.bms.defExRank !== undefined ? 'bms-exrank' : 'chart';
    const rank =
      table === 'bms-exrank'
        ? firstStage.bms.defExRank!
        : (firstStage.metadata.rank?.value ?? (table === 'bmson' ? 100 : 2));
    stageRanks.unshift({ seconds: 0, rank, table });
  }
  return { readouts, stageRanks };
}

/** The stitch map the host plays the stitched chart with. A field added to it does not compile until it is given here. */
function buildStitchMap(
  state: StitchState,
  { readouts, stageRanks }: ReturnType<typeof resolveStitchedReadouts>,
  { backBMPs, stageFiles, banners }: ReturnType<typeof writeStitchedMetadata>,
): NonstopStitchMap {
  const { stages, options, placements, windows, stageOpacity, stageWAV, stageBMP, assetPath } = state;
  const { chartOptionCues, chartOptionDiagnostics, chartText, keyBoundBGA, bmsonBGA, landmineSampleKeys } = state;
  const { hasChartOptions } = state;
  return withoutUndefined<NonstopStitchMap>({
    chartOptions: hasChartOptions
      ? {
          version: CHART_OPTION_PROGRAM_VERSION,
          initial: { ...chartOptionCues[0]?.state },
          cues: chartOptionCues.slice(1),
        }
      : undefined,
    chartOptionDiagnostics: chartOptionDiagnostics.length > 0 ? chartOptionDiagnostics : undefined,
    chartText: chartText.some((stage) => stage.timeline.cues.length > 0 || stage.timeline.missText !== undefined)
      ? chartText
      : undefined,
    keyBoundBGA: keyBoundBGA.length > 0 ? keyBoundBGA : undefined,
    bmsonBGA: bmsonBGA.some((cue) => cue.sequences.length > 0) ? bmsonBGA : undefined,
    landmineSampleKeys: landmineSampleKeys.some((cue) => cue.sampleKey !== undefined) ? landmineSampleKeys : undefined,
    tempo: resolveNonstopTempo(readouts, placements, options),
    stageRanks,
    stages: placements.map((placement, index) => {
      const after = index < placements.length - 1 ? (options.connections[index] ?? 'fade') : undefined;
      const before = index > 0 ? (options.connections[index - 1] ?? 'fade') : undefined;
      const boundary = placement.boundarySeconds;
      const previousBoundary = index > 0 ? placements[index - 1]!.boundarySeconds : 0;
      const fadeOut = after !== undefined ? FADES[after].out : undefined;
      const fadeIn = before !== undefined ? FADES[before].in : undefined;
      const { chart } = stages[index]!;
      const poorBGAMode = resolvePoorBGAMode(chart.bms.poorBGA);
      const midiFile = resolveChartMIDIFile(chart);
      const videoFile = resolveChartVideoFile(chart);
      return withoutUndefined<NonstopStitchStage>({
        placement,
        windowStart: Math.max(0, windows[index]!.start),
        windowEnd: windows[index]!.end,
        wavKeys: stageWAV[index]!,
        bmpKeys: stageBMP[index]!,
        bgaOpacity: hasBGAOpacity(stageOpacity[index]!) ? stageOpacity[index]! : undefined,
        poorBGAMode: poorBGAMode !== 0 ? poorBGAMode : undefined,
        soundFadeOut: fadeOut !== undefined ? { start: boundary, end: boundary + fadeOut } : undefined,
        soundFadeIn: fadeIn !== undefined ? { start: previousBoundary - fadeIn, end: previousBoundary } : undefined,
        bgaFadeOut: after !== undefined ? { start: boundary, end: boundary + BGA_FADE_SECONDS } : undefined,
        bgaFadeIn:
          before !== undefined ? { start: previousBoundary - BGA_FADE_SECONDS, end: previousBoundary } : undefined,
        lr2StageMarker: before === 'blank1' || before === 'blank2',
        songInfo: stageSongInfo(chart),
        backBMP: backBMPs[index],
        stageFile: stageFiles[index],
        banner: banners[index],
        playLevel: chart.metadata.playLevel,
        difficulty: chart.metadata.difficulty,
        midiFile:
          midiFile !== undefined
            ? withoutUndefined<ChartMIDIFile>({
                path: assetPath(index, 'midi', midiFile.path),
                soundFont:
                  midiFile.soundFont !== undefined ? assetPath(index, 'soundfont', midiFile.soundFont) : undefined,
              })
            : undefined,
        videoFile:
          videoFile !== undefined ? { ...videoFile, path: assetPath(index, 'bmp', videoFile.path) } : undefined,
      });
    }),
  });
}

/**
 * Collects a stage's objects at their stage-local seconds: judged notes (long notes as `#LNTYPE 1` pairs on `5x` /
 * `6x`), shadowed duplicates as BGM, invisible notes, mines (their value is the damage, kept as is), BGM and BGA.
 * Returns false when the stitched key space runs out.
 */
function addStageObjects(
  chart: ResolvedChart,
  push: AddStageObject,
  wav: StageSampleKey,
  bmp: (key: string) => string | undefined,
  rules: { asBmson: boolean; zones: ReadonlySet<ResolvedNote> },
): boolean {
  const { asBmson, zones } = rules;
  let ok = true;
  if (chart.sourceFormat === 'lrx') return addLRXStageObjects(chart, push, wav, bmp);
  const triggers = asBmson ? new Map(chart.sampleTriggers.map((trigger) => [trigger.event, trigger])) : undefined;
  const add = (
    seconds: number,
    channel: string,
    value: string | undefined,
    event?: BeMusicEvent,
    { up, ...longNote }: Pick<StageObjectFields, 'endSeconds' | 'longNoteMode'> & { up?: true } = {},
  ): void => {
    const fields: StageObjectFields = { ...longNote };
    if (asBmson && event !== undefined) {
      const { sampleOffsetSeconds = 0, sampleDurationSeconds } = triggers?.get(event) ?? {};
      fields.bmson = { ...event.bmson, c: event.bmson?.c === true };
      // The mode of the note, which sounds of several channels share ({@link writeLongNoteModes}).
      delete fields.bmson.t;
      // An end sound of a BMS note (`#CNOBJ` and the like) has no mark of its own: it is one by its place.
      if (up) fields.bmson.up = true;
      fields.prepared = {
        sampleOffsetSeconds,
        ...(sampleDurationSeconds !== undefined ? { sampleDurationSeconds } : {}),
      };
    }
    if (!push(seconds, channel, value, fields)) ok = false;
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
    const key = wav(note.sampleKey, note.event);
    const longNoteMode = stitchedLongNoteMode(chart.source, note);
    if (asBmson) {
      for (const event of note.soundEvents ?? [note.event])
        add(note.seconds, note.channel, wav(event.value, event), event, { endSeconds: note.endSeconds, longNoteMode });
      const { endSoundEvent } = note;
      if (endSoundEvent && note.endSeconds !== undefined)
        add(note.endSeconds, note.channel, wav(endSoundEvent.value, endSoundEvent), endSoundEvent, { up: true });
    } else if (note.kind === 'ln' && note.endSeconds !== undefined) {
      const lane = `${note.channel[0] === '2' ? '6' : '5'}${note.channel[1]}`;
      add(note.seconds, lane, key, undefined, { longNoteMode });
      add(note.endSeconds, lane, key);
    } else {
      add(note.seconds, note.channel, key);
    }
  }
  if (chart.sourceFormat !== 'bmson')
    for (const note of chart.shadowedNotes) add(note.seconds, '01', wav(note.sampleKey, note.event), note.event);
  for (const note of chart.invisibleNotes)
    add(note.seconds, normalizeChannel(note.event.channel), wav(note.sampleKey, note.event), note.event);
  for (const { seconds, event, sampleKey, damage } of chart.mines) {
    // The stitched chart reads a mine's value in base 36, whatever base its stage read it in.
    const value = asBmson
      ? wav(chart.sourceFormat === 'bmson' ? sampleKey : '00')
      : damage !== undefined
        ? encodeMineDamage(damage)
        : event.value.toUpperCase();
    const { bmsLineOrder } = event;
    if (
      !push(seconds, normalizeChannel(event.channel), value, {
        bmsLineOrder,
        ...(asBmson ? { bmson: { damage } } : {}),
      })
    )
      ok = false;
  }
  for (const event of chart.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const value = normalizeObjectKey(event.value, chart.idBase, chart.sourceFormat === 'bmson');
    if (channel === '01' || chart.coveredBmsonEvents.has(event))
      add(chart.timing.eventToSeconds(event), '01', wav(value, event), event);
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
  push: AddStageObject,
  wav: StageSampleKey,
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
    if (!push(note.seconds, note.channel, wav(note.sampleKey, note.event), { endSeconds, lrx })) ok = false;
  }
  for (const event of chart.sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const value = normalizeObjectKey(event.value, chart.idBase, false);
    const seconds = chart.timing.eventToSeconds(event);
    if (channel === '01') {
      if (!push(seconds, '01', wav(value, event), { lrx: values(event) })) ok = false;
    } else if (BGA_CHANNELS.has(channel) && !push(seconds, channel, bmp(value))) ok = false;
  }
  return ok;
}

/**
 * A stage's 97 / 98 volume changes, at stitched seconds: inside its window as they are; at its start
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

/**
 * Lays the stitched objects on a 150-BPM grid: measures run between the kept bar lines, each object goes to the
 * position its scroll time gives, and each STOP becomes a `#STOP` of its exact length (in 1/192 of a 150-BPM measure).
 * A STOP with another stage's objects inside becomes several ({@link thawStops}), and a long note's length runs between
 * the grid positions of its ends.
 */
function layOnGrid(
  chart: BeMusicJSON,
  objects: readonly StitchedObject[],
  stageStops: readonly StitchedStop[],
  barLineSeconds: readonly number[],
  stopKeys: NonstopKeyAllocator,
): void {
  let stops = [...stageStops].sort((left, right) => left.seconds - right.seconds);
  if (stops.length > 0) stops = thawStops(stops, objectTimes(objects), STOP_THAW_SECONDS);
  const scrollSeconds = createScrollClock(stops);
  const toMeasures = (seconds: number): number => Math.max(0, scrollSeconds(seconds)) / MEASURE_SECONDS;
  const lines = [0];
  for (const seconds of [...barLineSeconds].sort((left, right) => left - right)) {
    const at = toMeasures(seconds);
    if (at - lines.at(-1)! > 1e-6) lines.push(at);
  }
  let lastObject = 0;
  for (const seconds of objectTimes(objects)) lastObject = Math.max(lastObject, toMeasures(seconds));
  // Also a time that is no finite number, from a chart with a tempo of 0 or a measure without end.
  if (!(lastObject <= MAX_STITCHED_MEASURES)) throw new RangeError('The chart of the course is too long to stitch.');
  while (lines.at(-1)! <= lastObject) lines.push(lines.at(-1)! + 1);
  for (let index = 0; index < lines.length - 1; index += 1) {
    const length = lines[index + 1]! - lines[index]!;
    if (Math.abs(length - 1) > 1e-9) chart.measures.push({ index, length });
  }
  const place = (seconds: number): Pick<BeMusicEvent, 'measure' | 'position'> => {
    const at = toMeasures(seconds);
    const measure = Math.min(lastIndexReached(lines, at), lines.length - 2);
    const length = lines[measure + 1]! - lines[measure]!;
    const grid = Math.max(1, Math.round(length * GRID_PER_MEASURE));
    const step = Math.min(grid - 1, Math.round(((at - lines[measure]!) / length) * grid));
    return { measure, position: reduce(Math.max(0, step), grid) };
  };
  const placedMeasures = (seconds: number): number => {
    const { measure, position } = place(seconds);
    return lines[measure]! + ((lines[measure + 1]! - lines[measure]!) * position[0]) / position[1];
  };
  const stopPlaces = new Set(stops.map((stop) => placedMeasures(stop.seconds)));
  /**
   * A long note's length in pulses. One whose ends share a STOP's position has none and becomes a tap, as in BMS output:
   * any length would make it last as long as the STOP.
   */
  const lengthOf = (seconds: number, endSeconds: number, pulsesPerBeat: number): number => {
    const start = placedMeasures(seconds);
    const end = placedMeasures(endSeconds);
    if (end <= start && stopPlaces.has(start)) return 0;
    return Math.max(LENGTH_SLACK, (end - start) * 4 * pulsesPerBeat - LENGTH_SLACK);
  };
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
              ? { length: lengthOf(object.seconds, object.endSeconds, LRX_TICKS_PER_BEAT) }
              : {}),
          }
        : undefined;
    chart.events.push({
      ...place(object.seconds),
      channel: object.channel,
      value: object.value,
      ...(bmson !== undefined ? { bmson } : {}),
      ...(lrx !== undefined ? { lrx } : {}),
      ...(object.bmsLineOrder !== undefined ? { bmsLineOrder: object.bmsLineOrder } : {}),
      ...(object.prepared !== undefined ? { prepared: object.prepared } : {}),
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
function objectTimes(objects: readonly StitchedObject[]): number[] {
  const times: number[] = [];
  for (const object of objects) {
    times.push(object.seconds);
    if (object.endSeconds !== undefined) times.push(object.endSeconds);
  }
  return times;
}

/** A mine's damage as the base-36 object value a BMS chart gives it, which holds at most `ZZ`. */
function encodeMineDamage(damage: number): string {
  const value = Math.min(35 * 36 + 35, Math.max(1, Math.round(damage)));
  return value.toString(36).toUpperCase().padStart(2, '0');
}

function reduce(numerator: number, denominator: number): [number, number] {
  let a = numerator;
  let b = denominator;
  while (b !== 0) [a, b] = [b, a % b];
  return numerator === 0 ? [0, 1] : [numerator / a, denominator / a];
}
