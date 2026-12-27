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
    expect(collectSideBounds({ laneX, chartPlayVariant: '14' }, '1P')).toEqual([
      { left: 0, right: 60, top: 10, bottom: 300 },
    ]);
    expect(collectSideBounds({ laneX, chartPlayVariant: '14' }, '2P')).toEqual([
      { left: 200, right: 260, top: 10, bottom: 300 },
    ]);
  });

  test('covers all the keys of a 9 KEY chart as the one side they are, with keys 6..9 on the 2P bank', () => {
    const laneX = new Map([
      ['11', lane(0, 20)],
      ['15', lane(80, 20)],
      ['22', lane(100, 20)],
      ['25', lane(160, 20)],
    ]);
    const play = { laneX, chartPlayVariant: '9' } as const;
    expect(collectSideBounds(play, '1P')).toEqual([{ left: 0, right: 180, top: 10, bottom: 300 }]);
    expect(collectSideBounds(play, '2P')).toEqual([]);
  });

  test('covers a foot pedal beside the keys with them', () => {
    const laneX = new Map([
      ['16', lane(0, 40)],
      ['11', lane(40, 20)],
      ['26', lane(62, 30)],
    ]);
    expect(collectSideBounds({ laneX, chartPlayVariant: '7', footPedalChannel: '26' }, '1P')).toEqual([
      { left: 0, right: 92, top: 10, bottom: 300 },
    ]);
    expect(collectSideBounds({ laneX, chartPlayVariant: '7', footPedalChannel: '26' }, '2P')).toEqual([]);
  });

  test('leaves the gap to a foot pedal standing apart uncovered', () => {
    const laneX = new Map([
      ['16', lane(0, 40)],
      ['11', lane(40, 20)],
      ['26', lane(220, 40)],
    ]);
    expect(collectSideBounds({ laneX, chartPlayVariant: '7', footPedalChannel: '26' }, '1P')).toEqual([
      { left: 0, right: 60, top: 10, bottom: 300 },
      { left: 220, right: 260, top: 10, bottom: 300 },
    ]);
  });

  test('has nothing to cover without lanes', () => {
    expect(collectSideBounds({ laneX: new Map(), chartPlayVariant: '7' }, '1P')).toEqual([]);
  });
});
