import htmx from 'htmx.org';
import { afterEach, beforeAll, expect, test, vi } from 'vite-plus/test';
import { setUpElements } from './elements.ts';
import { mountInPlaceUpdates } from './in-place.ts';

// The client's own templates and htmx's real morph, on the parts of the pages an in-place update meets.

const ID = '00000000-0000-4000-8000-000000000001';
const page = (main: string) => `<!doctype html><html lang="en"><body><main id="main">${main}</main></body></html>`;
const inPlaceForm = (fields: string) =>
  `<form data-act method="post" action="/act" hx-post="/act" hx-target="#main" hx-select="#main"
    hx-swap="outerMorph">${fields}<button type="submit">Send</button></form>`;

/** A Table's edit page (src/pages/table-pages.ts): the row editor beside the field it stands for. */
const tablePage = (now: string, entries: string) =>
  page(`<form method="post" action="/tables/t/draft">
    <div data-editor="entries" data-title="Entries" data-base="/tables/t"></div>
    <label>Entries <textarea name="entries">${entries}</textarea></label>
  </form>
  <p data-now>${now}</p>${inPlaceForm('')}`);

/** An upload's controls and the list of its bulk uploads (`uploadControls` in src/pages/draft-pages.ts). */
const UPLOAD = `<section>
    <div data-upload data-publisher-id="p" data-package-id="p" data-terms-version="1">
      <div data-upload-picker><input type="file" multiple><div data-drop-zone></div></div>
      <form hidden data-bulk-form><ol data-bulk-folders></ol><button type="submit">Start</button></form>
      <div data-upload-status></div>
    </div>
    <div data-bulk-progress hidden></div>
  </section>`;

/** A Package's edit page (src/pages/package-pages.ts): the Release search and an upload. */
const packagePage = (now: string, upload = UPLOAD) =>
  page(`<p data-now>${now}</p>
  ${inPlaceForm(`<label>Release <input name="releaseId" data-suggest-url="/packages/p/release-suggestions"
    data-suggest-list="release-suggestions" data-suggest-empty="No matches."></label>`)}
  <div id="release-suggestions"></div>
  ${upload}`);

beforeAll(() => mountInPlaceUpdates(() => setUpElements(document)));

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function open(content: string) {
  const main = new DOMParser().parseFromString(content, 'text/html').querySelector('main')!;
  document.body.replaceChildren(document.adoptNode(main));
  htmx.process(document.body);
  setUpElements(document);
}

/** The server: `updated` for the form sent in place, and `answers` for the other requests by a part of their URL. */
function serve(updated: string, answers: Record<string, () => Response | Promise<Response>> = {}) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const answer = Object.entries(answers).find(([part]) => url.includes(part))?.[1];
    return answer?.() ?? new Response(updated, { headers: { 'content-type': 'text/html' } });
  });
}

const now = () => document.querySelector('[data-now]')!.textContent;
async function updateInPlace(to: string) {
  document.querySelector<HTMLButtonElement>('[data-act] button')!.click();
  await vi.waitFor(() => expect(now()).toBe(to));
}

const ROW = `1\t${'a'.repeat(32)}\t\tSong`;
const levels = () =>
  [...document.querySelectorAll<HTMLElement>('[data-editor-row]')].map((row) => row.querySelector('input')!.value);
const field = () => document.querySelector<HTMLTextAreaElement>('[name=entries]')!;

test('the row editor and its unsaved edits stay after an in-place update', async () => {
  open(tablePage('public', ROW));
  serve(tablePage('unlisted', ROW));
  const level = document.querySelector<HTMLInputElement>('[data-editor-row] input')!;
  level.value = '7';
  level.dispatchEvent(new Event('input', { bubbles: true }));
  await updateInPlace('unlisted');
  expect(levels()).toEqual(['7']);
  expect(field().value).toMatch(/^7\t/);
  // The plain field stays out of sight while the editor stands for it.
  expect(field().closest('label')!.hidden).toBe(true);
});

test('the row editor takes over a field the in-place update changed', async () => {
  open(tablePage('1', ROW));
  serve(tablePage('2', `${ROW}\n2\t${'b'.repeat(32)}\t\tOther`));
  await updateInPlace('2');
  expect(levels()).toEqual(['1', '2']);
});

