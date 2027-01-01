import {
  clamp,
  LOADING_WORD,
  STAGE_WIDTH as DESIGN_WIDTH,
  type BeMusicGameplayRuntime,
  type BeMusicRect,
} from '@be-music/player-skin-sdk';
import type { Container } from 'pixi.js';
import { addHUDNumber, visibleThickness, type ChildPool, type RetainedShapes } from '../pixi-kit/index.ts';
import { addSynesthesiaHUDText as addHUDText } from './figures.ts';
import { drawHUDFrame } from './draw.ts';
import { GROOVE } from './layout.ts';
import { emberColor, hsvToHex } from './space.ts';
import {
  SYN_AMBER,
  SYN_CYAN,
  SYN_DIM,
  SYN_DISPLAY_FONT,
  SYN_EMBER,
  SYN_MIST,
  SYN_WHITE,
  displayStyle,
  labelStyle,
} from './style.ts';

type Runtime = BeMusicGameplayRuntime;
/** What a gauge draws from: the 1P runtime, or the 2P player's figures of a two-player play. */
type GaugeState = Pick<Runtime, 'gauge' | 'clearThreshold' | 'gaugeSurvival' | 'gaugeLabel' | 'nowMs'>;

/** The landscape gauge frame (design px): the top of the HUD's left column (16..272), around {@link GROOVE}. */
export const GAUGE_FRAME = { x: 16, y: GROOVE.y - 26, w: 256, h: 48 } as const;
/**
 * A two-player play's gauge frames: the 1P and 2P ones share the room left of the score panel (which starts 340 px off
 * the right margin), split by the 12 px gutter.
 */
const TWO_PLAYER_FRAME_W = (DESIGN_WIDTH - 16 - 340 - 12 - GAUGE_FRAME.x - 12) / 2;
const GAUGE_FRAMES_2P = [
  { ...GAUGE_FRAME, w: TWO_PLAYER_FRAME_W },
  { ...GAUGE_FRAME, x: GAUGE_FRAME.x + TWO_PLAYER_FRAME_W + 12, w: TWO_PLAYER_FRAME_W },
] as const;
/** The groove's inset in its frame: left of it, and right of it. */
const GROOVE_INSET = GROOVE.x - GAUGE_FRAME.x;
/** The width the 2P player's figures take at the song plate's right end. */
export const SECOND_PLAYER_FIGURES_WIDTH = 200;

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(value, 0, 100);
}

/** The landscape gauges: the player's, or each player's under its own label in a two-player play. */
export function drawGauges(
  shapes: RetainedShapes,
  layer: Container,
  runtime: Runtime,
  accent: number,
  pool: ChildPool,
): void {
  const second = runtime.secondPlayer;
  if (second === undefined) {
    drawGauge(shapes, layer, runtime, GAUGE_FRAME, '', accent, pool);
    return;
  }
  const state: GaugeState = { ...second, ...(runtime.nowMs !== undefined ? { nowMs: runtime.nowMs } : {}) };
  drawGauge(shapes, layer, runtime, GAUGE_FRAMES_2P[0], '1P ', accent, pool);
  drawGauge(shapes, layer, state, GAUGE_FRAMES_2P[1], '2P ', accent, pool);
}

function drawGauge(
  shapes: RetainedShapes,
  layer: Container,
  state: GaugeState,
  frame: BeMusicRect,
  prefix: string,
  accent: number,
  pool: ChildPool,
): void {
  const gauge = clampPercent(state.gauge ?? 0);
  const clear = clampPercent(state.clearThreshold ?? 80);
  const survival = state.gaugeSurvival === true || clear <= 0;
  const cleared = survival ? gauge > 0 : gauge >= clear;
  const groove = { ...GROOVE, x: frame.x + GROOVE_INSET, w: frame.w - GROOVE_INSET * 2 };
  drawHUDFrame(shapes, frame.x, frame.y, frame.w, frame.h, accent);
  addHUDText(
    layer,
    `${prefix}${(state.gaugeLabel ?? 'GROOVE').toUpperCase()} GAUGE`,
    groove.x - 2,
    groove.y - 19,
    { ...labelStyle(), maxWidth: groove.w - 56 },
    pool,
  );
  addHUDNumber(
    layer,
    `${Math.round(gauge)}%`,
    frame.x + frame.w - 14,
    groove.y - 22,
    { ...displayStyle(12, cleared ? SYN_AMBER : SYN_WHITE), anchorX: 1 },
    pool,
  );
  drawGaugeCells(shapes, state, groove, groove.h - 4);
}

/**
 * The gauge's cells along `groove` (bars `barH` tall, centred in it): electric blue below the clear line, catching fire
 * past it, the head cell flickering white, and a white notch on the clear line.
 */
