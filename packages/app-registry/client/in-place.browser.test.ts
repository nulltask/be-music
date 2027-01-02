import htmx from 'htmx.org';
import { afterEach, beforeAll, expect, onTestFinished, test, vi } from 'vite-plus/test';
import { setUpElements } from './elements.ts';
import './embed.ts';
import { mountInPlaceUpdates } from './in-place.ts';
import { keepSkippedArchives } from './skipped-archives.ts';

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
      <form hidden data-bulk-form><ol data-bulk-folders></ol><div data-rights-panel></div><div data-visibility-panel></div><div data-bulk-terms></div><div data-bulk-actions></div></form>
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
  form.querySelector<HTMLButtonElement>('[data-bulk-folders] button:nth-child(3)')!.click();
  form.requestSubmit();
  const list = () => document.querySelector<HTMLElement>('[data-bulk-progress]')!;
  await vi.waitFor(() => expect(list().querySelectorAll('li')).toHaveLength(2));
  expect(list().querySelector('dialog')?.open).toBe(true);
  expect(list().querySelectorAll('[role=progressbar]')).toHaveLength(2);
  // The dialog cannot be left meanwhile: its close button, the only one, is off.
  expect(
    [...list().querySelectorAll('button')].map((button) => button.matches('[data-dialog-close] :disabled')),
  ).toEqual([true]);
  await updateInPlace('1');
  expect(list().hidden).toBe(false);
  refuse();
  await vi.waitFor(() => expect(list().querySelectorAll('[role=alert]')).toHaveLength(2));
  expect(list().querySelectorAll('[role=progressbar]')).toHaveLength(1);
  expect(list().querySelectorAll('button')).toHaveLength(1);
  expect(list().querySelector('button')?.textContent).toContain('Retry all tracks');
  expect(list().querySelector('details')?.open).toBe(false);
  expect(list().querySelector('details')?.textContent).toContain('Refused for the test.');
});

/** Drops files on the picker; a ZIP's `size` is what the picker sees, without the bytes. */
function dropFiles(files: File[]) {
  document
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items: [], files } }));
}

/** Stands in for the ZIP worker: every ZIP holds `names`, and can be listed but not unpacked. */
function stubZIPWorker(names: string[]) {
  const Stub = class extends EventTarget {
    postMessage({ listOnly }: { listOnly?: boolean }) {
      const data = listOnly ? { names } : { error: 'Broken for the test.' };
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data })));
    }
    terminate() {}
  };
  vi.stubGlobal('Worker', Stub);
}

test('the picker highlights drops and rejects multiple ZIPs for a draft', async () => {
  open(packagePage('0', UPLOAD.replace('data-upload ', `data-upload data-draft-id="${ID}" `)));
  const zone = document.querySelector('[data-drop-zone]')!;
  zone.dispatchEvent(new DragEvent('dragover'));
  expect(zone.hasAttribute('data-dragging')).toBe(true);
  dropFiles(['first.zip', 'second.ZIP'].map((name) => new File([], name)));
  expect(zone.hasAttribute('data-dragging')).toBe(false);
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('one ZIP at a time'));
});

test('several ZIPs are reviewed as tracks, the one too large is named, and one that cannot be unpacked fails alone', async () => {
  stubZIPWorker(['song/a.bms', 'song/a.wav']);
  open(packagePage('0'));
  const large = Object.defineProperty(new File([], 'huge.zip'), 'size', { value: 512 * 1024 * 1024 + 1 });
  // macOS writes `._first.zip` beside `first.zip`: it is neither a track nor a ZIP to name.
  dropFiles([new File([], 'first.zip'), new File([], '._first.zip'), new File([], 'second.ZIP'), large]);
  const form = document.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  expect(form.textContent).toContain('2 tracks found');
  expect([...form.querySelectorAll('ol li')].map((item) => item.textContent?.trim())).toEqual(
    expect.arrayContaining(['first.zip', 'second.ZIP']),
  );
  const note = form.querySelector('[data-skipped-archives]')!;
  expect([...note.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['huge.zip']);
  expect(note.textContent).toContain('over 512 MiB');
  expect(note.textContent).not.toContain('other than ZIP');
  form.querySelector<HTMLButtonElement>('[data-bulk-folders] button:nth-child(3)')!.click();
  form.requestSubmit();
  const list = document.querySelector<HTMLElement>('[data-bulk-progress]')!;
  await vi.waitFor(() => expect(list.querySelectorAll('[role=alert]')).toHaveLength(2));
  expect(list.textContent).toContain('Broken for the test.');
});

const drop = (...files: File[]) =>
  document
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items: [], files } }));

