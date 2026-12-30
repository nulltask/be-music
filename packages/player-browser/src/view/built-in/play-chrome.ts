import { fitVideoBGARect, resizeVideoBGARect } from './bga-layout.ts';
/**
 * The built-in play screen's chrome inputs (`BuiltInPlayView`): the lane geometry of the built-in playfield for the
 * loaded chart and the stage, and the runtime the skinless chrome (`skinlessChromeRenderer`, or a Be-Music Skin's
 * `gameplay.renderChrome`) draws from each frame.
 *
 * The functions read the scene's state through {@link LaneGeometryContext} and {@link PlayChromeContext}; the scene
 * passes itself.
 */

import type { ChartPlayVariant } from '@be-music/chart-model';
import { gaugeBorderPercent, gaugePercent, resolveDXRankLabel } from '@be-music/player-engine/ruleset';
import { resolveNonstopSongInfoState, type NonstopSongInfo } from '@be-music/player-engine/course';
import {
  formatJudgeDetail,
  formatTargetDiff,
  resolveGameplayLaneGeometry,
  resolveGameplayLayout,
  resolveLanePlayVariant,
  resolvePlaySideBGARect,
  resolveCabinetLayout,
  resolveScorePace,
  type BeMusicJudgeDetail,
  type BeMusicTargetDiff,
  type GameplayLayoutMode,
} from '@be-music/player-skin-sdk';
import type { PlayOptions, PlaySide } from '@be-music/player-scene-model';
import {
  countJudgmentTotals,
  formatGaugeLabel,
  playHistoryArray,
  recentJudgeTimings,
  resolveGreenNumber,
} from '@be-music/player-scene-model';
import type { AudioFeatures } from '../../runtime/audio-analysis.ts';
import type { PlaySessionOptions } from '../../session/play/play-options.ts';
import type { Container } from 'pixi.js';
import type { ChildPool } from '../../stage/pixi-utils.ts';
import type { BeMusicGameplayBinding } from '../../skin/be-music/binding.ts';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import type {
  BeMusicGameplayLayout,
  BeMusicGameplayRuntime,
  BeMusicSecondPlayerRuntime,
  BeMusicJudgmentState,
  BeMusicStage,
} from '../../skin/be-music/types.ts';
import type { PlayFrame, PlayfieldBGATarget, PlayfieldStage } from '../types.ts';
import { DESIGN_HEIGHT, DESIGN_WIDTH } from '../../stage/design.ts';
import { BGA } from '../shared/play-constants.ts';
import { resolveKeyBeamAlpha } from '../shared/playfield/key-beam.ts';
import { resolvePlayLaneSide } from '../../skin/be-music/play-lane.ts';

/** One side's recent judgement state for skinless chrome renderers (the Be-Music Skin type). */
export type SkinlessGameplayJudgeState = BeMusicJudgmentState;

/** Live gameplay values a skinless chrome renderer can paint (the Be-Music Skin type). */
export type SkinlessGameplayChromeRuntime = BeMusicGameplayRuntime;

export interface SkinlessGameplayChromeRenderContext {
  layer: Container;
  overlayLayer: Container;
  layerPool: ChildPool;
  overlayLayerPool: ChildPool;
  runtime: SkinlessGameplayChromeRuntime;
}

export type SkinlessGameplayChromeRenderer = (context: SkinlessGameplayChromeRenderContext) => void;

/** Default-family BGA rect: the fixed {@link BGA} square, drawn opaque and untinted. */
const DEFAULT_BGA_TARGET: PlayfieldBGATarget = createDefaultBGATarget(BGA);

function createDefaultBGATarget(rect: { x: number; y: number; w: number; h: number }): PlayfieldBGATarget {
  return {
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    noBase: false,
    noLayer: false,
    noPoor: false,
    preserveVideoAspect: true,
    applyToSprite: (sprite) => {
      sprite.alpha = 1;
      sprite.tint = 0xffffff;
      sprite.blendMode = 'normal';
    },
  };
}

