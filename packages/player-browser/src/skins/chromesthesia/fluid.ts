/**
 * The current that everything on the screen floats in. One coarse grid of cells covers the stage: a note hit pushes it
 * outward, the select cursor drags it along, and a kick swells through it. Each cell keeps how far things there are
 * displaced from rest and how fast they move; displacement travels as a wave, springs back and dies out. The particles
 * sample the grid where they are drawn, so all of them, and the light in between, move as one body.
 *
 * The grid is small enough to step on the CPU in a fraction of a millisecond and has no dependency, so it can be tested.
 */

/** Floats a cell takes in {@link FluidField.cells}: displacement x and y (px), glow, and the glow's hue (0..1). */
export const FLUID_CHANNELS = 4;

/** Seconds of one integration step; a frame runs as many as fit in it. */
const STEP_SECONDS = 1 / 120;
/** Most steps a frame runs, so a stalled tab does not come back to a burst of work. */
const MAX_STEPS = 8;
/** How fast a ripple travels, px per second. */
const WAVE_SPEED = 430;
/** The pull back to rest, per second squared. */
const SPRING = 34;
/** How fast motion dies out, per second. */
const DAMPING = 3.4;
/** How long (s) a stirred place keeps glowing. */
const GLOW_SECONDS = 0.75;
/** How much of its neighbours' glow a cell takes on per second. */
const GLOW_SPREAD = 5;
/** Furthest a cell is displaced, px, so a storm of hits never tears the picture. */
const MAX_DISPLACEMENT = 46;
/** Most glow a cell holds. */
const MAX_GLOW = 2.5;
/** Below this the field counts as still and stops being stepped. */
const REST = 1e-3;

/** What a splash does to the field around a point. */
export interface Splash {
  x: number;
  y: number;
  /** How far it reaches, px. */
  radius: number;
  /** Speed (px/s) it pushes things away from the point with; negative draws it in. */
  push?: number;
  /** Speed (px/s) it carries things along with, like a hand moving through it. */
  dragX?: number;
  dragY?: number;
  /** Speed (px/s) it turns things round the point with, clockwise on screen. */
  swirl?: number;
  /** Light it leaves behind, and that light's place in the spectrum (0..1). */
  glow?: number;
  hue?: number;
}

/** The field at one point. */
export interface FluidSample {
  dx: number;
  dy: number;
  glow: number;
  hue: number;
}

export class FluidField {
  public readonly columns: number;
  public readonly rows: number;
  /** {@link FLUID_CHANNELS} floats per cell, row by row: what the particles read. */
  public readonly cells: Float32Array;
  private readonly velocities: Float32Array;
  private readonly scratch: Float32Array;
  private readonly glowScratch: Float32Array;
  private width = 1;
  private height = 1;
  private pending = 0;
  private moving = false;

  public constructor(columns = 64, rows = 36) {
    this.columns = columns;
    this.rows = rows;
    const count = columns * rows;
    this.cells = new Float32Array(count * FLUID_CHANNELS);
    this.velocities = new Float32Array(count * 2);
    this.scratch = new Float32Array(count * 2);
    this.glowScratch = new Float32Array(count);
  }

  /** Whether any of the field still moves or glows. */
  public get stirred(): boolean {
    return this.moving;
  }