export function drawGaugeCells(shapes: RetainedShapes, state: GaugeState, groove: BeMusicRect, barH: number): void {
  const gauge = clampPercent(state.gauge ?? 0);
  const clear = clampPercent(state.clearThreshold ?? 80);
  const survival = state.gaugeSurvival === true || clear <= 0;
  const cleared = survival ? gauge > 0 : gauge >= clear;
  const stride = groove.w / GAUGE_CELLS;
  const lit = Math.round((gauge / 100) * GAUGE_CELLS);
  const clearCell = Math.round((clear / 100) * GAUGE_CELLS);
  const flicker = state.nowMs !== undefined ? 0.65 + 0.35 * Math.abs(Math.sin(state.nowMs / 60)) : 1;
  const barY = groove.y + (groove.h - barH) / 2;
  shapes.rect(groove.x, barY - 3, lit * stride, barH + 6, cleared ? SYN_EMBER : SYN_CYAN, 0.14);
  // The gap between cells is a line too, and closes here and there once it is under a device pixel.
  const cellW = stride - visibleThickness(1);
  const colors = gaugeCellColors(clearCell, survival);
  for (let cell = 0; cell < GAUGE_CELLS; cell += 1) {
    const head = cell === lit - 1;
    const color = cell >= lit ? SYN_DIM : head ? SYN_WHITE : colors[cell]!;
    shapes.rect(groove.x + cell * stride, barY, cellW, barH, color, cell >= lit ? 0.18 : head ? flicker : 0.95);
  }
  if (!survival) shapes.rect(groove.x + clearCell * stride - 1, barY, 1.5, barH, SYN_WHITE, 1);
}

const GAUGE_CELLS = 50;
/** {@link gaugeCellColors} by clear line. */
const CELL_COLORS = new Map<number, Uint32Array>();

/** The colour each of the gauge's cells is lit in, for a clear line at `clearCell`: worked out once for each line. */
function gaugeCellColors(clearCell: number, survival: boolean): Uint32Array {
  const key = clearCell * 2 + (survival ? 1 : 0);
  let colors = CELL_COLORS.get(key);
  if (colors === undefined) {
    colors = new Uint32Array(GAUGE_CELLS);
    for (let cell = 0; cell < GAUGE_CELLS; cell += 1) {
      colors[cell] =
        survival || cell >= clearCell
          ? emberColor(0.4 + (0.55 * (cell - clearCell)) / Math.max(1, GAUGE_CELLS - clearCell))
          : hsvToHex(0.58 - (cell / GAUGE_CELLS) * 0.04, 0.72, 1);
    }
    CELL_COLORS.set(key, colors);
  }
  return colors;
}

/**
 * A two-player play's 2P figures at the right end of the song plate `plate`: its EX score and combo, label over value
 * like the score panel's.
 */
export function drawSecondPlayerFigures(layer: Container, runtime: Runtime, plate: BeMusicRect, pool: ChildPool): void {
  const second = runtime.secondPlayer;
  if (second === undefined) return;
  const right = plate.x + plate.w - 14;
  const figures: ReadonlyArray<readonly [label: string, value: string, x: number]> = [
    ['2P EX SCORE', `${Math.max(0, second.exScore)}/${Math.max(0, second.exScoreMax)}`, right - 96],
    ['2P COMBO', String(Math.max(0, second.combo)), right],
  ];
  for (const [label, value, x] of figures) {
    addHUDText(layer, label, x, plate.y + 8, { ...labelStyle(), anchorX: 1 }, pool);
    addHUDNumber(layer, value, x, plate.y + 22, { ...displayStyle(13, SYN_MIST), anchorX: 1, maxWidth: 80 }, pool);
  }
}

/** NOW LOADING above the asset preparation progress bar. */
export function drawLoading(
  shapes: RetainedShapes,
  layer: Container,
  nowMs: number,
  cx: number,
  y: number,
  width: number,
  progress: number,
  accent: number,
  pool: ChildPool,
): void {
  const breath = 0.55 + 0.45 * Math.sin(nowMs / 420) ** 2;
  addHUDText(
    layer,
    LOADING_WORD,
    cx,
    y,
    {
      size: 13,
      fill: SYN_WHITE,
      fontFamily: SYN_DISPLAY_FONT,
      letterSpacing: 4,
      anchorX: 0.5,
      anchorY: 0.5,
      maxWidth: width,
      dropShadow: { color: accent, alpha: breath, blur: 10, distance: 0 },
    },
    pool,
  );
  const x = cx - width / 2;
  const barY = y + 19;
  shapes.rect(x, barY, width, 5, accent, 0.22);
  shapes.rect(x, barY, width * progress, 5, accent, 1);
}