/** The LR2-compatible 640x480 canvas. */
export const LEGACY_STAGE_SIZE: PlayfieldStage = { width: DESIGN_WIDTH, height: DESIGN_HEIGHT };
/** The 640x480 stage with the fixed default-family BGA square, for skins that declare no stage of their own. */
const LEGACY_STAGE: BeMusicStage = { ...LEGACY_STAGE_SIZE, resolveBGARect: () => ({ ...BGA }) };

/** What {@link resolveLaneGeometry} lays the lanes out from, and its cache: a play view's members of these names. */
export interface LaneGeometryContext {
  readonly play: PlayfieldRuntime;
  readonly layoutMode: GameplayLayoutMode;
  readonly beMusicStage: BeMusicStage | undefined;
  /** Shared by the monitor chrome and the BGA target so they resize in step. */
  readonly bgaResizeProgress?: number;
  readonly bgaVideoSize?: { width: number; height: number } | undefined;
  laneGeometryCache:
    | {
        laneChannels: readonly string[];
        laneCount: number;
        twoPlayer: boolean;
        playSide: PlaySide | undefined;
        playVariant: unknown;
        footPedalChannel: string | undefined;
        layoutMode: unknown;
        stage: BeMusicStage | undefined;
        geometry: ReturnType<typeof resolveGameplayLaneGeometry>;
      }
    | undefined;
}

/** What the skinless chrome's runtime is made from each frame: a play view's members of these names. */
export interface PlayChromeContext {
  readonly play: PlayfieldRuntime;
  readonly options: Readonly<Pick<PlaySessionOptions, 'beMusicEffects' | 'nonstop' | 'practiceRange'>>;
  readonly audioFrame: AudioFeatures | undefined;
  /** The frame being drawn, for what it carries beside the play: the best record, the course and the player. */
  readonly playFrame?:
    | Pick<PlayFrame, 'scoreTargets' | 'course' | 'playerName' | 'playOptions' | 'progress' | 'autoPlay'>
    | undefined;
}

type SongInfoRuntime = Pick<
  SkinlessGameplayChromeRuntime,
  'chartTitle' | 'chartArtist' | 'chartGenre' | 'songInfoFade'
>;

/** A NONSTOP stage's song as the runtime names it; a stage without a title keeps the stitched chart's (the course's). */
function stageSongInfo(info: NonstopSongInfo | undefined, fallbackTitle: string | undefined): SongInfoRuntime {
  return { chartTitle: info?.title ?? fallbackTitle, chartArtist: info?.artist, chartGenre: info?.genre };
}

/**
 * The song info the chrome shows at `seconds`: the chart's, or in a stitched NONSTOP play the stage being played's,
 * crossfading from the previous stage's as each stage's window starts (`resolveNonstopSongInfoState`).
 */
export function resolveSongInfoRuntime(ctx: PlayChromeContext, seconds: number): SongInfoRuntime {
  const chart = ctx.play.chart;
  const stages = ctx.options.nonstop?.stages;
  if (stages === undefined || stages.length === 0) {
    return { chartTitle: chart?.title, chartArtist: chart?.artist, chartGenre: chart?.genre };
  }
  const state = resolveNonstopSongInfoState(stages, seconds);
  const current = stageSongInfo(stages[state.stage]?.songInfo, chart?.title);
  if (state.previous === undefined) return current;
  const { songInfoFade: _fade, ...previous } = stageSongInfo(stages[state.previous]?.songInfo, chart?.title);
  return { ...current, songInfoFade: { ...previous, progress: state.progress } };
}

