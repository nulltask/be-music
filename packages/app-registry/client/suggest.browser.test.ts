import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { userEvent } from 'vite-plus/test/browser';
import { mountSuggest } from './suggest.ts';

const SONGS = [
  { id: '00000000-0000-4000-8000-000000000001', label: 'First song' },
  { id: '00000000-0000-4000-8000-000000000002', label: 'Second song' },
];
const submitted = vi.fn((event: Event) => event.preventDefault());

const input = () => document.querySelector<HTMLInputElement>('[name=releaseId]')!;
const list = () => document.querySelector<HTMLElement>('[role=listbox]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role=option]')];
const status = () => document.querySelector('[role=status]')!.textContent!.trim();
/** The option the field names as current, as a screen reader follows it. */
const current = () => document.getElementById(input().getAttribute('aria-activedescendant') ?? '');

beforeEach(() => {
  submitted.mockClear();
  document.body.innerHTML = `<dialog><form>
    <label>Release <input name="releaseId" data-suggest-url="/release-suggestions" data-suggest-list="found"
      data-suggest-empty="No matches."></label>
    <button type="submit">Add</button>
  </form><div id="found"></div></dialog>`;
  document.querySelector('form')!.addEventListener('submit', submitted);
  document.querySelector('dialog')!.showModal();
  vi.stubGlobal('fetch', async (url: string) => Response.json({ items: url.endsWith('q=song') ? SONGS : [] }));
  mountSuggest(input());
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function type(text: string) {
  await userEvent.click(input());
  await userEvent.keyboard(text);
}
async function open() {
  await type('song');
  await vi.waitFor(() => expect(options()).toHaveLength(2));
}

test('the field tells what it opens and whether it is open', async () => {
  expect(input().getAttribute('role')).toBe('combobox');
  expect(input().getAttribute('aria-autocomplete')).toBe('list');
  expect(input().getAttribute('aria-controls')).toBe(list().id);
  expect(input().getAttribute('aria-expanded')).toBe('false');
  expect(list().hidden).toBe(true);
  await open();
  expect(input().getAttribute('aria-expanded')).toBe('true');
  expect(list().hidden).toBe(false);
  expect(list().getAttribute('aria-label')).toBe('Suggestions');
  expect(status()).toBe('2 suggestions');
});

test('the arrow keys move through the options while focus stays in the field', async () => {
  await open();
  expect(current()).toBeNull();
  await userEvent.keyboard('{ArrowDown}');
  expect(current()).toBe(options()[0]);
  expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false']);
  await userEvent.keyboard('{ArrowUp}');
  expect(current()).toBeNull();
  await userEvent.keyboard('{ArrowUp}');
  expect(current()).toBe(options()[1]);
  expect(document.activeElement).toBe(input());
});

test('Enter takes the current option, and sends the form only without one', async () => {
  await open();
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
  expect(input().value).toBe(SONGS[1]!.id);
  expect(submitted).not.toHaveBeenCalled();
  expect(input().getAttribute('aria-expanded')).toBe('false');
  expect(status()).toBe('Second song');
  await userEvent.keyboard('{Enter}');
  expect(submitted).toHaveBeenCalledOnce();
});

test('the Enter that ends an IME conversion takes no option', async () => {
  await open();
  await userEvent.keyboard('{ArrowDown}');
  const enter = { key: 'Enter', bubbles: true, cancelable: true };
  input().dispatchEvent(new KeyboardEvent('keydown', { ...enter, isComposing: true }));
  input().dispatchEvent(new KeyboardEvent('keydown', { ...enter, keyCode: 229 }));
  expect(input().value).toBe('song');
  expect(options()).toHaveLength(2);
});

test('a click takes an option and leaves focus in the field', async () => {
  await open();
  await userEvent.click(options()[0]!);
  expect(input().value).toBe(SONGS[0]!.id);
  expect(document.activeElement).toBe(input());
  expect(status()).toBe('First song');
});

test('Escape closes the list first and the dialog around it next', async () => {
  await open();
  const dialog = document.querySelector('dialog')!;
  await userEvent.keyboard('{Escape}');
  expect(input().getAttribute('aria-expanded')).toBe('false');
  expect(input().value).toBe('song');
  expect(dialog.open).toBe(true);
  await userEvent.keyboard('{Escape}');
  await vi.waitFor(() => expect(dialog.open).toBe(false));
});

test('Tab closes the list and goes on to the next control', async () => {
  await open();
  await userEvent.keyboard('{Tab}');
  expect(input().getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(document.querySelector('button'));
});

test('a press elsewhere leaves the list open with no option current', async () => {
  await open();
  await userEvent.keyboard('{ArrowDown}');
  input().blur();
  expect(options()).toHaveLength(2);
  expect(current()).toBeNull();
  expect(document.querySelector('[aria-selected=true]')).toBeNull();
});

test('a search without a match says so and opens nothing', async () => {
  await type('none');
  await vi.waitFor(() => expect(status()).toBe('No matches.'));
  expect(input().getAttribute('aria-expanded')).toBe('false');
});
