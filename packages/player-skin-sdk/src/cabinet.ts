import type { DifficultyBasis } from '@be-music/player-engine/display';
import {
  resolveLibraryChartDifficulty,
  type CourseView,
  type LibraryChartDifficultySource,
} from '@be-music/player-scene-model';
import { resolveButtonNoteHeight } from './button-notes.ts';
import { resolveRuntimeJudgmentTotals } from './judgment-totals.ts';
import { findWhiteLaneWidth } from './lane-geometry.ts';
import { mirrorRect } from './play-side.ts';
import { PLAYFIELD } from './playfield.ts';
import { STAGE_HEIGHT, STAGE_MARGIN, STAGE_WIDTH } from './stage.ts';
import type {
  BeMusicGameplayLayout,
  BeMusicGameplayRuntime,
  BeMusicLayoutLane,
  BeMusicRect,
  BeMusicStage,
} from './types.ts';

/**
 * The cabinet layout of the 16:9 play screen: the play area on the left (the lanes over the keys, the gauge, then the
 * score and hi-speed), the score graph beside it, and on the right the stage name, the players and the chart, the BGA,
 * and the judgement and BPM panels along the bottom. The lanes keep the standard geometry; the panels follow
 * `layout.playfield.right`, so a wider chart narrows the right-hand column and, when it leaves too little room, drops
 * the graph. In 48 KEY, whose column is narrower still, the judgement panel stands over the BPM and the tempo.
 */
export interface CabinetLayout {
  /** Independent second player's panels, with the monitor between the lane banks. */
  secondSide?: { gauge: BeMusicRect; score: BeMusicRect; hiSpeed: BeMusicRect };
  /** The play area's frame: the lanes down to the judgement line, the keys, the gauge, the score and the hi-speed. */
  play: BeMusicRect;
  /** The chart's progress, a thin bar left of the lanes; omitted when the lanes start at the stage's edge. */
  progress?: BeMusicRect;
  /**
   * The key and scratch strip under the judgement line. In 9 KEY it starts lower, clear of the notes: they are centred on
   * the line, so half of one reaches below it.
   */
  keys: BeMusicRect;
  /** The gauge bar; its label and percentage go on the line above it, inside {@link gaugeLabelY}. */
  gauge: BeMusicRect;
  /** Middle of the gauge's label line. */
  gaugeLabelY: number;
  score: BeMusicRect;
  hiSpeed: BeMusicRect;
  /** The score graph: YOU and PACEMAKER over the bars, then the lane option and the pacemaker's name. */
  graph?: { header: BeMusicRect; bars: BeMusicRect; footer: BeMusicRect };
  /** The stage name band aligned with its information column. */
  stage: BeMusicRect;
  /** The players and the chart: 1P's plate on the left, the title in the middle, 2P's plate on the right. */
  players: BeMusicRect;
  /** The BGA square, as {@link resolveCabinetBGARect} places it. */
  bga: BeMusicRect;
  /** The judgement counts, FAST / SLOW and the last timing. */
  judge: BeMusicRect;
  /** The BPM now with the chart's lowest and highest. */
  bpm: BeMusicRect;
  /** The play tempo, under the BPM. */
  tempo: BeMusicRect;
  /**
   * True when the chart panel is a narrow stack beside a field of two banks. On the 16:9 {@link cabinetStage}, a
   * double-play field centred on the stage (its `doublePlayCenterX`): the stage band, the chart, the BGA and the
   * judgement panel take the left column, the graph and the tempo the right one, and the score, the gauge, the hi-speed
   * and the BPM sit under the lanes. On a {@link narrowCabinetStage}, two players, with the banks at the stage's
   * edges and the stage band, the chart, the BGA and the judgement panel in the column between them (see
   * {@link isSplitPlayfield}).
   */
  doublePlay: boolean;
  /** The box between the two sides' keys, for the gauge they share; double play only. */
  center?: BeMusicRect;
  /**
   * A band aligned with the right column, for what the narrow stage band has no
   * room for (the play mode, a DOM skin's buttons); double play only.
   */
  controls?: BeMusicRect;
}

/** Gap between the panels. */
const GAP = 8;
/** Width of the score graph column. */
const GRAPH_WIDTH = 132;
/**
 * The right-hand column is never narrower than this; a wider chart gives up the graph first. It is what a 7 or 9 KEY
 * play leaves beside the graph on the 4:3 stage, so single play keeps the graph at every width a landscape stage takes.
 */
const MIN_INFO_WIDTH = 240;
/** Narrowest the play area gets, so a 5 KEY chart still fits the score and the hi-speed under it. */
const MIN_PLAY_WIDTH = 210;
/** Top of the BGA area and of the bottom panels. */
const BGA_TOP = 98;
const PANELS_TOP = 360;
/**
 * Top of the bottom panels in a right-hand column under {@link MIN_INFO_WIDTH} (48 KEY). Its BGA is no taller than the
 * column is wide, so the panels start higher and stack in two rows: side by side they would be too narrow for their
 * labels and values.
 */
const NARROW_PANELS_TOP = 300;
/** Height of the BPM panel in the right-hand column. */
const BPM_H = 64;
/** Below this the BGA would be a postage stamp; it is hidden instead, as on {@link wideStage}. */
const MIN_BGA_SIZE = 120;