test('an archive the browser cannot open is refused with what to do instead', async () => {
  open(packagePage('0'));
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  drop(new File([], 'night.rar'));
  await vi.waitFor(() =>
    expect(document.querySelector('[role=alert]')?.textContent).toBe(
      'Could not open night.rar. Extract it and choose the folder instead.',
    ),
  );
  expect(fetch).not.toHaveBeenCalled();
});

test('an archive beside a chart is left out, and the upload names it', async () => {
  open(packagePage('0'));
  serve('', { '/v0/registrations': () => Response.json({ code: 'other', detail: 'Refused.' }, { status: 403 }) });
  drop(new File(['#00111:01'], 'a.bms'), new File([], 'old.rar'));
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('permission'));
  const note = document.querySelector('[data-skipped-archives]')!;
  expect(note.textContent).toContain('These files will not be uploaded:');
  expect(note.textContent).toContain('old.rar');
  expect(document.querySelector('[data-upload-status] [role=progressbar]')?.getAttribute('aria-label')).toContain(
    'of 1',
  );
});

test('media no chart names is left out and named, and a text is uploaded', async () => {
  open(packagePage('0'));
  const Stub = class extends EventTarget {
    postMessage() {
      const data = { unreferenced: ['full.wav'] };
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data })));
    }
    terminate() {}
  };
  vi.stubGlobal('Worker', Stub);
  serve('', { '/v0/registrations': () => Response.json({ code: 'other', detail: 'Refused.' }, { status: 403 }) });
  // Too large to upload, which matters to no one when it is not uploaded.
  const full = Object.defineProperty(new File([], 'full.wav'), 'size', { value: 512 * 1024 * 1024 + 1 });
  drop(new File(['#00111:01'], 'a.bms'), full, new File(['hi'], 'readme.txt'), new File([], 'Thumbs.db'));
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('permission'));
  const note = document.querySelector('[data-skipped-archives]')!;
  expect([...note.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['full.wav']);
  expect(note.textContent).toContain('no chart uses');
  expect(note.textContent).not.toContain('other than ZIP');
  expect(document.querySelector('[data-upload-status] [role=progressbar]')?.getAttribute('aria-label')).toContain(
    'of 2',
  );
});

test('the review of a bulk upload names the archives it leaves out', async () => {
  open(packagePage('0'));
  const items = ['one', 'two'].map((name) => ({ webkitGetAsEntry: () => droppedFolder(name) }));
  const archive = {
    isFile: true,
    isDirectory: false,
    name: 'old.7z',
    file: (done: (file: File) => void) => done(new File([], 'old.7z')),
  };
  document.querySelector('[data-drop-zone]')!.dispatchEvent(
    Object.assign(new Event('drop'), {
      dataTransfer: { items: [...items, { webkitGetAsEntry: () => archive }], files: [] },
    }),
  );
  const form = document.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  expect(form.querySelector('[data-skipped-archives]')?.textContent).toContain('old.7z');
});

test('the draft’s page names the archives its upload left out, through in-place updates', async () => {
  onTestFinished(() => sessionStorage.clear());
  const draft = (id: string, now: string) =>
    page(`<p data-now>${now}</p><div hidden data-skipped-archives-of="${id}"></div>${inPlaceForm('')}`);
  keepSkippedArchives('d1', ['song/old.rar']);
  open(draft('d2', '0'));
  expect(document.querySelector('[data-skipped-archives]')).toBeNull();
  open(draft('d1', '0'));
  const note = () => document.querySelector<HTMLElement>('[data-skipped-archives-of]')!;
  expect(note().hidden).toBe(false);
  expect(note().textContent).toContain('These files were not uploaded:');
  expect(note().textContent).toContain('song/old.rar');
  serve(draft('d1', '1'));
  await updateInPlace('1');
  expect(note().hidden).toBe(false);
  expect(note().textContent).toContain('song/old.rar');
  // A later upload without an archive has nothing to name.
  keepSkippedArchives('d1', []);
  open(draft('d1', '2'));
  expect(note().hidden).toBe(true);
});

