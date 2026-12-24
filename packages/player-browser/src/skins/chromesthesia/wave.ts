/**
 * The swell that runs along the judgement line: a row of columns that a hit knocks down and that then rock, pass the
 * motion on to their neighbours and settle. The line the player reads stays where it is; the wave is the light that
 * moves around it.
 */

/** Seconds of one integration step. */
const STEP_SECONDS = 1 / 120;
const MAX_STEPS = 8;
/** How strongly a column pulls on its neighbours, per second squared. */
const TENSION = 5200;
/** The pull back to level, per second squared. */
const SPRING = 210;
const DAMPING = 5.2;
/** Furthest the wave rises or dips, px. */
const MAX_HEIGHT = 6;
const REST = 0.01;

export class LineWave {
  /** Each column's height above the line, px (up is positive). */
  public readonly heights: Float32Array;
  private readonly speeds: Float32Array;
  private pending = 0;
  private moving = false;

  public constructor(columns = 48) {
    this.heights = new Float32Array(columns);
    this.speeds = new Float32Array(columns);
  }

  public get still(): boolean {
    return !this.moving;
  }

  /**
   * A hit at `at` (0..1 along the line) as wide as `width` (0..1): the wave under it is knocked down at `speed` px per
   * second, and pushed up beside it, as much of it rising as sinks.
   */
  public hit(at: number, width: number, speed: number): void {
    const { heights, speeds } = this;
    const reach = Math.max(width, 1.5 / heights.length);
    let sunk = 0;
    for (let index = 0; index < heights.length; index += 1) {
      const offset = ((index + 0.5) / heights.length - at) / reach;
      // A dip with a raised lip on both sides.
      const push = (1 - 1.7 * offset * offset) * Math.exp(-offset * offset * 1.7) * speed;
      speeds[index]! -= push;
      sunk -= push;
    }
    // Whatever the edges cut off is spread over the whole line, so it never rises or sinks as a body.
    const correction = sunk / heights.length;
    for (let index = 0; index < heights.length; index += 1) speeds[index]! -= correction;
    this.moving = true;
  }

  public step(dt: number): void {
    if (!this.moving || !(dt > 0)) return;
    this.pending = Math.min(this.pending + dt, STEP_SECONDS * MAX_STEPS);
    while (this.pending >= STEP_SECONDS) {
      this.pending -= STEP_SECONDS;
      this.advance();
    }
  }

  /** The wave's height at `at` (0..1 along it), px above the line. */
  public heightAt(at: number): number {
    const { heights } = this;
    const position = Math.max(0, Math.min(heights.length - 1, at * heights.length - 0.5));
    const left = Math.floor(position);
    const right = Math.min(heights.length - 1, left + 1);
    return heights[left]! + (heights[right]! - heights[left]!) * (position - left);
  }

  private advance(): void {
    const { heights, speeds } = this;
    const keep = Math.exp(-DAMPING * STEP_SECONDS);
    for (let index = 0; index < heights.length; index += 1) {
      const here = heights[index]!;
      const left = heights[Math.max(0, index - 1)]!;
      const right = heights[Math.min(heights.length - 1, index + 1)]!;
      speeds[index] = (speeds[index]! + ((left + right - 2 * here) * TENSION - here * SPRING) * STEP_SECONDS) * keep;
    }
    let energy = 0;
    for (let index = 0; index < heights.length; index += 1) {
      const height = heights[index]! + speeds[index]! * STEP_SECONDS;
      heights[index] = Math.max(-MAX_HEIGHT, Math.min(MAX_HEIGHT, height));
      energy = Math.max(energy, Math.abs(height), Math.abs(speeds[index]!) / 60);
    }
    if (energy < REST) {
      heights.fill(0);
      speeds.fill(0);
      this.moving = false;
    }
  }
}
