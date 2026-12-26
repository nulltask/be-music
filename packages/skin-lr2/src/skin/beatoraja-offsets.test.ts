import { describe, expect, it } from 'vite-plus/test';
import {
  listBuiltInPlayOptions,
  listCustomOffsets,
  parseCustomOffset,
  parseRemovedPlayOptions,
} from './beatoraja-offsets.ts';
import { parseOffsetIds } from './offset-ids.ts';

const destination = (command: string, ...columns: string[]): string[] => [
  command,
  ...Array.from({ length: 20 }, () => '0'),
  ...columns,
];

describe('parseOffsetIds', () => {
  it('reads an id from every column from 21 on', () => {
    expect(parseOffsetIds(destination('#DST_IMAGE', '49', '', ' 40', '49'))).toEqual([49, 40]);
    expect(parseOffsetIds(destination('#DST_IMAGE', '0', '-3', '200', 'x'))).toBeUndefined();
    expect(parseOffsetIds(destination('#DST_IMAGE'))).toBeUndefined();
  });

  it('puts the offsets a command always follows first', () => {
    expect(parseOffsetIds(destination('#DST_LINE', '3', '49'))).toEqual([3, 49]);
    expect(parseOffsetIds(['#DST_NOWJUDGE_2P'])).toEqual([32, 3]);
    expect(parseOffsetIds(['#dst_nowcombo_3p'])).toEqual([32, 3]);
    expect(parseOffsetIds(['#DST_HIDDEN'])).toEqual([3, 5]);
    expect(parseOffsetIds(['#DST_NOTE'])).toEqual([30]);
  });
});

describe('parseCustomOffset', () => {
  it('offers what a column turns on or leaves out', () => {
    expect(parseCustomOffset(['#CUSTOMOFFSET', 'BGA', '40', '1', '1', '0', '-1', '0'])).toEqual({
      name: 'BGA',
      id: 40,
      x: true,
      y: true,
      w: false,
      h: false,
      r: false,
      a: true,
    });
  });

  it('drops an id no destination can name', () => {
    expect(parseCustomOffset(['#CUSTOMOFFSET', 'A', '0'])).toBeUndefined();
    expect(parseCustomOffset(['#CUSTOMOFFSET', 'A', '200'])).toBeUndefined();
  });
});

describe('listCustomOffsets', () => {
  const lane = parseCustomOffset(['#CUSTOMOFFSET', 'Lane', '40'])!;
  const notes = parseCustomOffset(['#CUSTOMOFFSET', 'My notes', '30'])!;

  it("adds beatoraja's own to a play skin alone, unless the skin names them itself", () => {
    expect(listCustomOffsets([lane], false)).toEqual([lane]);
    const offsets = listCustomOffsets([lane, notes], true);
    expect(offsets.map(({ id }) => id)).toEqual([10, 30, 32, 33, 40]);
    expect(offsets[1]).toBe(notes);
    expect(offsets[0]).toMatchObject({ x: true, y: true, w: true, h: true, r: false, a: false });
  });
});

describe('the options beatoraja adds', () => {
  it('reads which a skin takes away', () => {
    expect(parseRemovedPlayOptions(['#CUSTOMOPTION_ADDITION_SETTING', '1', '0', '', '0'])).toEqual([
      'ghost',
      'judgeDetail',
    ]);
    expect(listBuiltInPlayOptions(new Set(['ghost']), true)).toEqual(['bgaSize', 'scoreGraph', 'judgeDetail']);
    expect(listBuiltInPlayOptions(new Set(), false)).toEqual([]);
  });
});