/** Lane rects, playfield bounds, and judgement line of the built-in playfield for the loaded chart. */
export function resolveLaneGeometry(ctx: LaneGeometryContext): ReturnType<typeof resolveGameplayLaneGeometry> {
  // Asked several times a frame (lanes, BGA, notes); it changes only with its inputs, so it is kept until one does. The
  // stage is one of the skin's own stage objects, so a rotation that switches stages shows up as a new one.
  const stage = ctx.beMusicStage;
  const cached = ctx.laneGeometryCache;
  if (
    cached !== undefined &&
    cached.laneChannels === ctx.play.laneChannels &&
    cached.laneCount === ctx.play.laneChannels.length &&
    cached.playVariant === ctx.play.chartPlayVariant &&
    cached.footPedalChannel === ctx.play.footPedalChannel &&
    cached.layoutMode === ctx.layoutMode &&
    cached.twoPlayer === (ctx.play.secondPlayer !== undefined) &&
    cached.playSide === ctx.play.playSide &&
    cached.stage === stage
  ) {
    return cached.geometry;
  }
  const geometry = resolveGameplayLaneGeometry(
    ctx.play.laneChannels,
    ctx.play.laneChannels.length,
    ctx.play.chartPlayVariant,
    ctx.layoutMode,
    stage,
    ctx.play.secondPlayer !== undefined,
    ctx.play.playSide,
    ctx.play.footPedalChannel,
  );
  ctx.laneGeometryCache = {
    laneChannels: ctx.play.laneChannels,
    laneCount: ctx.play.laneChannels.length,
    twoPlayer: ctx.play.secondPlayer !== undefined,
    playSide: ctx.play.playSide,
    playVariant: ctx.play.chartPlayVariant,
    footPedalChannel: ctx.play.footPedalChannel,
    layoutMode: ctx.layoutMode,
    stage,
    geometry,
  };
  return geometry;
}

