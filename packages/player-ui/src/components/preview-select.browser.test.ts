import { parseBMS } from '@be-music/chart-parser';
import type { LibraryChart } from '@be-music/player-skin-sdk';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

afterEach(() => document.body.replaceChildren());

test('lists each chart with its names, stats, difficulty, level and genre', async () => {
  const list = document.createElement('be-music-preview-select');
  list.charts = [
    {
      id: 'a',
      title: 'First',
      artist: 'Artist',
      genre: 'POP',
      playLevel: 7,
      totalNotes: 2,
      chart: parseBMS('#DIFFICULTY 3\n#BPM 150\n#00111:0101'),
    },
    { id: 'b', title: 'Second', totalNotes: 1, chart: parseBMS('#BPM 150\n#00111:01') },
  ] as LibraryChart[];
  document.body.append(list);
  await list.updateComplete;
  const requests: unknown[] = [];
  list.addEventListener('activate-request', (event) => requests.push((event as CustomEvent).detail));
  const rows = [...list.shadowRoot!.querySelectorAll<HTMLButtonElement>('li button')];
  expect(rows.map((row) => row.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
    'First Artist 5 KEYS · BPM 150 · 2 notes · 0:02 HYPER · Lv. 7 POP',
    'Second 5 KEYS · BPM 150 · 1 note · 0:02',
  ]);
  rows[1]!.click();
  expect(requests).toEqual([{ index: 1 }]);
});

test('heads the charts of a section, keeps the heading in view and picks by the index in the whole list', async () => {
  const chart = (id: string, title: string, artist: string) =>
    ({ id, title, artist, totalNotes: 1, chart: parseBMS('#BPM 150\n#00111:01') }) as LibraryChart;
  const list = document.createElement('be-music-preview-select');
  list.charts = [
    chart('x', 'Alone', 'Solo'),
    ...Array.from({ length: 12 }, (_, index) => chart(`a${index}`, 'Song', 'Artist')),
    chart('z', 'Song (remix)', 'Other'),
  ];
  list.sections = [
    { title: 'Song', artist: 'Artist', chartIds: [...Array.from({ length: 12 }, (_, index) => `a${index}`), 'z'] },
  ];
  const image = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  list.images = new Map([['a1', image]]);
  list.style.height = '300px';
  document.body.append(list);
  await list.updateComplete;
  const root = list.shadowRoot!;
  const header = root.querySelector<HTMLElement>('.section-header')!;
  expect(header.textContent!.replace(/\s+/g, ' ').trim()).toBe('Song Artist');
  expect(header.querySelector('img')!.src).toBe(image);
  const rows = [...root.querySelectorAll<HTMLButtonElement>('li button')];
  expect(rows[0]!.querySelector('.title')!.textContent).toBe('Alone');
  expect(rows[1]!.querySelector('.title, .artist, .thumb')).toBeNull();
  expect(rows[13]!.querySelector('.title')!.textContent).toBe('Song (remix)');
  expect(rows[13]!.querySelector('.artist')!.textContent).toBe('Other');

  const scroller = root.querySelector<HTMLElement>('[part=list]')!;
  scroller.scrollTop = 300;
  expect(header.getBoundingClientRect().top).toBeCloseTo(scroller.getBoundingClientRect().top, 0);
  const requests: unknown[] = [];
  list.addEventListener('activate-request', (event) => requests.push((event as CustomEvent).detail));
  rows[13]!.click();
  expect(requests).toEqual([{ index: 13 }]);
});
