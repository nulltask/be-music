/**
 * What a click on a bar of the beatoraja select view's list, and the mouse wheel over it, ask for.
 *
 * As in beatoraja (`BarRenderer.mousePressed`), a click opens the bar it hits at once and any other mouse button closes
 * the folder. beatoraja starts the chart under the cursor when another chart's bar is clicked; here the bar clicked
 * comes under the cursor and starts. A finger, which cannot scroll by a wheel or tell two buttons apart, moves the
 * cursor onto another bar first and opens the focused one.
 */

import type { SelectIntent } from '../../types.ts';
import { isWheelNotch, stepWheelScroll } from '../../shared/touch-scroll.ts';

/** How far (CSS pixels) a trackpad scrolls per bar. */
const WHEEL_PIXELS_PER_BAR = 30;

/** The pointer that tapped a bar, as its event tells. */
export interface BeatorajaBarPointer {
  readonly button: number;
  readonly pointerType: string;
}

/** The intents of a tap on the bar `delta` bars after the one under the cursor. */
export function resolveBeatorajaBarTap(
  { button, pointerType }: BeatorajaBarPointer,
  delta: number,
): readonly SelectIntent[] {
  if (button !== 0) return [{ type: 'browse', command: { type: 'close' } }];
  const move: SelectIntent = { type: 'browse', command: { type: 'move', delta } };
  if (delta === 0) return [{ type: 'activate' }];
  return pointerType === 'mouse' ? [move, { type: 'activate' }] : [move];
}

/** The bars a wheel moves the cursor by: one a notch, or by the distance a trackpad travels. */
export class BeatorajaListWheel {
  private carry = 0;

  public step(event: Pick<WheelEvent, 'deltaMode' | 'deltaY'> & { readonly wheelDeltaY?: number }): number {
    if (event.deltaY === 0) return 0;
    if (isWheelNotch(event)) {
      this.carry = 0;
      return Math.sign(event.deltaY);
    }
    const { steps, carry } = stepWheelScroll(this.carry, event.deltaY, WHEEL_PIXELS_PER_BAR);
    this.carry = carry;
    return steps;
  }
}
