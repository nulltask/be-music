import { describe, expect, it } from 'vite-plus/test';
import { DxaArchivedFile, openDxaArchive, openDxaArchivesAsFlatFiles, readDxaArchive } from './dxa.ts';
import { readLR2FileBytes } from './file-lookup.ts';

const KEY = [0x55, 0xaa, 0x20, 0x55, 0x55, 0x06, 0x55, 0xaa, 0x55, 0xd5, 0x7c, 0x66];
const STORED_RAW = 0xffffffff;

interface PackedFile {
  readonly name: string;
  readonly payload: string | Uint8Array;
  /** The size a compressed payload unpacks to; absent for one stored raw. */
  readonly unpackedSize?: number;
}

/**
 * Builds an encrypted V3 archive of files in its root: the 24-byte header, the payloads, then the name, file and
 * directory tables. The first file-table entry is the root directory's own, without a name.
 */
function buildDxa(files: readonly PackedFile[]): Uint8Array {
  const encoder = new TextEncoder();
  const payloads = files.map(({ payload }) => (typeof payload === 'string' ? encoder.encode(payload) : payload));
  // A name entry: WORD packNum = 0, WORD reserved = 0, then the null-terminated name.
  const names = [new Uint8Array(4), ...files.map(({ name }) => encoder.encode(`\0\0\0\0${name}\0`))];
  const fileTable = new Uint8Array((files.length + 1) * 44);
  const table = new DataView(fileTable.buffer);
  table.setUint32(4, 0x10, true); // the root: a directory
  table.setUint32(40, STORED_RAW, true);
  let nameAddress = names[0]!.length;
  let dataHead = 0;
  files.forEach((file, index) => {
    const at = (index + 1) * 44;
    const size = payloads[index]!.length;
    table.setUint32(at, nameAddress, true);
    table.setUint32(at + 4, 0x20, true); // an archived file
    table.setUint32(at + 32, dataHead, true);
    table.setUint32(at + 36, file.unpackedSize ?? size, true);
    table.setUint32(at + 40, file.unpackedSize === undefined ? STORED_RAW : size, true);
    nameAddress += names[index + 1]!.length;
    dataHead += size;
  });
  const directoryTable = new Uint8Array(16);
  const directory = new DataView(directoryTable.buffer);
  directory.setUint32(4, 0xffffffff, true); // no parent
  directory.setUint32(8, files.length, true);
  directory.setUint32(12, 44, true); // skips the root's own entry
  const header = new Uint8Array(24);
  const view = new DataView(header.buffer);
  header.set([0x44, 0x58, 3, 0]); // 'DX', version 3
  view.setUint32(4, nameAddress + fileTable.length + directoryTable.length, true); // HeadSize
  view.setUint32(8, header.length, true); // DataHead
  view.setUint32(12, header.length + dataHead, true); // FileNameTableHead
  view.setUint32(16, nameAddress, true); // FileTableHead, from the names on
  view.setUint32(20, nameAddress + fileTable.length, true); // DirectoryTableHead, from the names on
  const plain = [header, ...payloads, ...names, fileTable, directoryTable].flatMap((part) => [...part]);
  return Uint8Array.from(plain, (byte, index) => byte ^ KEY[index % 12]!);
}

/** A compressed payload of the marker byte `keycode` and `body`. */
const compressed = (keycode: number, body: readonly number[]) =>
  Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, keycode, ...body]);

const text = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes));

