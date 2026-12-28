import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

afterEach(() => document.body.replaceChildren());

test('redraws the judge line in the resized device-pixel canvas and clears it when its data is removed', async () => {
  const judgeLine = document.createElement('be-music-judge-line');
  judgeLine.rect = { x: 100, y: 200, w: 20, h: 10 };
  judgeLine.data = { y: 204, runs: [{ left: 105, right: 115 }] };
  judgeLine.style.cssText = 'width: 40px; height: 20px';
  document.body.append(judgeLine);
  await judgeLine.updateComplete;
  const canvas = judgeLine.shadowRoot!.querySelector('canvas')!;
  const context = canvas.getContext('2d')!;
  const ratio = devicePixelRatio;
  const pixel = (x: number, y: number) => [
    ...context.getImageData(Math.floor(x * ratio), Math.floor(y * ratio), 1, 1).data,
  ];

  await expect.poll(() => [canvas.width, canvas.height]).toEqual([40 * ratio, 20 * ratio]);
  expect(pixel(20, 10)).toEqual([255, 168, 179, 255]);
  expect(pixel(4, 10)).toEqual([0, 0, 0, 0]);

  judgeLine.style.width = '60px';
  judgeLine.style.height = '40px';
  await expect.poll(() => [canvas.width, canvas.height]).toEqual([60 * ratio, 40 * ratio]);
  expect(pixel(30, 20)).toEqual([255, 168, 179, 255]);
  expect(pixel(12, 10)).toEqual([0, 0, 0, 0]);

  judgeLine.data = undefined;
  await judgeLine.updateComplete;
  expect(pixel(30, 20)).toEqual([0, 0, 0, 0]);
  // With nothing to draw, the canvas leaves the page's layers; it comes back with the next line.
  expect(canvas.hidden).toBe(true);
  judgeLine.data = { y: 204, runs: [{ left: 105, right: 115 }] };
  await judgeLine.updateComplete;
  expect(canvas.hidden).toBe(false);
  expect(pixel(30, 20)).toEqual([255, 168, 179, 255]);
});

test('keeps a canvas whose data paints the same pixels, and hides one with nothing to paint', async () => {
  const lanes = document.createElement('be-music-lanes');
  const lane = { channel: '11', kind: 'white' as const, x: 0, w: 20, top: 0, bottom: 40, beam: 0 };
  lanes.rect = { x: 0, y: 0, w: 20, h: 40 };
  lanes.data = { lanes: [lane] };
  lanes.style.cssText = 'width: 20px; height: 40px';
  document.body.append(lanes);
  await lanes.updateComplete;
  const canvas = lanes.shadowRoot!.querySelector('canvas')!;
  await expect.poll(() => canvas.width).toBe(20 * devicePixelRatio);
  let clears = 0;
  const context = canvas.getContext('2d')!;
  const clearRect = context.clearRect.bind(context);
  context.clearRect = (...args) => {
    clears += 1;
    clearRect(...args);
  };
  lanes.data = { lanes: [{ ...lane }] };
  await lanes.updateComplete;
  expect(clears).toBe(0);
  lanes.data = { lanes: [{ ...lane, beam: 0.5 }] };
  await lanes.updateComplete;
  expect(clears).toBe(1);
  lanes.data = { lanes: [] };
  await lanes.updateComplete;
  expect(canvas.hidden).toBe(true);
});
