import {
  STAGE_MARGIN,
  resolveSongInfoLayers,
  type BeMusicGameplayRuntime,
  type BeMusicRect,
  type BeMusicSongInfoText,
} from '@be-music/player-skin-sdk';
import type { Container, Graphics, Text } from 'pixi.js';
import { addHUDNumber, addHUDText, type ChildPool, type HUDTextOptions } from '../pixi-kit/index.ts';
import type { GlassPanel } from './light-field.ts';
import { DIM, STAR, GOLD, MIST, TEXT_FONT, VOID, figureStyle, labelStyle } from './style.ts';

export type Runtime = BeMusicGameplayRuntime;

/** What the play HUD draws with. */
export interface HUDDraw {
  /** The HUD's own shapes, in front of the notes. */
  graphics: Graphics;
  layer: Container;
  pool: ChildPool;
  /** The panels this frame has: the field draws them behind everything of the HUD. */
  panels: GlassPanel[];
  /** The field's hue as a line colour. */
  accent: number;
  /** 1 on the beat, easing to 0 before the next. */
  pulse: number;
  nowMs: number;
}

/** Lays a slab of dark glass over the field at `rect`: solid, square-cornered, with one hairline round it. */
export function glass(draw: HUDDraw, rect: BeMusicRect, look: Partial<GlassPanel> = {}): void {
  draw.panels.push({ x: rect.x, y: rect.y, w: rect.w, h: rect.h, frost: 1, rim: 0.6, ...look });
}

/** Text whose capitals are centred on `y`. */
export function label(draw: HUDDraw, text: string, x: number, y: number, options: HUDTextOptions = {}): Text {
  return addHUDText(draw.layer, text, x, y, { ...labelStyle(), squeezeShortOverflow: true, ...options }, draw.pool);
}

/** A figure in tabular cells, centred on `y`, so it keeps its place as it counts. */
export function figure(
  draw: HUDDraw,
  text: string,
  x: number,
  y: number,
  size: number,
  options: HUDTextOptions = {},
): Text[] {
  return addHUDNumber(draw.layer, text, x, y, { ...figureStyle(size), ...options }, draw.pool);
}

/** A hairline that fades out at both ends, drawn as three strips. */
export function hairline(graphics: Graphics, x: number, y: number, w: number, color: number, alpha: number): void {
  const fade = Math.min(10, w / 4);
  graphics.rect(x + fade, y, w - fade * 2, 1).fill({ color, alpha });
  for (const at of [x, x + w - fade]) graphics.rect(at, y, fade, 1).fill({ color, alpha: alpha * 0.4 });
}

/** The same, upright. */
export function upright(graphics: Graphics, x: number, y: number, h: number, color: number, alpha: number): void {
  const fade = Math.min(8, h / 4);
  graphics.rect(x, y + fade, 1, h - fade * 2).fill({ color, alpha });
  for (const at of [y, y + h - fade]) graphics.rect(x, at, 1, fade).fill({ color, alpha: alpha * 0.4 });
}

/** A light that breathes with the beat: whether the play is live or automatic. */
export function drawModeLight(draw: HUDDraw, x: number, y: number, autoplay: boolean): void {
  const color = autoplay ? GOLD : draw.accent;
  draw.graphics.circle(x, y, 6.5).fill({ color, alpha: 0.12 + 0.16 * draw.pulse });
  draw.graphics.circle(x, y, 4).fill({ color, alpha: 0.25 + 0.2 * draw.pulse });
  draw.graphics.circle(x, y, 2.2).fill({ color: STAR, alpha: 0.95 });
}

/** The EX rate as a filament filling up, with the ninths the DJ levels stand on. */
export function drawRateFilament(draw: HUDDraw, runtime: Runtime, x: number, y: number, w: number): void {
  const { graphics, accent } = draw;
  const { exScore, exScoreMax } = runtime;
  const rate = exScore !== undefined && exScoreMax ? Math.max(0, Math.min(1, exScore / exScoreMax)) : 0;
  graphics.rect(x, y - 1, w, 2).fill({ color: DIM, alpha: 0.28 });
  if (rate > 0) {
    const color = rate >= 8 / 9 ? GOLD : accent;
    graphics.rect(x, y - 1.5, Math.max(2, w * rate), 3).fill({ color, alpha: 1 });
    graphics.rect(x + w * rate - 1, y - 3, 2, 6).fill({ color: STAR, alpha: 1 });
  }
  for (let ninth = 1; ninth < 9; ninth += 1) {
    graphics.rect(x + (w * ninth) / 9 - 0.5, y - 4, 1, 8).fill({ color: STAR, alpha: ninth >= 6 ? 0.4 : 0.14 });
  }
}

/** A veil of dark over the lanes, under type that must stay readable. */
export function veil(graphics: Graphics, x: number, y: number, w: number, h: number, alpha = 0.94): void {
  graphics.rect(x, y, w, h).fill({ color: VOID, alpha });
}

/**
 * Draws the song info, crossfading in a NONSTOP play: `draw` runs once per layer and returns the texts it added, which
 * then take that layer's opacity.
 */
export function drawSongInfo(
  runtime: Runtime,
  draw: (info: BeMusicSongInfoText) => ReadonlyArray<Text | undefined>,
): void {
  for (const { info, alpha } of resolveSongInfoLayers(runtime)) {
    for (const node of draw(info)) if (node !== undefined) node.alpha = alpha;
  }
}

/** A song's title and its artist's name, as texts for {@link drawSongInfo}. */
export function songLine(
  draw: HUDDraw,
  text: string | undefined,
  x: number,
  y: number,
  size: number,
  options: HUDTextOptions = {},
): Text | undefined {
  const shown = text?.trim();
  if (!shown) return undefined;
  return label(draw, shown, x, y, {
    size,
    fontFamily: TEXT_FONT,
    weight: size >= 12 ? '500' : '300',
    fill: size >= 12 ? STAR : MIST,
    letterSpacing: 0.2,
    ...options,
  });
}

export const HUD_MARGIN = STAGE_MARGIN;
export const UNTITLED = 'Untitled chart';

export function clampPercent(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

export function formatCount(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '0' : String(Math.max(0, Math.floor(value)));
}

export function formatBPM(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '---' : String(Math.round(value));
}

/** The hi-speed: one decimal, or two for the AC floating hi-speed. */
export function formatHiSpeed(runtime: Pick<Runtime, 'hiSpeed' | 'floatingHiSpeed'>): string {
  const value = runtime.hiSpeed !== undefined && Number.isFinite(runtime.hiSpeed) ? runtime.hiSpeed : 0;
  return value.toFixed(runtime.floatingHiSpeed ? 2 : 1);
}

export function formatRuleset(id: string | undefined): string {
  if (id === '____') return '????';
  return (id ?? 'lr2').toUpperCase();
}

export function formatEXRate(exScore: number | undefined, max: number | undefined): string {
  if (exScore === undefined || !max || !Number.isFinite(exScore) || !Number.isFinite(max)) return '0.0%';
  return `${((exScore / max) * 100).toFixed(1)}%`;
}

/** The DJ level so far; a play starts at F. */
export function shownRank(runtime: Pick<Runtime, 'rank'>): string {
  return runtime.rank && runtime.rank !== '-' ? runtime.rank : 'F';
}
