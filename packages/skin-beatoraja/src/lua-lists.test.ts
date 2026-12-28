import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaDestinations } from './elements/destination.ts';
import { readBeatorajaLuaLists } from './lua-lists.ts';
import { loadBeatorajaSkin } from './skin.ts';

describe('readBeatorajaLuaLists', () => {
  it('takes the values of a table in the place of a list, its indexes first', () => {
    const skin = {
      type: 0,
      destination: { background: { id: 'bg' }, 1: { id: 'a' }, 3: { id: 'c', op: { 1: 901, 3: 32 } }, 0: { id: 'z' } },
      property: [{ name: 'Side', item: { 2: { name: '2P', op: 921 }, 1: { name: '1P', op: 920 }, n: 2 } }],
    };
    expect(readBeatorajaLuaLists(skin)).toEqual({
      type: 0,
      destination: [{ id: 'a' }, { id: 'c', op: [901, 32] }, { id: 'bg' }, { id: 'z' }],
      property: [{ name: 'Side', item: [{ name: '1P', op: 920 }, { name: '2P', op: 921 }, 2] }],
    });
  });

  it('goes into the lists of the note, the gauge, the judge and the song list', () => {
    const list = { 1: 'a', 3: 'b' };
    const dst = { 1: { x: 1 }, note: { y: 2 } };
    expect(
      readBeatorajaLuaLists({
        note: { id: 'notes', note: list, dst, group: { line: { id: 'bar', dst } } },
        gauge: { id: 'gauge', nodes: list },
        judge: { 2: { id: 'judge', images: [{ id: 'pg', dst }] } },
        songlist: { id: 'songs', clickable: { 1: 4, 3: 5 }, liston: { 2: { id: 'bar', dst } } },
      }),
    ).toEqual({
      note: {
        id: 'notes',
        note: ['a', 'b'],
        dst: [{ x: 1 }, { y: 2 }],
        group: [{ id: 'bar', dst: [{ x: 1 }, { y: 2 }] }],
      },
      gauge: { id: 'gauge', nodes: ['a', 'b'] },
      judge: [{ id: 'judge', images: [{ id: 'pg', dst: [{ x: 1 }, { y: 2 }] }] }],
      songlist: { id: 'songs', clickable: [4, 5], liston: [{ id: 'bar', dst: [{ x: 1 }, { y: 2 }] }] },
    });
  });

  it('gives a skin of lists back as it is, and leaves objects and conditions alone', () => {
    const skin = {
      type: 0,
      gauge: { id: 'gauge', nodes: ['a'] },
      bga: { id: 'bga' },
      destination: [{ id: 'a', op: [1], dst: [{ x: 1 }], mouseRect: { x: 1 } }],
      image: { if: [901], values: [{ id: 'a' }] },
    };
    expect(readBeatorajaLuaLists(skin)).toBe(skin);
    expect(readBeatorajaLuaLists(null)).toBeNull();
  });
});

describe('the tables of a Lua skin', () => {
  const load = (source: string, skinConfig: object | undefined = {}) => {
    const files = new Map([['a.luaskin', new TextEncoder().encode(source)]]);
    const result = loadBeatorajaSkin({ entryPath: 'a.luaskin', files, skinConfig });
    if (!result.ok) throw new Error(result.error.message);
    return result;
  };

  it('are lists with a gap or a name among the entries', () => {
    const { skin } = load(`local two = false
      return { type = 0, destination = {
        base = { id = "base", dst = { { x = 1 } } },
        { id = "a", op = { 901, two and 921 or nil, 32 }, draw = "option(1)", dst = { { x = 1 }, nil, { x = 2 } } },
      } }`);
    const destinations = normalizeBeatorajaDestinations(skin!.destination);
    expect(destinations.map(({ id, op, dst }) => [id, op, dst.length])).toEqual([
      ['a', [901, 32], 2],
      ['base', [], 1],
    ]);
    // The scripts in them are functions too.
    expect(destinations[0]!.draw).toMatchObject({ kind: 'beatoraja-lua-function' });
  });

  it('are lists in the header', () => {
    const { header } = load(
      `return { type = 0, property = { n = 1, { name = "Side", item = { { name = "1P", op = 920 }, nil, { name = "2P", op = 921 } } } } }`,
      undefined,
    );
    expect(header.property?.[0]).toEqual({
      name: 'Side',
      item: [
        { name: '1P', op: 920 },
        { name: '2P', op: 921 },
      ],
    });
  });

  it('may hold themselves or lie deep', () => {
    const cyclic = load(`local skin = { type = 0, w = 1920, image = { { id = "a" } } }
      skin.self = skin skin.image[1].skin = skin skin.globals = _G return skin`);
    expect(cyclic.header.w).toBe(1920);
    expect(cyclic.skin!.image).toEqual([{ id: 'a', skin: null }]);
    const deep = load(`local skin = { type = 0, w = 1920 }
      local at = skin for i = 1, 50000 do at.next = {} at = at.next end return skin`);
    expect(deep.header.w).toBe(1920);
    // One table in two places is read in both.
    const shared = load(`local dst = { { x = 1 } }
      return { type = 0, destination = { { id = "a", dst = dst }, { id = "b", dst = dst } } }`);
    expect(shared.skin!.destination).toEqual([
      { id: 'a', dst: [{ x: 1 }] },
      { id: 'b', dst: [{ x: 1 }] },
    ]);
  });

  it('may lie ten levels deep', () => {
    const { skin } = load('return { type = 0, a = { { { { { { { { { { 7 } } } } } } } } } } }');
    expect(JSON.stringify((skin as unknown as { a: unknown }).a)).toBe('[[[[[[[[[[7]]]]]]]]]]');
  });
});
