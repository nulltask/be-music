import { holdControls, type Control } from './in-place-updates.ts';

/**
 * What a page shows while it waits for a server: a bar along the top of the window, and a spinner on the button that
 * started an action. Without them a pressed button or a followed link looks as if nothing happened, most of all in an
 * installed app, which has no loading mark of the browser's own.
 */

/** An answer that comes sooner never shows the bar. */
const SHOW_AFTER_MS = 150;
/** The bar stays this long after the last wait, so a wait that follows at once goes on with the same bar. */
const HIDE_AFTER_MS = 100;
/** A page load that neither arrives nor tells of its end (an answer saved as a file) stops counting after this. */
const PAGE_LOAD_LIMIT_MS = 30_000;

let waits = 0;
let bar: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function showBar(): void {
  if (bar?.isConnected) return;
  bar = document.createElement('div');
  bar.className = 'be-music-activity';
  // A popover lies over an open dialog. Assistive technology hears of the wait from the busy button or the new page.
  bar.popover = 'manual';
  bar.ariaHidden = 'true';
  // Beside the body: htmx swaps the whole body on a page change.
  document.documentElement.append(bar);
  bar.showPopover();
}

function hideBar(): void {
  bar?.remove();
  bar = undefined;
}

/** Shows that the page waits for a server until the returned function is called. Waits may overlap. */
export function showActivity(): () => void {
  waits += 1;
  clearTimeout(timer);
  if (bar === undefined) timer = setTimeout(showBar, SHOW_AFTER_MS);
  let over = false;
  return () => {
    if (over) return;
    over = true;
    waits -= 1;
    if (waits > 0) return;
    clearTimeout(timer);
    timer = setTimeout(hideBar, HIDE_AFTER_MS);
  };
}

/** Ends the wait for the page load under way; `undefined` while the page stays. */
let stay: (() => void) | undefined;
/** What waits for the page to stay after all. */
const onStay = new Set<() => void>();

/** What a navigation is, as the Navigation API tells it. */
type Leaving = Pick<NavigateEvent, 'downloadRequest' | 'hashChange'> & {
  destination: Pick<NavigationDestination, 'sameDocument' | 'url'>;
};

/** Whether a navigation loads another page here, rather than saving a file, moving in this page or opening an app. */
export function loadsPage({ destination, downloadRequest, hashChange }: Leaving): boolean {
  return downloadRequest === null && !hashChange && !destination.sameDocument && /^https?:/.test(destination.url);
}

/**
 * Shows the bar while the browser loads the next page: a link, a form, a reload or a script's own navigation. A browser
 * without the Navigation API keeps to its own loading mark.
 */
export function watchPageLoads(view: Window & typeof globalThis = window): void {
  const { navigation } = view as Window & { navigation?: EventTarget };
  navigation?.addEventListener('navigate', (event) => {
    const navigate = event as NavigateEvent;
    if (!loadsPage(navigate)) return;
    // What the page's script handles itself is no page load. Its listeners have all run by then.
    queueMicrotask(() => {
      if (!navigate.defaultPrevented) leave(navigate.signal);
    });
  });
  // Back to this page from the back-forward cache.
  view.addEventListener('pageshow', () => stay?.());
}

function leave(signal: AbortSignal): void {
  // A newer navigation replaces the one under way.
  const previous = stay;
  const hide = showActivity();
  const end = () => {
    if (stay === end) {
      stay = undefined;
      for (const run of onStay) run();
      onStay.clear();
    }
    clearTimeout(limit);
    hide();
  };
  const limit = setTimeout(end, PAGE_LOAD_LIMIT_MS);
  stay = end;
  previous?.();
  signal.addEventListener('abort', end, { once: true });
}

/**
 * Marks `button` as the one whose action is under way: it is off, and shows a spinner in place of its label
 * (activity.css). `controls` go off with it. The returned function ends that, after the page load the action started,
 * if any: a button that came back before the next page would look as if its press had been lost.
 */
export function startAction(button: Control, controls: Iterable<Control> = []): () => void {
  const release = holdControls(new Set([button, ...controls]));
  const hide = showActivity();
  button.setAttribute('aria-busy', 'true');
  button.setAttribute('data-pending', '');
  const end = () => {
    button.removeAttribute('aria-busy');
    button.removeAttribute('data-pending');
    release();
  };
  return () => {
    hide();
    // `navigate` is told of a page load before `location.assign()` returns, and `leave` runs in the next microtask.
    queueMicrotask(() => {
      if (stay === undefined) end();
      else onStay.add(end);
    });
  };
}
