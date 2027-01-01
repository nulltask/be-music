import htmx from 'htmx.org';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test';
import { setUpElements } from './elements.ts';
import { mountInPlaceUpdates } from './in-place.ts';
import { messages } from './messages.ts';
import { forgetRegistration, hasUnsentRegistration, keepRegistration, restoreRegistration } from './registration.ts';
import { mountRegistrationKeeper } from './registration-notice.ts';
import { reloadLoses } from './reload.ts';

// The registration dialog of the draft page (src/pages/draft-pages.ts), sent through htmx as the page does.

const ACTION = '/drafts/0190a0b0-0000-7000-8000-000000000000/settings';
const settings = (generation: number, title: string, error = '') => `
  <dialog id="settings-dialog">
    <section id="settings">
      <form id="settings-form" method="post" action="${ACTION}" hx-post="${ACTION}" hx-target="#main" hx-select="#main"
        hx-swap="outerMorph">
        ${error}
        <input type="hidden" name="generation" value="${generation}">
        <input name="title" value="${title}">
      </form>
    </section>
    <footer>
      <button form="settings-form" name="intent" value="publish" type="submit">Submit</button>
      <button form="settings-form" type="submit" disabled data-locked>Locked</button>
    </footer>
  </dialog>`;
const page = (main: string, saved = 0) =>
  `<!doctype html><html><body><main id="main"><p data-saved>${saved}</p>${main}</main></body></html>`;

const updated = vi.fn();
beforeAll(() => {
  mountInPlaceUpdates(updated);
  mountRegistrationKeeper(document);
});

beforeEach(() => {
  updated.mockClear();
  document.body.innerHTML = page(settings(1, 'scanned'));
  htmx.process(document.body);
  document.querySelector('dialog')!.showModal();
  field('title').value = 'typed';
});
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  document.body.replaceChildren();
});

const submit = () => document.querySelector<HTMLButtonElement>('button[name=intent]')!;
const field = (name: string) => document.querySelector<HTMLInputElement>(`#settings input[name=${name}]`)!;
const alert = () => document.querySelector('#settings [role=alert]')?.textContent;
const saved = () => document.querySelector('[data-saved]')?.textContent;
const dialog = () => document.querySelector('dialog');

/** Answers each post with the next of `answers`, and keeps what was posted. */
function serve(...answers: (() => Response | Promise<Response>)[]) {
  const posted: Record<string, FormDataEntryValue>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    posted.push(Object.fromEntries(init.body as URLSearchParams));
    return answers.shift()!();
  });
  return posted;
}

const answer = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });

