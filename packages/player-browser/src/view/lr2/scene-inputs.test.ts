import { expect, it } from 'vite-plus/test';
import { LR2FrameRate, lr2ClockNow } from './scene-inputs.ts';

it('reads the local time of day with the month from 1', () => {
  expect(lr2ClockNow(new Date(2026, 11, 26, 14, 5, 9))).toEqual({
    year: 2026,
    month: 12,
    day: 26,
    hour: 14,
    minute: 5,
    second: 9,
  });
});

it('gives the frame rate of the last full second', () => {
  const rate = new LR2FrameRate();
  for (let frame = 0; frame < 50; frame += 1) expect(rate.tick(frame * 20)).toBe(0);
  expect(rate.tick(1000)).toBe(50);
  // Held until the next second is over.
  expect(rate.tick(1010)).toBe(50);
  for (let frame = 0; frame < 24; frame += 1) rate.tick(1040 + frame * 40);
  expect(rate.tick(2000)).toBe(26);
});
