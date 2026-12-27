import { describe, expect, test } from 'vite-plus/test';
import { resolveLaneSides } from './lane-sides.ts';

describe('resolveLaneSides', () => {
  test('lists the sides with a lane, 1P first', () => {
    expect(resolveLaneSides(['11', '12', '16'], '7')).toEqual(['1P']);
    expect(resolveLaneSides(['26', '21', '11'], '14')).toEqual(['1P', '2P']);
    expect(resolveLaneSides(['21'], '14')).toEqual(['2P']);
  });

  test('a 9 KEY chart is one side, whichever bank its keys 6..9 are on', () => {
    expect(resolveLaneSides(['11', '12', '13', '14', '15', '22', '23', '24', '25'], '9')).toEqual(['1P']);
    expect(resolveLaneSides(['11', '12', '13', '14', '15', '16', '17', '18', '19'], '9')).toEqual(['1P']);
  });

  test('a generic keyboard past 35 keys is one side', () => {
    expect(resolveLaneSides(['11', '1Z', '21'], 'generic-36')).toEqual(['1P']);
  });

  test('a foot pedal chart is one side', () => {
    expect(resolveLaneSides(['11', '12', '26', '16'], '14', '26')).toEqual(['1P']);
  });

  test('no lanes, no sides', () => {
    expect(resolveLaneSides([], '7')).toEqual([]);
  });
});