export function resolveSkinlessGameplayChromeRuntime(ctx: PlayChromeContext): SkinlessGameplayChromeRuntime {
  const total = ctx.play.score.total > 0 ? ctx.play.score.total : 0;
  const play = ctx.play.playState;
  const seconds = ctx.play.currentSeconds();
  const chartLengthSeconds = ctx.play.resolveChartDurationSeconds();
  const usesPlayer2 = ctx.play.laneChannels.some((channel) => resolvePlayLaneSide(ctx.play, channel) === '2P');
  const judgeSides: SkinlessGameplayJudgeState[] = [];
  // A chart's HIDJUDGE (#931) hides the judgment display as LR2's SILENT does.
  const hidesJudge =
    ctx.playFrame?.playOptions.judgeTimingAutoAdjust === 'LR2-SILENT' ||
    ctx.play.engineFrame?.chartOptions?.crazyJudge === 'HIDJUDGE' ||
    // The player's own switch (AC 34's 判定文字の表示位置, OFF).
    ctx.playFrame?.playOptions.judgeDisplay === 'OFF';
  const frame = ctx.playFrame;
  const best = frame?.scoreTargets?.bestEXScore;
  const target = frame?.scoreTargets?.targetEXScore;
  const targetPace = frame?.scoreTargets?.targetPaceEXScore;
  const targetLabel = frame?.scoreTargets?.targetLabel;
  const judgmentTotals = countJudgmentTotals(ctx.play.score);
  const targetDiff = resolveJudgeTargetDiff(frame?.playOptions, {
    exScore: ctx.play.score.exScore,
    exScoreMax: total * 2,
    totalNotes: total,
    perfect: ctx.play.score.perfect,
    great: ctx.play.score.great,
    good: ctx.play.score.good,
    bad: ctx.play.score.bad,
    poor: ctx.play.score.shownPoor,
    judgmentTotals,
    targetEXScore: target !== undefined && target > 0 ? target : undefined,
    targetPaceEXScore: target !== undefined && target > 0 ? targetPace : undefined,
  });
  for (const side of ['1P', '2P'] as const) {
    if (side === '2P' && !usesPlayer2) {
      continue;
    }
    const state = ctx.play.judgeSideState[side];
    // LR2's SILENT automatic judge timing shows no judgment or combo.
    if (state.judge && seconds <= state.until && !hidesJudge) {
      judgeSides.push({
        side,
        judge: state.judge,
        combo: state.combo,
        details: resolveJudgeDetails(ctx.playFrame?.playOptions, state.timings, seconds),
        // The 2P side of a BATTLE play is the second player's, whose score the target does not pace.
        targetDiff: side === '2P' && ctx.play.secondPlayer !== undefined ? undefined : targetDiff,
      });
    }
  }
  const currentBeat = ctx.play.currentBeat(seconds);
  // The BPM readout freezes at the reversal value (LR2's frozen pump holds |BPM| there) instead of following the
  // mirrored scroll back through earlier tempo points — see `nowBPM`.
  const bpm = ctx.play.nowBPM(seconds) ?? ctx.play.chart?.bpm;
  const laneCovers = ctx.play.resolveLaneCovers();
  const visibleMs = ctx.play.resolveVisibleMs(laneCovers[0], bpm, ctx.play.scrollMapper?.rateAt?.(currentBeat) ?? 1);
  const nowMs = ctx.play.playClock();
  const songInfo = resolveSongInfoRuntime(ctx, seconds);
  // One literal with every field, absent ones `undefined`: the skins read this object every frame, and conditional
  // spreads would hand them a different hidden class from frame to frame (megamorphic reads) and allocate the pieces.
  return {
    bestEXScore: best !== undefined && best > 0 ? best : undefined,
    targetEXScore: target !== undefined && target > 0 ? target : undefined,
    targetPaceEXScore: target !== undefined && target > 0 ? targetPace : undefined,
    targetLabel,
    course: frame?.course,
    playerName: frame?.playerName,
    random1P: frame?.playOptions.random1P,
    tempo: ctx.play.tempo,
    chartTitle: songInfo.chartTitle,
    chartArtist: songInfo.chartArtist,
    chartGenre: songInfo.chartGenre,
    songInfoFade: songInfo.songInfoFade,
    // The scroll above runs on the chart's tempo; a NONSTOP readout shows the stage's own BPM — see `displayBPM`.
    bpm: ctx.play.displayBPM(seconds) ?? bpm,
    // The player's hi-speed, as the select panel and the host show it (HS-FIX scales only the scroll).
    hiSpeed: play.view.hiSpeed.player,
    floatingHiSpeed: play.view.hiSpeed.floating ? true : undefined,
    score: ctx.play.score.score,
    exScore: ctx.play.score.exScore,
    exScoreMax: total * 2,
    combo: play.combo,
    maxCombo: play.maxCombo,
    perfect: ctx.play.score.perfect,
    great: ctx.play.score.great,
    good: ctx.play.score.good,
    bad: ctx.play.score.bad,
    poor: ctx.play.score.shownPoor,
    judgmentTotals,
    gauge: gaugePercent(ctx.play.gaugeState),
    clearThreshold: gaugeBorderPercent(ctx.play.gaugeState),
    laneCount: ctx.play.laneChannels.length,
    laneChannels: ctx.play.laneChannels,
    playVariant: resolveLanePlayVariant(ctx.play.chartPlayVariant, ctx.play.footPedalChannel),
    lastJudge: seconds <= ctx.play.lastJudgeUntil && !hidesJudge ? ctx.play.lastJudge : undefined,
    judgeSides,
    rank: total <= 0 ? undefined : resolveDXRankLabel(ctx.play.score.exScore, total),
    secondPlayer: ctx.play.secondPlayer !== undefined ? secondPlayerRuntime(ctx.play.secondPlayer) : undefined,
    autoplay: ctx.playFrame?.autoPlay === true,
    practice: ctx.play.practice === true || ctx.options.practiceRange !== undefined,
    // The camera fills the BGA frame even on a chart without a BGA; a BGA none of whose files loaded shows as none.
    hasBGA:
      (ctx.play.hasBGA && ctx.play.bgaMissing !== true) ||
      ctx.play.bgaCamera !== undefined ||
      ctx.play.lrxBGA !== undefined,
    nowMs,
    progressRatio: chartLengthSeconds > 0 ? Math.max(0, Math.min(1, seconds / chartLengthSeconds)) : 0,
    // The beat this frame already worked out for the same `seconds`.
    beatPhase: currentBeat - Math.floor(currentBeat),
    chartBeat: currentBeat,
    scratchInputs: Object.fromEntries(ctx.play.scratchInputs ?? []),
    keyBeams: Object.fromEntries(
      ctx.play.laneChannels.map((channel) => [channel, resolveKeyBeamAlpha(ctx.play, channel, 120, nowMs)]),
    ),
    ghostSide: ctx.play.ghostSide || undefined,
    rulesetLabel: ctx.play.resolveJudgeRuleset(),
    gaugeLabel: formatGaugeLabel(ctx.play.gaugeState.type) ?? 'GROOVE',
    gaugeSurvival: ctx.play.gaugeState.survival === true,
    fast: ctx.play.fastCount,
    slow: ctx.play.slowCount,
    totalNotes: total,
    fullCombo: ctx.play.score.fullCombo,
    // While assets load the count-in waits: the skin shows NOW LOADING instead.
    chartMs: ctx.play.assetsLoading ? undefined : ctx.play.resolveChartMs(),
    loading: ctx.play.assetsLoading,
    loadingProgress: ctx.playFrame?.progress,
    judgeAtMs: ctx.play.lastJudgeAt,
    impulseAtMs: ctx.play.lastImpulseAt,
    impulseKind: ctx.play.lastImpulseKind,
    effects: ctx.options.beMusicEffects ?? 'full',
    // Analysed only when the skin reads it (`PlayLayers.audioFrame`).
    get audio() {
      return ctx.audioFrame;
    },
    chart: ctx.play.chart,
    lastJudgeDeltaMs: play.lastJudgeDeltaMs,
    judgeTimings: recentJudgeTimings(play),
    hidesJudgeCounts: ctx.playFrame?.playOptions.judgeCounts === false,
    minBPM: ctx.play.shownBPMRange?.minBPM,
    maxBPM: ctx.play.shownBPMRange?.maxBPM,
    mainBPM: ctx.play.chartBPMRange?.mainBPM,
    songLengthMs: ctx.play.chart ? chartLengthSeconds * 1000 : undefined,
    // Clamped to the length so the remaining time never runs negative through the audio tail.
    songElapsedMs: ctx.play.chart ? Math.min(seconds, chartLengthSeconds) * 1000 : undefined,
    failedAtMs: ctx.play.playMoments.failedAtMs,
    allNotesDoneAtMs: ctx.play.playMoments.allNotesDoneAtMs,
    outroAtMs: ctx.play.playMoments.outroAtMs,
    gaugeRiseAtMs: ctx.play.playMoments.gaugeRiseAtMs,
    gaugeMaxAtMs: ctx.play.playMoments.gaugeMaxAtMs,
    // Shared by reference, so skins are told not to mutate them, and made only when a skin reads them.
    get scoreHistory() {
      return playHistoryArray(play.scoreHistory);
    },
    get gaugeHistory() {
      return playHistoryArray(play.gaugeHistory);
    },
    judgeWindows: ctx.play.judgeWindows,
    laneCovers,
    visibleMs,
    greenNumber: visibleMs === undefined ? undefined : resolveGreenNumber(visibleMs),
  };
}

