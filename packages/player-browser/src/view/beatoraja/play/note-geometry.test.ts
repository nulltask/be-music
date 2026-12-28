import { describe, expect, it } from 'vite-plus/test';
import {
  BeatorajaQuarterClock,
  beatorajaNoteFall,
  beatorajaNoteFallDelayMs,
  beatorajaNoteFallLimit,
  beatorajaNotePulse,
  placeBeatorajaNote,
  resolveBeatorajaHCNBody,
} from './note-geometry.ts';

describe('beatorajaNotePulse (LaneRenderer noteExpansionTime 9 ms / noteContractionTime 150 ms)', () => {
  it('grows within 9 ms of a quarter note and shrinks back within 150 more', () => {
    expect(beatorajaNotePulse(0)).toBe(0);
    expect(beatorajaNotePulse(4.5)).toBe(0.5);
    expect(beatorajaNotePulse(9)).toBe(1);
    expect(beatorajaNotePulse(84)).toBe(0.5);
    expect(beatorajaNotePulse(159)).toBe(0);
    expect(beatorajaNotePulse(160)).toBe(0);
  });

  it('has none before the first quarter note', () => {
    expect(beatorajaNotePulse(-1)).toBe(0);
    expect(beatorajaNotePulse(Number.NaN)).toBe(0);
  });
});

describe('placeBeatorajaNote', () => {
  const lane = { x: 100, w: 40 };

  it('stands a note on its place in the lane', () => {
    expect(placeBeatorajaNote(lane, 500, 12)).toEqual({ x: 100, bottom: 500, w: 40, h: 12 });
  });

  it('moves and sizes the note by the offsets, y up', () => {
    const offset = { x: 3, y: 5, w: 8, h: 4 };
    expect(placeBeatorajaNote(lane, 500, 12, { offset, pulse: { x: 1, y: 1 } })).toEqual({
      x: 103,
      bottom: 495,
      w: 48,
      h: 16,
    });
  });

  it('grows the note around its middle on the beat', () => {
    const offset = { x: 0, y: 0, w: 0, h: 0 };
    expect(placeBeatorajaNote(lane, 500, 20, { offset, pulse: { x: 1.5, y: 1.2 } })).toEqual({
      x: 90,
      bottom: 502,
      w: 60,
      h: 24,
    });
  });
});

it('grows an anchored note around the middle of its resized box', () => {
  const offset = { x: 0, y: 0, w: 10, h: 4 };
  const pulse = { x: 1.5, y: 2 };
  const box = placeBeatorajaNote({ x: 100, w: 40 }, 500, 20, { offset, pulse, anchored: true });
  // The resting box is 50 x 24 from (100, 500) up.
  expect(box).toEqual({ x: 100 - 12.5, bottom: 512, w: 75, h: 48 });
  expect(placeBeatorajaNote({ x: 100, w: 40 }, 500, 20, { offset, pulse }).x).toBe(100 - 17.5);
});

describe('BeatorajaQuarterClock', () => {
  it('counts the quarter notes from each bar line, timed by the frame that finds them passed', () => {
    const clock = new BeatorajaQuarterClock();
    const bars = [0, 4, 6.5];
    expect(clock.follow(bars, -0.5, 1000)).toBeUndefined();
    expect(clock.follow(bars, 0.1, 1100)).toBe(0);
    expect(clock.follow(bars, 0.9, 1400)).toBe(300);
    expect(clock.follow(bars, 1.2, 1500)).toBe(0);
    // The bar line at 6.5 starts a new count in the middle of a beat.
    expect(clock.follow(bars, 6.2, 2000)).toBe(0);
    expect(clock.follow(bars, 6.6, 2100)).toBe(0);
    expect(clock.follow(bars, 7.4, 2300)).toBe(200);
    expect(clock.follow(bars, 7.6, 2400)).toBe(0);
  });

  it('follows a seek back', () => {
    const clock = new BeatorajaQuarterClock();
    clock.follow([0, 4], 5, 1000);
    expect(clock.follow([0, 4], 1.5, 1200)).toBe(0);
    expect(clock.follow([0, 4], 1.8, 1300)).toBe(100);
  });
});

describe('resolveBeatorajaHCNBody', () => {
  it('shows the held body while held, and past the head what the note does to the gauge', () => {
    expect(resolveBeatorajaHCNBody(true, undefined)).toBe('held');
    expect(resolveBeatorajaHCNBody(true, 'gaining')).toBe('held');
    expect(resolveBeatorajaHCNBody(false, undefined)).toBe('unheld');
    expect(resolveBeatorajaHCNBody(false, 'gaining')).toBe('reactive');
    expect(resolveBeatorajaHCNBody(false, 'draining')).toBe('miss');
  });
});

describe('the fall of a missed note (`note.dst2`)', () => {
  const window = (lateMs: number) => ({ earlyMs: 500, lateMs });

  it('starts at the late end of the empty POOR window, or of BAD where the empty POOR has none', () => {
    expect(beatorajaNoteFallDelayMs({ bad: window(183), emptyPoor: window(175) })).toBe(175);
    expect(beatorajaNoteFallDelayMs({ bad: window(200), emptyPoor: window(0) })).toBe(200);
    expect(beatorajaNoteFallDelayMs({ bad: window(200) })).toBe(200);
    expect(beatorajaNoteFallDelayMs(undefined)).toBe(0);
  });

  it('crosses one lane height in four beats', () => {
    expect(beatorajaNoteFall(600, 1)).toBe(150);
    expect(beatorajaNoteFall(600, 0)).toBe(0);
    expect(beatorajaNoteFall(600, -2)).toBe(0);
  });

  it('ends at dst2, and no lower than a lane height under the canvas', () => {
    const lane = { lineY: 800, laneHeight: 600, canvasHeight: 1000 };
    expect(beatorajaNoteFallLimit(50, lane)).toBe(150);
    expect(beatorajaNoteFallLimit(-100, lane)).toBe(300);
    expect(beatorajaNoteFallLimit(-5000, lane)).toBe(800);
    // Above the line there is nothing to fall through.
    expect(beatorajaNoteFallLimit(400, lane)).toBe(0);
  });
});
