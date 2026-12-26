import { describe, expect, test } from 'vite-plus/test';
import { FrameRate, readScreenClock, showsChartBGA } from './screen-clock.ts';

describe('FrameRate', () => {
  test('averages the frame intervals, and reads 0 before there is one', () => {
    const rate = new FrameRate();
    expect(rate.fps).toBe(0);
    rate.tick(1000);
    expect(rate.fps).toBe(0);
    for (let frame = 1; frame <= 60; frame += 1) rate.tick(1000 + frame * (1000 / 60));
    expect(rate.fps).toBe(60);
  });

  test('forgets the frames past its ring', () => {
    const rate = new FrameRate();
    for (let frame = 0; frame < 30; frame += 1) rate.tick(frame * 1000);
    for (let frame = 0; frame < 120; frame += 1) rate.tick(100_000 + frame * 10);
    expect(rate.fps).toBe(100);
  });
});

test('reads the wall clock, the time the page has run and the frame rate', () => {
  const clock = readScreenClock(new FrameRate());
  expect(clock.wallClock.year).toBeGreaterThan(2000);
  expect(clock.operatingMs).toBeGreaterThanOrEqual(0);
  expect(clock.fps).toBe(0);
});

test('shows the BGA by the option, AUTOPLAY_ONLY in AUTO PLAY alone', () => {
  expect(showsChartBGA('ON', false)).toBe(true);
  expect(showsChartBGA(undefined, false)).toBe(true);
  expect(showsChartBGA('OFF', true)).toBe(false);
  expect([false, true].map((autoPlay) => showsChartBGA('AUTOPLAY_ONLY', autoPlay))).toEqual([false, true]);
});
