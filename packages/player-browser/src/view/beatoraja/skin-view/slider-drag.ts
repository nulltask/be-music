/**
 * Dragging a `slider[]` of a beatoraja skin: where its track is, what a point on it sets, and the pointer events that
 * set it (`SkinSlider.mousePressed`, `Skin.mousePressed` and `Skin.mouseDragged`).
 */

import type { BeatorajaFloatPropertyRef, BeatorajaSliderElement } from '@be-music/skin-beatoraja';
import { Container, type FederatedPointerEvent } from 'pixi.js';

/** A slider's rect at the value 0, on the skin's canvas with `y` downward. */
export interface BeatorajaSliderHome {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Sets what a slider's `writer` names to `value`, from 0 to 1. */
export type BeatorajaSliderWrite = (writer: BeatorajaFloatPropertyRef, value: number) => void;

/**
 * The rates a drag can set in Be-Music: the place in the select list (1) and the volumes (17 to 19). beatoraja also
 * sets the place in the skin select's list (7), a ranking's (8), the practice menu's (27), and its equalizer's (10 to
 * 16) and effects' (20 to 25); Be-Music has none of them, so their sliders only show.
 */
export const BEATORAJA_SETTABLE_RATES: ReadonlySet<number> = new Set([1, 17, 18, 19]);

/**
 * What a pointer at (`x`, `y`) sets a slider to, or `undefined` beside its track. The track is as wide as the slider
 * and runs from the rect's own lower or left edge along the slider's range, whatever the slider shows now; within a
 * pixel of either end counts as the end.
 */
export function beatorajaSliderValueAt(
  slider: Pick<BeatorajaSliderElement, 'angle' | 'range'>,
  home: BeatorajaSliderHome,
  x: number,
  y: number,
): number | undefined {
  const range = Math.trunc(slider.range);
  const isVertical = slider.angle === 'up' || slider.angle === 'down';
  const start = isVertical ? home.y + home.height : home.x;
  const isForward = slider.angle === 'right' || slider.angle === 'down';
  const travel = ((isVertical ? y : x) - start) * (isForward ? 1 : -1);
  const across = isVertical ? x - home.x : y - home.y;
  if (travel < 0 || travel > range || across < 0 || across > (isVertical ? home.width : home.height)) return undefined;
  if (travel < 1) return 0;
  return range - travel < 1 ? 1 : travel / range;
}

/** The part of a slider the pointer takes hold of: an empty container over its track, shown while the slider is. */
export class BeatorajaSliderTrack extends Container {
  private readonly slider: Pick<BeatorajaSliderElement, 'angle' | 'range'>;
  private home: BeatorajaSliderHome = { x: 0, y: 0, width: 0, height: 0 };

  /** `write` gets each value the pointer sets: on a press, and as it moves over the track with a button held. */
  public constructor(slider: Pick<BeatorajaSliderElement, 'angle' | 'range'>, write: (value: number) => void) {
    super({ eventMode: 'static', cursor: 'pointer', visible: false });
    this.slider = slider;
    this.hitArea = { contains: (x, y) => this.valueAt(x, y) !== undefined };
    const set = (event: FederatedPointerEvent): void => {
      const { x, y } = event.getLocalPosition(this);
      const value = this.valueAt(x, y);
      if (value !== undefined) write(value);
    };
    this.on('pointerdown', set);
    // As in beatoraja, a drag that started elsewhere moves the slider it comes over, and one that leaves lets go of it.
    this.on('pointermove', (event) => {
      if (event.buttons !== 0) set(event);
    });
  }

  /** Puts the track where the slider is this frame, or takes it away with the slider. */
  public place(home: BeatorajaSliderHome | undefined): void {
    this.visible = home !== undefined;
    if (home !== undefined) this.home = { x: home.x, y: home.y, width: home.width, height: home.height };
  }

  private valueAt(x: number, y: number): number | undefined {
    return beatorajaSliderValueAt(this.slider, this.home, x, y);
  }
}
