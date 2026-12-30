import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import type { BeMusicStatusElement } from '@be-music/service-web-theme/client';
import htmx from 'htmx.org';
import { PARTIAL_SWAP, PARTIAL_TARGET } from '../src/pages/partial-swap.ts';

// Real htmx morphs, unlike main.browser.test.ts: feedback must keep working after the page is updated in place.
beforeAll(async () => {
  document.documentElement.lang = 'en';
  await import('./main.ts');
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (content: string) => `<header id="site-header"></header><main>${content}</main>`;

async function updateInPlace(content: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(`<!doctype html><html><body>${page(content)}</body></html>`, {
          headers: { 'content-type': 'text/html' },
        }),
    ),
  );
  const settled = new Promise((resolve) => document.addEventListener('htmx:after:settle', resolve, { once: true }));
  await htmx.ajax('GET', location.pathname, { target: PARTIAL_TARGET, select: PARTIAL_TARGET, swap: PARTIAL_SWAP });
  await settled;
  vi.unstubAllGlobals();
}

function line(selector: string) {
  return document.querySelector<BeMusicStatusElement>(selector)!;
}

test('copying a link reports its result again after an update in place', async () => {
  const content =
    '<button data-share-copy>Copy</button><be-music-status data-share-status role="status" hidden></be-music-status>';
  document.body.innerHTML = page(content);
  vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const copy = () => document.querySelector<HTMLButtonElement>('[data-share-copy]')!.click();
  const shown = () => {
    expect(line('[data-share-status]').hidden).toBe(false);
    expect(line('[data-share-status]').shadowRoot!.textContent).toContain('Link copied.');
  };
  copy();
  await vi.waitFor(shown);
  await updateInPlace(content);
  expect(line('[data-share-status]').hidden).toBe(true);
  copy();
  await vi.waitFor(shown);
});

test('a report started before an update in place keeps its count and can be sent', async () => {
  const content =
    '<div data-report><details open><form data-report-form data-required="Required" data-long="Too long" data-failed="Try again"><textarea name="reason"></textarea><be-music-status id="report-error" hidden></be-music-status><span data-report-count></span><button>Send</button></form></details><div data-report-receipt hidden></div></div>';
  document.body.innerHTML = page(content);
  const field = document.querySelector('textarea')!;
  field.value = 'abc';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await updateInPlace(content);
  expect(document.querySelector('textarea')!.value).toBe('abc');
  await vi.waitFor(() => expect(document.querySelector('[data-report-count]')!.textContent).toBe('3'));
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  document.querySelector('form')!.requestSubmit();
  await vi.waitFor(() => expect(document.querySelector<HTMLElement>('[data-report-receipt]')!.hidden).toBe(false));
  expect(fetch).toHaveBeenCalledTimes(1);
});