test.each([401, 403])('the registration dialog unlocks after a %i response', async (status) => {
  open(
    packagePage('0')
      .replace('<section>', '<dialog><form method="dialog"><button>Close</button></form>')
      .replace('</section>', '</dialog>'),
  );
  const dialog = document.querySelector('dialog')!;
  dialog.showModal();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  serve('', {
    '/v0/registrations': async () => {
      await pending;
      return Response.json({ code: 'other', detail: 'Test error' }, { status });
    },
  });
  const items = ['first', 'second'].map((name) => ({ webkitGetAsEntry: () => droppedFolder(name) }));
  dialog
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items, files: [] } }));
  const form = dialog.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  form.querySelector<HTMLButtonElement>('[data-bulk-folders] button:nth-child(3)')!.click();
  form.requestSubmit();
  await vi.waitFor(() => expect(dialog.querySelectorAll('[role=progressbar]')).toHaveLength(2));
  expect(dialog.querySelectorAll('[data-current-track] [role=progressbar]')).toHaveLength(1);
  expect(dialog.open).toBe(true);
  expect(dialog.querySelector('button')!.disabled).toBe(true);
  expect(dialog.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false);
  release();
  await vi.waitFor(() => expect(dialog.querySelector('button')!.disabled).toBe(false));
  if (status === 401) {
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Your session expired');
    expect(dialog.querySelector('a[target="_blank"]')?.textContent).toContain('Sign in');
    expect(dialog.textContent).toContain('Resume upload');
    expect(dialog.querySelectorAll('[role=progressbar]')).toHaveLength(1);
  } else expect(dialog.querySelectorAll('[role=alert]')).toHaveLength(2);
});

test.each([true, false])('uses the chosen settings for each track and retry (individual: %s)', async (individual) => {
  open(
    packagePage('0').replace(
      '<ol data-bulk-folders></ol>',
      `<div data-bulk-folders></div>
 <fieldset data-role-choice><input type="radio" name="role" value="author" checked><input type="radio" name="role" value="licensed-distributor"></fieldset>
    <input type="checkbox" name="uses" value="webPlayback" checked disabled><input type="checkbox" name="uses" value="originalDownload" checked><input type="hidden" name="uses" value="webPlayback">
    <input type="radio" name="releaseVisibility" value="public" checked><input type="radio" name="releaseVisibility" value="private"><fieldset data-public-settings><input type="checkbox" name="publicPackageAllowed" value="yes" checked><select name="addOnPolicy"><option>approval</option><option>open</option></select></fieldset>`,
    ),
  );
  let count = 0;
  const sent: string[][] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = input instanceof Request ? input.url : String(input);
    if (path.endsWith('/registrations')) return Response.json({ id: String(++count) });
    if (path.endsWith('/uploads'))
      return Response.json({
        items: [
          { id: 'upload', path: 'a.bms', expectedSize: 9, createdAt: '2099-01-01T00:00:00Z', state: 'completed' },
        ],
      });
    if (path.endsWith('/settings')) {
      const values = init!.body as FormData;
      sent.push([path, ...values.values()].map(String));
      if (sent.length > 2 || (!individual && path.endsWith('/1/settings'))) return new Response(null, { status: 204 });
      return new Response('failed', { status: 403 });
    }
    return Response.json({ generation: 1, state: 'UPLOADING' });
  });
  const items = ['one', 'two'].map((name) => ({ webkitGetAsEntry: () => droppedFolder('Collection/' + name) }));
  document
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items, files: [] } }));
  const form = document.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  const click = (label: string) =>
    [...form.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
  expect(form.textContent).toContain('2 tracks found');
  expect(form.textContent).not.toContain('Collection/');
  click('Per track');
  form.querySelector<HTMLInputElement>('[value="licensed-distributor"]')!.click();
  form.querySelector<HTMLInputElement>('[value="originalDownload"]')!.click();
  click('Next');
  expect(form.querySelector<HTMLElement>('[data-rights-panel]')!.hidden).toBe(false);
  click('Next');
  expect(form.querySelector<HTMLElement>('[data-visibility-panel]')!.hidden).toBe(false);
  const visibility = form.querySelector<HTMLInputElement>('[value=private]')!;
  const policy = form.querySelector<HTMLSelectElement>('[name=addOnPolicy]')!;
  policy.value = 'open';
  visibility.click();
  expect(policy.matches(':disabled')).toBe(true);
  expect(form.querySelector('[name=publicPackageAllowed]')!.matches(':disabled')).toBe(true);
  const publicChoice = form.querySelector<HTMLInputElement>('[name=releaseVisibility][value=public]')!;
  publicChoice.click();
  expect(policy.matches(':disabled')).toBe(false);
  expect(policy.value).toBe('open');
  visibility.click();
  const track = form.querySelector('select')!;
  track.value = '1';
  track.dispatchEvent(new Event('change', { bubbles: true }));
  expect(visibility.checked).toBe(false);
  expect(policy.matches(':disabled')).toBe(false);
  expect(policy.value).toBe('approval');
  click('Back');
  click('Back');
  click('All tracks');
  if (individual) {
    click('Per track');
    form.querySelector<HTMLButtonElement>('ol button')!.click();
    expect(visibility.checked).toBe(true);
    expect(policy.value).toBe('open');
    expect(policy.matches(':disabled')).toBe(true);
  }
  click('3. Visibility');
  expect(form.querySelector('[data-bulk-start] .lucide-upload')).not.toBeNull();
  click('Upload 2 tracks');
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  const shared = ['author', 'originalDownload', 'webPlayback', 'public', 'yes', 'approval', '1'];
  expect(sent[0]).toEqual([
    '/drafts/1/settings',
    ...(individual ? ['licensed-distributor', 'webPlayback', 'private', '1'] : shared),
  ]);
  expect(sent[1]).toEqual(['/drafts/2/settings', ...shared]);
  const retry = document.querySelector<HTMLButtonElement>('[data-bulk-progress] button')!;
  expect(retry.textContent).toContain(individual ? 'Retry all tracks' : 'Retry 1 failed track');
  retry.click();
  await vi.waitFor(() => expect(sent).toHaveLength(individual ? 4 : 3));
  expect(sent.slice(2)).toEqual(sent.slice(individual ? 0 : 1, 2));
  const list = document.querySelector<HTMLElement>('[data-bulk-progress]')!;
  await vi.waitFor(() => expect(list.textContent).toContain('Registrations received for 2 tracks'));
  expect(list.textContent).toContain('100%');
  expect(list.querySelectorAll('[role=progressbar]')).toHaveLength(1);
  expect(list.querySelector('a[href="/studio/tracks"]')?.textContent).toContain('Manage tracks');
  expect(list.querySelector('button')?.textContent).toContain('Upload more tracks');
  list.querySelector('button')!.click();
  expect(list.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('[data-upload-picker]')?.hidden).toBe(false);
  dropFolders('next', 'another');
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  expect(form.textContent).toContain('another');
  expect(form.textContent).not.toContain('Collection/');
  expect(visibility.checked).toBe(false);
});

