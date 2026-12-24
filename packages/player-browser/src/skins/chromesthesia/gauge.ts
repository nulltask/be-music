import { LOADING_WORD, STAGE_WIDTH, type BeMusicRect } from '@be-music/player-skin-sdk';
import { Texture, type Graphics } from 'pixi.js';
import { spectrumHex } from './color.ts';
import { clampPercent, figure, glass, label, type HUDDraw, type Runtime } from './hud.ts';
import { GROOVE } from './layout.ts';
import { CORAL, DIM, STAR, GOLD, MIST, VOID, labelStyle } from './style.ts';
import { quad } from './textures.ts';

/** What a gauge draws from: the play's own figures, or the 2P player's. */
export type GaugeState = Pick<Runtime, 'gauge' | 'clearThreshold' | 'gaugeSurvival' | 'gaugeLabel' | 'nowMs'>;

/** The landscape touch gauge's panel around {@link GROOVE}. */
export const GAUGE_PANEL = { x: 16, y: GROOVE.y - 26, w: 256, h: 48 } as const;
/** In a two-player play both gauges share the room left of the score panel. */
const HALF_PANEL_W = (STAGE_WIDTH - 16 - 340 - 12 - GAUGE_PANEL.x - 12) / 2;
const GROOVE_INSET = GROOVE.x - GAUGE_PANEL.x;
const CELLS = 50;

/** How a gauge stands: its value, its line, and whether it is past it. */
export function readGauge(state: GaugeState): { value: number; line: number; survival: boolean; cleared: boolean } {
  const value = clampPercent(state.gauge);
  const line = clampPercent(state.clearThreshold ?? 80);
  const survival = state.gaugeSurvival === true || line <= 0;
  return { value, line, survival, cleared: survival ? value > 0 : value >= line };
}

export function gaugeName(state: GaugeState, prefix = ''): string {
  return `${prefix}${(state.gaugeLabel ?? 'GROOVE').toUpperCase()} GAUGE`;
}

/** The 2P player's figures with the play's clock. */
export function secondGauge(runtime: Runtime): GaugeState {
  return { ...runtime.secondPlayer, ...(runtime.nowMs !== undefined ? { nowMs: runtime.nowMs } : {}) };
}

/** The landscape touch gauges: the player's, or each player's under its own label. */
export function drawGaugePanels(draw: HUDDraw, runtime: Runtime): void {
  if (runtime.secondPlayer === undefined) {
    drawGaugePanel(draw, runtime, GAUGE_PANEL, '');
    return;
  }
  drawGaugePanel(draw, runtime, { ...GAUGE_PANEL, w: HALF_PANEL_W }, '1P ');
  const x = GAUGE_PANEL.x + HALF_PANEL_W + 12;
  drawGaugePanel(draw, secondGauge(runtime), { ...GAUGE_PANEL, x, w: HALF_PANEL_W }, '2P ');
}

function drawGaugePanel(draw: HUDDraw, state: GaugeState, panel: BeMusicRect, prefix: string): void {
  const { value, cleared } = readGauge(state);
  const bar = { x: panel.x + GROOVE_INSET, y: GROOVE.y + 2, w: panel.w - GROOVE_INSET * 2, h: GROOVE.h - 4 };
  glass(draw, panel);
  const y = GROOVE.y - 14;
  label(draw, gaugeName(state, prefix), bar.x - 2, y, { maxWidth: bar.w - 56 });
  figure(draw, `${Math.round(value)}%`, panel.x + panel.w - 14, y, 12, { fill: cleared ? GOLD : STAR, anchorX: 1 });
  drawGauge(draw.graphics, state, bar);
}

/**
 * The gauge: fifty cells of two percent in a slot. Light runs along the lit ones toward the head, they are the blue of
 * cool up to the clear line and warm past it, and the head cell is white.
 */
