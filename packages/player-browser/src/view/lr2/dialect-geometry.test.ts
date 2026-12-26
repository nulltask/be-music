import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import {
  BeatorajaScratchDiscs,
  clipLR2Cover,
  createLR2PlayOffsets,
  moveByAllOffset,
  resolveBeatorajaLaneHeight,
  resolveBeatorajaLaneTop,
  resolveJudgeDetail,
  resolveJudgeDetailPlace,
  resolveLR2NoteBox,
} from './dialect-geometry.ts';

function dialectSkin(...rows: string[]): LR2Skin {
  const csv = ['#STRETCH,1', '#IMAGE,sheet.png', ...rows].join('\n');
  return loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(csv)]]))!;
}

const NOTE = ['#SRC_NOTE,0,0,0,0,1,1,1,1,0,0', '#DST_NOTE,0,0,75,400,40,10,0,255,255,255,255'];

describe('the lanes', () => {
  test('begin under the lane cover slider and end at the notes’ bottom edge', () => {
    const skin = dialectSkin(
      ...NOTE,
      '#SRC_SLIDER,0,0,0,0,10,10,1,1,0,0,2,400,4',
      '#DST_SLIDER,0,0,75,-450,300,460,0,255,255,255,255',
    );
    expect(resolveBeatorajaLaneTop(skin)).toBe(10);
    expect(resolveBeatorajaLaneHeight(skin)).toBe(400);
  });

  test('begin at the top of the screen without one, or with one wholly off it', () => {
    expect(resolveBeatorajaLaneTop(dialectSkin(...NOTE))).toBe(0);
    expect(resolveBeatorajaLaneHeight(dialectSkin(...NOTE))).toBe(410);
    const above = dialectSkin(
      '#SRC_SLIDER,0,0,0,0,10,10,1,1,0,0,2,400,4',
      '#DST_SLIDER,0,0,75,-500,300,460,0,255,255,255,255',
    );
    expect(resolveBeatorajaLaneTop(above)).toBe(0);
  });
});

test('a cover shows down to its line, whole without one and not at all below it', () => {
  const cover = { y: 300, h: 200 };
  expect(clipLR2Cover(cover, undefined)).toEqual({ h: 200, share: 1 });
  expect(clipLR2Cover(cover, 500)).toEqual({ h: 200, share: 1 });
  expect(clipLR2Cover(cover, 350)).toEqual({ h: 50, share: 0.25 });
  expect(clipLR2Cover(cover, 300)).toBeUndefined();
  expect(clipLR2Cover({ y: 300, h: 0 }, undefined)).toBeUndefined();
});

test('a note takes the whole of its #DST_NOTE and grows with the beat about its lane', () => {
  const lane = { w: 40, h: -10 };
  const plain = { offset: { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 }, pulse: { x: 1, y: 1 } };
  expect(resolveLR2NoteBox(lane, plain)).toEqual({ width: 40, height: 10, dx: 0, dy: 0 });
  const grown = resolveLR2NoteBox(lane, { ...plain, pulse: { x: 1.5, y: 2 } });
  expect(grown).toMatchObject({ width: 60, height: 20, dx: 0 });
});

test('the discs turn against each other, and a held scratch turns its own twice as fast more', () => {
  const discs = new BeatorajaScratchDiscs();
  const free = { '1P': undefined, '2P': undefined };
  discs.follow(1000, free);
  expect([discs.angleOf('1P'), discs.angleOf('2P')]).toEqual([0, 0]);
  discs.follow(1060, free);
  expect(discs.angleOf('1P')).toBeCloseTo(-10);
  expect(discs.angleOf('2P')).toBeCloseTo(10);
  discs.follow(1120, { '1P': 'cw', '2P': 'cw' });
  expect(discs.angleOf('1P')).toBeCloseTo(-40);
  expect(discs.angleOf('2P')).toBeCloseTo(0);
  // A clock that goes back turns nothing.
  discs.follow(500, free);
  expect(discs.angleOf('1P')).toBeCloseTo(-40);
});

test('an offset is a disc’s angle, a cover’s way or what the player set', () => {
  const skin = {
    customOffsets: [{ id: 40, name: 'Frame', axes: ['x', 'y'] }],
    config: { offsets: { 40: { x: 5, y: 7 } } },
  } as unknown as LR2Skin;
  const live = (id: number) => ({ x: 0, y: id * 10, w: 0, h: 0, r: 0, a: 0 });
  const offsetOf = createLR2PlayOffsets(skin, { angleOf: (side) => (side === '1P' ? 12 : 34) }, live);
  expect(offsetOf(1)).toMatchObject({ r: 12, y: 0 });
  expect(offsetOf(2)).toMatchObject({ r: 34, y: 0 });
  expect([3, 4, 5, 6].map((id) => offsetOf(id)?.y)).toEqual([30, 40, 50, 60]);
  expect(offsetOf(40)).toMatchObject({ x: 5, y: 7 });
});

describe('the Judge Detail', () => {
  test('stands from the middle of the first judgment picture, just above it', () => {
    const skin = dialectSkin(
      '#SRC_NOWJUDGE_1P,1,0,0,0,100,20,1,1,0,0',
      '#DST_NOWJUDGE_1P,1,0,80,200,60,20,0,255,255,255,255,1,0,0,0,-1,46',
      '#SRC_NOWJUDGE_1P,0,0,0,0,100,20,1,1,0,0',
      '#DST_NOWJUDGE_1P,0,0,0,300,100,20,0,255,255,255,255,1,0,0,0,-1,46',
    );
    expect(resolveJudgeDetailPlace({ ...skin, height: 720 }, '1P')).toEqual({ x: 110, y: 195, size: 16 });
    expect(resolveJudgeDetailPlace(skin, '2P')).toBeUndefined();
  });

  test('tells the side or the ms of the judgment for half a second', () => {
    const state = (ops: number[], ms?: number) => ({ ops: new Set(ops), number: () => ms });
    expect(resolveJudgeDetail(1998, '1P', 0, state([1242]))?.text).toBe('EARLY');
    expect(resolveJudgeDetail(1998, '2P', 500, state([1263]))?.text).toBe('LATE');
    expect(resolveJudgeDetail(1998, '2P', 501, state([1263]))).toBeUndefined();
    expect(resolveJudgeDetail(1998, '1P', 0, state([]))).toBeUndefined();
    const perfect = resolveJudgeDetail(1999, '1P', 0, state([241], 8));
    const late = resolveJudgeDetail(1999, '1P', 0, state([], -31));
    expect([perfect?.text, late?.text]).toEqual(['+8', '-31']);
    expect(perfect?.color).not.toBe(late?.color);
    expect(resolveJudgeDetail(1997, '1P', 0, state([1242], 8))).toBeUndefined();
  });
});

test('the All offset moves and grows the skin from its bottom left corner', () => {
  const place = { x: 10, y: 20, scaleX: 2, scaleY: 2 };
  const size = { width: 1280, height: 720 };
  expect(moveByAllOffset(place, size, undefined)).toBe(place);
  expect(moveByAllOffset(place, size, { x: 0, y: 0, w: 0, h: 0 })).toEqual(place);
  const moved = moveByAllOffset(place, size, { x: 10, y: 5, w: 50, h: -50 });
  expect(moved).toEqual({ x: 266, y: 668, scaleX: 3, scaleY: 1 });
  // The bottom edge has moved by the y offset alone.
  expect(moved.y + size.height * moved.scaleY).toBe(20 + 1440 - 72);
});
