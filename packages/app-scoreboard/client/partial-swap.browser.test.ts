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

const reportForm = (action: string) =>
  `<div data-report><details open><form action="${action}" data-report-form data-required="Required" data-long="Too long" data-failed="Try again"><textarea name="reason"></textarea><be-music-status id="report-error" hidden></be-music-status><span data-report-count></span><button>Send</button></form></details><div data-report-receipt hidden></div></div>`;
const receipt = () => document.querySelector<HTMLElement>('[data-report-receipt]')!;
const send = () => document.querySelector('form')!.requestSubmit();

test('a report started before an update in place keeps its count and can be sent', async () => {
  const content = reportForm('/scores/started/report');
  document.body.innerHTML = page(content);
  const field = document.querySelector('textarea')!;
  field.value = 'abc';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await updateInPlace(content);
  expect(document.querySelector('textarea')!.value).toBe('abc');
  await vi.waitFor(() => expect(document.querySelector('[data-report-count]')!.textContent).toBe('3'));
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  send();
  await vi.waitFor(() => expect(receipt().hidden).toBe(false));
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a report is sent once and stays sent across updates in place', async () => {
  const content = reportForm('/scores/sent/report');
  document.body.innerHTML = page(content);
  document.querySelector('textarea')!.value = 'abc';
  let respond!: (response: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>((resolve) => (respond = resolve)));
  vi.stubGlobal('fetch', fetch);
  send();
  await updateInPlace(content);
  vi.stubGlobal('fetch', fetch);
  const button = () => document.querySelector<HTMLButtonElement>('form button')!;
  await vi.waitFor(() => expect(button().disabled).toBe(true));
  send();
  expect(fetch).toHaveBeenCalledTimes(1);
  respond(new Response(null, { status: 204 }));
  await vi.waitFor(() => expect(receipt().hidden).toBe(false));
  await updateInPlace(content);
  await vi.waitFor(() => expect(receipt().hidden).toBe(false));
  expect(document.querySelector('details')!.hidden).toBe(true);
});

test('a report that fails after an update in place says so and can be sent again', async () => {
  const content = reportForm('/scores/failed/report');
  document.body.innerHTML = page(content);
  document.querySelector('textarea')!.value = 'abc';
  let respond!: (response: Response) => void;
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (respond = resolve)));
  send();
  await updateInPlace(content);
  respond(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(line('#report-error').hidden).toBe(false));
  expect(line('#report-error').message).toBe('Try again');
  expect(document.querySelector<HTMLButtonElement>('form button')!.disabled).toBe(false);
  expect(document.querySelector('textarea')!.value).toBe('abc');
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  send();
  await vi.waitFor(() => expect(receipt().hidden).toBe(false));
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('an update that a failing server answers leaves the page as it is and opens it the plain way', async () => {
  document.body.innerHTML = page('<p>Scores</p>');
  vi.stubGlobal('fetch', async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
  // Held back, so the test runner's frame stays.
  const opened: string[] = [];
  const hold = (event: Event) => {
    event.preventDefault();
    opened.push((event as Event & { destination: { url: string } }).destination.url);
  };
  const { navigation } = window as Window & { navigation?: EventTarget };
  navigation!.addEventListener('navigate', hold);
  try {
    await htmx.ajax('GET', '/?filter=1', { target: PARTIAL_TARGET, select: PARTIAL_TARGET, swap: PARTIAL_SWAP });
    expect(document.querySelector('main')!.textContent).toBe('Scores');
    expect(opened).toEqual([`${location.origin}/?filter=1`]);
  } finally {
    navigation!.removeEventListener('navigate', hold);
  }
});

test('a button the update turned off stays off once its action is over', async () => {
  const rival = (order: string) =>
    `<div data-rival-scope><be-music-status data-rival-status hidden></be-music-status>
      <button data-account-action="reorder-rivals" ${order}>Up</button>
      <button data-account-action="remove-rival" data-player-handle="b">Remove</button></div>`;
  document.body.innerHTML = page(rival(`data-rival-order='["b","a"]'`));
  vi.stubGlobal('fetch', async (url: string) =>
    url.includes('/api/')
      ? new Response(null, { status: 204 })
      : new Response(`<!doctype html><html><body>${page(rival('disabled'))}</body></html>`),
  );
  const buttons = () => [...document.querySelectorAll('button')].map((button) => button.disabled);
  document.querySelector('button')!.click();
  expect(buttons()).toEqual([true, true]);
  await vi.waitFor(() => expect(buttons()).toEqual([true, false]));
  // The buttons work again: the next action goes out.
  document.querySelectorAll('button')[1]!.click();
  expect(buttons()).toEqual([true, true]);
  await vi.waitFor(() => expect(buttons()).toEqual([true, false]));
});
