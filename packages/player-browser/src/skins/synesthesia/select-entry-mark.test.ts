import { expect, test } from 'vite-plus/test';
import type { LibraryChart, LibraryCourse, LibraryEntry } from '@be-music/player-skin-sdk';
import { Container, Graphics, type Text } from 'pixi.js';
import { drawSelectEntryMark, SelectEntryIcons } from './select-entry-mark.ts';

test('turns only the loading ring around its center until the list is rebuilt', () => {
  const layer = new Container();
  const row = layer.addChild(new Graphics());
  const icons = new SelectEntryIcons();
  const folder = { label: 'Loading', charts: [] };
  icons.draw(layer, row, { kind: 'folder', folder }, 17, 21);
  expect(layer.children).toHaveLength(1);
  icons.draw(layer, row, { kind: 'folder', folder: { ...folder, kind: 'loading' } }, 19, 21);
  const ring = layer.children[1]!;
  icons.tick(250, 'full');
  expect(ring.rotation).toBeCloseTo(Math.PI / 2);
  expect([ring.x, ring.y, row.rotation]).toEqual([19, 21, 0]);
  icons.tick(250, 'reduced');
  expect(ring.rotation).toBeCloseTo(Math.PI / 4);
  icons.tick(250, 'off');
  expect(ring.rotation).toBe(0);
  icons.reset();
  icons.tick(500, 'full');
  expect(ring.rotation).toBe(0);
  layer.destroy({ children: true });
});

function markOf(entry: LibraryEntry): string[] {
  const layer = new Container();
  const row = new Graphics();
  drawSelectEntryMark(row, layer, entry, 0, 0, 1);
  const texts = layer.children.map((child) => (child as Text).text);
  row.destroy();
  layer.destroy({ children: true });
  return texts;
}

test('marks a chart that is not a file at hand, one tried as one of the library’s', () => {
  const chart = (availability?: LibraryChart['availability']) =>
    markOf({ kind: 'chart', chart: { availability } as LibraryChart });
  expect(chart()).toEqual([]);
  expect(chart('online')).toEqual(['ONLINE']);
  expect(chart('trial')).toEqual(['ONLINE']);
  expect(chart('candidates')).toEqual(['PICK']);
});

test('marks a course with its kind', () => {
  const course = (kind: string) =>
    markOf({ kind: 'course', course: { definition: { kind } } as unknown as LibraryCourse });
  expect(['expert', 'nonstop', 'grade'].map(course)).toEqual([['EXPERT'], ['NONSTOP'], ['DAN']]);
});
