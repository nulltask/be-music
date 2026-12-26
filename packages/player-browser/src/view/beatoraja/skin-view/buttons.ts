import type { BeatorajaImageElement, BeatorajaLuaFunctionValue } from '@be-music/skin-beatoraja';
import type { FederatedPointerEvent, Sprite } from 'pixi.js';

/** The modifier keys of a click on a skin's button. Shift steps a setting back. */
export interface BeatorajaButtonModifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

/** Runs a button's `act`: an event id, or a Lua function. */
export type BeatorajaButtonPress = (
  act: number | BeatorajaLuaFunctionValue,
  modifiers: BeatorajaButtonModifiers,
) => void;

/**
 * Makes the sprite of an `image[]` or `imageset[]` entry with an `act` a button. A click steps the setting the way the
 * entry's `click` and the mouse button say. Shift turns it round, for a pointer without a right button.
 */
export function bindBeatorajaButton(
  sprite: Sprite,
  element: Pick<BeatorajaImageElement, 'act' | 'actFunction' | 'click'>,
  press: BeatorajaButtonPress | undefined,
): void {
  const act = element.actFunction ?? element.act;
  if (press === undefined || (typeof act === 'number' && act <= 0)) return;
  sprite.eventMode = 'static';
  sprite.cursor = 'pointer';
  sprite.on('pointertap', (event: FederatedPointerEvent) => {
    press(act, {
      shift: (event.shiftKey === true) !== clicksBack(sprite, element.click, event),
      ctrl: event.ctrlKey === true,
      alt: event.altKey === true,
    });
  });
}

/** The mouse buttons that step back: the right and the forward one (`SkinObject.mousePressed`). */
const BACK_BUTTONS: ReadonlySet<number> = new Set([2, 4]);

/** Whether a click on the button steps back without Shift (`SkinObject.mousePressed`). */
function clicksBack(sprite: Sprite, click: number, event: FederatedPointerEvent): boolean {
  if (click !== 2 && click !== 3) return BACK_BUTTONS.has(event.button) !== (click === 1);
  const at = event.getLocalPosition(sprite);
  const { width, height } = sprite.texture;
  return click === 2 ? at.x / width + sprite.anchor.x < 0.5 : at.y / height + sprite.anchor.y > 0.5;
}
