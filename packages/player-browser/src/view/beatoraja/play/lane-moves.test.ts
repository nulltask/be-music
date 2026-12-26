import { describe, expect, test } from 'vite-plus/test';
import { resolveLaneMoves } from './lane-moves.ts';

const note = (channel: string, from: string) => ({ channel, event: { channel: from } });

describe('resolveLaneMoves', () => {
  test("reads one move per lane off its first note, the scratch as lane 0, a long note by its key's lane", () => {
    expect(
      resolveLaneMoves([note('11', '19'), note('11', '12'), note('16', '16'), note('12', '55')], '7', false),
    ).toEqual([
      { side: 1, from: 7, to: 1 },
      { side: 1, from: 0, to: 0 },
      { side: 1, from: 5, to: 2 },
    ]);
  });

  test("names the 2P side's lanes by their own side", () => {
    expect(resolveLaneMoves([note('21', '29')], '14', false)).toEqual([{ side: 2, from: 7, to: 1 }]);
  });

  test('counts from the flipped chart under DP FLIP, and leaves out a note that crosses the sides', () => {
    expect(resolveLaneMoves([note('21', '12')], '14', true)).toEqual([{ side: 2, from: 2, to: 1 }]);
    expect(resolveLaneMoves([note('21', '12')], '14', false)).toEqual([]);
  });
});