  /** The size (px) of the stage the grid covers. Call before the first {@link splash}. */
  public resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
  }

  /** Stills the field at once. */
  public reset(): void {
    this.cells.fill(0);
    this.velocities.fill(0);
    this.pending = 0;
    this.moving = false;
  }

  public splash({ x, y, radius, push = 0, dragX = 0, dragY = 0, swirl = 0, glow = 0, hue = 0.7 }: Splash): void {
    if (!(radius > 0) || !Number.isFinite(x + y + push + dragX + dragY + swirl + glow)) return;
    const { columns, rows, cells, velocities } = this;
    const cellW = this.width / columns;
    const cellH = this.height / rows;
    // Three radii out the falloff has nothing left; a splash narrower than a cell still reaches the nearest ones.
    const reach = Math.max(radius, cellW * 0.8, cellH * 0.8);
    const fromColumn = Math.max(0, Math.floor((x - reach * 2.2) / cellW));
    const toColumn = Math.min(columns - 1, Math.ceil((x + reach * 2.2) / cellW));
    const fromRow = Math.max(0, Math.floor((y - reach * 2.2) / cellH));
    const toRow = Math.min(rows - 1, Math.ceil((y + reach * 2.2) / cellH));
    for (let row = fromRow; row <= toRow; row += 1) {
      const offsetY = ((row + 0.5) * cellH - y) / reach;
      for (let column = fromColumn; column <= toColumn; column += 1) {
        const offsetX = ((column + 0.5) * cellW - x) / reach;
        const squared = offsetX * offsetX + offsetY * offsetY;
        const falloff = Math.exp(-squared * 1.6);
        if (falloff < 0.004) continue;
        const index = row * columns + column;
        // The push peaks a little way out and is nothing at the point itself, where there is nowhere to go.
        velocities[index * 2]! += (offsetX * push - offsetY * swirl) * falloff * 1.6 + dragX * falloff;
        velocities[index * 2 + 1]! += (offsetY * push + offsetX * swirl) * falloff * 1.6 + dragY * falloff;
        if (glow > 0) {
          const at = index * FLUID_CHANNELS;
          const added = glow * falloff;
          const before = cells[at + 2]!;
          const after = Math.min(MAX_GLOW, before + added);
          cells[at + 2] = after;
          // The new light takes over the hue in proportion to how much of the glow it is.
          cells[at + 3] = cells[at + 3]! + (hue - cells[at + 3]!) * (added / Math.max(1e-6, before + added));
        }
      }
    }
    this.moving = true;
  }

  /** Moves the field on by `dt` seconds. */
  public step(dt: number): void {
    if (!this.moving || !(dt > 0)) return;
    this.pending = Math.min(this.pending + dt, STEP_SECONDS * MAX_STEPS);
    while (this.pending >= STEP_SECONDS) {
      this.pending -= STEP_SECONDS;
      this.advance(STEP_SECONDS);
    }
  }

  /** The field at (`x`, `y`), interpolated between the cells around it, into `out`. */
  public sample(x: number, y: number, out: FluidSample): FluidSample {
    const { columns, rows, cells } = this;
    const column = Math.max(0, Math.min(columns - 1.001, (x / this.width) * columns - 0.5));
    const row = Math.max(0, Math.min(rows - 1.001, (y / this.height) * rows - 0.5));
    const left = Math.floor(column);
    const top = Math.floor(row);
    const tx = column - left;
    const ty = row - top;
    const a = (top * columns + left) * FLUID_CHANNELS;
    const b = a + FLUID_CHANNELS;
    const c = a + columns * FLUID_CHANNELS;
    const d = c + FLUID_CHANNELS;
    const mix = (channel: number): number =>
      (cells[a + channel]! * (1 - tx) + cells[b + channel]! * tx) * (1 - ty) +
      (cells[c + channel]! * (1 - tx) + cells[d + channel]! * tx) * ty;
    out.dx = mix(0);
    out.dy = mix(1);
    out.glow = mix(2);
    out.hue = mix(3);
    return out;
  }

  private advance(dt: number): void {
    const { columns, rows, cells, velocities, scratch, glowScratch } = this;
    const cellW = this.width / columns;
    const cellH = this.height / rows;
    // The wave's share per axis, held under the limit past which the integration would blow up on a small cell.
    const waveX = Math.min(0.24 / (dt * dt), (WAVE_SPEED / cellW) ** 2);
    const waveY = Math.min(0.24 / (dt * dt), (WAVE_SPEED / cellH) ** 2);
    const keep = Math.exp(-DAMPING * dt);
    const glowKeep = Math.exp(-dt / GLOW_SECONDS);
    const spread = Math.min(0.24, GLOW_SPREAD * dt);
    let energy = 0;
    for (let row = 0; row < rows; row += 1) {
      const up = row > 0 ? -columns : 0;
      const down = row < rows - 1 ? columns : 0;
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;
        const left = column > 0 ? -1 : 0;
        const right = column < columns - 1 ? 1 : 0;
        const at = index * FLUID_CHANNELS;
        for (let axis = 0; axis < 2; axis += 1) {
          const here = cells[at + axis]!;
          const across =
            cells[(index + left) * FLUID_CHANNELS + axis]! + cells[(index + right) * FLUID_CHANNELS + axis]! - 2 * here;
          const along =
            cells[(index + up) * FLUID_CHANNELS + axis]! + cells[(index + down) * FLUID_CHANNELS + axis]! - 2 * here;
          scratch[index * 2 + axis] = across * waveX + along * waveY - SPRING * here;
        }
        const glow = cells[at + 2]!;
        glowScratch[index] =
          glow +
          spread *
            0.25 *
            (cells[(index + left) * FLUID_CHANNELS + 2]! +
              cells[(index + right) * FLUID_CHANNELS + 2]! +
              cells[(index + up) * FLUID_CHANNELS + 2]! +
              cells[(index + down) * FLUID_CHANNELS + 2]! -
              4 * glow);
      }
    }
    for (let index = 0; index < columns * rows; index += 1) {
      const at = index * FLUID_CHANNELS;
      const vx = (velocities[index * 2]! + scratch[index * 2]! * dt) * keep;
      const vy = (velocities[index * 2 + 1]! + scratch[index * 2 + 1]! * dt) * keep;
      velocities[index * 2] = vx;
      velocities[index * 2 + 1] = vy;
      cells[at] = clampReach(cells[at]! + vx * dt);
      cells[at + 1] = clampReach(cells[at + 1]! + vy * dt);
      const glow = glowScratch[index]! * glowKeep;
      cells[at + 2] = glow;
      energy = Math.max(
        energy,
        Math.abs(cells[at]!),
        Math.abs(cells[at + 1]!),
        glow,
        (Math.abs(vx) + Math.abs(vy)) / 60,
      );
    }
    if (energy < REST) this.reset();
  }
}