describe('readDxaArchive', () => {
  it('rejects non-DXA bytes (no DX magic after decryption)', () => {
    const fake = new Uint8Array(32);
    expect(readDxaArchive(fake)).toBeUndefined();
  });

  it('rejects too-short input', () => {
    const tiny = new Uint8Array(8);
    expect(readDxaArchive(tiny)).toBeUndefined();
  });

  it('accepts a synthesized minimal V3 archive (single uncompressed file)', () => {
    const archive = readDxaArchive(buildDxa([{ name: 'file.txt', payload: 'hello world' }]));
    expect(archive).toBeDefined();
    expect(archive!.version).toBe(3);
    expect(archive!.files).toHaveLength(1);
    expect(archive!.files[0]!.path).toBe('file.txt');
    expect(new TextDecoder().decode(archive!.files[0]!.data)).toBe('hello world');
  });

  it('decrypts each payload by its place in the archive', () => {
    const files = Array.from({ length: 14 }, (_, index) => ({ name: `${index}.txt`, payload: 'x'.repeat(index + 1) }));
    const archive = readDxaArchive(buildDxa(files))!;
    expect(archive.files.map(({ path, data }) => ({ name: path, payload: text(data) }))).toEqual(files);
  });

  it('decrypts an archive that starts inside a larger buffer', () => {
    const packed = buildDxa([{ name: 'file.txt', payload: 'hello world' }]);
    const shifted = new Uint8Array(packed.length + 1);
    shifted.set(packed, 1);
    expect(text(readDxaArchive(shifted.subarray(1))!.files[0]!.data)).toBe('hello world');
  });

  // The code byte after a marker: the length less 4 in the bits from the fourth up, bit 2 for a longer length, and in
  // the low two bits how the offset is stored.
  const code = (length: number, offsetFormat: number) => ((length - 4) << 3) | offsetFormat;
  const letters = (value: string) => [...new TextEncoder().encode(value)];
  const unpack = (unpackedSize: number, body: readonly number[]) =>
    readDxaArchive(buildDxa([{ name: 'a', payload: compressed(0xff, body), unpackedSize }]))!.files[0]?.data;

  it('unpacks literals and an escaped marker byte', () => {
    expect([...unpack(4, [1, 2, 0xff, 0xff, 3])!]).toEqual([1, 2, 0xff, 3]);
  });

  it('copies a back-reference from what it has written', () => {
    expect(text(unpack(10, [...letters('abcdef'), 0xff, code(4, 0), 5]))).toBe('abcdefabcd');
  });

  it('repeats a back-reference longer than its offset', () => {
    // Short ones go byte by byte and long ones in blocks: both repeat the same way.
    expect(text(unpack(9, [...letters('ab'), 0xff, code(7, 0), 1]))).toBe('ababababa');
    const long = 4 + 5 + (3 << 5); // the high part of the length in a byte of its own
    expect(text(unpack(3 + long, [...letters('abc'), 0xff, (5 << 3) | 4, 3, 2]))).toBe(
      'abc'.repeat(40).slice(0, 3 + long),
    );
    expect(text(unpack(1 + long, [...letters('a'), 0xff, (5 << 3) | 4, 3, 0]))).toBe('a'.repeat(1 + long));
  });

  it('reads offsets of two and three bytes, and takes the last one again', () => {
    const body = [...letters('abcdef'), 0xff, code(4, 1), 5, 0, 0xff, code(4, 2), 5, 0, 0, 0xff, code(4, 3)];
    expect(text(unpack(18, body))).toBe('abcdefabcdefabcdef');
  });

  it('reads zeros before the first byte of a file', () => {
    expect([...unpack(6, [7, 0xff, code(5, 0), 2])!]).toEqual([7, 0, 0, 7, 0, 0]);
    expect([...unpack(3, [7, 0xff, code(5, 0), 200])!]).toEqual([7, 0, 0]);
  });

  it('leaves out a file whose payload ends early', () => {
    const archive = readDxaArchive(
      buildDxa([
        { name: 'cut.txt', payload: compressed(0xff, letters('ab')), unpackedSize: 5 },
        { name: 'whole.txt', payload: 'whole' },
      ]),
    )!;
    expect(archive.files.map((file) => file.path)).toEqual(['whole.txt']);
  });
});