/** No judge detail: one array for every judgment that shows none. */
const NO_JUDGE_DETAILS: readonly BeMusicJudgeDetail[] = [];

/**
 * The judge detail a side's plate shows at chart time `seconds`: the timing of the judgment on the plate, or, with
 * the keys and the scratch apart, the last timing of each that is still showing. None when the option is off.
 */
export function resolveJudgeDetails(
  options: Pick<PlayOptions, 'judgeDetail' | 'judgeDetailSplit'> | undefined,
  timings: PlayfieldRuntime['judgeSideState']['1P']['timings'],
  seconds: number,
): readonly BeMusicJudgeDetail[] {
  const mode = options?.judgeDetail ?? 'OFF';
  if (mode === 'OFF' || timings === undefined) return NO_JUDGE_DETAILS;
  if (!options?.judgeDetailSplit) {
    const detail = timings.last && formatJudgeDetail(mode, timings.last.judge, timings.last.deltaMs);
    return detail ? [detail] : NO_JUDGE_DETAILS;
  }
  const details: BeMusicJudgeDetail[] = [];
  for (const lane of ['scratch', 'keys'] as const) {
    const timing = timings[lane];
    if (timing === undefined || seconds > timing.until) continue;
    const detail = formatJudgeDetail(mode, timing.judge, timing.deltaMs);
    if (detail) details.push({ ...detail, lane });
  }
  return details.length > 0 ? details : NO_JUDGE_DETAILS;
}

/**
 * The EX score's difference from the score target's pace that the judgment shows, the score graph's own figure
 * (`resolveScorePace`): its target, or the AAA line without one. None when the option is off.
 */