test('track registration retains edits across steps and opens the step with a server error', () => {
  open(
    page(`<dialog><header><div data-registration-steps></div></header>
    <section><form id="settings-form">
    <fieldset data-information-panel><input name="title" value="Song"></fieldset>
    <fieldset data-rights-panel><input type="radio" name="role" checked value="author"></fieldset>
    <div data-visibility-panel><input name="releaseVisibility" value="public"></div>
    </form></section>
    <footer><div data-registration-notes></div><div data-registration-actions></div>
    <button form="settings-form" type="submit">Register</button></footer></dialog>`),
  );
  const title = document.querySelector<HTMLInputElement>('[name=title]')!;
  const submit = document.querySelector<HTMLButtonElement>('button[form="settings-form"]')!;
  const current = () => document.querySelector('[aria-current=step]')?.textContent;
  const click = (label: string) =>
    [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === label)!.click();
  const notes = document.querySelector<HTMLElement>('footer [data-registration-notes]')!;
  expect(notes.hidden).toBe(true);
  expect(current()).toContain('Track info');
  expect(submit.hidden).toBe(true);
  title.value = 'Edited';
  expect(title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }))).toBe(
    false,
  );
  expect(current()).toContain('Rights');
  click('Next');
  expect(submit.hidden).toBe(false);
  expect(notes.hidden).toBe(false);
  expect(new FormData(title.form!).get('title')).toBe('Edited');
  const request = () => title.form!.dispatchEvent(new Event('htmx:before:request', { cancelable: true }));
  expect(request()).toBe(true);
  expect(submit.getAttribute('aria-busy')).toBe('true');
  // The in-place updates hold the button meanwhile (client/registration.browser.test.ts).
  submit.disabled = true;
  expect(request()).toBe(false);
  submit.disabled = false;
  title.form!.dispatchEvent(new Event('htmx:finally:request'));
  expect(submit.hasAttribute('aria-busy')).toBe(false);
  click('Back');
  click('Back');
  expect(title.value).toBe('Edited');
  document.querySelector('[name=releaseVisibility]')!.setAttribute('aria-invalid', 'true');
  setUpElements(document);
  expect(current()).toContain('Visibility');
  expect(submit.hidden).toBe(false);
});