describe('openDxaArchive', () => {
  it('lists the files and unpacks one when it is read', async () => {
    const packed = buildDxa([
      { name: 'raw.txt', payload: 'raw' },
      { name: 'packed.txt', payload: compressed(0xff, [97, 98, 99]), unpackedSize: 3 },
    ]);
    const { files, version } = openDxaArchive(packed)!;
    expect(version).toBe(3);
    expect(files.map((file) => file.name)).toEqual(['raw.txt', 'packed.txt']);
    expect(files.map((file) => text(file.read()))).toEqual(['raw', 'abc']);
    expect(text(new Uint8Array(await files[1]!.arrayBuffer()))).toBe('abc');
    expect(readLR2FileBytes(files[0])).toEqual(files[0]!.read());
  });

  it('lists a damaged file, which then has no bytes', async () => {
    const packed = buildDxa([{ name: 'cut.txt', payload: compressed(0xff, [97]), unpackedSize: 5 }]);
    const [file] = openDxaArchive(packed)!.files;
    expect(file!.read()).toBeUndefined();
    expect((await file!.arrayBuffer()).byteLength).toBe(0);
  });

  /** Overwrites one 32-bit field of an archive, counted from its start. */
  const damage = (packed: Uint8Array, at: number, value: number) => {
    const damaged = packed.slice();
    for (let index = 0; index < 4; index += 1)
      damaged[at + index] = ((value >>> (index * 8)) & 0xff) ^ KEY[(at + index) % 12]!;
    return damaged;
  };

  it('stops at the end of the table when a directory claims more files', () => {
    const packed = buildDxa([{ name: 'file.txt', payload: 'whole' }]);
    const files = openDxaArchive(damage(packed, packed.length - 8, 0xffffffff))!.files;
    expect(files.map((file) => file.path)).toEqual(['file.txt']);
  });

  it('walks a directory once when a damaged entry leads back to it', () => {
    const packed = buildDxa([
      { name: 'loop', payload: 'x' },
      { name: 'file.txt', payload: 'whole' },
    ]);
    // The entry of `loop`, 88 bytes before the directory table, becomes a directory that holds the root.
    const entry = packed.length - 16 - 88;
    const files = openDxaArchive(damage(damage(packed, entry + 4, 0x10), entry + 32, 0))!.files;
    expect(files.map((file) => file.path)).toEqual(['file.txt']);
  });

  it('asks for no memory for a size its payload cannot reach', () => {
    const payload = compressed(0xff, [97, 98, 99]);
    const [file] = openDxaArchive(buildDxa([{ name: 'a', payload, unpackedSize: 0xfffffff0 }]))!.files;
    expect(file!.read()).toBeUndefined();
  });

  it('keeps the bytes of a video, which the player tells a converted one by', () => {
    const [video, picture] = openDxaArchive(
      buildDxa([
        { name: 'clear.AVI', payload: 'video' },
        { name: 'clear.dds', payload: 'picture' },
      ]),
    )!.files;
    expect(video!.read()).toBe(video!.read());
    expect(picture!.read()).not.toBe(picture!.read());
  });

  it('rejects what readDxaArchive rejects', () => {
    expect(openDxaArchive(new Uint8Array(32))).toBeUndefined();
    expect(openDxaArchive(new Uint8Array(8))).toBeUndefined();
    expect(openDxaArchive(buildDxa([]), [1, 2, 3])).toBeUndefined();
  });
});

describe('openDxaArchivesAsFlatFiles', () => {
  it('flattens a DXA placed in a nested folder under <dir>/<stem>/<inner>', () => {
    // `Play/parts/common.dxa` containing `default.dds` → yielded as `Play/parts/common/default.dds`. Same convention
    // LR2 itself uses for transparent DXA-as-folder lookup; the LITONE4 theme depends on it.
    const dxa = buildDxa([{ name: 'default.dds', payload: 'pretend-pixels' }]);
    const entries: Array<readonly [string, Uint8Array]> = [['Play/parts/common.dxa', dxa]];
    const flattened = [...openDxaArchivesAsFlatFiles(entries)];
    expect(flattened).toEqual([
      {
        path: 'Play/parts/common/default.dds',
        file: expect.any(DxaArchivedFile),
      },
    ]);
    expect(text(flattened[0]!.file.read())).toBe('pretend-pixels');
  });

  it('places a top-level DXA under <stem>/<inner> (no leading slash)', () => {
    const dxa = buildDxa([{ name: 'inside.dds', payload: 'data' }]);
    const flattened = [...openDxaArchivesAsFlatFiles([['root.dxa', dxa]])];
    expect(flattened).toEqual([{ path: 'root/inside.dds', file: expect.any(DxaArchivedFile) }]);
  });

  it('skips non-DXA entries silently (passes them through without yielding)', () => {
    // Caller's file map contains both real assets and `.dxa` archives; the flattener should only yield from DXAs.
    const dxa = buildDxa([{ name: 'a.dds', payload: 'a-bytes' }]);
    const flattened = [
      ...openDxaArchivesAsFlatFiles([
        ['Play/skin.lr2skin', new TextEncoder().encode('#INFORMATION,0,...')],
        ['Play/parts/things.dxa', dxa],
        ['Play/parts/loose.dds', new TextEncoder().encode('loose-bytes')],
      ]),
    ];
    expect(flattened).toEqual([{ path: 'Play/parts/things/a.dds', file: expect.any(DxaArchivedFile) }]);
  });

  it('yields nothing for a malformed DXA without throwing', () => {
    // Random bytes with no valid DX magic after decryption — `readDxaArchive` returns `undefined`, the flattener
    // skips the entry without surfacing an error so a corrupted theme bundle still loads its other assets.
    const broken = new Uint8Array(32);
    expect([...openDxaArchivesAsFlatFiles([['Play/parts/broken.dxa', broken]])]).toEqual([]);
  });
});