/** Right edge of the play area for lanes ending at `playfieldRight`. */
function playRight(playfieldRight: number): number {
  return Math.max(playfieldRight + 8, STAGE_MARGIN + MIN_PLAY_WIDTH);
}

/**
 * The right-hand column's left edge on a stage `stageWidth` wide, and whether the graph sits between it and the play
 * area.
 */
function infoColumn(playfieldRight: number, stageWidth: number): { left: number; graph: boolean } {
  const right = playRight(playfieldRight);
  const withGraph = right + GAP + GRAPH_WIDTH + GAP;
  if (stageWidth - STAGE_MARGIN - withGraph >= MIN_INFO_WIDTH) return { left: withGraph, graph: true };
  return { left: right + GAP, graph: false };
}

/**
 * The judgement, BPM and tempo panels at the foot of the right-hand column, `width` wide from `left`: the judgement
 * panel beside the other two, or in a column under {@link MIN_INFO_WIDTH} across its whole width over them.
 */
function infoPanels(left: number, width: number): Pick<CabinetLayout, 'judge' | 'bpm' | 'tempo'> {
  const bottom = STAGE_HEIGHT - 16;
  if (width < MIN_INFO_WIDTH) {
    const y = bottom - BPM_H;
    const bpmW = Math.round(width * 0.6);
    return {
      judge: { x: left, y: NARROW_PANELS_TOP, w: width, h: y - GAP - NARROW_PANELS_TOP },
      bpm: { x: left, y, w: bpmW, h: BPM_H },
      tempo: { x: left + bpmW + GAP, y, w: width - bpmW - GAP, h: BPM_H },
    };
  }
  const judgeW = Math.round((width - GAP) * 0.55);
  const side = { x: left + judgeW + GAP, w: width - GAP - judgeW };
  const tempoY = PANELS_TOP + BPM_H + GAP;
  return {
    judge: { x: left, y: PANELS_TOP, w: judgeW, h: bottom - PANELS_TOP },
    bpm: { ...side, y: PANELS_TOP, h: BPM_H },
    tempo: { ...side, y: tempoY, h: bottom - tempoY },
  };
}

/**
 * Width of one independent player's lane bank in 7-key play. The monitor between the banks, and each side's score and
 * hi-speed, keep this width when a 5-key bank is narrower, so the two key counts share one arrangement.
 */
const TWO_PLAYER_BANK_WIDTH = 194;

/**
 * Gap between the 1P and 2P banks from which a field counts as split ({@link isSplitPlayfield}): wider than double play's
 * joint field keeps (60 px), narrower than any monitor between the banks.
 */
const SPLIT_GAP = 120;

/**
 * Whether `playfield`'s 1P and 2P banks stand at the stage's edges with the monitor between them: two players on the
 * {@link cabinetStage} or a {@link narrowCabinetStage}, and double play on a stage of a skin's own that sets
 * `doublePlaySideInset`. Skins draw such banks (their wells, frames and key strips) one by one, so nothing crosses the
 * monitor.
 */
export function isSplitPlayfield(playfield: Pick<BeMusicGameplayLayout['playfield'], 'sides'>): boolean {
  const one = playfield.sides['1P'];
  const two = playfield.sides['2P'];
  return one !== undefined && two !== undefined && two.left - one.right >= SPLIT_GAP;
}

/**
 * Widest a single-play field gets on a {@link narrowCabinetStage} (9 KEY): a wider one there is a split field, whose
 * monitor sits between the banks.
 */
const NARROW_SINGLE_PLAY_MAX_WIDTH = 2 * TWO_PLAYER_BANK_WIDTH;

/** Top of the stacked chart panel in the centre column of a split field on a narrow stage. */
const SPLIT_CHART_TOP = 8 + 22 + 6 + 22 + 6;
/** Largest the monitor gets in that column. */
const SPLIT_BGA_MAX = 190;
/**
 * Two players' panels at the foot of that column, top to bottom: the judgement panel (at least this tall), the BPM and
 * the tempo, each the column's width.
 */
const SPLIT_JUDGE_MIN_H = 92;
const SPLIT_BPM_H = 40;
const SPLIT_TEMPO_H = 28;

/** The centre column between split banks from `playfieldLeft` to `playfieldRight`, clear of each 7-key bank. */
function splitColumn(playfieldLeft: number, playfieldRight: number): { x: number; w: number } {
  const x = playfieldLeft + TWO_PLAYER_BANK_WIDTH + 16;
  return { x, w: playfieldRight - TWO_PLAYER_BANK_WIDTH - 16 - x };
}

/**
 * The monitor at the top of the centre column of a split field on a narrow stage, under the chart panel; for two
 * players, small enough to leave their judgement, BPM and tempo panels room under it.
 */
