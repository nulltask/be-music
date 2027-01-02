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

function open() {
  opened = [];
  document.body.innerHTML = `<form data-track-selection="50">
    <label data-select-all hidden><input type="checkbox"></label>
    <ol data-compact-list>${row('a')}${row('b')}${row('c', false)}</ol>
    <span data-selected-count></span><select name="visibility"><option value=""></option></select>
    <button type="submit" formmethod="get" formaction="/studio/transfers/new" data-transfer-selected>Transfer</button>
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
