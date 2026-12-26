import { describe, expect, it } from 'vite-plus/test';
import { resolveBeatorajaSkinIncludes, type BeatorajaIncludedFile } from './includes.ts';

/** Reads from `files`, a path being relative to the folder of the file that names it. */
function reader(files: Readonly<Record<string, unknown>>) {
  return (path: string, from: string): BeatorajaIncludedFile | undefined => {
    const full = `${from.slice(0, from.lastIndexOf('/') + 1)}${path}`;
    return full in files ? { path: full, value: files[full] } : undefined;
  };
}

describe('resolveBeatorajaSkinIncludes', () => {
  it('puts the entries of an included list among those of the list it stands in', () => {
    const read = reader({ 'skin/parts/a.json': [{ id: 2 }, { id: 3 }], 'skin/one.json': { id: 4 } });
    const skin = { image: [{ id: 1 }, { include: 'parts/a.json' }, { include: 'one.json' }, { include: 'none.json' }] };
    expect(resolveBeatorajaSkinIncludes(skin, 'skin/play.json', read)).toEqual({
      image: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    });
  });

  it('stands for a whole list or one object, and for nothing without the file', () => {
    const read = reader({ 'a.json': { id: 1 }, 'gauge.json': { id: 'gauge', nodes: [1] } });
    const skin = {
      image: { include: 'a.json' },
      text: { id: 'single' },
      gauge: { include: 'gauge.json' },
      note: { include: 'none.json' },
    };
    expect(resolveBeatorajaSkinIncludes(skin, 'play.json', read)).toEqual({
      image: [{ id: 1 }],
      text: [{ id: 'single' }],
      gauge: { id: 'gauge', nodes: [1] },
    });
  });

  it('reads what an included file includes from its own folder, and never a file inside itself', () => {
    const read = reader({
      'skin/parts/a.json': [{ id: 1 }, { include: 'b.json' }, { include: 'a.json' }],
      'skin/parts/b.json': [{ id: 2, dst: { x: 5 } }],
    });
    expect(
      resolveBeatorajaSkinIncludes({ destination: [{ include: 'parts/a.json' }] }, 'skin/play.json', read),
    ).toEqual({ destination: [{ id: 1 }, { id: 2, dst: [{ x: 5 }] }] });
  });

  it('reads the includes of conditional entries, leaving the conditions', () => {
    const read = reader({ 'a.json': [{ id: 1 }], 'b.json': { id: 2 } });
    const skin = {
      value: [
        { if: [901], values: { include: 'a.json' } },
        { if: [902], value: { include: 'b.json' } },
      ],
    };
    expect(resolveBeatorajaSkinIncludes(skin, 'play.json', read)).toEqual({
      value: [
        { if: [901], values: [{ id: 1 }] },
        { if: [902], value: { id: 2 } },
      ],
    });
  });

  it('gives back a skin without includes as it is', () => {
    const skin = { type: 0, image: [{ id: 1 }], bpmgraph: { include: 'a.json' } };
    expect(resolveBeatorajaSkinIncludes(skin, 'play.json', reader({ 'a.json': {} }))).toBe(skin);
  });
});
