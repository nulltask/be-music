import { Graphics } from 'pixi.js';
import type { FluidField } from './fluid.ts';
import type { FieldRect } from './light-field.ts';
import { CURSOR_FEEL, springAtRest, stepSpring, type Spring } from './spring.ts';
import { STAR } from './style.ts';
import { quad, spillTexture } from './textures.ts';

/** How far the cursor reaches past the bar it is on, to the left, px. */
const REACH = 7;
/** How far it trails behind itself per px/s of its speed, and the longest it gets, px. */
const TRAIL = 0.022;
const MAX_TRAIL = 26;
/** The speed (px/s) a step gives it when the list moves under it instead. */
const NUDGE = 300;

/** Where the cursor is and how far it is stretched, as a rectangle: longer the faster it goes, narrowed by as much. */
export function cursorShape(target: FieldRect, y: number, velocity: number): FieldRect {
  const trail = Math.max(-MAX_TRAIL, Math.min(MAX_TRAIL, velocity * TRAIL));
  const thin = Math.abs(trail) * 0.16;
  return {
    x: target.x - REACH + thin,
    y: Math.min(y, y - trail),
    w: target.w + REACH - thin * 2,
    h: target.h + Math.abs(trail),
  };
}

/**
 * The cursor of the list: a slab of light with some weight to it. It springs from bar to bar, drawn out behind itself on
 * the way, and pushes the current along as it passes.
 */
export class SelectCursor {
  /** Light added over the bars, so the type under it stays as bright as it was. */
  public readonly view = new Graphics();
  private readonly y: Spring = { value: 0, velocity: 0 };
  /** 0 when it has just come to a new list, 1 at its full width. */
  private readonly width: Spring = { value: 0, velocity: 0 };
  private index: number | undefined;
  private list: unknown;
  private target: FieldRect | undefined;
  private pushed = 0;

  public constructor() {
    this.view.blendMode = 'add';
    this.view.label = 'chromesthesia/cursor';
  }

  /**
   * Sends the cursor to `target`, the bar of entry `index` of `list`; nowhere without one. A step that leaves it in place
   * (the list moved under it) nudges it the way the player went.
   */
  public moveTo(target: FieldRect | undefined, index: number, list: unknown): void {
    if (target !== undefined) {
      if (this.list !== list || this.target === undefined) {
        this.y.value = target.y;
        this.y.velocity = 0;
        this.width.value = 0.72;
        this.width.velocity = 0;
      } else if (this.index !== undefined && index !== this.index) {
        const way = Math.sign(index - this.index);
        if (Math.abs(target.y - this.target.y) < 2) this.y.velocity += way * NUDGE;
        this.pushed += way;
      }
      this.index = index;
      this.list = list;
    }
    this.target = target;
  }

  /** Moves the cursor on by `dt` s; `amount` is the effects level, 0 for no motion. `color` is its light. */
  public step(dt: number, fluid: FluidField, amount: number, color: number, hue: number, pulse: number): void {
    const { view, target } = this;
    view.clear();
    if (target === undefined) return;
    if (amount > 0) {
      stepSpring(this.y, target.y, dt, CURSOR_FEEL);
      stepSpring(this.width, 1, dt, CURSOR_FEEL);
    } else {
      this.y.value = target.y;
      this.y.velocity = 0;
      this.width.value = 1;
    }
    if (this.pushed !== 0 && amount > 0) {
      const dragY = Math.sign(this.pushed) * 520 * amount;
      // Along the whole bar, strongest at its head.
      for (const [along, force] of [
        [0, 1],
        [0.35, 0.7],
        [0.7, 0.5],
      ] as const) {
        fluid.splash({
          x: target.x + target.w * along,
          y: this.y.value + target.h / 2,
          radius: 46,
          dragY: dragY * force,
          push: 120 * force * amount,
          glow: 0.5 * force * amount,
          hue,
        });
      }
    }
    this.pushed = 0;
    const moving = !springAtRest(this.y, target.y);
    const shape = cursorShape(target, this.y.value, moving ? this.y.velocity * amount : 0);
    const w = shape.w * this.width.value;
    const { x, y, h } = shape;
    view.rect(x, y, w, h).fill({ color, alpha: 0.2 });
    quad(view, spillTexture(), color, 0.55 + 0.25 * pulse, x, y, w * 0.6, h);
    // A solid head outside the bar, clear of its lamp, and a thread along the top and the foot.
    view.rect(x, y, 4, h).fill({ color: STAR, alpha: 0.95 });
    view.rect(x + 4, y, w - 4, 1).fill({ color, alpha: 0.85 });
    view.rect(x + 4, y + h - 1, w - 4, 1).fill({ color, alpha: 0.85 });
    view.rect(x + w - 2, y, 2, h).fill({ color, alpha: 0.85 });
  }
}
