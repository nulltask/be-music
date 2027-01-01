import { afterEach, expect, test } from 'vite-plus/test';
import { setTextResolution } from './resolution.ts';
import { SkinGraphics } from './skin-graphics.ts';

afterEach(() => setTextResolution(1));

/** The stroke width of the one stroke drawn on `graphics`. */
function strokeWidth(graphics: SkinGraphics): number {
  const instruction = graphics.context.instructions[0]!;
  if (instruction.action !== 'stroke') throw new Error('expected a stroke');
  return instruction.data.style.width;
}

test('widens a stroke under a device pixel to one', () => {
  setTextResolution(0.5);
  const graphics = new SkinGraphics();
  graphics.rect(10, 20, 100, 30).stroke({ color: 0xff8000, width: 1, alpha: 0.5 });
  expect(strokeWidth(graphics)).toBe(2);
  expect(graphics.context.instructions[0]!.data).toMatchObject({ style: { color: 0xff8000, alpha: 0.5 } });
});

test('leaves a stroke alone where it covers a device pixel', () => {
  setTextResolution(1.5);
  const graphics = new SkinGraphics();
  graphics.rect(10, 20, 100, 30).stroke({ color: 0xffffff, width: 1 });
  expect(strokeWidth(graphics)).toBe(1);
});

test('does not change the style it is given', () => {
  setTextResolution(0.5);
  const style = { color: 0xffffff, width: 1 };
  new SkinGraphics().rect(0, 0, 10, 10).stroke(style);
  expect(style.width).toBe(1);
});

test('widens a divider drawn as a filled rectangle', () => {
  setTextResolution(0.5);
  const graphics = new SkinGraphics().rect(0, 40, 480, 1).fill(0xffffff);
  expect(graphics.getLocalBounds()).toMatchObject({ x: 0, y: 40, width: 480, height: 2 });
});
