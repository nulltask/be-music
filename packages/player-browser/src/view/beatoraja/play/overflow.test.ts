import { Container, Graphics, Point } from 'pixi.js';
import { test, expect } from 'vite-plus/test';
import { mountOverflow } from './overflow.ts';

test('overflow covers both shutters but leaves markers, notes and judgment in front', () => {
  const parent = new Container();
  const [back, markers, notes, upper, lower, judge] = [
    new Container(),
    new Container(),
    new Container(),
    new Container(),
    new Container(),
    new Container(),
  ] as const;
  parent.addChild(back, markers, notes, upper, lower, judge);
  const [backdrop, bga] = [new Container(), new Container()] as const;
  const layer = mountOverflow(parent, markers, notes, [backdrop, bga], [upper, lower]);
  expect(parent.children.slice(0, 8)).toEqual([back, upper, lower, backdrop, bga, markers, notes, judge]);
  layer.update(640, { topY: 10, bottomY: 410 }, { sudden: 0.25, hidden: 0.1, lift: 0.1 });
  const mask = notes.mask as Graphics;
  expect(mask.containsPoint(new Point(10, 109))).toBe(true);
  expect(mask.containsPoint(new Point(10, 111))).toBe(false);
  expect(mask.containsPoint(new Point(10, 329))).toBe(false);
  expect(mask.containsPoint(new Point(10, 331))).toBe(true);
  layer.update(640, undefined, undefined);
  expect(notes.mask).toBeUndefined();
  layer.dispose();
  expect(mask.destroyed).toBe(true);
  parent.destroy({ children: true });
});
