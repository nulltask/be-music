import { expect, test } from 'vite-plus/test';
import { blankNotes, sameBGA, sameBombs, sameJudgeLine, sameLaneCovers, sameLanes, sameNotes } from './part-data.ts';

const lane = { channel: '11', kind: 'white' as const, x: 10, w: 20, top: 0, bottom: 400, beam: 0 };

test('compares lanes by what they paint', () => {
  const a = { lanes: [lane] };
  expect(sameLanes(a, { lanes: [{ ...lane, pressedAtMs: 5 }] })).toBe(true);
  expect(sameLanes(undefined, undefined)).toBe(true);
  expect(sameLanes(a, undefined)).toBe(false);
  expect(sameLanes(a, { lanes: [] })).toBe(false);
  expect(sameLanes(a, { lanes: [{ ...lane, beam: 0.2 }] })).toBe(false);
  expect(sameLanes(a, { lanes: [{ ...lane, holding: true }] })).toBe(false);
  expect(sameLanes(a, { lanes: [{ ...lane, holding: false }] })).toBe(true);
  expect(sameLanes(a, { lanes: [{ ...lane, kind: 'black' }] })).toBe(false);
  expect(sameLanes(a, { lanes: [{ ...lane, x: 11 }] })).toBe(false);
});

test('compares judge lines and lane covers by their geometry', () => {
  const line = { y: 300, runs: [{ left: 0, right: 100 }] };
  expect(sameJudgeLine(line, { y: 300, runs: [{ left: 0, right: 100 }] })).toBe(true);
  expect(sameJudgeLine(line, { y: 301, runs: [{ left: 0, right: 100 }] })).toBe(false);
  expect(sameJudgeLine(line, { y: 300, runs: [{ left: 0, right: 100, y: 280 }] })).toBe(false);
  const area = { left: 0, right: 100, top: 0, bottom: 300, sudden: 0.2, hidden: 0 };
  expect(sameLaneCovers({ areas: [area] }, { areas: [{ ...area, lift: 0 }] })).toBe(true);
  expect(sameLaneCovers({ areas: [area] }, { areas: [{ ...area, sudden: 0.3 }] })).toBe(false);
  expect(sameLaneCovers({ areas: [area] }, { areas: [] })).toBe(false);
});

test('treats only frames without notes or bombs as the same', () => {
  const empty = { notes: [], longNotes: [], mines: [], measureLines: [], nowMs: 0, whiteLaneWidth: 20 };
  expect(blankNotes(empty)).toBe(true);
  expect(sameNotes(empty, { ...empty, nowMs: 16 })).toBe(true);
  const line = { ...empty, measureLines: [{ side: '1P' as const, x: 0, y: 10, w: 100 }] };
  expect(blankNotes(line)).toBe(false);
  expect(sameNotes(line, { ...line })).toBe(false);
  expect(sameNotes(empty, undefined)).toBe(false);
  expect(blankNotes({ ...empty, invisibleNotes: [] })).toBe(true);
  expect(blankNotes({ ...empty, invisibleNotes: [{ kind: 'white', x: 0, y: 10, w: 20 }] })).toBe(false);
  expect(blankNotes({ ...empty, freeZones: [{ kind: 'scratch', x: 0, w: 20, top: 10, bottom: 40 }] })).toBe(false);
  expect(sameBombs({ bombs: [] }, { bombs: [] })).toBe(true);
  const bomb = { channel: '11', kind: 'white' as const, x: 0, y: 0, w: 20, elapsedMs: 10, seed: 1 };
  expect(sameBombs({ bombs: [bomb] }, { bombs: [bomb] })).toBe(false);
});

test('keeps a BGA of the same still images, and repaints a video or a canvas every frame', () => {
  const still = new (class FakeImage {
    readonly naturalWidth = 256;
  })() as unknown as CanvasImageSource;
  const video = { naturalWidth: 0, videoWidth: 256 } as unknown as CanvasImageSource;
  const canvas = { width: 256, height: 256 } as unknown as CanvasImageSource;
  const frame = (base: CanvasImageSource, extra: object = {}) => ({
    shown: true,
    frame: { base, poorActive: false, ...extra },
  });
  expect(sameBGA(frame(still), frame(still))).toBe(true);
  expect(sameBGA(frame(video), frame(video))).toBe(false);
  expect(sameBGA(frame(canvas), frame(canvas))).toBe(false);
  expect(sameBGA(frame(still), frame(still, { poorActive: true }))).toBe(false);
  expect(sameBGA(frame(still, { videoFile: video }), frame(still, { videoFile: video }))).toBe(false);
  expect(sameBGA(frame(still), frame(still, { opacity: { base: 0.5, layer: 1, layer2: 1, poor: 1 } }))).toBe(false);
  expect(sameBGA(frame(still), frame(still, { origins: { base: { x: 0, y: 0 } } }))).toBe(false);
  expect(
    sameBGA(frame(still, { origins: { base: { x: 1, y: 2 } } }), frame(still, { origins: { base: { x: 1, y: 2 } } })),
  ).toBe(true);
  expect(sameBGA(frame(still, { stacks: [] }), frame(still))).toBe(false);
  expect(
    sameBGA(
      frame(still, { stacks: [{ base: still, poorActive: false, alpha: 1 }] }),
      frame(still, { stacks: [{ base: still, poorActive: false, alpha: 0.5 }] }),
    ),
  ).toBe(false);
  expect(sameBGA({ shown: false, frame: undefined }, { shown: false, frame: { poorActive: false } })).toBe(true);
  expect(sameBGA({ shown: true, frame: undefined }, { shown: false, frame: undefined })).toBe(false);
});