test.each([
  ['the connection breaks', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the server fails', () => answer('<h1>Bad gateway</h1>', 502)],
  ['the server fails with a page of its own', () => answer(page('<h1>Error</h1>'), 500)],
  ['the answer is another page', () => answer('<main><h1>Sign in</h1></main>')],
  [
    'the answer breaks off',
    () => {
      const response = answer('');
      Object.defineProperty(response, 'text', { value: () => Promise.reject(new TypeError('network error')) });
      return response;
    },
  ],
])('says that the form was not sent when %s, and sends it again', async (_name, failure) => {
  const posted = serve(failure, () => answer(page(settings(2, 'typed'), 1)));
  submit().click();
  await vi.waitFor(() => expect(alert()).toBe(messages().notSent));
  // The page and what was typed are as they were.
  expect([saved(), field('title').value, dialog()!.open]).toEqual(['0', 'typed', true]);
  await vi.waitFor(() => expect(submit().disabled).toBe(false));
  // The button the page keeps off stays off.
  expect(document.querySelector<HTMLButtonElement>('[data-locked]')!.disabled).toBe(true);
  expect(updated).not.toHaveBeenCalled();

  submit().click();
  await vi.waitFor(() => expect(saved()).toBe('1'));
  expect(alert()).toBeUndefined();
  expect(dialog()!.open).toBe(false);
  expect(posted).toEqual([
    { generation: '1', title: 'typed', intent: 'publish' },
    { generation: '1', title: 'typed', intent: 'publish' },
  ]);
});

test('sends a form once while it waits for the answer, and the next edit with the button left in the footer', async () => {
  let release = (_response: Response): void => {};
  const posted = serve(
    () => new Promise<Response>((resolve) => (release = resolve)),
    () => answer(page(settings(3, 'later'), 2)),
  );
  submit().click();
  await vi.waitFor(() => expect(posted).toHaveLength(1));
  expect(submit().disabled).toBe(true);
  submit().click();
  release(answer(page(settings(2, 'typed'), 1)));
  await vi.waitFor(() => expect(saved()).toBe('1'));
  expect(field('generation').value).toBe('2');
  await vi.waitFor(() => expect(submit().disabled).toBe(false));
  expect(posted).toHaveLength(1);
  field('title').value = 'later';
  submit().click();
  await vi.waitFor(() => expect(saved()).toBe('2'));
  expect(posted[1]).toEqual({ generation: '2', title: 'later', intent: 'publish' });
});

test('shows what the server asks to fix, with the dialog still open', async () => {
  serve(() => answer(page(settings(1, '', '<div role="alert" data-form-error>Enter a title.</div>')), 422));
  submit().click();
  await vi.waitFor(() => expect(alert()).toBe('Enter a title.'));
  expect(dialog()!.open).toBe(true);
  await vi.waitFor(() => expect(submit().disabled).toBe(false));
  // The fields came back as sent, and the server holds none of it.
  expect(reloadLoses()).toBe(true);
});

test('takes the page of a draft that offers no registration any more', async () => {
  serve(() => answer(page('', 1)));
  submit().click();
  await vi.waitFor(() => expect(saved()).toBe('1'));
  expect(dialog()).toBeNull();
  expect(updated).toHaveBeenCalledOnce();
});

test('a reload waits for a registration that is typed or on its way, and for no other', async () => {
  let release = (_response: Response): void => {};
  serve(() => new Promise<Response>((resolve) => (release = resolve)));
  expect(reloadLoses()).toBe(true);
  field('title').value = 'scanned';
  expect(reloadLoses()).toBe(false);
  // Sent as the scan filled it in: nothing was typed, and a reload would still stop it.
  submit().click();
  await vi.waitFor(() => expect(submit().disabled).toBe(true));
  expect(reloadLoses()).toBe(true);
  release(answer(page(settings(2, 'scanned'), 1)));
  await vi.waitFor(() => expect(saved()).toBe('1'));
  await vi.waitFor(() => expect(reloadLoses()).toBe(false));
});

test.each([
  ['a text', '<input name="a" value="x">', (form) => (form.querySelector('input')!.value = 'y')],
  ['a checkbox', '<input name="a" type="checkbox">', (form) => (form.querySelector('input')!.checked = true)],
  ['a text area', '<textarea name="a">x</textarea>', (form) => (form.querySelector('textarea')!.value = 'y')],
  [
    'a list with a chosen option',
    '<select name="a"><option>x</option><option selected>y</option></select>',
    (form) => (form.querySelector('select')!.selectedIndex = 0),
  ],
  [
    'a list without one',
    '<select name="a"><option>x</option><option>y</option></select>',
    (form) => (form.querySelector('select')!.selectedIndex = 1),
  ],
] satisfies [string, string, (form: HTMLFormElement) => unknown][])(
  'knows a registration whose %s was changed',
  (_name, control, change) => {
    const form = (action: string) => {
      document.body.innerHTML = `<form method="post" action="${action}">${control}<button>Send</button></form>`;
      return document.querySelector('form')!;
    };
    const registration = form(ACTION);
    expect(hasUnsentRegistration(document)).toBe(false);
    change(registration);
    expect(hasUnsentRegistration(document)).toBe(true);
    change(form('/drafts/0190a0b0-0000-7000-8000-000000000000/files/remove'));
    expect(hasUnsentRegistration(document)).toBe(false);
  },
);

test('brings what was typed back after a reload, once the page has stopped polling', () => {
  const fields = (generation: number, poll = '') => `<form method="post" action="${ACTION}">
      <input type="hidden" name="generation" value="${generation}">
      <input name="title" value="scanned"><input name="artist" value="Ann">
      <input type="radio" name="visibility" value="public" checked><input type="radio" name="visibility" value="private">
      <input type="checkbox" name="uses" value="a" checked><input type="checkbox" name="uses" value="b">
    </form>${poll}`;
  const values = () => [...new FormData(document.querySelector('form')!)];
  const at = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
  document.body.innerHTML = fields(1);
  at('[name=title]').value = 'typed';
  at('[value=private]').checked = true;
  at('[value=a]').checked = false;
  at('[value=b]').checked = true;
  expect(keepRegistration(document)).toBe(true);

  document.body.innerHTML = fields(2, '<div data-poll></div>');
  restoreRegistration(document);
  expect(at('[name=title]').value).toBe('scanned');

  document.body.innerHTML = fields(3);
  restoreRegistration(document);
  // The generation is the page's own.
  expect(values()).toEqual([
    ['generation', '3'],
    ['title', 'typed'],
    ['artist', 'Ann'],
    ['visibility', 'private'],
    ['uses', 'b'],
  ]);

  // It stays for the next reload, until it is sent or discarded.
  document.body.innerHTML = fields(3);
  restoreRegistration(document);
  expect(at('[name=title]').value).toBe('typed');

  forgetRegistration(document.querySelector('form')!);
  document.body.innerHTML = fields(3);
  restoreRegistration(document);
  expect(at('[name=title]').value).toBe('scanned');
});

/** The draft page with the registration's three steps and the buttons that open it (src/pages/settings-opener.ts). */
const opener = (id: string) => `<div data-settings-opener id="${id}"><p data-unsent-notice hidden>Unsent</p>
  <button type="button" data-dialog-open="settings-dialog"><span data-opener-label>Review</span><span data-resume-label hidden>Continue</span></button>
  <button type="button" data-discard-registration hidden>Discard</button></div>`;
const steps = (title: string, { error = '', locked = false, artist = 'Ann' } = {}) => `${opener('top')}${opener('next')}
  <dialog id="settings-dialog">
    <div data-registration-steps></div>
    <section><form id="settings-form" method="post" action="${ACTION}" hx-post="${ACTION}" hx-target="#main"
      hx-select="#main" hx-swap="outerMorph">${error}<input type="hidden" name="generation" value="1">
      <fieldset${locked ? ' disabled' : ''}>
        <fieldset data-information-panel><input name="title" value="${title}"><input name="artist" value="${artist}"></fieldset>
        <fieldset data-rights-panel><fieldset data-role-choice><input type="radio" name="role" value="author">
          <input type="radio" name="role" value="licensed-distributor"><p data-role-error hidden></p></fieldset></fieldset>
        <fieldset data-visibility-panel><input name="releaseVisibility" value="public"></fieldset>
      </fieldset></form></section>
    <footer><div data-registration-actions></div>
      <button form="settings-form" name="intent" value="publish" type="submit">Submit</button></footer>
  </dialog>`;
const load = (content: string) => {
  document.body.innerHTML = page(content);
  htmx.process(document.body);
  setUpElements(document);
};
const type = (name: string, value: string) => {
  const input = document.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const press = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
const value = (name: string) => document.querySelector<HTMLInputElement>(`[name=${name}]`)!.value;
const currentStep = () => document.querySelector('[aria-current=step]')!.textContent;
const shown = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].map((element) => !element.hidden);

test('keeps each input in the tab, with the step, and says so beside the last button', () => {
  load(steps('scanned'));
  expect(shown('[data-unsent-notice]')).toEqual([false, false]);
  type('title', 'typed');
  press('[data-registration-actions] button:last-of-type');
  press('[value=licensed-distributor]');
  press('[data-registration-actions] button:last-of-type');
  expect(currentStep()).toMatch(/^3/);

  // A reload, after a new check that read another artist.
  load(steps('scanned', { artist: 'Bob' }));
  expect([value('title'), value('artist')]).toEqual(['typed', 'Bob']);
  expect(document.querySelector<HTMLInputElement>('[name=role]:checked')!.value).toBe('licensed-distributor');
  expect(currentStep()).toMatch(/^3/);
  expect(shown('[data-unsent-notice]')).toEqual([false, true]);
  expect(shown('[data-discard-registration]')).toEqual([false, true]);
  expect(shown('[data-resume-label]')).toEqual([true, true]);
  expect(shown('[data-opener-label]')).toEqual([false, false]);
});

test('typing the page’s own value back leaves nothing to go on with', () => {
  load(steps('scanned'));
  type('title', 'typed');
  type('title', 'scanned');
  expect(shown('[data-unsent-notice]')).toEqual([false, false]);
});

test('discards the input and starts at the first step', () => {
  load(steps('scanned'));
  press('[value=author]');
  type('title', 'typed');
  press('#next [data-discard-registration]');
  expect([value('title'), document.querySelector('[name=role]:checked')]).toEqual(['scanned', null]);
  expect(currentStep()).toMatch(/^1/);
  expect(shown('[data-unsent-notice]')).toEqual([false, false]);
  load(steps('scanned'));
  expect(value('title')).toBe('scanned');
});

test('drops the input the server took, and keeps what it refused', async () => {
  load(steps('scanned'));
  type('title', 'typed');
  serve(
    () => answer(page(steps('typed', { error: '<div role="alert" data-form-error>Check it.</div>' })), 422),
    () => answer(page(steps('typed'), 1)),
  );
  document.querySelector('dialog')!.showModal();
  submit().click();
  await vi.waitFor(() => expect(document.querySelector('[data-form-error]')).not.toBeNull());
  type('artist', 'Cat');
  load(steps('scanned', { artist: 'Bob' }));
  // Only what the author changed, before or after the refusal, comes back.
  expect([value('title'), value('artist')]).toEqual(['typed', 'Cat']);

  document.querySelector('dialog')!.showModal();
  submit().click();
  await vi.waitFor(() => expect(saved()).toBe('1'));
  load(steps('scanned'));
  expect(value('title')).toBe('scanned');
});

test('a registration that takes no input now shows the server’s values', () => {
  load(steps('scanned'));
  type('title', 'typed');
  load(steps('scanned', { locked: true }));
  expect(value('title')).toBe('scanned');
  expect(shown('[data-unsent-notice]')).toEqual([false, false]);
  load(steps('scanned'));
  expect(value('title')).toBe('typed');
});

test('deleting the draft drops its input', () => {
  load(`${steps('scanned')}<form id="delete" method="post" action="${ACTION.replace('settings', 'delete')}"></form>`);
  type('title', 'typed');
  // The page would leave here.
  window.addEventListener('submit', (event) => event.preventDefault(), { once: true });
  document.querySelector<HTMLFormElement>('#delete')!.requestSubmit();
  load(steps('scanned'));
  expect(value('title')).toBe('scanned');
});
