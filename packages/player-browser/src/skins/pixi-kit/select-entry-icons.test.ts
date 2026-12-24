import { expect, test } from 'vite-plus/test';
import { Container, Graphics } from 'pixi.js';
import { SelectEntryIcons } from './select-entry-icons.ts';

test('turns only the loading ring around its center until the list is rebuilt', () => {
  const layer = new Container();
  const row = layer.addChild(new Graphics());
  const icons = new SelectEntryIcons(0xffffff);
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