export function resolveJudgeTargetDiff(
  options: Pick<PlayOptions, 'judgeTargetDiff'> | undefined,
  runtime: Parameters<typeof resolveScorePace>[0],
): BeMusicTargetDiff | undefined {
  if (!options?.judgeTargetDiff) return undefined;
  return formatTargetDiff(resolveScorePace(runtime).target.diff);
}

/**
 * The judgment position option in stage pixels: `position` percent of the lanes' height, from their top to the judge
 * line. Positive is down the lanes.
 */
export function resolveJudgeOffsetY(position: number, top: number, judgementY: number): number {
  return Math.round(((judgementY - top) * position) / 100);
}

/** Keep the base layout/BGA fixed and publish each side's actual line for the skin's chrome. */
function withLiftLines(ctx: BeMusicLayoutContext, layout: BeMusicGameplayLayout): BeMusicGameplayLayout {
  const bga = layout.bga && resolveDisplayedBGA(ctx, layout.bga, resolveLaneGeometry(ctx));
  if (bga !== layout.bga) layout = { ...layout, bga };
  const judgeOffsetY = resolveJudgeOffsetY(
    ctx.playFrame?.playOptions.judgePosition ?? 0,
    layout.playfield.top,
    layout.playfield.judgementY,
  );
  if (judgeOffsetY !== 0) layout = { ...layout, playfield: { ...layout.playfield, judgeOffsetY } };
  if (!ctx.drawsLift) return layout;
  const sides = { ...layout.playfield.sides };
  for (const cover of ctx.play.resolveLaneCovers()) {
    const bounds = sides[cover.side];
    if (!bounds) continue;
    const judgementY = layout.playfield.judgementY - (layout.playfield.judgementY - layout.playfield.top) * cover.lift;
    sides[cover.side] = { ...bounds, judgementY };
  }
  return { ...layout, playfield: { ...layout.playfield, sides } };
}

/** What the built-in BGA rect is worked out from: a play view's members of these names. */
export interface BGATargetsContext extends LaneGeometryContext {
  stageBGATarget: PlayfieldBGATarget | undefined;
}

/** What the Be-Music chrome's layout is worked out from, and its cache: a play view's members of these names. */
export interface BeMusicLayoutContext extends LaneGeometryContext {
  readonly drawsLift?: boolean;
  /** The frame being drawn, for its judgment position. */
  readonly playFrame?: PlayChromeContext['playFrame'];
  beMusicLayout:
    | {
        twoPlayer: boolean;
        playSide: PlaySide | undefined;
        layoutMode: GameplayLayoutMode;
        channels: readonly string[];
        variant: ChartPlayVariant | undefined;
        footPedalChannel: string | undefined;
        stage: BeMusicStage;
        layout: BeMusicGameplayLayout;
      }
    | undefined;
}

/**
 * Picks a base video that was loaded, even when a still image or an empty cue comes first, else the video the chart
 * starts by itself.
 */
export function firstBGAVideoSize(
  play: Pick<PlayfieldRuntime, 'bgaTimeline' | 'bgaVideos'> & Partial<Pick<PlayfieldRuntime, 'nonstopBGATimelines'>>,
): { width: number; height: number } | undefined {
  if (!play.bgaVideos?.size) return;
  const own = (play.nonstopBGATimelines ?? [play.bgaTimeline]).map((timeline) => timeline.videoFile?.bmpKey);
  for (const bmpKey of [...play.bgaTimeline.base.map((cue) => cue.bmpKey), ...own]) {
    if (bmpKey === undefined) continue;
    const video = (play.bgaVideos.get(`\0base:${bmpKey}`) ?? play.bgaVideos.get(bmpKey))?.video;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      return { width: video.videoWidth, height: video.videoHeight };
    }
  }
}

