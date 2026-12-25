import { describe, expect, test } from 'vite-plus/test';
import { cutPreview, pickPreviewStart, type StereoPCM } from './preview-section.ts';

const RATE = 1000;

/** A song at 1,000 Hz whose level is each of `levels` for a second. */
function song(levels: readonly number[]): StereoPCM {
  const left = new Float32Array(levels.length * RATE);
  for (const [second, level] of levels.entries()) left.fill(level, second * RATE, (second + 1) * RATE);
  return { sampleRate: RATE, left, right: left.slice() };
}
const seconds = (count: number, level: number) => Array.from({ length: count }, () => level);

describe('pickPreviewStart', () => {
  test('starts at the measure whose stretch is the loudest', () => {
    const drop = song([...seconds(20, 0.1), ...seconds(10, 0.8), ...seconds(20, 0.1)]);
    const measures = Array.from({ length: 25 }, (_, index) => index * 2);
    expect(pickPreviewStart(drop, measures, 10)).toBe(20);
  });

  test('takes the earliest of the stretches that are about as loud', () => {
    const even = song([...seconds(4, 0), ...seconds(20, 0.5), ...seconds(20, 0.501)]);
    expect(pickPreviewStart(even, [0, 2, 4, 6, 8, 30], 10)).toBe(4);
  });

  test('starts only where a whole preview is left, whatever the order of the measures', () => {
    const late = song([...seconds(30, 0.1), ...seconds(5, 1)]);
    expect(pickPreviewStart(late, [34, 28, 24, 10, 0], 10)).toBe(24);
  });

  test('starts at the beginning of a song shorter than a preview, and of a silent one', () => {
    expect(pickPreviewStart(song(seconds(5, 0.5)), [0, 2, 4], 10)).toBe(0);
    expect(pickPreviewStart(song(seconds(40, 0)), [0, 2, 4], 10)).toBe(0);
    expect(pickPreviewStart(song([]), [], 10)).toBe(0);
  });
});

describe('cutPreview', () => {
  test('cuts the stretch out of the song and fades both cuts', () => {
    const source = song(seconds(40, 0.5));
    const cut = cutPreview(source, 10, 12);
    expect(cut.left).toHaveLength(12 * RATE);
    expect(cut.right).toHaveLength(12 * RATE);
    expect(cut.left[0]).toBe(0);
    expect(cut.left[1 * RATE]).toBeCloseTo(0.5);
    expect(cut.left[8 * RATE]).toBeCloseTo(0.5);
    // Half way through the three seconds of fade.
    expect(cut.left[10.5 * RATE]).toBeCloseTo(0.25, 2);
    expect(cut.left.at(-1)).toBe(0);
    expect(cut.right).toEqual(cut.left);
    // The song itself is not changed.
    expect(source.left[10 * RATE]).toBe(0.5);
  });

  test('leaves a song shorter than a preview as it is', () => {
    const source = song(seconds(5, 0.5));
    expect(cutPreview(source, 0, 12)).toEqual(source);
  });

  test('does not fade in the beginning of the song', () => {
    const cut = cutPreview(song(seconds(20, 0.5)), 0, 12);
    expect(cut.left[0]).toBe(0.5);
    expect(cut.left.at(-1)).toBe(0);
  });
});
