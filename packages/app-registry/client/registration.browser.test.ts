import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { messages } from './messages.ts';
import { holdRegistrationWhileUploading } from './registration.ts';

// The registration dialog of the draft page (src/pages/draft-pages.ts), sent while the files are on their way.

const ACTION = '/drafts/0190a0b0-0000-7000-8000-000000000000/settings';
const form = (generation: number, title: string, error = '') => `
  <form id="settings-form" method="post" action="${ACTION}">
    ${error}
    <input type="hidden" name="generation" value="${generation}">
    <input name="title" value="${title}">
  </form>`;
const page = (settings: string) =>
  `<!doctype html><main><dialog><section id="settings">${settings}</section></dialog></main>`;

let uploading = true;
const onSent = vi.fn();
// Listeners on the document outlive a test, so the page is wired once.
const listening = new AbortController();
holdRegistrationWhileUploading(
  {
    addEventListener: (type: string, listener: EventListener) =>
      document.addEventListener(type, listener, { signal: listening.signal }),
  } as unknown as Document,
  () => uploading,
  onSent,
);
afterAll(() => listening.abort());

beforeEach(() => {
  uploading = true;
  onSent.mockClear();
  document.body.innerHTML = `
    <dialog open>
      <section id="settings">${form(1, 'typed')}</section>
      <footer>
        <button form="settings-form" name="intent" value="publish" type="submit">Submit</button>
        <button form="settings-form" type="submit" disabled data-locked>Locked</button>
      </footer>
    </dialog>`;
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const submit = () => document.querySelector<HTMLButtonElement>('button[name=intent]')!;
const field = (name: string) => document.querySelector<HTMLInputElement>(`#settings input[name=${name}]`)!;
const alert = () => document.querySelector('#settings [role=alert]')?.textContent;

/** Answers each post with the next of `answers`, and keeps what was posted. */
function serve(...answers: (() => Response | Promise<Response>)[]) {
  const posted: Record<string, FormDataEntryValue>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    posted.push(Object.fromEntries(init.body as FormData));
    return answers.shift()!();
  });
  return posted;
}

function answer(body: string, { status = 200, notice = '' } = {}): Response {
  const response = new Response(body, { status, headers: { 'content-type': 'text/html' } });
  Object.defineProperty(response, 'url', { value: `${location.origin}/drafts/1${notice}` });
  return response;
}

test.each([
  ['the connection breaks', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the server fails', () => answer('<h1>Bad gateway</h1>', { status: 502 })],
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
  const posted = serve(failure, () => answer(page(form(2, 'typed')), { notice: '?notice=saved' }));
  submit().click();
  await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith(false));
  expect(alert()).toBe(messages().registrationNotSent);
  expect(field('title').value).toBe('typed');
  expect(submit().disabled).toBe(false);
  // The button the page keeps off stays off.
  expect(document.querySelector<HTMLButtonElement>('[data-locked]')!.disabled).toBe(true);

  submit().click();
  await vi.waitFor(() => expect(onSent).toHaveBeenLastCalledWith(true));
  expect(alert()).toBeUndefined();
  expect(document.querySelector('#settings [role=status]')?.textContent).toBe(messages().registrationSaved);
  expect(posted).toEqual([
    { generation: '1', title: 'typed', intent: 'publish' },
    { generation: '1', title: 'typed', intent: 'publish' },
  ]);
});

test('sends a form once while it waits for the answer, and the next edit with the button left in the footer', async () => {
  let release = (_response: Response): void => {};
  const posted = serve(
    () => new Promise<Response>((resolve) => (release = resolve)),
    () => answer(page(form(3, 'later')), { notice: '?notice=saved' }),
  );
  submit().click();
  expect(submit().disabled).toBe(true);
  expect(submit().getAttribute('aria-busy')).toBe('true');
  submit().form!.requestSubmit();
  submit().click();
  expect(posted).toHaveLength(1);
  release(answer(page(form(2, 'typed')), { notice: '?notice=saved' }));
  await vi.waitFor(() => expect(onSent).toHaveBeenCalledOnce());
  expect(submit().hasAttribute('aria-busy')).toBe(false);
  expect(field('generation').value).toBe('2');
  field('title').value = 'later';
  submit().click();
  await vi.waitFor(() => expect(onSent).toHaveBeenCalledTimes(2));
  expect(posted[1]).toEqual({ generation: '2', title: 'later', intent: 'publish' });
});

test('shows what the server asks to fix', async () => {
  serve(() => answer(page(form(1, '', '<div role="alert" data-form-error>Enter a title.</div>')), { status: 422 }));
  submit().click();
  await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith(false));
  expect(alert()).toBe('Enter a title.');
  expect(submit().disabled).toBe(false);
});

test('says that the registration was saved when its page has no form any more', async () => {
  serve(() => answer('<main></main>', { notice: '?notice=saved' }));
  submit().click();
  await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith(true));
  expect(alert()).toBeUndefined();
  expect(document.querySelector('#settings [role=status]')?.textContent).toBe(messages().registrationSaved);
});

test('leaves the form to the page once no upload runs', () => {
  uploading = false;
  const posted = serve();
  const stop = vi.fn((event: Event) => event.preventDefault());
  document.addEventListener('submit', stop, { once: true });
  submit().click();
  expect(stop).toHaveBeenCalledOnce();
  expect(posted).toEqual([]);
  expect(submit().disabled).toBe(false);
});