function splitBGARect(playfieldLeft: number, playfieldRight: number, twoPlayer: boolean): BeMusicRect {
  const column = splitColumn(playfieldLeft, playfieldRight);
  const y = SPLIT_CHART_TOP + DP_CHART_H + DP_GAP;
  const room = twoPlayer
    ? STAGE_HEIGHT - 16 - SPLIT_TEMPO_H - SPLIT_BPM_H - SPLIT_JUDGE_MIN_H - 3 * DP_GAP - y
    : SPLIT_BGA_MAX;
  const size = Math.min(column.w, SPLIT_BGA_MAX, room);
  return size >= MIN_BGA_SIZE
    ? { x: Math.round(column.x + (column.w - size) / 2), y, w: size, h: size }
    : { x: column.x, y, w: 0, h: 0 };
}

/** Lanes starting this far right of the margin were centred for double play. */
const CENTRED_LEFT = 120;
/** Uniform gap between panels in the double-play side columns. */
const DP_GAP = 8;
/** Top of the panels below the 22 px top bands. */
const DP_TOP = 8 + 22 + DP_GAP;
/** Height of the double-play chart panel and of the row of score, gauge and hi-speed under the keys. */
const DP_CHART_H = 64;
const DP_ROW_H = 36;

function isCentred(playfieldLeft: number): boolean {
  return playfieldLeft - STAGE_MARGIN >= CENTRED_LEFT;
}

/** The double-play left column (stage band, chart, BGA, judgement) for lanes starting at `playfieldLeft`. */
function leftColumn(playfieldLeft: number): { x: number; w: number } {
  return { x: STAGE_MARGIN, w: playfieldLeft - 14 - STAGE_MARGIN };
}

/**
 * The BGA square for lanes from `playfieldLeft` to `playfieldRight` on a stage `stageWidth` wide: as large as the
 * right-hand column's width and the band between the players and the bottom panels allow, centred in the column; for a
 * double-play field centred on the stage, at the top of the left column under the chart. Independent players use the
 * square between their banks. Too small a square gives an empty rect, so the play has no BGA.
 */
export function resolveCabinetBGARect(
  playfieldRight: number,
  playfieldLeft: number = STAGE_MARGIN,
  twoPlayer = false,
  stageWidth: number = STAGE_WIDTH,
): BeMusicRect {
  if (stageWidth < STAGE_WIDTH && (twoPlayer || playfieldRight - playfieldLeft > NARROW_SINGLE_PLAY_MAX_WIDTH)) {
    return splitBGARect(playfieldLeft, playfieldRight, twoPlayer);
  }
  if (twoPlayer) {
    // Keep the same monitor in 5-key and 7-key play; the adjacent graph and judge panel use the remaining centre.
    const centerLeft = playfieldLeft + TWO_PLAYER_BANK_WIDTH + 16;
    const centerRight = playfieldRight - TWO_PLAYER_BANK_WIDTH - 16;
    const infoLeft = centerLeft + GRAPH_WIDTH + 16;
    return { x: Math.round((infoLeft + centerRight - 220) / 2), y: 100, w: 220, h: 220 };
  }
  if (isCentred(playfieldLeft)) {
    const column = leftColumn(playfieldLeft);
    const top = DP_TOP + DP_CHART_H + DP_GAP;
    const size = Math.min(column.w, 190);
    return size >= MIN_BGA_SIZE
      ? { x: Math.round(column.x + (column.w - size) / 2), y: top, w: size, h: size }
      : { x: column.x, y: top, w: 0, h: 0 };
  }
  const { left } = infoColumn(playfieldRight, stageWidth);
  const width = stageWidth - STAGE_MARGIN - left;
  const fit = Math.min(width, (width < MIN_INFO_WIDTH ? NARROW_PANELS_TOP : PANELS_TOP) - GAP - BGA_TOP);
  const size = fit >= MIN_BGA_SIZE ? fit : 0;
  return { x: Math.round(left + (width - size) / 2), y: BGA_TOP, w: size, h: size };
}

/**
 * The 16:9 stage with the cabinet layout's BGA square: {@link wideStage}'s size and lanes, with a double-play field
 * centred on the stage.
 */
export const cabinetStage: BeMusicStage = {
  width: STAGE_WIDTH,
  height: STAGE_HEIGHT,
  playfield: {
    standard: {
      top: PLAYFIELD.y,
      judgementY: PLAYFIELD.judgementY + 12,
      doublePlayCenterX: STAGE_WIDTH / 2,
      twoPlayerSideInset: 33,
    },
  },
  resolveBGARect: resolveCabinetBGARect,
  fitBGAVideoAspect: true,
};

/**
 * Narrowest and widest the {@link narrowCabinetStage} gets: 640 px is the 4:3 canvas of LR2 at the stage's 480 px
 * height, and from 16:9 on the {@link cabinetStage} takes over.
 */
export const NARROW_STAGE_MIN_WIDTH = 640;
export const NARROW_STAGE_MAX_WIDTH: number = STAGE_WIDTH;

const narrowCabinetStages = new Map<number, BeMusicStage>();

/**
 * The {@link narrowCabinetStage} at `width` design px (held between {@link NARROW_STAGE_MIN_WIDTH} and
 * {@link NARROW_STAGE_MAX_WIDTH}). The same width always gives the same object, since hosts cache lane layouts by stage
 * identity.
 */