export function drawGauge(graphics: Graphics, state: GaugeState, bar: BeMusicRect): void {
  const { value, line, survival, cleared } = readGauge(state);
  const pitch = bar.w / CELLS;
  const lit = Math.round((value / 100) * CELLS);
  const lineCell = Math.round((line / 100) * CELLS);
  const nowMs = state.nowMs ?? 0;
  graphics.rect(bar.x - 2, bar.y - 2, bar.w + 3, bar.h + 4).fill({ color: VOID, alpha: 0.7 });
  if (lit > 0) {
    graphics
      .rect(bar.x - 2, bar.y - 2, lit * pitch + 3, bar.h + 4)
      .fill({ color: cleared ? CORAL : spectrumHex(0.7), alpha: 0.17 });
  }
  const cellW = Math.max(0.5, pitch - 1);
  for (let cell = 0; cell < CELLS; cell += 1) {
    const x = bar.x + cell * pitch;
    let color = DIM;
    let alpha = 0.16;
    if (cell < lit) {
      // A slow swell travelling toward the head.
      const swell = 0.5 + 0.5 * Math.sin(cell * 0.42 - nowMs / 260);
      const warm = survival || cell >= lineCell;
      const along = warm
        ? (cell - (survival ? 0 : lineCell)) / Math.max(1, CELLS - (survival ? 0 : lineCell))
        : cell / Math.max(1, lineCell);
      color = warm
        ? spectrumHex(0.2 - 0.2 * along, 0.12 + 0.25 * swell)
        : spectrumHex(0.56 + 0.3 * along, 0.08 + 0.28 * swell);
      alpha = 0.95;
      if (cell === lit - 1) color = STAR;
    }
    quad(graphics, Texture.WHITE, color, alpha, x, bar.y, cellW, bar.h);
    // A cell's top catches the light.
    if (cell < lit) quad(graphics, Texture.WHITE, 0xffffff, 0.22, x, bar.y, cellW, bar.h * 0.36);
  }
  if (!survival) {
    const x = bar.x + lineCell * pitch - 1;
    graphics.rect(x, bar.y - 2, 1.5, bar.h + 4).fill({ color: STAR, alpha: 0.95 });
  }
}

/** The 2P player's EX score and combo at the right end of the touch layout's song plate. */
export function drawSecondPlayerFigures(draw: HUDDraw, runtime: Runtime, plate: BeMusicRect): void {
  const second = runtime.secondPlayer;
  if (second === undefined) return;
  const right = plate.x + plate.w - 14;
  for (const [name, value, x] of [
    ['2P EX SCORE', `${Math.max(0, second.exScore)}/${Math.max(0, second.exScoreMax)}`, right - 96],
    ['2P COMBO', String(Math.max(0, second.combo)), right],
  ] as const) {
    label(draw, name, x, plate.y + 13, { anchorX: 1 });
    figure(draw, value, x, plate.y + 30, 13, { fill: MIST, anchorX: 1, maxWidth: 80 });
  }
}

/** What the loading word says, over how much of the chart is ready. */
export function drawLoading(draw: HUDDraw, cx: number, y: number, width: number, progress: number): void {
  const { graphics, accent, nowMs } = draw;
  const breath = 0.6 + 0.4 * Math.sin(nowMs / 420) ** 2;
  const word = label(draw, LOADING_WORD, cx, y, {
    ...labelStyle(STAR),
    size: 13,
    letterSpacing: 4,
    anchorX: 0.5,
    maxWidth: width,
  });
  word.alpha = breath;
  const x = cx - width / 2;
  const barY = y + 19;
  graphics.rect(x, barY, width, 5).fill({ color: accent, alpha: 0.18 });
  if (progress <= 0) return;
  const filled = Math.max(5, width * Math.min(1, progress));
  graphics.rect(x, barY, filled, 5).fill({ color: accent, alpha: 0.95 });
  graphics.rect(x + filled - 2, barY, 2, 5).fill({ color: STAR, alpha: breath });
}
