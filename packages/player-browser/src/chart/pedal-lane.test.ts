import { describe, expect, it } from 'vite-plus/test';
import { resolvePedalSkinLane, resolvePedalSkinLayout } from './pedal-lane.ts';

describe('resolvePedalSkinLane', () => {
  it.each([
    ['17', 19],
    ['26', 19],
    ['17', 4],
    ['26', 4],
  ])('numbers keys, pedal %s and scratch 1 to 9 on skin type %i', (pedal, type) => {
    const slots = ['11', '12', '13', '14', '15', '18', '19', pedal, '16'].map((channel) =>
      resolvePedalSkinLane(channel, pedal, type),
    );
    expect(slots).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((slot) => ({ layout: '9', side: 1, slot })));
  });

  it.each(['17', '26'])('puts pedal %s on the 2P scratch of a double-play skin', (pedal) => {
    expect(resolvePedalSkinLane(pedal, pedal, 2)).toEqual({ layout: '14', side: 2, slot: 0 });
    expect(resolvePedalSkinLane('16', pedal, 2)).toEqual({ layout: '14', side: 1, slot: 0 });
    expect(resolvePedalSkinLane('19', pedal, 2)).toEqual({ layout: '14', side: 1, slot: 7 });
    expect(resolvePedalSkinLane(pedal, pedal, undefined)).toEqual({ layout: '14', side: 2, slot: 0 });
  });

  it('leaves the keys a 10KEYS skin has no lane for out', () => {
    expect(resolvePedalSkinLane('26', '26', 3)).toEqual({ layout: '10', side: 2, slot: 0 });
    expect(resolvePedalSkinLane('15', '26', 3)).toEqual({ layout: '10', side: 1, slot: 5 });
    expect(resolvePedalSkinLane('18', '26', 3)).toBeUndefined();
  });
});

it('numbers the lanes by the layout of the skin type', () => {
  expect([19, 4, 3, 2, undefined].map(resolvePedalSkinLayout)).toEqual(['9', '9', '10', '14', '14']);
});