export function resolveNarrowCabinetStage(width: number): BeMusicStage {
  const clamped = Math.round(
    Math.min(NARROW_STAGE_MAX_WIDTH, Math.max(NARROW_STAGE_MIN_WIDTH, Number.isFinite(width) ? width : 0)),
  );
  const cached = narrowCabinetStages.get(clamped);
  if (cached) return cached;
  const stage: BeMusicStage = {
    width: clamped,
    height: STAGE_HEIGHT,
    playfield: {
      standard: {
        top: PLAYFIELD.y,
        judgementY: PLAYFIELD.judgementY + 12,
        doublePlayCenterX: clamped / 2,
        twoPlayerSideInset: 33,
      },
    },
    resolveBGARect: (playfieldRight, playfieldLeft, twoPlayer) =>
      resolveCabinetBGARect(playfieldRight, playfieldLeft, twoPlayer, clamped),
    fitBGAVideoAspect: true,
    resize: (size) => resolveNarrowCabinetStage(size.width),
  };
  narrowCabinetStages.set(clamped, stage);
  return stage;
}

/**
 * The cabinet layout for landscape screens nearer 4:3 than 16:9 (a tablet): the {@link cabinetStage}'s lanes, HUD and
 * height on a stage that follows the screen's width from 640 px (4:3) up to 854 px, so a tablet shows the desktop play
 * screen without letterbox bars. The right-hand column narrows with the stage, and the score graph stays beside the play
 * area; only a keyboard chart whose lanes leave the column no room gives it up.
 * Two players put their banks at the stage's edges, as LR2's 4:3 BATTLE does, with the monitor between them. Gameplay
 * only, and neither double play, whose banks stay together at the centre of the {@link cabinetStage}, nor the keyboard
 * modes (see `supportsNarrowLayout`); declared as `BeMusicSkin.narrowStage`.
 */
export const narrowCabinetStage: BeMusicStage = resolveNarrowCabinetStage(NARROW_STAGE_MIN_WIDTH);

/**
 * The {@link CabinetLayout} of a landscape gameplay `layout` on the {@link cabinetStage} or a
 * {@link narrowCabinetStage} (`layout.stage`, the 854 px stage when omitted). On the 2P side (`layout.playSide`) every
 * panel is reflected, so the play area stands on the right and the information column on the left.
 */
export function resolveCabinetLayout(
  layout: Pick<BeMusicGameplayLayout, 'playfield' | 'twoPlayer' | 'playSide'> & {
    readonly stage?: { readonly width: number };
    readonly lanes?: readonly BeMusicLayoutLane[];
  },
): CabinetLayout {
  if (layout.playSide !== '2P') return resolve1PSideCabinetLayout(layout);
  // The 2P side is the 1P side's arrangement reflected: the lanes on the right, the panels on the left.
  const stageWidth = layout.stage?.width ?? STAGE_WIDTH;
  const { playfield } = layout;
  const sides: BeMusicGameplayLayout['playfield']['sides'] = {};
  for (const side of ['1P', '2P'] as const) {
    const bounds = playfield.sides[side];
    if (bounds) sides[side] = { ...bounds, left: stageWidth - bounds.right, right: stageWidth - bounds.left };
  }
  const cabinet = resolve1PSideCabinetLayout({
    ...layout,
    playfield: {
      ...playfield,
      left: stageWidth - playfield.right,
      right: stageWidth - playfield.left,
      centerX: stageWidth - playfield.centerX,
      sides,
    },
  });
  return mirrorCabinetLayout(cabinet, stageWidth);
}

/** `cabinet` reflected across the vertical centre line of a stage `stageWidth` wide. */
function mirrorCabinetLayout(cabinet: CabinetLayout, stageWidth: number): CabinetLayout {
  const mirrored: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(cabinet)) {
    mirrored[key] = mirrorCabinetValue(value, stageWidth);
  }
  return mirrored as unknown as CabinetLayout;
}

function mirrorCabinetValue(value: unknown, stageWidth: number): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if ('x' in value && 'w' in value) return mirrorRect(value as BeMusicRect, stageWidth);
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, mirrorCabinetValue(inner, stageWidth)]));
}

/** How far a note on the judgement line reaches below it: half a 9 KEY note, nothing in the other modes. */
function resolveNoteOverhang(lanes: readonly BeMusicLayoutLane[] = []): number {
  const lane = lanes.find(({ button }) => button !== undefined);
  return lane ? resolveButtonNoteHeight(lane.w, findWhiteLaneWidth(lanes)) / 2 : 0;
}