const ROLE = `<fieldset data-role-choice>
    <input type="radio" name="role" value="author"><input type="radio" name="role" value="licensed-distributor">
    <p data-role-error hidden>Choose your role.</p></fieldset>`;
const roleError = () => document.querySelector<HTMLElement>('[data-role-error]')!;
const role = (value: string) => document.querySelector<HTMLInputElement>(`[name=role][value=${value}]`)!;
const press = (label: string) =>
  [...document.querySelectorAll('button')].find((button) => button.textContent?.trim().startsWith(label))!.click();
const currentStep = () => document.querySelector('[aria-current=step]')?.textContent;

test('the registration waits at the rights for a role, from Next and from the step names', () => {
  open(
    page(`<dialog open><header><div data-registration-steps></div></header>
    <section><form id="settings-form">
    <fieldset data-information-panel><input name="title" value="Song"></fieldset>
    <fieldset data-rights-panel>${ROLE}</fieldset>
    <div data-visibility-panel><input name="releaseVisibility" value="public"></div>
    </form></section>
    <footer><div data-registration-actions></div><button form="settings-form" type="submit">Register</button></footer>
    </dialog>`),
  );
  press('3. Visibility');
  expect(currentStep()).toContain('Rights');
  expect(roleError().hidden).toBe(false);
  expect(document.activeElement).toBe(role('author'));
  press('Next');
  expect(currentStep()).toContain('Rights');
  role('licensed-distributor').click();
  expect(roleError().hidden).toBe(true);
  expect(role('author').hasAttribute('aria-invalid')).toBe(false);
  press('Next');
  expect(currentStep()).toContain('Visibility');
  press('1. Track info');
  press('3. Visibility');
  expect(role('licensed-distributor').checked).toBe(true);
});

/** Opens a bulk upload of the tracks `one` and `two`, whose form starts without a role. */
async function openBulk(upload = UPLOAD) {
  open(page(upload.replace('<div data-rights-panel></div>', `<div data-rights-panel>${ROLE}</div>`)));
  const items = ['one', 'two'].map((name) => ({ webkitGetAsEntry: () => droppedFolder(name) }));
  document
    .querySelector('[data-drop-zone]')!
    .dispatchEvent(Object.assign(new Event('drop'), { dataTransfer: { items, files: [] } }));
  const form = document.querySelector<HTMLFormElement>('[data-bulk-form]')!;
  await vi.waitFor(() => expect(form.hidden).toBe(false));
  return form;
}

test('a bulk upload asks for the shared role', async () => {
  await openBulk();
  press('3. Visibility');
  expect(currentStep()).toContain('Rights');
  expect(roleError().hidden).toBe(false);
  role('author').click();
  expect(roleError().hidden).toBe(true);
  press('Next');
  expect(currentStep()).toContain('Visibility');
});

test('a bulk upload goes to the first track without a role, and a role for each is enough', async () => {
  const form = await openBulk();
  press('Per track');
  press('Next');
  role('licensed-distributor').click();
  press('Next');
  expect(currentStep()).toContain('Rights');
  expect(form.querySelector('select')!.value).toBe('1');
  expect(role('licensed-distributor').checked).toBe(false);
  expect(roleError().hidden).toBe(false);
  role('author').click();
  press('Next');
  expect(currentStep()).toContain('Visibility');
});

/** A bulk upload whose tracks start public, by someone who may publish them or not. */
const openVisibilities = (publishes: boolean) =>
  openBulk(
    UPLOAD.replace('data-bulk-form', `data-bulk-form${publishes ? ' data-publishes' : ''}`).replace(
      '<div data-visibility-panel></div>',
      `<div data-visibility-panel>${['public', 'unlisted', 'private']
        .map((value) => `<input type="radio" name="releaseVisibility" value="${value}">`)
        .join('')
        .replace('value="public"', 'value="public" checked')}</div>`,
    ),
  );
const startLabel = () => document.querySelector('[data-bulk-start]')!.textContent!.trim();
const counts = () => document.querySelector('[data-visibility-counts]')?.textContent;
const choose = (visibility: string) =>
  document.querySelector<HTMLInputElement>(`[name=releaseVisibility][value=${visibility}]`)!.click();