function clampReach(value: number): number {
  return Math.max(-MAX_DISPLACEMENT, Math.min(MAX_DISPLACEMENT, value));
}

const FLOAT_VIEW = new Float32Array(1);
const WORD_VIEW = new Uint32Array(FLOAT_VIEW.buffer);

/** `value` as the bits of a 16-bit float, rounded to nearest: what an `rgba16float` texture is filled with. */
export function toHalfFloat(value: number): number {
  FLOAT_VIEW[0] = value;
  const bits = WORD_VIEW[0]!;
  const sign = (bits >>> 16) & 0x8000;
  const exponent = ((bits >>> 23) & 0xff) - 112;
  const mantissa = bits & 0x7fffff;
  if (exponent <= 0) {
    // Too small for a normal half: a subnormal one, or zero.
    if (exponent < -10) return sign;
    const shifted = (mantissa | 0x800000) >>> (1 - exponent);
    return sign | ((shifted + 0x1000) >>> 13);
  }
  if (exponent >= 31) return sign | 0x7c00 | (exponent === 143 && mantissa ? 0x200 : 0);
  // Rounding up may carry into the exponent, which is the right answer.
  return sign | (((exponent << 10) | (mantissa >>> 13)) + ((mantissa >>> 12) & 1));
}

/** Writes `source` into `target` as 16-bit floats. */
export function packHalfFloats(source: Float32Array, target: Uint16Array): void {
  for (let index = 0; index < source.length; index += 1) target[index] = toHalfFloat(source[index]!);
}
