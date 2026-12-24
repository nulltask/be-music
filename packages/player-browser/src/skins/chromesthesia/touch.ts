import { Graphics } from 'pixi.js';
import { addHitArea } from '../pixi-kit/index.ts';
import type { FluidField } from './fluid.ts';
import type { FieldRect } from './light-field.ts';
import { TOUCH_FEEL, springAtRest, stepSpring, type Spring } from './spring.ts';

interface Control extends FieldRect {
  readonly id: string;
  readonly color: number;
}

/** How far a control has lit up under the pointer, and how far it is pressed in. */
interface Feel {
  readonly hover: Spring;
  readonly press: Spring;
}

/** The speed a click leaves a control's press with: it dips, comes back past its place once, and settles. */
const PRESS_KICK = 62;

/**
 * Everything on a screen that answers a pointer. A control lights up as the pointer comes over it, gives way when it is
 * clicked and springs back, and its click runs through the current behind it. How far each has come is kept by name, so
 * it carries on through a rebuild.
 */
export class TouchSurface {
  /** The light of the controls, over the screen. */
  public readonly view = new Graphics();
  private controls: Control[] = [];
  private readonly feels = new Map<string, Feel>();
  private pointer: { x: number; y: number } | undefined;
  private drawn = false;
  private clicked: FieldRect[] = [];

  public constructor() {
    this.view.blendMode = 'add';
    this.view.label = 'chromesthesia/touch';
  }

  /** Forgets the last rebuild's controls, not what they felt. */
  public reset(): void {
    this.controls = [];
  }

  /** Lights `rect` as a control called `id` without a hit area of its own. */
  public watch(id: string, { x, y, w, h }: FieldRect, color: number): void {
    this.controls.push({ id, color, x, y, w, h });
  }

  /** Makes `rect` a control called `id`: declares its hit area, `margin` px larger on every side, and lights it. */
  public add(
    id: string,
    rect: FieldRect,
    color: number,
    action: () => void,
    { cursor = 'pointer', margin = 0 }: { cursor?: string; margin?: number } = {},
  ): void {
    this.watch(id, rect, color);
    addHitArea(rect.x - margin, rect.y - margin, rect.w + margin * 2, rect.h + margin * 2, cursor, () => {
      this.feelOf(id).press.velocity = PRESS_KICK;
      this.clicked.push(rect);
      action();
    });
  }

  /**
   * Moves everything on by `dt` s with the pointer at `pointer`, and lets the pointer and the clicks stir `fluid`.
   * `amount` is the effects level: with none, controls light up at once and nothing stirs.
   */
  public step(
    pointer: { x: number; y: number } | undefined,
    dt: number,
    fluid: FluidField,
    hue: number,
    amount: number,
  ): void {
    if (amount > 0) this.stir(pointer, dt, fluid, hue, amount);
    this.pointer = pointer;
    this.clicked = [];
    let lit = false;
    const { view } = this;
    if (this.drawn) view.clear();
    for (const { id, x, y, w, h, color } of this.controls) {
      const over = pointer !== undefined && pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h;
      const known = this.feels.get(id);
      if (!over && known === undefined) continue;
      const { hover, press } = known ?? this.feelOf(id);
      if (amount > 0) {
        stepSpring(hover, over ? 1 : 0, dt, TOUCH_FEEL);
        stepSpring(press, 0, dt, TOUCH_FEEL);
      } else {
        Object.assign(hover, { value: over ? 1 : 0, velocity: 0 });
        Object.assign(press, { value: 0, velocity: 0 });
      }
      if (!over && springAtRest(hover, 0, 0.01) && springAtRest(press, 0, 0.01)) {
        this.feels.delete(id);
        continue;
      }
      lit = true;
      const light = Math.max(0, Math.min(1.2, hover.value));
      const dip = Math.max(-0.4, Math.min(1, press.value));
      const inset = dip * 2.5;
      view.rect(x + inset, y + inset, w - inset * 2, h - inset * 2);
      view.fill({ color, alpha: 0.1 * light + 0.45 * Math.max(0, dip) });
      view.rect(x + inset, y + inset, w - inset * 2, h - inset * 2);
      view.stroke({ color, width: 1, alpha: Math.min(1, 0.75 * light + Math.max(0, dip)), alignment: 1 });
    }
    this.drawn = lit;
  }

  private stir(
    pointer: { x: number; y: number } | undefined,
    dt: number,
    fluid: FluidField,
    hue: number,
    amount: number,
  ): void {
    for (const { x, y, w, h } of this.clicked) {
      const reach = Math.max(36, Math.min(90, w * 0.6));
      fluid.splash({ x: x + w / 2, y: y + h / 2, radius: reach, push: 620 * amount, glow: amount, hue });
    }
    const last = this.pointer;
    if (pointer === undefined || last === undefined || !(dt > 0)) return;
    const vx = (pointer.x - last.x) / dt;
    const vy = (pointer.y - last.y) / dt;
    const speed = Math.hypot(vx, vy);
    if (speed < 20) return;
    // A hand through the current: it carries along what it passes, however fast it goes.
    const drag = Math.min(1, 520 / speed) * 0.42 * amount;
    fluid.splash({
      x: pointer.x,
      y: pointer.y,
      radius: 30,
      dragX: vx * drag,
      dragY: vy * drag,
      glow: Math.min(0.22, speed / 4200) * amount,
      hue,
    });
  }

  private feelOf(id: string): Feel {
    let feel = this.feels.get(id);
    if (!feel) {
      feel = { hover: { value: 0, velocity: 0 }, press: { value: 0, velocity: 0 } };
      this.feels.set(id, feel);
    }
    return feel;
  }
}
