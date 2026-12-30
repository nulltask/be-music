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
