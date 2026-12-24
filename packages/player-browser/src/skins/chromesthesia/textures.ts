import { Texture, type Graphics } from 'pixi.js';
import { textResolution } from '../pixi-kit/index.ts';
import { mixLight } from './color.ts';
import { VOID, type LaneLight } from './style.ts';

/**
 * Chromesthesia's few textures, painted once on a 2D canvas: the points of light everything is made of, and the notes.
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

const bell = (value: number, width: number): number => Math.exp(-((value / width) ** 2));
/** 1 inside, easing to 0 at the texture's edge, so no quad ever shows its corners. */
const vignette = (radius: number): number => {
  const t = Math.max(0, Math.min(1, (1 - radius) / 0.3));
  return t * t * (3 - 2 * t);
};

/** A point of light: a small hard heart in a wide, faint bloom, the way a lens sees something bright. */
export function lightTexture(): Texture {
  return paint('light', 64, 64, (u, v) => {
    const radius = Math.hypot(u, v);
    return (0.72 * bell(radius, 0.2) + 0.26 * bell(radius, 0.42) + 0.1 * bell(radius, 0.75)) * vignette(radius);
  });
}

/** A bright star: the point of light with four fine rays. */
export function starTexture(): Texture {
  return paint('star', 96, 96, (u, v) => {
    const radius = Math.hypot(u, v);
    const rays = bell(u, 0.022) * bell(v, 0.42) + bell(v, 0.022) * bell(u, 0.42);
    return (0.85 * bell(radius, 0.12) + 0.2 * bell(radius, 0.3) + 0.55 * rays) * vignette(radius);
  });
}

/** The front of a burst: sharp ahead, and trailing off toward the middle it came from. */
export function ringTexture(): Texture {
  return paint('ring', 192, 192, (u, v) => {
    const radius = Math.hypot(u, v);
    const ahead = radius - 0.9;
    return ahead > 0 ? bell(ahead, 0.025) : bell(ahead, 0.035) * 0.6 + bell(ahead, 0.22) * 0.25;
  });
}

/** A shaft of light standing on the judgement line: bright at its foot, soft at its sides, gone at its top. */
export function shaftTexture(): Texture {
  return paint('shaft', 32, 128, (u, v) => {
    const height = (v + 1) / 2;
    const side = 1 - 0.45 * u ** 4;
    return side * (0.62 * height ** 2.6 + 0.38 * height ** 9);
  });
}

/** The foot of a beam: a glow lying along the line, soft upward and at both ends. */
export function poolTexture(): Texture {
  return paint('pool', 64, 32, (u, v) => bell(1 - v, 0.75) * (1 - u ** 6));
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

/** Room (px) a note's texture leaves round the note for its glow. */
export const NOTE_PAD = 5;

/** What a note texture shows. */
export type NoteLook = 'note' | 'tail' | 'mine';

const NOTES = new Map<string, Texture>();
/** Layouts use a handful of sizes; a window dragged through many forgets the oldest. */
const NOTE_LIMIT = 96;

/**
 * A note `w` by `h` px, painted at the display's own density: a solid, square-cornered bar with light falling on it from
 * above, a dark rim that lifts it off a lit lane, and a faint glow around it. As a texture it moves by fractions of a pixel, which a
 * filled rectangle cannot, so slow notes glide instead of stepping. Draw it {@link NOTE_PAD} px larger on every side.
 */
export function noteTexture(light: LaneLight, w: number, h: number, look: NoteLook): Texture {
  const resolution = Math.max(1, textResolution());
  const key = `${look}|${light.body}|${w.toFixed(2)}|${h}|${resolution.toFixed(3)}`;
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
  paintNote(context, light, w, h, look, resolution);
  const texture = Texture.from(canvas);
  if (NOTES.size >= NOTE_LIMIT) NOTES.delete(NOTES.keys().next().value!);
  NOTES.set(key, texture);
  return texture;
}

const css = (color: number, alpha = 1): string =>
  `rgba(${(color >> 16) & 0xff},${(color >> 8) & 0xff},${color & 0xff},${alpha})`;

function paintNote(
  context: CanvasRenderingContext2D,
  light: LaneLight,
  w: number,
  h: number,
  look: NoteLook,
  resolution: number,
): void {
  // The glow, cast by the note's own shape.
  context.save();
  context.shadowColor = css(look === 'mine' ? 0xff2440 : light.glow, look === 'tail' ? 0.4 : 0.85);
  context.shadowBlur = 4.2 * resolution;
  context.fillStyle = css(VOID, 0.95);
  context.fillRect(-0.8, -0.8, w + 1.6, h + 1.6);
  context.restore();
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

const RIBBONS = new Map<string, Texture>();

/**
 * The body of a long note, seen across: a sheet of its light, brightest at its two edges. It is the same all the way
 * along, so one row of pixels stretches to any length.
 */
export function ribbonTexture(color: number): Texture {
  const cached = RIBBONS.get(String(color));
  if (cached) return cached;
  if (typeof document === 'undefined') return Texture.WHITE;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 4;
  const context = canvas.getContext('2d');
  if (!context) return Texture.WHITE;
  const across = context.createLinearGradient(0, 0, canvas.width, 0);
  for (const [at, alpha, white] of [
    [0, 0.0, 0],
    [0.035, 0.85, 0.25],
    [0.09, 0.4, 0],
    [0.3, 0.2, 0],
    [0.5, 0.26, 0],
    [0.7, 0.2, 0],
    [0.91, 0.4, 0],
    [0.965, 0.85, 0.25],
    [1, 0.0, 0],
  ] as const) {
    across.addColorStop(at, css(mixLight(color, 0xffffff, white), alpha));
  }
  context.fillStyle = across;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = Texture.from(canvas);
  if (RIBBONS.size >= 32) RIBBONS.delete(RIBBONS.keys().next().value!);
  RIBBONS.set(String(color), texture);
  return texture;
}
