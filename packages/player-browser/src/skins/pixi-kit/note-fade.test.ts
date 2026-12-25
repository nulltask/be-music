import { Container, Graphics } from 'pixi.js';
import { expect, test } from 'vite-plus/test';
import { noteGraphicsAt } from './note-fade.ts';
import { ChildPool } from './pools.ts';

test('draws opaque notes into the shared graphics and each faded note into its own', () => {
  const opaque = new Graphics();
  const faded = new ChildPool(new Container());
  faded.begin();
  expect(noteGraphicsAt(opaque, faded)).toBe(opaque);
  expect(noteGraphicsAt(opaque, faded, 1)).toBe(opaque);
  const first = noteGraphicsAt(opaque, faded, 0.4);
  const second = noteGraphicsAt(opaque, faded, 0.7);
  expect(first).not.toBe(opaque);
  expect(second).not.toBe(first);
  expect([opaque.alpha, first.alpha, second.alpha]).toEqual([1, 0.4, 0.7]);
  faded.end();
  faded.destroy();
});