function resolve1PSideCabinetLayout(
  layout: Pick<BeMusicGameplayLayout, 'playfield' | 'twoPlayer'> & {
    readonly stage?: { readonly width: number };
    readonly lanes?: readonly BeMusicLayoutLane[];
  },
): CabinetLayout {
  const { playfield } = layout;
  const stageWidth = layout.stage?.width ?? STAGE_WIDTH;
  if (stageWidth < STAGE_WIDTH && isSplitPlayfield(playfield)) {
    return resolveNarrowSplitCabinet(playfield, layout.twoPlayer === true);
  }
  if (layout.twoPlayer && playfield.sides['1P'] && playfield.sides['2P']) return resolveTwoPlayerCabinet(playfield);
  if (isCentred(playfield.left)) return resolveDoublePlayCabinet(playfield);
  const right = playRight(playfield.right);
  const play = { x: STAGE_MARGIN, y: playfield.top, w: right - STAGE_MARGIN, h: STAGE_HEIGHT - 12 - playfield.top };
  const keysGap = 2 + resolveNoteOverhang(layout.lanes);
  const keys = {
    x: playfield.left,
    y: playfield.judgementY + keysGap,
    w: playfield.right - playfield.left,
    h: 30 - keysGap,
  };
  const gauge = { x: STAGE_MARGIN + 4, y: keys.y + keys.h + 28, w: play.w - 8, h: 12 };
  const gaugeLabelY = (keys.y + keys.h + gauge.y) / 2;
  const scoreY = gauge.y + gauge.h + 8;
  // The score and the hi-speed sit inside the play area's frame, as the gauge does.
  const scoreH = play.y + play.h - 4 - scoreY;
  const scoreW = Math.round((play.w - 8 - GAP) * 0.58);
  const { left, graph } = infoColumn(playfield.right, stageWidth);
  const infoRight = stageWidth - STAGE_MARGIN;
  const infoW = infoRight - left;
  const graphX = right + GAP;
  return {
    play,
    ...(playfield.left - STAGE_MARGIN >= 12
      ? { progress: { x: STAGE_MARGIN + 2, y: playfield.top + 4, w: 6, h: playfield.judgementY - playfield.top - 8 } }
      : {}),
    keys,
    gauge,
    gaugeLabelY,
    score: { x: STAGE_MARGIN + 4, y: scoreY, w: scoreW, h: scoreH },
    hiSpeed: { x: STAGE_MARGIN + 4 + scoreW + GAP, y: scoreY, w: play.w - 8 - scoreW - GAP, h: scoreH },
    ...(graph
      ? {
          graph: {
            header: { x: graphX, y: 8, w: GRAPH_WIDTH, h: 54 },
            bars: { x: graphX, y: 62 + GAP, w: GRAPH_WIDTH, h: PANELS_TOP - GAP - (62 + GAP) },
            footer: { x: graphX, y: PANELS_TOP, w: GRAPH_WIDTH, h: STAGE_HEIGHT - 16 - PANELS_TOP },
          },
        }
      : {}),
    stage: { x: left, y: 8, w: infoW, h: 22 },
    players: { x: left, y: 30 + GAP, w: infoW, h: BGA_TOP - GAP - (30 + GAP) },
    bga: resolveCabinetBGARect(playfield.right, STAGE_MARGIN, false, stageWidth),
    ...infoPanels(left, infoW),
    doublePlay: false,
  };
}

/**
 * The double-play arrangement around lanes centred on the stage: the left column holds the stage band, the chart, the
 * BGA and the judgement panel; the right column the controls, graph and tempo; and under the
 * keys sit the score (under 1P), the gauge both sides share, the hi-speed (under 2P), and the BPM below them. The box
 * between the two banks of keys shows the shared gauge.
 */
function resolveDoublePlayCabinet(playfield: BeMusicGameplayLayout['playfield']): CabinetLayout {
  const bottom = STAGE_HEIGHT - 16;
  const left = leftColumn(playfield.left);
  const rightX = playfield.right + 14;
  const right = { x: rightX, w: STAGE_WIDTH - STAGE_MARGIN - rightX };
  const play = {
    x: playfield.left - 8,
    y: playfield.top,
    w: playfield.right - playfield.left + 16,
    h: STAGE_HEIGHT - 8,
  };
  const keys = { x: playfield.left, y: playfield.judgementY + 2, w: playfield.right - playfield.left, h: 28 };
  const rowY = keys.y + keys.h + 10;
  const figureW = Math.min(120, Math.round(play.w * 0.24));
  const score = { x: playfield.left, y: rowY, w: figureW, h: DP_ROW_H };
  const hiSpeed = { x: playfield.right - figureW, y: rowY, w: figureW, h: DP_ROW_H };
  const gaugeX = score.x + score.w + GAP;
  const gauge = { x: gaugeX, y: rowY + 20, w: hiSpeed.x - GAP - gaugeX, h: 12 };
  const bpmW = Math.min(200, play.w - 40);
  const bga = resolveCabinetBGARect(playfield.right, playfield.left);
  const judgeY = bga.y + Math.max(bga.h, MIN_BGA_SIZE) + DP_GAP;
  const side1P = playfield.sides['1P'];
  const side2P = playfield.sides['2P'];
  const footerH = 64;
  const tempoH = 36;
  const tempoY = bottom - tempoH;
  const footerY = tempoY - 8 - footerH;
  return {
    play,
    progress: { x: playfield.left - 7, y: playfield.top + 4, w: 4, h: playfield.judgementY - playfield.top - 8 },
    keys,
    gauge,
    gaugeLabelY: (keys.y + keys.h + gauge.y) / 2,
    score,
    hiSpeed,
    graph: {
      header: { x: right.x, y: DP_TOP, w: right.w, h: 54 },
      bars: { x: right.x, y: DP_TOP + 54 + DP_GAP, w: right.w, h: footerY - 8 - (DP_TOP + 54 + DP_GAP) },
      footer: { x: right.x, y: footerY, w: right.w, h: footerH },
    },
    stage: { ...left, y: 8, h: 22 },
    players: { ...left, y: DP_TOP, h: DP_CHART_H },
    bga,
    judge: { ...left, y: judgeY, h: bottom - judgeY },
    bpm: {
      x: Math.round((playfield.left + playfield.right - bpmW) / 2),
      y: rowY + DP_ROW_H + 8,
      w: bpmW,
      h: bottom - (rowY + DP_ROW_H + 8),
    },
    tempo: { ...right, y: tempoY, h: tempoH },
    doublePlay: true,
    controls: { ...right, y: 8, h: 22 },
    ...(side1P && side2P && side2P.left - side1P.right >= 24
      ? { center: { x: side1P.right + 4, y: keys.y, w: side2P.left - side1P.right - 8, h: keys.h } }
      : {}),
  };
}