/** Resizes only opted-in built-in monitors; external skins retain their authored rectangles. */
function resolveVideoBGA(
  ctx: LaneGeometryContext,
  rect: NonNullable<BeMusicGameplayLayout['bga']>,
  geometry: ReturnType<typeof resolveLaneGeometry>,
): NonNullable<BeMusicGameplayLayout['bga']> {
  const size = ctx.bgaVideoSize;
  if (rect.w <= 0 || !ctx.beMusicStage?.fitBGAVideoAspect || !size) return rect;
  let maxWidth = rect.w;
  if (geometry.orientation === 'landscape' && geometry.mode === 'standard') {
    const sides: BeMusicGameplayLayout['playfield']['sides'] = {};
    for (const lane of geometry.lanes) {
      const before = sides[lane.side];
      sides[lane.side] = {
        left: Math.min(before?.left ?? lane.x, lane.x),
        right: Math.max(before?.right ?? lane.x + lane.w, lane.x + lane.w),
      };
    }
    const cabinet = resolveCabinetLayout({
      playfield: { ...geometry, sides, centerX: (geometry.left + geometry.right) / 2 },
      twoPlayer: geometry.twoPlayer,
      ...(ctx.beMusicStage ? { stage: ctx.beMusicStage } : {}),
    });
    maxWidth = geometry.twoPlayer ? cabinet.judge.w : cabinet.players.w;
  }
  return fitVideoBGARect(rect, size.width, size.height, maxWidth);
}

function resolveDisplayedBGA(
  ctx: LaneGeometryContext,
  rect: NonNullable<BeMusicGameplayLayout['bga']>,
  geometry: ReturnType<typeof resolveLaneGeometry>,
): NonNullable<BeMusicGameplayLayout['bga']> {
  const progress = ctx.bgaResizeProgress ?? 1;
  if (progress === 0) return rect;
  return resizeVideoBGARect(rect, resolveVideoBGA(ctx, rect, geometry), progress);
}

/** Whether the initial BGA video calls for a different width once its metadata is available. */
export function needsBGALoadingResize(ctx: LaneGeometryContext): boolean {
  const stage = ctx.beMusicStage;
  if (!stage?.fitBGAVideoAspect || !ctx.bgaVideoSize) return false;
  const geometry = resolveLaneGeometry(ctx);
  if (geometry.mode === 'touch' && geometry.orientation === 'landscape') return false;
  const base = resolvePlaySideBGARect(stage, geometry.left, geometry.right, geometry.twoPlayer, geometry.playSide);
  return resolveVideoBGA(ctx, base, geometry) !== base;
}

/** The built-in BGA rect (`PlayfieldSkin.bgaTargets` of the built-in view). */
export function collectBGATargets(ctx: BGATargetsContext, out: PlayfieldBGATarget[]): void {
  const stage = ctx.beMusicStage;
  if (!stage) {
    out.push(DEFAULT_BGA_TARGET);
    return;
  }
  const geometry = resolveLaneGeometry(ctx);
  // The landscape touch layout gives the BGA's room to the lanes.
  if (geometry.mode === 'touch' && geometry.orientation === 'landscape') return;
  const rect = resolveDisplayedBGA(
    ctx,
    resolvePlaySideBGARect(stage, geometry.left, geometry.right, geometry.twoPlayer, geometry.playSide),
    geometry,
  );
  const cached = ctx.stageBGATarget;
  if (cached && cached.x === rect.x && cached.y === rect.y && cached.w === rect.w && cached.h === rect.h) {
    out.push(cached);
    return;
  }
  ctx.stageBGATarget = createDefaultBGATarget(rect);
  out.push(ctx.stageBGATarget);
}

/**
 * The gameplay layout handed to the Be-Music Skin's chrome: stage, lanes, playfield bounds, judgement line, and BGA
 * rect. Lane geometry only changes with the chart and the stage, so it is rebuilt when the lane channels, the play
 * variant, or the stage (a rotation) change.
 */