test('the button of a bulk upload follows the visibility of its tracks', async () => {
  const form = await openVisibilities(true);
  press('Next');
  role('author').click();
  press('Next');
  expect([startLabel(), counts()]).toEqual(['Register and publish 2 tracks', undefined]);
  choose('unlisted');
  expect([startLabel(), counts()]).toEqual(['Register 2 tracks as unlisted', undefined]);
  choose('private');
  expect([startLabel(), counts()]).toEqual(['Register 2 tracks as private', undefined]);
  choose('public');

  press('1. Tracks');
  press('Per track');
  press('3. Visibility');
  choose('private');
  expect([startLabel(), counts()]).toEqual(['Register 2 tracks', '1 public · 1 private']);
  const track = form.querySelector('select')!;
  track.value = '1';
  track.dispatchEvent(new Event('change', { bubbles: true }));
  expect(counts()).toBe('1 public · 1 private');
  choose('private');
  expect([startLabel(), counts()]).toEqual(['Register 2 tracks as private', undefined]);
  press('Use shared settings');
  expect(counts()).toBe('1 public · 1 private');
});

test('the button of a bulk upload does not mention publishing to someone who may not publish', async () => {
  await openVisibilities(false);
  press('Next');
  role('author').click();
  press('Next');
  expect([startLabel(), counts()]).toEqual(['Upload 2 tracks', undefined]);
});

/** A draft's page while a job runs (src/pages/draft-pages.ts): its poll, and a form in a dialog. */
const draftPage = (now: string) =>
  page(`<p data-now>${now}</p>
  <div hidden data-poll hx-get="/drafts/d" hx-trigger="poll" hx-target="#main" hx-select="#main"
    hx-swap="outerMorph"></div>
  <dialog>${inPlaceForm('<input name="title">')}</dialog>`);
const poll = () => document.querySelector('[data-poll]')!.dispatchEvent(new Event('poll'));

test('an update of the page names it alike in the breadcrumb trail and the tab, and one of a part leaves them', async () => {
  const named = (name: string, now: string) =>
    draftPage(now)
      .replace(
        '<body>',
        `<head><title>${name}</title></head><body><nav id="breadcrumbs"><a href="/s">Studio</a> ${name}</nav>`,
      )
      .replace(
        '<dialog>',
        `<div id="part" hx-get="/part" hx-trigger="part" hx-target="#part" hx-select="#part" hx-swap="outerMorph"
        data-part="${now}"></div><dialog>`,
      );
  open(draftPage('0'));
  document.body.prepend(new DOMParser().parseFromString(named('New track', '0'), 'text/html').querySelector('nav')!);
  document
    .querySelector('main')!
    .replaceWith(new DOMParser().parseFromString(named('New track', '0'), 'text/html').querySelector('main')!);
  htmx.process(document.body);
  const trail = document.querySelector('#breadcrumbs')!;
  const before = document.title;
  serve(named('Night Drive', '1'));
  poll();
  await vi.waitFor(() => expect(now()).toBe('1'));
  await vi.waitFor(() => expect(trail.textContent).toBe('Studio Night Drive'));
  expect(trail.isConnected).toBe(true);
  expect(document.querySelectorAll('#breadcrumbs')).toHaveLength(1);
  await vi.waitFor(() => expect(document.title).toBe('Night Drive'));

  serve(named('Other', '2'));
  document.querySelector('#part')!.dispatchEvent(new Event('part'));
  await vi.waitFor(() => expect(document.querySelector<HTMLElement>('#part')!.dataset.part).toBe('2'));
  expect(trail.textContent).toBe('Studio Night Drive');
  document.title = before;
});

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

test('the copy button of a share link stays through an update', async () => {
  const shared = (now: string) =>
    page(`<p data-now>${now}</p>${inPlaceForm('')}<div data-share-row><input readonly value="https://registry.example/t">
      <registry-embed-copy data-label="Copy link" data-copied="Copied" data-failed="Copy manually"></registry-embed-copy>
    </div>`);
  open(shared('0'));
  serve(shared('1'));
  const button = document.querySelector('registry-embed-copy button');
  expect(button).not.toBeNull();
  document.querySelector<HTMLFormElement>('[data-act]')!.requestSubmit();
  await vi.waitFor(() => expect(now()).toBe('1'));
  expect(document.querySelector('registry-embed-copy button')).toBe(button);
});
