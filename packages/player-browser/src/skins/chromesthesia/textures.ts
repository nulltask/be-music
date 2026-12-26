import { fillButtonNote, fillRoundBar, type BeMusicButtonColor } from '@be-music/player-skin-sdk';
import { Texture, type Graphics } from 'pixi.js';
import { textResolution } from '../pixi-kit/index.ts';
import { mixLight } from './color.ts';
import { VOID, type LaneLight } from './style.ts';

/**
 * Chromesthesia's few textures, painted once on a 2D canvas: the shapes a hit is made of, and the notes. Every shape has
 * a clean edge but {@link glowTexture}, for the light of a held note.
 * Where there is no canvas (tests, benchmarks) each falls back to Pixi's 1x1 white.
 */

const PAINTED = new Map<string, Texture>();

/** Draws `texture` in `tint` over the rect, inside `graphics`: it batches with the shapes round it. */
export function quad(
  graphics: Graphics,
  texture: Texture,
  tint: number,
  alpha: number,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (alpha <= 0 || w <= 0 || h <= 0) return;
  graphics.setFillStyle({ alpha }).texture(texture, tint, x, y, w, h);
}

/** A white texture whose opacity at (`u`, `v`), both -1..1, is `opacity`. */
function paint(name: string, width: number, height: number, opacity: (u: number, v: number) => number): Texture {
  const cached = PAINTED.get(name);
  if (cached) return cached;
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Texture.WHITE;
  const image = context.createImageData(width, height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const alpha = opacity(((column + 0.5) / width) * 2 - 1, ((row + 0.5) / height) * 2 - 1);
      const at = (row * width + column) * 4;
      image.data.fill(255, at, at + 3);
      image.data[at + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }
  context.putImageData(image, 0, 0);
  const texture = Texture.from(canvas);
  PAINTED.set(name, texture);
  return texture;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** A point: a disc with a clean edge. */
export function dotTexture(): Texture {
  return paint('dot', 24, 24, (u, v) => clamp01((0.94 - Math.hypot(u, v)) * 9));
}

/** A spark in flight to the right: pointed at its tail, thickest and brightest just behind its head. */
export function needleTexture(): Texture {
  return paint('needle', 128, 16, (u, v) => {
    const along = (u + 1) / 2;
    const nose = Math.sqrt(1 - clamp01((along - 0.9) / 0.1) ** 2);
    return clamp01((0.92 * along * nose - Math.abs(v)) * 6) * (0.3 + 0.7 * along);
  });
}

/** A cut of light: a long lens, pointed at both ends. */
export function bladeTexture(): Texture {
  return paint('blade', 256, 16, (u, v) => clamp01(((1 - Math.abs(u)) ** 1.3 - Math.abs(v)) * 6));
}

/** The beat rising from the line: the same all the way across, fading only upward. */
export function riseTexture(): Texture {
  return paint('rise', 4, 64, (_u, v) => ((v + 1) / 2) ** 1.8);
}

/** Light spilling to the right from an edge, gone at the far end. */
export function spillTexture(): Texture {
  return paint(
    'spill',
    64,
    4,
    (u) => (0.75 * Math.exp((-1 - u) * 5) + 0.25 * Math.exp((-1 - u) * 1.4)) * (1 - u) * 0.5,
  );
}

/** The opacity of {@link glowTexture} from its middle to its rim, as `[distance, opacity]`. */
const GLOW_FALLOFF = [
  [0, 1],
  [0.24, 0.95],
  [0.42, 0.5],
  [0.7, 0.12],
  [1, 0],
] as const;

/** A light: a hot, wide core, so a small one still reads as a spark, falling off into a soft halo. */
export function glowTexture(): Texture {
  return paint('glow', 64, 64, (u, v) => {
    const distance = Math.hypot(u, v);
    const next = GLOW_FALLOFF.findIndex(([at]) => at >= distance);
    if (next < 0) return 0;
    if (next === 0) return 1;
    const [near, nearOpacity] = GLOW_FALLOFF[next - 1]!;
    const [far, farOpacity] = GLOW_FALLOFF[next]!;
    return nearOpacity + ((farOpacity - nearOpacity) * (distance - near)) / (far - near);
  });
}

/** Room (px) a note's texture leaves round the note for its rim. */
export const NOTE_PAD = 2;

/** What a note texture shows. */
export type NoteLook = 'note' | 'tail' | 'mine';

const NOTES = new Map<string, Texture>();
/** Layouts use a handful of sizes; a window dragged through many forgets the oldest. */
const NOTE_LIMIT = 96;

/**
 * A note `w` by `h` px, painted at the display's own density: a solid, square-cornered bar with light falling on it from
 * above and a dark rim that lifts it off a lit lane. As a texture it moves by fractions of a pixel, which a filled
 * rectangle cannot, so slow notes glide instead of stepping. Draw it {@link NOTE_PAD} px larger on every side.
 */
export function noteTexture(light: LaneLight, w: number, h: number, look: NoteLook): Texture {
  return paintedNote(`${look}|${light.body}`, w, h, (context) => paintNote(context, light, w, h, look));
}

/**
 * A 9 KEY note `w` by `h` px, painted like {@link noteTexture}: the round, glossy bar in its button's colour, with the
 * same dark rim. Being one texture, it fades as a whole.
 */
export function buttonNoteTexture(button: BeMusicButtonColor, w: number, h: number): Texture {
  return paintedNote(button, w, h, (context) => {
    context.fillStyle = css(VOID, 0.95);
    fillRoundBar(context, -1, -1, w + 2, h + 2);
    fillButtonNote(context, button, 0, w, h / 2, h);
  });
}

function paintedNote(
  look: string,
  w: number,
  h: number,
  paintOn: (context: CanvasRenderingContext2D) => void,
): Texture {
  const resolution = Math.max(1, textResolution());
  const key = `${look}|${w.toFixed(2)}|${h}|${resolution.toFixed(3)}`;
  const cached = NOTES.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((w + NOTE_PAD * 2) * resolution));
  canvas.height = Math.max(1, Math.round((h + NOTE_PAD * 2) * resolution));
  const context = canvas.getContext('2d');
  if (!context) return Texture.WHITE;
  context.scale(canvas.width / (w + NOTE_PAD * 2), canvas.height / (h + NOTE_PAD * 2));
  context.translate(NOTE_PAD, NOTE_PAD);
  paintOn(context);
  const texture = Texture.from(canvas);
  if (NOTES.size >= NOTE_LIMIT) NOTES.delete(NOTES.keys().next().value!);
  NOTES.set(key, texture);
  return texture;
}

const css = (color: number, alpha = 1): string =>
  `rgba(${(color >> 16) & 0xff},${(color >> 8) & 0xff},${color & 0xff},${alpha})`;

function paintNote(context: CanvasRenderingContext2D, light: LaneLight, w: number, h: number, look: NoteLook): void {
  context.fillStyle = css(VOID, 0.95);
  context.fillRect(-0.8, -0.8, w + 1.6, h + 1.6);
  const body = context.createLinearGradient(0, 0, 0, h);
  if (look === 'mine') {
    // Dark at heart and hot at the rim: a note turned inside out.
    body.addColorStop(0, css(0xff5a6c));
    body.addColorStop(0.35, css(0x8c1024));
    body.addColorStop(0.7, css(0x8c1024));
    body.addColorStop(1, css(0xe0283f));
  } else {
    body.addColorStop(0, css(mixLight(light.body, 0xffffff, 0.75)));
    body.addColorStop(0.42, css(light.body));
    body.addColorStop(1, css(mixLight(light.body, light.glow, 0.45)));
  }
  context.fillStyle = body;
  context.fillRect(0, 0, w, h);
  // Light from above along the top edge, and a little returned from below.
  context.fillStyle = css(0xffffff, look === 'mine' ? 0.35 : 0.85);
  context.fillRect(0, 0, w, Math.min(1, h * 0.2));
  context.fillStyle = css(0xffffff, 0.22);
  context.fillRect(0, h - 0.6, w, 0.6);
}
