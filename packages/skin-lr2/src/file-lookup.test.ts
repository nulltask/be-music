import { describe, expect, it, vi } from 'vite-plus/test';
import { DxaArchivedFile } from './dxa.ts';
import { readLR2SkinInformationType, type LR2SkinInputFile } from './file-lookup.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('readLR2SkinInformationType', () => {
  it('reads the type a skin declares, and none of one that declares none', () => {
    expect(readLR2SkinInformationType(bytesOf('#INFORMATION,5,name,author,thumb.bmp,\n'))).toBe(5);
    expect(readLR2SkinInformationType(bytesOf('#IMAGE,foo.bmp,\n'))).toBeUndefined();
    expect(readLR2SkinInformationType(undefined)).toBeUndefined();
  });

  it('unpacks a skin in a DXA archive once, one without a type too', () => {
    for (const [text, type] of [
      ['#INFORMATION,7,name,author,thumb.bmp,\n', 7],
      ['#IMAGE,foo.bmp,\n', undefined],
    ] as const) {
      const file = new DxaArchivedFile(
        'Result/result.lr2skin',
        { archive: new Uint8Array(), key: [] },
        { start: 0, storedSize: 0 },
      );
      const read = vi.spyOn(file, 'read').mockReturnValue(bytesOf(text));
      expect([readLR2SkinInformationType(file), readLR2SkinInformationType(file)]).toEqual([type, type]);
      expect(read).toHaveBeenCalledTimes(1);
    }
  });

  it('gives nothing for a file still to be read', () => {
    const file: LR2SkinInputFile = { name: 'play_7.lr2skin', arrayBuffer: async () => new ArrayBuffer(0) };
    expect(readLR2SkinInformationType(file)).toBeUndefined();
  });
});
