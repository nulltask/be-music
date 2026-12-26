/**
 * The keyboard and the pointer as a skin's Lua reads them (`main_state.key_pressed`, `mouse_x`, `Gdx.input`). It only
 * listens: what a key does stays with the session.
 */

import { gdxKeyOfCode, type BeatorajaLuaInput } from '@be-music/skin-beatoraja';

/** The buttons of `PointerEvent.buttons`, each at the bit of libGDX's number for it (left, right, middle, back, forward). */
const BUTTON_COUNT = 5;

/** Where a key belongs to a dialog or a field over the skin. */
const OVER_THE_SKIN = 'dialog, [role="dialog"], input, textarea, select, [contenteditable]';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Reads as {@link BeatorajaLuaInput} from one {@link BeatorajaSkinInput.nextFrame} to the next. */
export class BeatorajaSkinInput implements BeatorajaLuaInput {
  readonly keys: Set<number> = new Set();
  readonly buttons: Set<number> = new Set();
  pressedKeys: ReadonlySet<number> = new Set();
  pressedButtons: ReadonlySet<number> = new Set();
  mouseX = -1;
  mouseY = -1;
  screenX = 0;
  screenY = 0;
  deltaX = 0;
  deltaY = 0;
  private newKeys = new Set<number>();
  private newButtons = new Set<number>();
  private lastScreen: Point | undefined;
  private listening: { readonly page: EventTarget; readonly canvas: EventTarget } | undefined;

  /** Listens to the page's keys and to the buttons pressed on the canvas, until {@link dispose}. */
  listen(page: EventTarget, canvas: EventTarget): void {
    if (this.listening !== undefined) return;
    this.listening = { page, canvas };
    page.addEventListener('keydown', this.onKeyDown);
    page.addEventListener('keyup', this.onKeyUp);
    page.addEventListener('blur', this.releaseAll);
    canvas.addEventListener('pointerdown', this.onPointer);
    canvas.addEventListener('pointermove', this.onPointer);
    page.addEventListener('pointerup', this.onPointer);
    page.addEventListener('pointercancel', this.onPointer);
  }

  dispose(): void {
    if (this.listening === undefined) return;
    const { page, canvas } = this.listening;
    this.listening = undefined;
    page.removeEventListener('keydown', this.onKeyDown);
    page.removeEventListener('keyup', this.onKeyUp);
    page.removeEventListener('blur', this.releaseAll);
    canvas.removeEventListener('pointerdown', this.onPointer);
    canvas.removeEventListener('pointermove', this.onPointer);
    page.removeEventListener('pointerup', this.onPointer);
    page.removeEventListener('pointercancel', this.onPointer);
    this.releaseAll();
  }

  /** The pointer moved: on the screen from its top left corner, and on the skin's canvas from its bottom left one. */
  movePointer(screen: Point, skin: Point): void {
    this.screenX = Math.trunc(screen.x);
    this.screenY = Math.trunc(screen.y);
    this.mouseX = skin.x;
    this.mouseY = skin.y;
    this.lastScreen ??= { x: this.screenX, y: this.screenY };
  }

  /** What went down since the last frame reads as just pressed in this one. */
  nextFrame(): void {
    [this.pressedKeys, this.newKeys] = [this.newKeys, new Set()];
    [this.pressedButtons, this.newButtons] = [this.newButtons, new Set()];
    const last = this.lastScreen;
    this.deltaX = last === undefined ? 0 : this.screenX - last.x;
    this.deltaY = last === undefined ? 0 : this.screenY - last.y;
    if (last !== undefined) this.lastScreen = { x: this.screenX, y: this.screenY };
  }

  private readonly onKeyDown = (event: Event): void => {
    const { code, repeat, target } = event as KeyboardEvent;
    const key = gdxKeyOfCode(code);
    if (key === undefined || isOverTheSkin(target)) return;
    // A key held since before this screen repeats: it is down, but was not pressed here.
    if (!repeat && !this.keys.has(key)) this.newKeys.add(key);
    this.keys.add(key);
  };

  private readonly onKeyUp = (event: Event): void => {
    const { code } = event as KeyboardEvent;
    // macOS reports no release of the keys held with Command.
    if (code === 'MetaLeft' || code === 'MetaRight') this.keys.clear();
    const key = gdxKeyOfCode(code);
    if (key !== undefined) this.keys.delete(key);
  };

  private readonly onPointer = (event: Event): void => {
    const { buttons } = event as PointerEvent;
    const isRelease = event.type === 'pointerup' || event.type === 'pointercancel';
    for (let button = 0; button < BUTTON_COUNT; button += 1) {
      if ((buttons & (1 << button)) === 0) this.buttons.delete(button);
      else if (!isRelease && !this.buttons.has(button)) {
        this.buttons.add(button);
        this.newButtons.add(button);
      }
    }
  };

  private readonly releaseAll = (): void => {
    this.keys.clear();
    this.buttons.clear();
  };
}

function isOverTheSkin(target: EventTarget | null): boolean {
  const closest = (target as { closest?: (selector: string) => unknown } | null)?.closest;
  return typeof closest === 'function' && closest.call(target, OVER_THE_SKIN) !== null;
}