/**
 * Two independent players, with their gauges under their own keys and shared information around the monitor. Each
 * side's gauge, score and hi-speed span at least a 7-key bank ({@link TWO_PLAYER_BANK_WIDTH}) from its outer edge, so a
 * 5-key bank keeps the 7-key boxes.
 */
function resolveTwoPlayerCabinet(playfield: BeMusicGameplayLayout['playfield']): CabinetLayout {
  const one = playfield.sides['1P']!;
  const two = playfield.sides['2P']!;
  const x = playfield.left + TWO_PLAYER_BANK_WIDTH + 16;
  const w = playfield.right - TWO_PLAYER_BANK_WIDTH - 16 - x;
  const keysY = playfield.judgementY + 2;
  const gaugeY = keysY + 28 + 24;
  const sideWidth = one.right - one.left;
  const figuresWidth = Math.max(sideWidth, TWO_PLAYER_BANK_WIDTH);
  const scoreWidth = Math.round((figuresWidth - GAP) * 0.62);
  const score = { x: one.left, y: gaugeY + 20, w: scoreWidth, h: 464 - gaugeY - 20 };
  const hiSpeed = { ...score, x: score.x + score.w + GAP, w: figuresWidth - score.w - GAP };
  const secondLeft = two.right - figuresWidth;
  const infoX = x + GRAPH_WIDTH + 16;
  const infoW = x + w - infoX;
  const bpmW = Math.min(132, infoW * 0.6);
  return {
    play: { x: one.left - 8, y: playfield.top, w: figuresWidth + 16, h: 464 - playfield.top },
    progress: { x: one.left - 7, y: playfield.top + 4, w: 4, h: playfield.judgementY - playfield.top - 8 },
    keys: { x: one.left, y: keysY, w: two.right - one.left, h: 28 },
    gauge: { x: one.left, y: gaugeY, w: figuresWidth, h: 12 },
    gaugeLabelY: (keysY + 28 + gaugeY) / 2,
    score,
    hiSpeed,
    secondSide: {
      gauge: { x: secondLeft, y: gaugeY, w: figuresWidth, h: 12 },
      score: { ...score, x: secondLeft },
      hiSpeed: { ...hiSpeed, x: secondLeft + scoreWidth + GAP },
    },
    graph: {
      header: { x, y: 100, w: GRAPH_WIDTH, h: 54 },
      bars: { x, y: 160, w: GRAPH_WIDTH, h: 190 },
      footer: { x, y: 360, w: GRAPH_WIDTH, h: 104 },
    },
    stage: { x, y: 8, w: w - 180, h: 22 },
    controls: { x: x + w - 170, y: 8, w: 170, h: 22 },
    players: { x, y: 36, w, h: 54 },
    bga: resolveCabinetBGARect(playfield.right, playfield.left, true),
    judge: { x: infoX, y: 328, w: infoW, h: 92 },
    bpm: { x: infoX, y: 428, w: bpmW, h: 36 },
    tempo: { x: infoX + bpmW + GAP, y: 428, w: infoW - bpmW - GAP, h: 36 },
    doublePlay: false,
  };
}

/**
 * A split field on a narrow stage: each bank's gauge, score and hi-speed under it as for two players (the stage is too
 * narrow for the score graph), and between the banks one column of the stage band, the controls, the chart, the
 * monitor and the judgement panel. Two players keep the BPM and the tempo at the foot of that column; double play,
 * with no second player's figures, puts them under the 2P bank instead.
 */
