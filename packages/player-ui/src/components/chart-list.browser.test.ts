import type { LibraryChart, LibraryEntry } from '@be-music/player-skin-sdk';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

// A row shows only a chart's id, title, artist and level.
function libraryChart(id: string, title: string, playLevel?: number): LibraryChart {
  return { id, title, artist: `${title} artist`, playLevel } as LibraryChart;
}

const ENTRIES: readonly LibraryEntry[] = [
  { kind: 'folder', folder: { label: 'Songs', charts: [libraryChart('a', 'A'), libraryChart('b', 'B')] } },
  { kind: 'folder', folder: { label: 'Locked', charts: [], disabled: true } },
  { kind: 'chart', chart: libraryChart('c', 'Third', 12) },
];

async function mount(entries = ENTRIES, selectedIndex = 0) {
  const list = document.createElement('be-music-chart-list');
  list.entries = entries;
  list.selectedIndex = selectedIndex;
  document.body.append(list);
  await list.updateComplete;
  const events: [string, unknown][] = [];
  for (const name of ['selection-change', 'activate-request'])
    list.addEventListener(name, (event) => events.push([name, (event as CustomEvent).detail]));
  const rows = () => [...list.shadowRoot!.querySelectorAll<HTMLButtonElement>('button')];
  const key = (index: number, key: string, init: KeyboardEventInit = {}) =>
    rows()[index]!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, ...init }));
  return { list, events, rows, key };
}

afterEach(() => document.body.replaceChildren());

test('shows each entry’s badge or folder icon, title and count or artist, and roves the tab stop with the selection', async () => {
  const { list, rows } = await mount();
  const text = (row: Element, selector: string) => row.querySelector(selector)!.textContent.trim();
  expect(rows().map((row) => [text(row, '.kind'), text(row, 'strong'), text(row, '.muted')])).toEqual([
    ['', 'Songs', '2 charts'],
    ['', 'Locked', '0 charts'],
    ['12', 'Third', 'Third artist'],
  ]);
  expect(rows().map((row) => row.querySelector('.kind svg')?.getAttribute('aria-label') ?? null)).toEqual([
    'Folder',
    'Folder',
    null,
  ]);
  expect(rows().map((row) => [row.getAttribute('aria-current'), row.tabIndex])).toEqual([
    ['true', 0],
    ['false', -1],
    ['false', -1],
  ]);
  expect(rows()[1]!.getAttribute('aria-disabled')).toBe('true');
  list.selectedIndex = 2;
  await list.updateComplete;
  expect(rows().map((row) => row.tabIndex)).toEqual([-1, -1, 0]);
});

test('a folder’s icon names what it lists', async () => {
  const kinds = ['bemuse-server', 'difficulty-table', 'artist', 'team', 'package'] as const;
  const { rows } = await mount(kinds.map((kind) => ({ kind: 'folder', folder: { label: kind, kind, charts: [] } })));
  expect(
    rows().map((row) => {
      const icon = row.querySelector('.kind svg')!;
      return [icon.getAttribute('data-folder-kind'), icon.getAttribute('aria-label')];
    }),
  ).toEqual([
    ['bemuse-server', 'Bemuse server'],
    ['difficulty-table', 'Difficulty table'],
    ['artist', 'Artist'],
    ['team', 'Team'],
    ['package', 'Package'],
  ]);
});

test("shows what the folder says of a chart before the chart's artist", async () => {
  const { rows } = await mount([{ kind: 'chart', chart: libraryChart('c', 'Third', 12), note: '1 to AAA' }]);
  expect(rows()[0]!.querySelector('.text .muted')!.textContent).toBe('1 to AAA · Third artist');
});

test('arrow keys move the selection and wrap at either end', async () => {
  const { events, key } = await mount();
  key(0, 'ArrowUp');
  key(2, 'ArrowDown');
  key(0, 'ArrowDown');
  key(0, 'ArrowDown', { isComposing: true });
  expect(events).toEqual([
    ['selection-change', { index: 2 }],
    ['selection-change', { index: 0 }],
    ['selection-change', { index: 1 }],
  ]);
});

test('Enter opens a row except a disabled folder, and ignores a held or composing key', async () => {
  const { events, key } = await mount();
  key(0, 'Enter');
  key(1, 'Enter');
  key(2, 'Enter', { repeat: true });
  key(2, 'Enter', { isComposing: true });
  expect(events).toEqual([
    ['selection-change', { index: 0 }],
    ['activate-request', { index: 0 }],
    ['selection-change', { index: 1 }],
  ]);
});

test('a click opens a folder but only selects a chart, which opens on a double click', async () => {
  const { events, rows } = await mount();
  rows()[0]!.click();
  rows()[2]!.click();
  rows()[2]!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  rows()[1]!.click();
  expect(events).toEqual([
    ['selection-change', { index: 0 }],
    ['activate-request', { index: 0 }],
    ['selection-change', { index: 2 }],
    ['selection-change', { index: 2 }],
    ['activate-request', { index: 2 }],
    ['selection-change', { index: 1 }],
  ]);
});

test('keeps focus on the list when the selection moves under it', async () => {
  const { list, rows } = await mount();
  rows()[0]!.focus();
  list.selectedIndex = 2;
  await list.updateComplete;
  expect(list.shadowRoot!.activeElement).toBe(rows()[2]);
});

test('disables every row while launching and says when nothing matches', async () => {
  const { list, rows } = await mount();
  list.disabled = true;
  await list.updateComplete;
  expect(rows().every((row) => row.disabled)).toBe(true);
  list.entries = [];
  await list.updateComplete;
  expect(rows()).toHaveLength(0);
  expect(list.shadowRoot!.textContent).toContain('No matching charts.');
});

test('lights the player’s lamp and the opponent’s on a chart’s row without moving its text', async () => {
  const { list, rows } = await mount();
  const left = () => rows()[2]!.querySelector('strong')!.getBoundingClientRect().left;
  const height = () => rows()[2]!.getBoundingClientRect().height;
  const before = [left(), height()];
  expect(list.shadowRoot!.querySelector('.lamp')).toBeNull();
  list.bestRecord = () => ({ lamp: 'EASY' });
  list.scoreboard = () => ({ players: 2, clearedPlayers: 1, rival: { name: 'Ann', exScore: 9, lamp: 'HARD' } });
  await list.updateComplete;
  const lamps = [...list.shadowRoot!.querySelectorAll<HTMLElement>('.lamp')];
  expect(lamps.map((lamp) => [lamp.className, lamp.dataset.lamp])).toEqual([
    ['lamp', 'EASY'],
    ['lamp rival', 'HARD'],
  ]);
  expect([left(), height()]).toEqual(before);
});
