import { renderHTML } from '@be-music/service-web-theme/server';
import { describe, expect, test } from 'vite-plus/test';
import { introductionLanes, notePaths, noteTop } from './introduction-lanes.ts';

/** The rectangles of a path: left, top, right and height. */
const rectanglesOf = (path: string) =>
  [...path.matchAll(/M(-?\d+) (-?\d+)H(-?\d+)v(\d+)H\1z/g)].map((match) => match.slice(1).map(Number));

describe('noteTop', () => {
  test('continues the spacing of the notes in the screenshot', () => {
    // In the picture, key 2 has a note at y = 508 on the first step and one at y = 22 on step 6.
    expect(noteTop(0)).toBe(508);
    expect(noteTop(6)).toBe(22);
    expect(noteTop(7)).toBe(22 - 81);
  });
});

describe('notePaths', () => {
  test('draws every note above the screenshot and inside the lanes', () => {
    for (const { path } of notePaths()) {
      const rectangles = rectanglesOf(path);
      expect(rectangles.length).toBeGreaterThan(0);
      for (const [left, top, right, height] of rectangles) {
        expect(top! + height!).toBeLessThanOrEqual(0);
        expect(left).toBeGreaterThanOrEqual(74);
        expect(right).toBeLessThanOrEqual(510);
      }
    }
  });

  test('puts an outline behind each note, whatever its colour', () => {
    const [outline, ...bands] = notePaths();
    expect(outline!.colour).toBe('#050109');
    const count = (colour: string) => rectanglesOf(bands.find((band) => band.colour === colour)!.path).length;
    expect(rectanglesOf(outline!.path)).toHaveLength(count('#ff2b8a') + count('#fff') + count('#4a86ff'));
  });
});

describe('introductionLanes', () => {
  test('hides the drawing from assistive technology', () => {
    for (const kind of ['notes', 'empty'] as const) {
      expect(renderHTML(introductionLanes(kind))).toMatch(/<div class="intro-lanes"[^>]* aria-hidden="true"/);
    }
  });

  test('has notes above the screenshot and none in the empty lanes', () => {
    expect(renderHTML(introductionLanes('notes'))).toContain('class="intro-notes"');
    expect(renderHTML(introductionLanes('empty'))).not.toContain('class="intro-notes"');
  });
});
