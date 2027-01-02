import { afterEach, expect, test } from 'vite-plus/test';
import { mountTrackSelection } from './track-selection.ts';

// The parts of the track list (src/pages/my-tracks-page.ts) that a click on a row meets.
const row = (id: string, box = true) => `<li id="row-${id}">
  ${box ? `<label><input type="checkbox" name="release" value="${id}"></label>` : '<span></span>'}
  <a data-row-link href="#/drafts/${id}">Track ${id}</a><span data-badge>Public</span>
  <a data-update-draft href="#/drafts/${id}-update">Update</a>
</li>`;

let opened: string[] = [];
/** Stands for the partial navigation, which leaves a prevented click alone; no click leaves the test's page. */
const navigate = (event: MouseEvent) => {
  const link = (event.target as Element).closest('a');
  if (link === null) return;
  if (!event.defaultPrevented) opened.push(link.getAttribute('href')!);
  event.preventDefault();
};

function open(limit = 50) {
  opened = [];
  document.body.innerHTML = `<form data-track-selection="${limit}">
    <label data-select-all hidden><input type="checkbox"></label>
    <ol data-compact-list>${row('a')}${row('b')}${row('c', false)}</ol>
    <span data-selected-count></span><button type="reset">Clear</button>
    <button type="button" popovertarget="menu" data-selection-action>Visibility</button>
    <div id="menu" popover><button type="submit" name="visibility" value="public">Public</button></div>
    <button type="submit" formmethod="get" formaction="/studio/packages/add" data-selection-action>Package</button>
    <p data-selection-limit hidden>Too many</p>
  </form>`;
  document.addEventListener('click', navigate);
  mountTrackSelection(document);
}

afterEach(() => {
  document.removeEventListener('click', navigate);
  document.body.replaceChildren();
});

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const click = (selector: string, init: MouseEventInit = {}) =>
  find(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...init }));
const selected = () => [...document.querySelectorAll<HTMLInputElement>('[name=release]:checked')].map((b) => b.value);

test('a row opens its page while nothing is selected', () => {
  open();
  click('#row-a [data-row-link]');
  click('#row-a [data-badge]');
  expect(opened).toEqual(['#/drafts/a']);
  expect(selected()).toEqual([]);
});

test('a click anywhere on a row toggles its track while any is selected', () => {
  open();
  click('#row-a input');
  expect(selected()).toEqual(['a']);
  click('#row-b [data-row-link]');
  expect(selected()).toEqual(['a', 'b']);
  expect(find('[data-selected-count]').textContent).toContain('2');
  expect(find<HTMLInputElement>('[data-select-all] input').checked).toBe(true);
  click('#row-b [data-badge]');
  click('#row-a [data-update-draft]');
  expect(selected()).toEqual([]);
  expect(opened).toEqual([]);
  // With the last one cleared, the rows open their pages again.
  click('#row-a [data-row-link]');
  expect(opened).toEqual(['#/drafts/a']);
});

test('the checkbox and its label toggle once', () => {
  open();
  click('#row-a input');
  click('#row-b label');
  expect(selected()).toEqual(['a', 'b']);
  click('#row-b input');
  expect(selected()).toEqual(['a']);
});

test('a row that cannot be selected stays put while any other is', () => {
  open();
  click('#row-a input');
  click('#row-c [data-row-link]');
  expect(selected()).toEqual(['a']);
  expect(opened).toEqual([]);
});

test('a click for a new tab and Enter on a link keep their meaning', () => {
  open();
  click('#row-a input');
  click('#row-b [data-row-link]', { metaKey: true });
  click('#row-b [data-row-link]', { detail: 0 });
  expect(selected()).toEqual(['a']);
  expect(opened).toEqual(['#/drafts/b', '#/drafts/b']);
});

test('the clear button deselects every track and leaves the focus in the list', () => {
  open();
  click('#row-a input');
  click('#row-b input');
  find('[type=reset]').click();
  expect(selected()).toEqual([]);
  expect(find('[data-selected-count]').textContent).toContain('0');
  expect(document.activeElement).toBe(find('[data-select-all] input'));
  click('#row-a [data-row-link]');
  expect(opened).toEqual(['#/drafts/a']);
});

test('every action is off while more are selected than one takes', () => {
  open(1);
  const off = () => [...document.querySelectorAll<HTMLButtonElement>('[data-selection-action]')].map((b) => b.disabled);
  click('#row-a input');
  expect([off(), find('[data-selection-limit]').hidden]).toEqual([[false, false], true]);
  click('#row-b input');
  expect([off(), find('[data-selection-limit]').hidden]).toEqual([[true, true], false]);
});

test('choosing a visibility sends it and closes the menu', () => {
  open();
  click('#row-a input');
  const form = find<HTMLFormElement>('form');
  let sent: FormData | undefined;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sent = new FormData(form, event.submitter);
  });
  find('[popovertarget]').click();
  expect(find('#menu').matches(':popover-open')).toBe(true);
  find('#menu button').click();
  expect([sent?.getAll('release'), sent?.get('visibility')]).toEqual([['a'], 'public']);
  expect(find('#menu').matches(':popover-open')).toBe(false);
});

test('Enter on a checkbox sends nothing', () => {
  open();
  const enter = (selector: string) =>
    find(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(enter('#row-a input')).toBe(false);
  // A button and a link still take it.
  expect(enter('[popovertarget]')).toBe(true);
  expect(enter('#row-a [data-row-link]')).toBe(true);
});