export function resolveBeMusicLayout(ctx: BeMusicLayoutContext): BeMusicGameplayLayout {
  const stage = ctx.beMusicStage ?? LEGACY_STAGE;
  const cached = ctx.beMusicLayout;
  if (
    cached &&
    cached.channels === ctx.play.laneChannels &&
    cached.layoutMode === ctx.layoutMode &&
    cached.variant === ctx.play.chartPlayVariant &&
    cached.footPedalChannel === ctx.play.footPedalChannel &&
    cached.twoPlayer === (ctx.play.secondPlayer !== undefined) &&
    cached.playSide === ctx.play.playSide &&
    cached.stage === stage
  ) {
    return withLiftLines(ctx, cached.layout);
  }
  const layout = resolveGameplayLayout(
    {
      laneChannels: ctx.play.laneChannels,
      playVariant: ctx.play.chartPlayVariant,
      ...(ctx.play.footPedalChannel !== undefined ? { footPedalChannel: ctx.play.footPedalChannel } : {}),
      layoutMode: ctx.layoutMode,
      twoPlayer: ctx.play.secondPlayer !== undefined,
      ...(ctx.play.playSide !== undefined ? { playSide: ctx.play.playSide } : {}),
    },
    stage,
  );
  ctx.beMusicLayout = {
    twoPlayer: ctx.play.secondPlayer !== undefined,
    playSide: ctx.play.playSide,
    layoutMode: ctx.layoutMode,
    channels: ctx.play.laneChannels,
    variant: ctx.play.chartPlayVariant,
    footPedalChannel: ctx.play.footPedalChannel,
    stage,
    layout,
  };
  return withLiftLines(ctx, layout);
}

/** What {@link renderBuiltInChrome} draws into: the chrome layers and pools, the BGA layer and the Be-Music binding. */
export interface BuiltInChromeContext extends PlayChromeContext, BeMusicLayoutContext {
  readonly skinLayer: Container;
  readonly overlayLayer: Container;
  readonly bgaLayer: Container;
  readonly skinLayerPool: ChildPool;
  readonly overlayLayerPool: ChildPool;
  readonly skinBinding: BeMusicGameplayBinding | undefined;
}

/**
 * Paints the built-in chrome layers (`skinLayer` / `overlayLayer`) for this frame and resets their transforms together
 * with the BGA layer's: the skinless chrome through a host's `skinlessChromeRenderer`, else the Be-Music Skin's
 * `gameplay.renderChrome`, in raw design coordinates.
 */
export function renderBuiltInChrome(
  ctx: BuiltInChromeContext,
  skinlessChromeRenderer: SkinlessGameplayChromeRenderer | undefined,
  runtime: SkinlessGameplayChromeRuntime = resolveSkinlessGameplayChromeRuntime(ctx),
): void {
  ctx.skinLayerPool.begin();
  ctx.overlayLayerPool.begin();
  try {
    ctx.skinLayer.scale.set(1);
    ctx.skinLayer.position.set(0, 0);
    ctx.overlayLayer.scale.set(1);
    ctx.overlayLayer.position.set(0, 0);
    ctx.bgaLayer.scale.set(1);
    ctx.bgaLayer.position.set(0, 0);
    const context = {
      layer: ctx.skinLayer,
      overlayLayer: ctx.overlayLayer,
      layerPool: ctx.skinLayerPool,
      overlayLayerPool: ctx.overlayLayerPool,
      runtime,
    };
    if (skinlessChromeRenderer) {
      skinlessChromeRenderer(context);
    } else {
      ctx.skinBinding?.renderChrome({ ...context, layout: resolveBeMusicLayout(ctx) });
    }
  } finally {
    ctx.skinLayerPool.end();
    ctx.overlayLayerPool.end();
  }
}

/** The 2P player's HUD figures in a two-player play, read off its own play state and scores. */
function secondPlayerRuntime(second: NonNullable<PlayfieldRuntime['secondPlayer']>): BeMusicSecondPlayerRuntime {
  const total = Math.max(0, second.score.total);
  return {
    score: second.score.score,
    exScore: second.score.exScore,
    exScoreMax: total * 2,
    combo: second.playState.combo,
    maxCombo: second.playState.maxCombo,
    perfect: second.score.perfect,
    great: second.score.great,
    good: second.score.good,
    bad: second.score.bad,
    poor: second.score.shownPoor,
    judgmentTotals: countJudgmentTotals(second.score),
    gauge: second.playState.gauge,
    ...(second.gauge !== undefined && second.gauge.max > 0 ? { clearThreshold: gaugeBorderPercent(second.gauge) } : {}),
    gaugeLabel: formatGaugeLabel(second.gauge?.type ?? second.playState.gaugeType) ?? 'GROOVE',
    gaugeSurvival: second.gauge?.survival === true,
    ...(second.name !== undefined ? { name: second.name } : {}),
    ...(total > 0 ? { rank: resolveDXRankLabel(second.score.exScore, total) } : {}),
  };
}
