import { type Color, Container, Text, TextStyle } from 'pixi.js';
import { DEFAULT_TEXT_FONT, layoutTabularRun } from '@be-music/player-skin-sdk';
import { textFontGeneration } from './font-arrival.ts';
import { measureGlyph, rememberStyle } from './hud-text.ts';
import { fitTextToWidth } from './marquee.ts';
import { textResolution } from './resolution.ts';
import { alignCapCenter } from './text-metrics.ts';

export interface SkinTextOptions {
  size?: number;
  weight?: '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900';
  fill?: number | Color;
  fontFamily?: string;
  letterSpacing?: number;
  anchorX?: number;
  anchorY?: number;
  /**
   * Width to fit the text into: squeezed horizontally down to `MIN_TEXT_SQUEEZE`, then clipped to the box and scrolled
   * like a marquee (see `fitTextToWidth`).
   */
  maxWidth?: number;
  /** `false` clips an overflowing text at its start instead of scrolling it (e.g. unfocused list rows). */
  marquee?: boolean;
  /** Squeezes further when at most the final two characters would scroll. */
  squeezeShortOverflow?: boolean;
  /**
   * Whether a skin that lays figures out in tabular cells does so here (the default). `false` keeps a name that holds a
   * digit as plain text, which scrolls when it is too long.
   */
  tabular?: boolean;
  skewX?: number;
  alpha?: number;
  stroke?: { color: number; width: number; alignment?: number; join?: 'round' | 'bevel' | 'miter' };
  /** Hard offset shadow (blur 0) at 45°. */
  dropShadow?: { color: number; distance: number; blur?: number; alpha?: number; angle?: number };
}

/**
 * One text node for built-in skin chrome that is rebuilt on input (select / result), fitted to `maxWidth` when needed
 * (squeezed a little, then scrolled as a marquee; see `fitTextToWidth`). Per-frame HUD text uses pooled nodes instead (see the gameplay chrome renderers).
 */
export function addSkinText(layer: Container, text: string, x: number, y: number, options: SkinTextOptions = {}): Text {
  const node = new Text({
    text,
    // Rasterize at the final device density so text stays crisp after the viewport magnifies the design canvas.
    resolution: textResolution(),
    style: resolveSkinTextStyle(text, options),
  });
  node.anchor.set(options.anchorX ?? 0, options.anchorY ?? 0);
  alignCapCenter(node, options.fontFamily ?? DEFAULT_TEXT_FONT, options.weight ?? '400', options.size ?? 10);
  node.position.set(x, y);
  node.skew.set(options.skewX ?? 0, 0);
  node.alpha = options.alpha ?? 1;
  layer.addChild(node);
  if (options.maxWidth !== undefined) {
    fitTextToWidth(node, layer, {
      maxWidth: options.maxWidth,
      anchorX: options.anchorX ?? 0,
      anchorY: options.anchorY ?? 0,
      scroll: options.marquee,
      squeezeShortOverflow: options.squeezeShortOverflow,
    });
  }
  return node;
}

/**
 * {@link addSkinText} with tabular figures, as {@link addHUDNumber} lays them out: every glyph its own text centred in a
 * cell, each digit's cell as wide as the widest digit, so figures line up down a list and keep their place as they
 * change. A run wider than `maxWidth` is squeezed to fit; it does not scroll. Returns the group holding the glyphs.
 */
export function addSkinNumber(
  layer: Container,
  text: string,
  x: number,
  y: number,
  options: SkinTextOptions = {},
): Container {
  const style = resolveSkinTextStyle(text, options);
  const run = layoutTabularRun(text, (char) => measureGlyph(char, style));
  const squeeze = options.maxWidth !== undefined && run.width > options.maxWidth ? options.maxWidth / run.width : 1;
  const group = new Container();
  for (const glyph of run.glyphs) {
    if (glyph.char === ' ') continue;
    const node = new Text({ text: glyph.char, resolution: textResolution(), style });
    node.anchor.set(0.5, options.anchorY ?? 0);
    alignCapCenter(node, options.fontFamily ?? DEFAULT_TEXT_FONT, options.weight ?? '400', options.size ?? 10);
    node.position.set(glyph.x + glyph.w / 2, 0);
    group.addChild(node);
  }
  group.scale.set(squeeze, 1);
  group.position.set(x - run.width * squeeze * (options.anchorX ?? 0), y);
  group.skew.set(options.skewX ?? 0, 0);
  group.alpha = options.alpha ?? 1;
  layer.addChild(group);
  return group;
}

const SKIN_TEXT_STYLES = new Map<string, TextStyle>();

/**
 * The shared `TextStyle` for `text` in `options`, until faces arrive that draw the text differently. Pixi keys a text's texture by its style *instance*, so screens rebuilt every
 * frame must reuse one instance per look for unchanged labels to keep their texture instead of re-rasterizing.
 */
export function resolveSkinTextStyle(text: string, options: SkinTextOptions): TextStyle {
  const shadow = options.dropShadow;
  const stroke = options.stroke;
  const fill = options.fill ?? 0xffffff;
  const key = [
    typeof fill === 'number' ? fill : fill.toNumber(),
    options.size ?? 10,
    options.weight ?? '400',
    options.fontFamily ?? DEFAULT_TEXT_FONT,
    options.letterSpacing ?? 0,
    stroke ? `${stroke.color}/${stroke.width}/${stroke.alignment ?? ''}/${stroke.join ?? ''}` : '',
    shadow ? `${shadow.color}/${shadow.distance}/${shadow.blur ?? 0}/${shadow.alpha ?? 1}/${shadow.angle ?? ''}` : '',
    textFontGeneration(text),
  ].join('|');
  let style = SKIN_TEXT_STYLES.get(key);
  if (!style) {
    style = new TextStyle({
      fill,
      fontSize: options.size ?? 10,
      fontWeight: options.weight ?? '400',
      fontFamily: options.fontFamily ?? DEFAULT_TEXT_FONT,
      letterSpacing: options.letterSpacing ?? 0,
      stroke: options.stroke,
      // Room for the blurred glow; without it the shadow is clipped to the glyph box and shows as a hard rectangle.
      padding: shadow ? Math.ceil((shadow.blur ?? 0) * 2 + shadow.distance) : 0,
      ...(shadow
        ? {
            dropShadow: {
              color: shadow.color,
              alpha: shadow.alpha ?? 1,
              blur: shadow.blur ?? 0,
              distance: shadow.distance,
              angle: shadow.angle ?? Math.PI / 4,
            },
          }
        : {}),
    });
    rememberStyle(SKIN_TEXT_STYLES, key, style);
  }
  return style;
}

/** A click target declared while a select screen rebuilds (see {@link addHitArea}). */
export interface PixiHitArea {
  x: number;
  y: number;
  w: number;
  h: number;
  cursor: string;
  action: () => void;
}

let hitCollector: PixiHitArea[] | undefined;

/** Collects the hit areas `build` declares through {@link addHitArea}. */
export function collectHitAreas(build: () => void): PixiHitArea[] {
  const previous = hitCollector;
  const collected: PixiHitArea[] = [];
  hitCollector = collected;
  try {
    build();
  } finally {
    hitCollector = previous;
  }
  return collected;
}

/**
 * Makes the rect (design pixels) run `action` when clicked. Pixi skins draw onto their own canvas, which never sees the
 * pointer, so the rect is handed to the player (`frame.hit`) instead of becoming an interactive Pixi node.
 */
export function addHitArea(x: number, y: number, w: number, h: number, cursor: string, action: () => void): void {
  hitCollector?.push({ x, y, w, h, cursor, action });
}
