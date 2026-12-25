/**
 * Fullscreen helpers for the player shell. Wraps the unprefixed Fullscreen API plus Safari's
 * `webkit*` aliases so a double-click on the Pixi canvas can toggle the page into (and out
 * of) fullscreen without the rest of the player having to know about vendor prefixes.
 */

export type FullscreenDocumentLike = {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => Promise<void>;
};

export type FullscreenElementLike = {
  requestFullscreen?: () => Promise<void>;
  webkitRequestFullscreen?: () => Promise<void>;
};

/**
 * The play surface (`#main`). Fullscreen covers this element: it holds the stage and the Options dialog, and the site
 * header and the site footer sit outside it. A missing surface falls back to the document element.
 */
export function playerFullscreenElement(
  doc: {
    querySelector(selector: string): FullscreenElementLike | null;
    documentElement: FullscreenElementLike;
  } = document,
): FullscreenElementLike {
  return doc.querySelector('#main') ?? doc.documentElement;
}

export function getFullscreenElement(doc: FullscreenDocumentLike = document): Element | null {
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

export async function requestFullscreen(element: FullscreenElementLike): Promise<void> {
  const request = element.requestFullscreen ?? element.webkitRequestFullscreen;
  if (request === undefined) return;
  await request.call(element);
}

export async function exitFullscreen(doc: FullscreenDocumentLike = document): Promise<void> {
  const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
  if (exit === undefined) return;
  await exit.call(doc);
}

/**
 * Enter fullscreen on `element` when the document is windowed; leave fullscreen when it
 * already is. Failures (unsupported element, missing user gesture) are swallowed so a
 * double-click on an iOS Safari page that rejects element fullscreen stays a no-op.
 */
export async function toggleFullscreen(
  element: FullscreenElementLike,
  doc: FullscreenDocumentLike = document,
): Promise<void> {
  try {
    if (getFullscreenElement(doc) !== null) {
      await exitFullscreen(doc);
    } else {
      await requestFullscreen(element);
    }
  } catch {
    // NotAllowedError / TypeError — the click is a no-op.
  }
}

/**
 * True when the player should consume Escape so the active scene (quit play / dismiss
 * result / close a select folder) does not also fire while leaving fullscreen. With the
 * Escape key locked ({@link FullscreenEscapeLock}) a short Esc press belongs to the page
 * and the browser leaves fullscreen on a long press instead, so nothing is consumed.
 */
export function shouldCaptureFullscreenEscape(
  event: Pick<KeyboardEvent, 'key' | 'code'>,
  doc: FullscreenDocumentLike = document,
  escapeLocked = false,
): boolean {
  if (escapeLocked) return false;
  return (event.key === 'Escape' || event.code === 'Escape') && getFullscreenElement(doc) !== null;
}

/** The slice of the Keyboard Lock API (`navigator.keyboard`, Chromium only) the player uses. */
export type KeyboardLockLike = {
  lock?: (keyCodes?: string[]) => Promise<void>;
  unlock?: () => void;
};

export type KeyboardLockNavigatorLike = { keyboard?: KeyboardLockLike };

/**
 * Locks the Escape key while the player is fullscreen, where the browser supports Keyboard Lock
 * (Chrome / Edge). A short Esc press then reaches the page — quitting the play as it does
 * windowed — and the browser leaves fullscreen only on a long press, showing its own hint.
 * Safari and Firefox have no `navigator.keyboard.lock`, so this is a no-op there and Esc
 * keeps leaving fullscreen first.
 */
export class FullscreenEscapeLock {
  private locked = false;
  /** Bumped on every sync so a lock that resolves after fullscreen was left is not recorded. */
  private generation = 0;
  private readonly nav: KeyboardLockNavigatorLike | undefined;
  private readonly onLockError: (error: unknown) => void;

  constructor(nav: KeyboardLockNavigatorLike | undefined, onLockError: (error: unknown) => void = () => {}) {
    this.nav = nav;
    this.onLockError = onLockError;
  }

  /** Whether Escape is currently locked (the lock request resolved and fullscreen has not been left since). */
  isLocked(): boolean {
    return this.locked;
  }

  /** Locks Escape when `fullscreen` is true, unlocks it otherwise. Lock failures are reported, never thrown. */
  async sync(fullscreen: boolean): Promise<void> {
    const keyboard = this.nav?.keyboard;
    const generation = ++this.generation;
    if (!fullscreen) {
      this.locked = false;
      keyboard?.unlock?.();
      return;
    }
    if (keyboard?.lock === undefined) return;
    try {
      await keyboard.lock(['Escape']);
      if (generation === this.generation) this.locked = true;
    } catch (error) {
      if (generation === this.generation) this.locked = false;
      this.onLockError(error);
    }
  }
}

/** Where a press on the stage lands, read as the pointer goes down. */
export interface StagePress {
  /** `PointerEvent.pointerType`. */
  readonly pointerType: string;
  /** On the start card (`.drop-card`). Its buttons open file pickers, which need the activation a request uses up. */
  readonly onDropCard: boolean;
  /** During play, where a touch is a lane press and a resize would move the lanes under the fingers. */
  readonly inGameplay: boolean;
}

/**
 * Which taps on the stage ask for fullscreen: on a phone, every eligible tap until the page has been fullscreen once.
 * A refused request therefore leaves the next tap to try again, and leaving fullscreen sticks.
 *
 * A touch gives the page its user activation only as the finger lifts, so a request made on `pointerdown` is refused on
 * a fresh visit. The request belongs on the `click`, after the tapped control has handled it: entering fullscreen
 * resizes the stage, and between the touch and its click that would move the control away. The press is still judged as
 * it goes down, since the tap itself may start a play.
 */
export class PhoneTapFullscreen {
  private readonly phone: boolean;
  private entered = false;
  private eligible = false;
  /** Whether the tap before the last press, and the last press's own tap, asked for fullscreen. */
  private previousTapAsked = false;
  private lastTapAsked = false;

  constructor(phone: boolean) {
    this.phone = phone;
  }

  /** The primary pointer went down on the stage. */
  press(press: StagePress): void {
    this.previousTapAsked = this.lastTapAsked;
    this.lastTapAsked = false;
    this.eligible = this.phone && press.pointerType === 'touch' && !press.onDropCard && !press.inGameplay;
  }

  /** The press became a click (a swipe or a long press does not). Returns whether to ask for fullscreen now. */
  tap(): boolean {
    this.lastTapAsked = this.eligible && !this.entered;
    this.eligible = false;
    return this.lastTapAsked;
  }

  /** The page went fullscreen, by a tap or any other way. No later tap asks again. */
  noteEntered(): void {
    this.entered = true;
  }

  /** Whether a double tap ending now already asked for fullscreen, so its `dblclick` must not toggle back out. */
  ownsDoubleTap(): boolean {
    return this.previousTapAsked || this.lastTapAsked;
  }
}

type OrientationLike = { orientation?: { lock?: (orientation: string) => Promise<void> } };

/**
 * Enter fullscreen on `element` (unless something already is) and ask for landscape, for a phone's first tap. Either
 * step may be unsupported (iPhone Safari has neither) or refused; both failures leave the page as it was.
 */
export async function enterTouchFullscreen(
  element: FullscreenElementLike,
  doc: FullscreenDocumentLike = document,
  screenLike: OrientationLike = globalThis.screen as OrientationLike,
): Promise<void> {
  try {
    if (getFullscreenElement(doc) === null) await requestFullscreen(element);
    await screenLike?.orientation?.lock?.('landscape');
  } catch {
    // NotSupportedError / NotAllowedError / SecurityError — stay as we are.
  }
}