function resolveNarrowSplitCabinet(playfield: BeMusicGameplayLayout['playfield'], twoPlayer: boolean): CabinetLayout {
  const one = playfield.sides['1P']!;
  const two = playfield.sides['2P']!;
  const column = splitColumn(playfield.left, playfield.right);
  const bottom = STAGE_HEIGHT - 16;
  const keysY = playfield.judgementY + 2;
  const gaugeY = keysY + 28 + 24;
  const figuresWidth = Math.max(one.right - one.left, two.right - two.left, TWO_PLAYER_BANK_WIDTH);
  const scoreWidth = Math.round((figuresWidth - GAP) * 0.62);
  const score = { x: one.left, y: gaugeY + 20, w: scoreWidth, h: bottom - gaugeY - 20 };
  const hiSpeed = { ...score, x: score.x + score.w + GAP, w: figuresWidth - score.w - GAP };
  const secondLeft = two.right - figuresWidth;
  const bga = splitBGARect(playfield.left, playfield.right, twoPlayer);
  const judgeY = bga.y + Math.max(bga.h, MIN_BGA_SIZE) + DP_GAP;
  const figuresTop = keysY + 28 + 12;
  const tempo = twoPlayer
    ? { ...column, y: bottom - SPLIT_TEMPO_H, h: SPLIT_TEMPO_H }
    : { x: secondLeft, y: bottom - 36, w: figuresWidth, h: 36 };
  const bpm = twoPlayer
    ? { ...column, y: tempo.y - DP_GAP - SPLIT_BPM_H, h: SPLIT_BPM_H }
    : { x: secondLeft, y: figuresTop, w: figuresWidth, h: tempo.y - DP_GAP - figuresTop };
  return {
    play: { x: one.left - 8, y: playfield.top, w: figuresWidth + 16, h: bottom - playfield.top },
    progress: { x: one.left - 7, y: playfield.top + 4, w: 4, h: playfield.judgementY - playfield.top - 8 },
    keys: { x: one.left, y: keysY, w: two.right - one.left, h: 28 },
    gauge: { x: one.left, y: gaugeY, w: figuresWidth, h: 12 },
    gaugeLabelY: (keysY + 28 + gaugeY) / 2,
    score,
    hiSpeed,
    ...(twoPlayer
      ? {
          secondSide: {
            gauge: { x: secondLeft, y: gaugeY, w: figuresWidth, h: 12 },
            score: { ...score, x: secondLeft },
            hiSpeed: { ...hiSpeed, x: secondLeft + scoreWidth + GAP },
          },
        }
      : {}),
    stage: { ...column, y: 8, h: 22 },
    controls: { ...column, y: 8 + 22 + 6, h: 22 },
    players: { ...column, y: SPLIT_CHART_TOP, h: DP_CHART_H },
    bga,
    judge: { ...column, y: judgeY, h: (twoPlayer ? bpm.y - DP_GAP : bottom) - judgeY },
    bpm,
    tempo,
    doublePlay: true,
  };
}

/** One score the graph compares the player's against: its total for the chart, where it stands now, and the gap. */
export interface ScorePaceTarget {
  /** What it is called on the graph (`AAA`, `MY BEST`, ...). */
  label: string;
  /** EX score over the whole chart. */
  exScore: number;
  /** EX score it holds at the notes judged so far: `exScore` times the share of the chart's notes judged. */
  pace: number;
  /** The player's EX score minus {@link pace}: ahead when positive. */
  diff: number;
}

/** The score graph's figures: the player's EX score against the chart's maximum, the pacemaker and the best record. */
export interface ScorePace {
  exScore: number;
  /** The chart's maximum EX score. */
  max: number;
  /** Share of the chart's notes judged so far, 0..1. */
  progress: number;
  /** The pacemaker: the host's target, else the AAA line. */
  target: ScorePaceTarget;
  /** The player's best record on the chart; omitted without one. */
  best?: ScorePaceTarget;
}

/** EX score of the AAA line (eight ninths of the maximum), the pacemaker when the host names none. */
function aaaLine(max: number): number {
  return Math.ceil((max * 8) / 9);
}

/**
 * A judge ruleset ({@link BeMusicGameplayRuntime.rulesetLabel}) in a HUD's capitals: `LR2`, `BEATORAJA`, and `DX MODE` for
 * `dx`, whose name is not its id.
 */
export function formatRulesetLabel(ruleset: string): string {
  return ruleset === 'dx' ? 'DX MODE' : ruleset.toUpperCase();
}

/** The longest pacemaker name the score graph's box holds after the word PACEMAKER, in characters. */
export const PACEMAKER_NAME_LIMIT = 9;

/**
 * The score graph's pacemaker box: `PACEMAKER RANK AAA`. A longer name (a score rate, a ranking place, a replay's)
 * stands alone, so the box shows the whole of it.
 */
export function formatPacemakerLabel(name: string): string {
  return name.length > PACEMAKER_NAME_LIMIT ? name : `PACEMAKER ${name}`;
}

/**
 * The score graph's figures for a gameplay `runtime`: the player's EX score, the pacemaker's ({@link
 * BeMusicGameplayRuntime.targetEXScore}, else the AAA line) and the best record's ({@link
 * BeMusicGameplayRuntime.bestEXScore}), each held to the share of the chart's notes judged so far, as a pacemaker reads.
 * A host that knows where its target stands now ({@link BeMusicGameplayRuntime.targetPaceEXScore}, a replay ghost) gives
 * that in place of the share.
 */
