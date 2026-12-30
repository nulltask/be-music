import { afterEach, expect, test, vi } from 'vite-plus/test';
import { answersPart, holdControls, watchInPlaceUpdates, type InPlaceUpdate } from './in-place-updates.ts';

// htmx's events as it sends them. The Registry's and the Scoreboard's client tests run this with htmx itself.

const root = document.implementation.createHTMLDocument();
const start = vi.fn<Parameters<typeof watchInPlaceUpdates>[1]>();
watchInPlaceUpdates(root, start);

afterEach(() => {
  start.mockReset();
  document.body.replaceChildren();
});

/** Sends one of htmx's events and says whether the page let it go on. */
const send = (name: string, detail: object) =>
  root.dispatchEvent(new CustomEvent(`htmx:${name}`, { detail, cancelable: true }));

function handlers() {
  return { updated: vi.fn(), failed: vi.fn(), finished: vi.fn() } satisfies InPlaceUpdate;
}

const part = (html: string) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return [{ type: 'main', fragment: template.content }];
};
const partOf = (source: Element | null = null) => ({
  sourceElement: source,
  target: root.createElement('main'),
  select: '#main',
  request: { method: 'post', action: '/act' },
});

test('tells the page what is asked for and by what', () => {
  start.mockReturnValue({});
  const form = document.createElement('form');
  send('before:request', { ctx: partOf(form) });
  send('before:request', { ctx: { target: root.body, request: { method: 'GET', action: '/back' } } });
  expect(start.mock.calls).toEqual([
    [{ source: form, method: 'POST', action: '/act', wholePage: false }],
    [{ source: null, method: 'GET', action: '/back', wholePage: true }],
  ]);
});

test('two updates under way at once each hear of their own end', () => {
  const [poll, form] = [handlers(), handlers()];
  start.mockReturnValueOnce(poll).mockReturnValueOnce(form);
  const [polled, sent] = [partOf(), partOf()];
  send('before:request', { ctx: polled });
  send('before:request', { ctx: sent });
  send('after:swap', { ctx: polled });
  send('finally:request', { ctx: polled });
  expect([poll.updated, poll.finished, form.updated, form.finished].map((run) => run.mock.calls.length)).toEqual([
    1, 1, 0, 0,
  ]);
  send('error', { ctx: sent, error: new TypeError('Failed to fetch') });
  send('finally:request', { ctx: sent });
  expect(form.failed).toHaveBeenCalledExactlyOnceWith({ status: undefined, error: expect.any(TypeError) });
  expect(form.finished).toHaveBeenCalledOnce();
  expect(poll.failed).not.toHaveBeenCalled();
});

test('a request the page holds back is not sent, and is no update', () => {
  start.mockReturnValue(false);
  const ctx = partOf();
  expect(send('before:request', { ctx })).toBe(false);
  expect(send('finally:request', { ctx })).toBe(true);
});

test('an answer without the part changes nothing and is a failure', () => {
  const update = handlers();
  start.mockReturnValue(update);
  const ctx = { ...partOf(), response: { status: 502 } };
  send('before:request', { ctx });
  expect(send('before:swap', { ctx, tasks: part('') })).toBe(false);
  expect(update.failed).toHaveBeenCalledExactlyOnceWith({ status: 502, error: expect.any(Error) });
  expect(update.updated).not.toHaveBeenCalled();
});

test.each([
  ['a part', { select: '#main', status: 200 }, '<main></main>', true],
  ['a refused form', { select: '#main', status: 422 }, '<main></main>', true],
  ['a page the server failed on', { select: '#main', status: 500 }, '<main></main>', false],
  ['another page', { select: '#main', status: 200 }, '', false],
  ['a whole page, whatever it holds', { status: 502 }, '', true],
])('takes %s for what it is', (_name, answer, html, taken) => {
  expect(answersPart(answer, part(html))).toBe(taken);
});

test('a page that brought only its header has no part', () => {
  expect(
    answersPart({ select: 'main', status: 200 }, [{ type: 'oob', fragment: part('<header></header>')[0]!.fragment }]),
  ).toBe(false);
});

test('a request a newer one replaced does not fail, and one that timed out does', () => {
  const update = handlers();
  start.mockReturnValue(update);
  const aborted = new DOMException('Aborted', 'AbortError');
  const request = (reason?: string) => {
    const controller = new AbortController();
    controller.abort(reason);
    return { ...partOf(), request: { method: 'GET', action: '/', signal: controller.signal } };
  };
  for (const reason of [undefined, 'timeout']) {
    const ctx = request(reason);
    send('before:request', { ctx });
    send('error', { ctx, error: aborted });
    expect(update.failed).toHaveBeenCalledTimes(reason === undefined ? 0 : 1);
  }
});

test('held controls come back on, except those the page keeps off or has brought up to date', () => {
  document.body.innerHTML = '<button></button><button disabled></button><fieldset></fieldset><button></button>';
  const controls = [...document.querySelectorAll<HTMLButtonElement | HTMLFieldSetElement>('button, fieldset')];
  const release = holdControls(controls);
  expect(controls.map((control) => control.disabled)).toEqual([true, true, true, true]);
  // An in-place update takes the marks away: here it turned the last button off, as a rival first in the list has.
  controls[3]!.removeAttribute('data-held');
  release();
  expect(controls.map((control) => control.disabled)).toEqual([false, true, false, true]);
  expect(document.querySelector('[data-held]')).toBeNull();
});
