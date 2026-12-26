import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_SKIN_TYPE, normalizeBeatorajaSkinCustomOffsets } from './types.ts';

describe('normalizeBeatorajaSkinCustomOffsets', () => {
  const OWN = [{ name: 'Graph', id: 40, x: 1, y: true, a: 0 }];
  const GRAPH = { name: 'Graph', id: 40, x: true, y: true, w: false, h: false, r: false, a: false };

  it('reads the offsets a skin declares, `1` and `0` as flags, and drops an entry without a name or an id', () => {
    expect(normalizeBeatorajaSkinCustomOffsets([...OWN, { name: 'No id' }, { id: 41 }, null])).toEqual([GRAPH]);
    expect(normalizeBeatorajaSkinCustomOffsets(undefined)).toBeUndefined();
  });

  it("follows a play skin's with the four every play skin has", () => {
    const offsets = normalizeBeatorajaSkinCustomOffsets(OWN, BEATORAJA_SKIN_TYPE.PLAY_7KEYS)!;
    expect(offsets[0]).toEqual(GRAPH);
    expect(offsets.slice(1).map(({ name, id }) => [name, id])).toEqual([
      ['All offset(%)', 10],
      ['Notes offset', 30],
      ['Judge offset', 32],
      ['Judge Detail offset', 33],
    ]);
    expect(offsets[2]).toMatchObject({ x: false, y: false, w: false, h: true, r: false, a: false });
    expect(normalizeBeatorajaSkinCustomOffsets(undefined, BEATORAJA_SKIN_TYPE.PLAY_9KEYS_BATTLE)).toHaveLength(4);
  });

  it('leaves one out that the skin declares itself, and all of them on another screen', () => {
    const judge = { name: 'Judge', id: 32, x: true };
    const ids = normalizeBeatorajaSkinCustomOffsets([judge], BEATORAJA_SKIN_TYPE.PLAY_7KEYS)!.map(({ id }) => id);
    expect(ids).toEqual([32, 10, 30, 33]);
    expect(normalizeBeatorajaSkinCustomOffsets(OWN, BEATORAJA_SKIN_TYPE.RESULT)).toEqual([GRAPH]);
    expect(normalizeBeatorajaSkinCustomOffsets(undefined, BEATORAJA_SKIN_TYPE.RESULT)).toBeUndefined();
  });
});