export function resolveScorePace(
  runtime: Pick<
    BeMusicGameplayRuntime,
    | 'exScore'
    | 'exScoreMax'
    | 'totalNotes'
    | 'perfect'
    | 'great'
    | 'good'
    | 'bad'
    | 'poor'
    | 'judgmentTotals'
    | 'bestEXScore'
    | 'targetEXScore'
    | 'targetPaceEXScore'
    | 'targetLabel'
  >,
): ScorePace {
  const exScore = runtime.exScore ?? 0;
  const max = Math.max(0, runtime.exScoreMax ?? 0);
  const total = runtime.totalNotes ?? 0;
  const progress = total > 0 ? Math.min(1, resolveRuntimeJudgmentTotals(runtime).judgedNotes / total) : 0;
  const against = (label: string, score: number): ScorePaceTarget => {
    const pace = Math.round(score * progress);
    return { label, exScore: score, pace, diff: exScore - pace };
  };
  const hostTarget = runtime.targetEXScore !== undefined && runtime.targetEXScore > 0;
  const hostPace = runtime.targetPaceEXScore;
  return {
    exScore,
    max,
    progress,
    target: hostTarget
      ? hostPace !== undefined
        ? {
            label: runtime.targetLabel ?? 'TARGET',
            exScore: runtime.targetEXScore!,
            pace: hostPace,
            diff: exScore - hostPace,
          }
        : against(runtime.targetLabel ?? 'TARGET', runtime.targetEXScore!)
      : against(runtime.targetLabel ?? 'AAA', aaaLine(max)),
    ...(runtime.bestEXScore !== undefined && runtime.bestEXScore > 0
      ? { best: against('MY BEST', runtime.bestEXScore) }
      : {}),
  };
}

/** A score difference as the graph shows it: a sign and four digits (`+0168`, `-0003`, `±0000`). */
export function formatScoreDiff(diff: number): string {
  const digits = String(Math.abs(Math.trunc(diff))).padStart(4, '0');
  return diff > 0 ? `+${digits}` : diff < 0 ? `-${digits}` : `±${digits}`;
}

const ORDINALS = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH'] as const;

/**
 * What the stage band says: `1ST STAGE` … for a course stage, `FINAL STAGE` for its last, the course's title for a
 * NONSTOP run (one stitched play), and `FREE PLAY` for a single chart (`PRACTICE PLAY` when `practice`).
 */
export function resolveStageLabel(
  course: Pick<CourseView, 'kind' | 'title' | 'stages' | 'stageIndex'> | undefined,
  practice = false,
): string {
  if (!course) return practice ? 'PRACTICE PLAY' : 'FREE PLAY';
  if (course.kind === 'nonstop' || course.stageIndex === undefined) return course.title;
  if (course.stages.length > 1 && course.stageIndex === course.stages.length - 1) return 'FINAL STAGE';
  return `${ORDINALS[course.stageIndex] ?? `${course.stageIndex + 1}TH`} STAGE`;
}

const DIFFICULTY_NAMES = ['BEGINNER', 'NORMAL', 'HYPER', 'ANOTHER', 'INSANE'] as const;

/**
 * The mark a chart screen writes after an estimated difficulty's name, by its basis: `?` for one read from the chart's
 * names (`HYPER?`), `??` for one beatoraja would give by the note count (`HYPER??`), which is right far less often.
 */
export const DIFFICULTY_BASIS_MARKS: Readonly<Record<DifficultyBasis, string>> = { chart: '', names: '?', notes: '??' };

/**
 * The chart's difficulty by name (`BEGINNER` … `INSANE`) and where it comes from (`resolveLibraryChartDifficulty`):
 * the chart's own `#DIFFICULTY`, its names or its note count. `UNSPECIFIED` with no basis when none gives one, or
 * `undefined` without a chart.
 */
export function resolveDifficulty(
  chart: LibraryChartDifficultySource | undefined,
): { name: string; basis?: DifficultyBasis } | undefined {
  if (chart === undefined) return undefined;
  const difficulty = resolveLibraryChartDifficulty(chart);
  const name = difficulty !== undefined ? DIFFICULTY_NAMES[difficulty.value - 1] : undefined;
  return name !== undefined ? { name, basis: difficulty!.basis } : { name: 'UNSPECIFIED' };
}

/**
 * The chart's difficulty by name (`BEGINNER` … `INSANE`), followed by its basis mark when it was estimated
 * ({@link DIFFICULTY_BASIS_MARKS}: `HYPER?` from the names, `HYPER??` from the note count); `UNSPECIFIED` when it has
 * none, or `undefined` without a chart.
 */
export function resolveDifficultyName(chart: LibraryChartDifficultySource | undefined): string | undefined {
  const difficulty = resolveDifficulty(chart);
  return (
    difficulty && `${difficulty.name}${difficulty.basis !== undefined ? DIFFICULTY_BASIS_MARKS[difficulty.basis] : ''}`
  );
}

/** Turntable angle in radians: one clockwise revolution per four chart beats. */
export function resolveScratchAngle(
  chartBeat: number,
  input?: { angle: number; direction: 1 | -1; atMs: number },
  nowMs = 0,
): number {
  const beat = Number.isFinite(chartBeat) ? chartBeat : 0;
  const offset =
    input === undefined
      ? 0
      : input.angle + input.direction * (Math.PI / 2) * (1 - Math.exp(-Math.max(0, nowMs - input.atMs) / 120));
  const angle = beat * (Math.PI / 2) + offset;
  return ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/** Caption above a lane bank’s judgment; a replay ghost takes precedence over autoplay. */
export function resolveLanePlayLabel(
  runtime: Pick<BeMusicGameplayRuntime, 'autoplay' | 'ghostSide'>,
  side: '1P' | '2P',
): string | undefined {
  return runtime.ghostSide === side ? 'GHOST PLAY' : runtime.autoplay ? 'AUTO PLAY' : undefined;
}
