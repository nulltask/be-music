import { describe, expect, test } from 'vite-plus/test';
import type { PlayfieldLaneRect } from '../../types.ts';
import { collectSideBounds } from './shutter.ts';

const lane = (x: number, w: number): PlayfieldLaneRect => ({ x, w, top: 10, bottom: 300 }) as PlayfieldLaneRect;

describe('collectSideBounds', () => {
  test('covers each side of a double-play chart by itself', () => {
    const laneX = new Map([
      ['16', lane(0, 40)],
      ['11', lane(40, 20)],
      ['21', lane(200, 20)],
      ['26', lane(220, 40)],
    ]);
    expect(collectSideBounds({ laneX }, '1P')).toEqual([{ left: 0, right: 60, top: 10, bottom: 300 }]);
    expect(collectSideBounds({ laneX }, '2P')).toEqual([{ left: 200, right: 260, top: 10, bottom: 300 }]);
  });

  test('covers a foot pedal beside the keys with them', () => {
    const laneX = new Map([
      ['16', lane(0, 40)],
      ['11', lane(40, 20)],
      ['26', lane(62, 30)],
    ]);
    expect(collectSideBounds({ laneX, footPedalChannel: '26' }, '1P')).toEqual([
      { left: 0, right: 92, top: 10, bottom: 300 },
    ]);
    expect(collectSideBounds({ laneX, footPedalChannel: '26' }, '2P')).toEqual([]);
  });

  test('leaves the gap to a foot pedal standing apart uncovered', () => {
    const laneX = new Map([
      ['16', lane(0, 40)],
      ['11', lane(40, 20)],
      ['26', lane(220, 40)],
    ]);
    expect(collectSideBounds({ laneX, footPedalChannel: '26' }, '1P')).toEqual([
      { left: 0, right: 60, top: 10, bottom: 300 },
      { left: 220, right: 260, top: 10, bottom: 300 },
    ]);
  });

  test('has nothing to cover without lanes', () => {
    expect(collectSideBounds({ laneX: new Map() }, '1P')).toEqual([]);
  });
});
