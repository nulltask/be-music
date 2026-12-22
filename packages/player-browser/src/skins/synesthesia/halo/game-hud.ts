import { haloPalette, type HaloPalette, PEARL, CORAL, DIM } from './palette.ts';
import { clamp, type BeMusicGameplayRuntime, type BeMusicRect } from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import { addHUDNumber, addHUDText, type HUDTextOptions, type PixiChromeContext } from '../../pixi-kit/index.ts';
import { bindGlassSurface, frostedGlassEnabled } from '../glass.ts';
import { clampPercent } from '../player-hud.ts';
import { drawSongInfoLayers } from '../song-info.ts';
import { SYN_DISPLAY_FONT, SYN_TEXT_FONT } from '../style.ts';

export type Runtime = BeMusicGameplayRuntime;
export type Rect = BeMusicRect;

export function count(value: number | undefined): string {
  return String(value !== undefined && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);
}

export function speed(runtime: Runtime): string {
  return (runtime.hiSpeed ?? 0).toFixed(runtime.floatingHiSpeed ? 2 : 1);
}

export function ruleset(runtime: Runtime): string {
  return runtime.rulesetLabel === '____' ? '????' : (runtime.rulesetLabel ?? 'LR2').toUpperCase();
}

export function tally(runtime: Runtime, colors: HaloPalette) {
  return [
    ['PG', colors.primary, runtime.perfect],
    ['GR', colors.secondary, runtime.great],
    ['GD', colors.accent, runtime.good],
    ['BD', 0xff9eae, runtime.bad],
    ['PR', CORAL, runtime.poor],
    ['FAST', colors.accent, runtime.fast],
    ['SLOW', colors.secondary, runtime.slow],
  ] as const;
}

/** One frame of HUD drawing. A single optional backdrop capture sits below all borders, labels and values. */
export class GameHUD {
  readonly colors: HaloPalette;
  readonly g: Graphics;
  private readonly glass: Graphics | undefined;
  private readonly context: PixiChromeContext;

  constructor(context: PixiChromeContext) {
    this.context = context;
    this.colors = haloPalette(context.settings);
    const pool = context.overlayLayerPool;
    // Reserve the surface slot even when hidden: a pooled Graphics retains its filter between frames.
    const surface = pool.acquireGraphics();
    surface.visible = frostedGlassEnabled(context.settings);
    this.g = pool.acquireGraphics();
    if (surface.visible) {
      this.glass = surface;
      bindGlassSurface(this.g, surface);
    }
  }

  panel({ x, y, w, h }: Rect): void {
    const r = Math.min(8, h / 3);
    (this.glass ?? this.g).roundRect(x, y, w, h, r).fill({ color: this.colors.panel, alpha: this.glass ? 0.58 : 0.95 });
    this.g.roundRect(x, y, w, h, r).stroke({ color: this.colors.primary, alpha: 0.28, width: 0.8 });
    this.g.rect(x + r, y, w - r * 2, 0.6).fill({ color: PEARL, alpha: 0.14 });
  }

  text(content: string, x: number, y: number, options: HUDTextOptions = {}) {
    return addHUDText(
      this.context.overlayLayer,
      content,
      x,
      y,
      {
        size: 9,
        fontFamily: SYN_TEXT_FONT,
        weight: '500',
        letterSpacing: 0.65,
        fill: DIM,
        anchorY: 0.5,
        squeezeShortOverflow: true,
        ...options,
      },
      this.context.overlayLayerPool,
    );
  }

  number(content: string, x: number, y: number, options: HUDTextOptions = {}) {
    return addHUDNumber(
      this.context.overlayLayer,
      content,
      x,
      y,
      {
        fontFamily: SYN_DISPLAY_FONT,
        weight: '500',
        fill: PEARL,
        anchorX: 1,
        anchorY: 0.5,
        ...options,
      },
      this.context.overlayLayerPool,
    );
  }

  /** Crossfade all the track metadata together in NONSTOP play. */
  track({ x, y, w, h }: Rect, showGenre = false): void {
    drawSongInfoLayers(this.context.runtime, (info) => {
      const artist = info.chartArtist?.trim();
      const opts = { anchorX: 0.5, maxWidth: w, letterSpacing: 0 };
      const cx = x + w / 2;
      const cy = y + h / 2 + (showGenre ? 7 : 0);
      return [
        showGenre
          ? this.text(info.chartGenre?.toUpperCase() || 'NOW PLAYING', cx, y + 9, {
              ...opts,
              fill: this.colors.primary,
              size: 8,
              letterSpacing: 1.2,
            })
          : undefined,
        this.text(info.chartTitle?.trim() || 'Untitled chart', cx, cy - (artist ? 7 : 0), {
          ...opts,
          fill: PEARL,
          size: h < 44 ? 12 : 14,
        }),
        artist ? this.text(artist, cx, cy + 9, opts) : undefined,
      ];
    });
  }

  gauge(
    state: Pick<Runtime, 'gauge' | 'clearThreshold' | 'gaugeLabel' | 'gaugeSurvival'>,
    rect: Rect,
    labelY: number,
    prefix = '',
    showValue = true,
  ): void {
    const { x, y, w, h } = rect;
    const value = clampPercent(state.gauge ?? 0);
    const threshold = clampPercent(state.clearThreshold ?? 80);
    const survival = state.gaugeSurvival === true || threshold === 0;
    const clear = survival ? value > 0 : value >= threshold;
    this.text(`${prefix}${(state.gaugeLabel ?? 'GROOVE').toUpperCase()} GAUGE`, x, labelY, {
      maxWidth: w - (showValue ? 48 : 0),
    });
    if (showValue)
      this.number(`${Math.floor(value)}%`, x + w, labelY, { size: 11, fill: clear ? this.colors.secondary : PEARL });
    const pitch = w / 50;
    const lit = Math.round(value / 2);
    const notch = Math.round(threshold / 2);
    for (let i = 0; i < 50; i++) {
      const color = i === lit - 1 ? PEARL : survival || i >= notch ? this.colors.secondary : this.colors.primary;
      this.g.rect(x + i * pitch, y, pitch - 0.8, h).fill({ color, alpha: i < lit ? 0.94 : 0.16 });
    }
    if (!survival) {
      const position = x + clamp(notch * pitch - 1, 0, w - 1);
      this.g.rect(position, y - 2, 1, h + 4).fill(PEARL);
    }
  }
}
