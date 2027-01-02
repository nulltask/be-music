import { percentDecoded, showActivity } from '@be-music/service-web-theme/client';
import htmx from 'htmx.org';
import { followsInPlace, isPage, languageOf, navigationPath, sameHeadAssets } from './navigation-path.ts';

/**
 * Partial navigation between the Registry's pages. A link or a search form of the Registry fetches the page the
 * server renders as usual and swaps its body into the page in view, so the script's state lives on: an upload goes on
 * while the author moves between pages (client/upload-dock.ts). Back and forward restore pages through htmx's
 * history. Anything else, and any page that cannot be swapped in, loads the plain way.
 */

export interface NavigationHooks {
  /** Before the body is swapped: the upload moves to the dock. */
  leaving(): void;
  /** After a new page is in: the upload returns home, and the page's own elements are set up. */
  arrived(): void;
}

/** Whether `event`, an htmx swap event, swaps the whole page (a navigation, a history restore) rather than a part. */
const isPageSwap = (event: Event) =>
  (event as CustomEvent<{ ctx?: { target?: unknown } }>).detail?.ctx?.target === document.body;

export function mountNavigation(hooks: NavigationHooks): void {
  let current: AbortController | undefined;
  // Back or Forward gives up the page still loading, as the browser does with its own navigations.
  window.addEventListener('popstate', () => current?.abort());

  async function navigate(path: string): Promise<void> {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    // The browser shows nothing for a page the script fetches, so a link would seem dead until the page is in.
    const finish = showActivity();
    try {
      await open(path, controller);
    } finally {
      finish();
    }
  }

  async function open(path: string, controller: AbortController): Promise<void> {
    const [requestPath] = path.split('#');
    const hash = path.slice(requestPath!.length);
    let response: Response;
    try {
      response = await fetch(requestPath!, {
        credentials: 'same-origin',
        headers: { accept: 'text/html' },
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) return;
      // A redirect to another site (a sign-in) or a network failure: the browser follows it itself.
      location.assign(path);
      return;
    }
    const landed = new URL(response.url || requestPath!, location.href);
    if (!isPage(response.headers.get('content-type')) || landed.origin !== location.origin) {
      controller.abort();
      location.assign(path);
      return;
    }
    const text = await response.text().catch(() => undefined);
    if (controller.signal.aborted) return;
    // A page that loads other assets (a deploy since this page loaded) needs its own head: load it the plain way.
    if (text === undefined || !sameHeadAssets(text, document.documentElement.outerHTML)) {
      location.assign(path);
      return;
    }
    try {
      await htmx.swap({
        sourceElement: document.body,
        target: document.body,
        swap: 'outerSync',
        text,
        push: landed.pathname + landed.search + hash,
      });
    } catch {
      location.assign(path);
      return;
    }
    if (current !== controller) return;
    current = undefined;
    const anchor = document.getElementById(percentDecoded(hash.slice(1)) ?? '');
    if (anchor) anchor.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
    // Focus lands at the top of the new page, as on a page load, and screen readers hear its content.
    const main = document.getElementById('main');
    if (main) {
      main.tabIndex = -1;
      main.focus({ preventScroll: true });
    }
  }

  document.addEventListener('htmx:before:swap', (event) => {
    if (!isPageSwap(event)) return;
    hooks.leaving();
    // The body swap leaves `<html>` alone; the page's language (a language link changes it) comes from the answer.
    const { ctx, tasks } = (
      event as CustomEvent<{
        ctx: { text?: string };
        tasks: { type: string; fragment: DocumentFragment; swapSpec: { transition?: boolean } }[];
      }>
    ).detail;
    const lang = languageOf(ctx.text ?? '');
    if (lang !== undefined) document.documentElement.lang = lang;

    // Both link navigation and history restores swap the body without a document navigation.
    // Let htmx animate the named underlines only when the active link changes.
    const page = tasks.find((task) => task.type === 'main');
    if (page && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      page.swapSpec.transition = ['scope', 'section'].some((row) => {
        const selector = `[data-nav-underline="${row}"]`;
        return (
          document.querySelector(selector)?.closest('a')?.getAttribute('href') !==
          page.fragment.querySelector(selector)?.closest('a')?.getAttribute('href')
        );
      });
    }
  });
  document.addEventListener('htmx:after:swap', (event) => {
    if (isPageSwap(event)) hooks.arrived();
  });

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || !followsInPlace(event)) return;
    // The path reaches into an element's shadow root, as the list under the header's bell.
    const [target] = event.composedPath();
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href]') : null;
    if (link === null) return;
    const path = navigationPath(
      {
        url: link.href,
        target: link.target,
        download: link.hasAttribute('download'),
        fullLoad: link.closest('[data-full-load]') !== null,
      },
      location.href,
    );
    if (path === undefined) return;
    event.preventDefault();
    void navigate(path);
  });

  // A search (a form sent with GET) opens its results the same way; forms that post load the plain way.
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (event.defaultPrevented || !(form instanceof HTMLFormElement) || form.method !== 'get') return;
    const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
    const url = new URL(submitter?.getAttribute('formaction') ?? form.action, location.href);
    url.search = new URLSearchParams(
      // A file field sends its file's name, as the browser does for a GET.
      [...new FormData(form, submitter)].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]),
    ).toString();
    const path = navigationPath(
      {
        url: url.href,
        target: submitter?.getAttribute('formtarget') ?? form.target,
        fullLoad: form.closest('[data-full-load]') !== null,
      },
      location.href,
    );
    if (path === undefined) return;
    event.preventDefault();
    void navigate(path);
  });
}