test('a Release can be searched again after one was added in place', async () => {
  open(packagePage('0'));
  serve(packagePage('1'), {
    'release-suggestions': () => Response.json({ items: [{ id: ID, label: 'A song' }] }),
  });
  const choice = () => document.querySelector<HTMLElement>('#release-suggestions [role=option]');
  const search = async (text: string) => {
    const input = document.querySelector<HTMLInputElement>('[name=releaseId]')!;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(choice()).not.toBeNull());
  };
  await search('first');
  choice()!.click();
  await updateInPlace('1');
  // The server sends a plain field: what the script told screen readers about it is there again after the update.
  const input = document.querySelector<HTMLInputElement>('[name=releaseId]')!;
  expect(input.getAttribute('role')).toBe('combobox');
  expect(input.getAttribute('aria-expanded')).toBe('false');
  await search('second');
  expect(input.getAttribute('aria-expanded')).toBe('true');
});

/** A dropped folder holding one chart, as the browser hands it to the page. */
const droppedFolder = (name: string) => {
  const file = new File(['#TITLE t\n'], 'a.bms');
  const batches = [[{ isFile: true, name: file.name, file: (answer: (file: File) => void) => answer(file) }], []];
  return {
    isFile: false,
    name,
    createReader: () => ({ readEntries: (answer: (b: unknown) => void) => answer(batches.shift()) }),
  };
};

function dropFolders(...names: string[]) {
  const items = names.map((name) => ({ webkitGetAsEntry: () => droppedFolder(name) }));
  document
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items, files: [] } }));
}

test('an upload section an in-place update brings in takes files', async () => {
  // A draft's poll: the page had no files section while the scan ran, and gets it back when the scan asks for fixes.
  open(packagePage('scanning', ''));
  serve(packagePage('needs a fix'));
  await updateInPlace('needs a fix');
  dropFolders('one', 'two');
  await vi.waitFor(() => expect(document.querySelector<HTMLFormElement>('[data-bulk-form]')!.hidden).toBe(false));
});

test('a bulk upload keeps its progress and its Retry button through an in-place update', async () => {
  open(packagePage('0'));
  let refuse!: () => void;
  const refused = new Promise<void>((resolve) => (refuse = resolve));
  serve(packagePage('1'), {
    '/v0/registrations': async () => {
      await refused;
      return Response.json({ code: 'other', detail: 'Refused for the test.' }, { status: 403 });
    },
  });
  dropFolders('one', 'two');
  const form = document.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  form.requestSubmit();
  const list = () => document.querySelector<HTMLElement>('[data-bulk-progress]')!;
  await vi.waitFor(() => expect(list().querySelectorAll('li')).toHaveLength(2));
  await updateInPlace('1');
  expect(list().hidden).toBe(false);
  refuse();
  await vi.waitFor(() => expect(list().querySelectorAll('[role=alert]')).toHaveLength(2));
  expect(list().querySelectorAll('button')).toHaveLength(1);
});

/** A draft's page while a job runs (src/pages/draft-pages.ts): its poll, and a form in a dialog. */
const draftPage = (now: string) =>
  page(`<p data-now>${now}</p>
  <div hidden data-poll hx-get="/drafts/d" hx-trigger="poll" hx-target="#main" hx-select="#main"
    hx-swap="outerMorph"></div>
  <dialog>${inPlaceForm('<input name="title">')}</dialog>`);
const poll = () => document.querySelector('[data-poll]')!.dispatchEvent(new Event('poll'));

test('a poll that a failing server answers leaves the page as it is, and the next one updates it', async () => {
  open(draftPage('0'));
  const answers = [new Response('<h1>Bad gateway</h1>', { status: 502 }), new Response(draftPage('1'))];
  const fetch = vi.fn(async () => answers.shift()!);
  vi.stubGlobal('fetch', fetch);
  let polled = new Promise((resolve) => document.addEventListener('htmx:finally:request', resolve, { once: true }));
  poll();
  await polled;
  expect(now()).toBe('0');
  polled = new Promise((resolve) => document.addEventListener('htmx:finally:request', resolve, { once: true }));
  poll();
  await polled;
  expect(now()).toBe('1');
});

test('a poll that answers while the form of a dialog is on its way leaves the dialog open', async () => {
  open(draftPage('0'));
  const held = new Map<string, (response: Response) => void>();
  vi.stubGlobal(
    'fetch',
    (url: string) => new Promise<Response>((resolve) => held.set(url.includes('/act') ? 'form' : 'poll', resolve)),
  );
  poll();
  await vi.waitFor(() => expect(held.has('poll')).toBe(true));
  const dialog = document.querySelector('dialog')!;
  dialog.showModal();
  dialog.querySelector('button')!.click();
  await vi.waitFor(() => expect(held.has('form')).toBe(true));
  held.get('poll')!(new Response(draftPage('polled')));
  await vi.waitFor(() => expect(now()).toBe('polled'));
  expect(dialog.open).toBe(true);
  held.get('form')!(new Response(draftPage('sent')));
  await vi.waitFor(() => expect(now()).toBe('sent'));
  expect(dialog.open).toBe(false);
});
