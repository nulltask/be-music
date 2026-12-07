import { parseBMS } from '@be-music/chart-parser';
import { md5HexOfBytes } from '@be-music/shared-utils/hash';
import { describe, expect, test } from 'vite-plus/test';
import {
  bemuseChartEntry,
  bemuseExportSupport,
  bemuseHasScratch,
  bemuseKeysOf,
  bemuseNoteCount,
  bemuseSongEntry,
  bemuseTiming,
  packBemuseAssets,
  planBemuseChunks,
  writeBemuseChunk,
  writeBemuseChunkGroup,
} from './index.ts';

const bytes = (length: number, fill: number) => new Uint8Array(length).fill(fill);

describe('packBemuseAssets', () => {
  test('packs largest first into chunks of at most the limit, named by the payload MD5', () => {
    const { metadata, chunks } = packBemuseAssets(
      [
        { name: 'a.ogg', bytes: bytes(3, 1) },
        { name: 'big.ogg', bytes: bytes(12, 2) },
        { name: 'b.ogg', bytes: bytes(5, 3) },
        { name: 'c.ogg', bytes: bytes(5, 4) },
      ],
      { maxChunkBytes: 10 },
    );
    // big (12) alone; then b + c (10); then a (3).
    expect(metadata.files).toEqual([
      { name: 'big.ogg', ref: [0, 0, 12] },
      { name: 'b.ogg', ref: [1, 0, 5] },
      { name: 'c.ogg', ref: [1, 5, 10] },
      { name: 'a.ogg', ref: [2, 0, 3] },
    ]);
    const payload = chunks[1]!.bytes.subarray(14);
    expect(chunks[1]!.hash).toBe(md5HexOfBytes(payload));
    expect(metadata.refs[1]).toEqual({ path: `ogg.2.${chunks[1]!.hash.slice(0, 8)}.bemuse`, hash: chunks[1]!.hash });
    expect(new TextDecoder().decode(chunks[0]!.bytes.subarray(0, 10))).toBe('BEMUSEPACK');
    expect(new DataView(chunks[0]!.bytes.buffer).getUint32(10, true)).toBe(0);
  });

  test('refuses names Bemuse cannot tell apart', () => {
    expect(() =>
      packBemuseAssets([
        { name: 'Kick.ogg', bytes: bytes(1, 0) },
        { name: 'kick.ogg', bytes: bytes(1, 0) },
      ]),
    ).toThrow(/differ only in case/);
  });

  test('plans from sizes alone what packing the bytes writes, one chunk at a time', () => {
    const files = [
      { name: 'a.ogg', bytes: bytes(3, 1) },
      { name: 'big.ogg', bytes: bytes(12, 2) },
      { name: 'b.ogg', bytes: bytes(5, 3) },
      { name: 'c.ogg', bytes: bytes(5, 4) },
    ];
    const plan = planBemuseChunks(
      files.map((file) => ({ name: file.name, size: file.bytes.length })),
      { maxChunkBytes: 10 },
    );
    expect(plan).toEqual([['big.ogg'], ['b.ogg', 'c.ogg'], ['a.ogg']]);
    const second = writeBemuseChunkGroup(1, [files[2]!, files[3]!]);
    const packed = packBemuseAssets(files, { maxChunkBytes: 10 });
    expect(second.chunk).toEqual(packed.chunks[1]);
    expect(second.files).toEqual(packed.metadata.files.slice(1, 3));
    expect(() =>
      planBemuseChunks([
        { name: 'A.ogg', size: 1 },
        { name: 'a.ogg', size: 1 },
      ]),
    ).toThrow(/differ only/);
  });

  test('writes a metadata block when asked', () => {
    const chunk = writeBemuseChunk(bytes(2, 9), bytes(3, 7));
    expect(new DataView(chunk.buffer).getUint32(10, true)).toBe(3);
    expect([...chunk.subarray(17)]).toEqual([9, 9]);
  });
});

const chart = (text: string) => parseBMS(text);

describe('chart entries', () => {
  test('keys and scratch follow bemuse-indexer', () => {
    expect(bemuseKeysOf(chart('#00111:01'))).toBe('5K');
    expect(bemuseKeysOf(chart('#00118:01'))).toBe('7K');
    expect(bemuseKeysOf(chart('#00111:01\n#00121:01'))).toBe('10K');
    expect(bemuseKeysOf(chart('#00111:01\n#00128:01'))).toBe('14K');
    expect(bemuseKeysOf(chart('#00101:01'))).toBe('empty');
    expect(bemuseHasScratch(chart('#00116:01'))).toBe(true);
    // bemuse-indexer folds long-note channels by 20, so a long scratch alone is not seen.
    expect(bemuseHasScratch(chart('#00156:0101'))).toBe(false);
  });

  test('counts a long note once', () => {
    expect(bemuseNoteCount(chart('#00111:0101\n#00151:0101\n#00101:01'))).toBe(3);
  });

  test('weights the BPM by time and ends the duration at the last object', () => {
    // 4 beats at 120 (2 s), then 4 beats at 240 (1 s): 2/3 of the time at 120.
    const timing = bemuseTiming(chart('#BPM 120\n#BPM01 240\n#00108:01\n#00111:01\n#00211:01'));
    expect(timing.bpm).toEqual({ init: 120, min: 120, median: 120, max: 240 });
    expect(timing.duration).toBeCloseTo(3);
  });

  test('takes a subtitle from #SUBTITLE or the end of the title', () => {
    const entry = bemuseChartEntry(chart('#TITLE Song [ANOTHER]\n#ARTIST A\n#PLAYLEVEL 12\n#00111:01'), {
      md5: 'f'.repeat(32),
      file: 'another.bms',
    });
    expect(entry.info).toMatchObject({ title: 'Song', subtitles: ['[ANOTHER]'], level: 12 });
    expect(bemuseChartEntry(chart('#TITLE Song\n#SUBTITLE x'), { md5: '', file: '' }).info.subtitles).toEqual(['x']);
  });

  test('a song takes what its charts share and the upper-middle median BPM', () => {
    const entries = ['#TITLE Song [N]\n#BPM 100\n#00111:01', '#TITLE Song [H]\n#BPM 150\n#00111:01'].map((text) =>
      bemuseChartEntry(chart(text), { md5: '', file: '' }),
    );
    expect(bemuseSongEntry(entries)).toMatchObject({ title: 'Song', bpm: 150 });
  });

  test('exports BMS charts in 5K and 7K only', () => {
    expect(bemuseExportSupport(chart('#00118:01'), 'a.bme')).toEqual({ supported: true, keys: '7K' });
    expect(bemuseExportSupport(chart('#00121:01'), 'a.bme')).toEqual({ supported: false, reason: 'unsupported-keys' });
    expect(bemuseExportSupport(chart('#00111:01'), 'a.pms')).toEqual({ supported: false, reason: 'not-bms' });
  });
});
