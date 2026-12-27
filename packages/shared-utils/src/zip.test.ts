import { strFromU8, strToU8, zipSync } from 'fflate';
import { expect, test } from 'vite-plus/test';
import { unzipEntries } from './zip.ts';

/** Puts `to` over every ASCII `from` of the same length: a name as an archiver without the UTF-8 flag writes it. */
function withRawName(archive: Uint8Array, from: string, to: readonly number[]): Uint8Array {
  const needle = strToU8(from);
  expect(to).toHaveLength(needle.length);
  for (let at = 0; at + needle.length <= archive.length; at += 1) {
    if (needle.every((value, index) => archive[at + index] === value)) archive.set(to, at);
  }
  return archive;
}

test.each([
  // What `zip`, `ditto` and older archivers write for a Japanese name; `表` is 0x95 0x5C, whose second byte is no
  // path separator.
  ['UTF-8', 'ガ', [0xe3, 0x82, 0xac]],
  ['Shift_JIS', 'ｷｯｸ', [0xb7, 0xaf, 0xb8]],
  ['Shift_JIS with a backslash byte', '表1', [0x95, 0x5c, 0x31]],
  ['no encoding it knows', '\u00ff\u00fe1', [0xff, 0xfe, 0x31]],
])('a name without the UTF-8 flag is read in its own encoding: %s', (_encoding, name, raw) => {
  const archive = withRawName(zipSync({ 'song/QZX.wav': strToU8('x') }), 'QZX', raw);
  expect(unzipEntries(archive, () => true)).toEqual([
    { name: `song/${name}.wav`, rawName: `song/${String.fromCharCode(...raw)}.wav`, bytes: strToU8('x') },
  ]);
});

test('each name is read by its own flag, and `accept` sees the name as read and the unpacked size', () => {
  const archive = withRawName(
    zipSync(
      { 'dir/': new Uint8Array(), 'dir/é.wav': strToU8('flagged'), 'dir/QZXJ.wav': strToU8('unflagged') },
      { comment: 'pack' },
    ),
    'QZXJ',
    [0x83, 0x68, 0x83, 0x93],
  );
  const seen: [string, number][] = [];
  const entries = unzipEntries(archive, ({ name, originalSize }) => {
    seen.push([name, originalSize]);
    return !name.endsWith('/');
  });
  expect(seen).toEqual([
    ['dir/', 0],
    ['dir/é.wav', 7],
    ['dir/ドン.wav', 9],
  ]);
  expect(entries.map(({ name, bytes }) => [name, strFromU8(bytes)])).toEqual([
    ['dir/é.wav', 'flagged'],
    ['dir/ドン.wav', 'unflagged'],
  ]);
});

test('what is not a ZIP is refused', () => {
  expect(() => unzipEntries(new Uint8Array([1, 2]), () => true)).toThrow();
});
