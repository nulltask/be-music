import { expect, test } from 'vite-plus/test';
import { pickedTracks } from './zip-tracks.ts';

interface Entry {
  path: string;
  /** What a ZIP holds; a ZIP without it cannot be read. */
  holds?: string[];
}

const picked = (...paths: (string | Entry)[]) =>
  paths.map((path): Entry => (typeof path === 'string' ? { path } : path));
const paths = (files: readonly Entry[]) => files.map(({ path }) => path);

function reader() {
  const opened: string[] = [];
  return {
    opened,
    async list({ holds }: Entry) {
      if (!holds) throw new Error('unreadable');
      return holds;
    },
    async open({ path, holds }: Entry) {
      opened.push(path);
      return picked(...(holds ?? []));
    },
  };
}

async function tracksOf(files: Entry[], zip = reader()) {
  const found = await pickedTracks(files, zip);
  if ('refused' in found) throw new Error(found.refused);
  return found;
}

test('makes a track of each ZIP in a folder, and opens a ZIP only when its track is sent', async () => {
  const zip = reader();
  const found = await tracksOf(
    picked(
      { path: 'pack/a.zip', holds: ['a/x.bms', 'a/readme.txt', 'readme.txt'] },
      { path: 'pack/sub/b.ZIP', holds: ['y.bme', 'y.wav'] },
    ),
    zip,
  );
  expect(found.tracks.map(({ folder }) => folder)).toEqual(['pack/a.zip', 'pack/sub/b.ZIP']);
  expect(zip.opened).toEqual([]);
  expect(paths(await found.tracks[0]!.open!())).toEqual(['a/x.bms', 'a/readme.txt', 'readme.txt']);
  expect(zip.opened).toEqual(['pack/a.zip']);
});

test('splits a ZIP of several tracks, beside tracks in folders', async () => {
  const found = await tracksOf(
    picked('pack/c/z.bms', 'pack/c/z.wav', { path: 'pack/two.zip', holds: ['1/x.bms', '1/x.wav', '2/y.bms'] }),
  );
  expect(found.tracks.map(({ folder }) => folder)).toEqual(['pack/c', 'pack/two.zip/1', 'pack/two.zip/2']);
  expect(paths(found.tracks[0]!.files)).toEqual(['z.bms', 'z.wav']);
  expect(paths(await found.tracks[1]!.open!())).toEqual(['x.bms', 'x.wav']);
});

test('names the ZIPs it leaves out and keeps the other tracks', async () => {
  const found = await tracksOf(
    picked(
      { path: 'pack/a.zip', holds: ['x.bms', 'old.rar'] },
      { path: 'pack/b.zip', holds: ['y.bms'] },
      { path: 'pack/sounds.zip', holds: ['kick.wav'] },
      'pack/huge.zip',
      'pack/night.rar',
    ),
  );
  expect(found.tracks).toHaveLength(2);
  expect(found.skipped).toEqual(['pack/huge.zip', 'pack/night.rar', 'pack/a.zip/old.rar', 'pack/sounds.zip']);
});

test('opens the only ZIP with a track in place', async () => {
  const found = await tracksOf(picked('pack/readme.txt', { path: 'pack/a.zip', holds: ['x.bms', 'x.wav'] }));
  expect(found.tracks).toHaveLength(1);
  expect(paths(found.files)).toEqual(['pack/readme.txt', 'pack/a/x.bms', 'pack/a/x.wav']);
});

test('leaves the ZIPs of a track closed', async () => {
  const beside = await tracksOf(picked('song/a.bms', 'song/extra/src.zip'));
  expect(paths(beside.files)).toEqual(['song/a.bms', 'song/extra/src.zip']);
  expect(beside).toMatchObject({ skipped: [], zipped: false });
  const chartless = await tracksOf(picked('song/bms/a.bms', { path: 'song/src.zip', holds: ['a.flp'] }));
  expect(paths(chartless.files)).toEqual(['song/bms/a.bms', 'song/src.zip']);
  expect(chartless.skipped).toEqual([]);
});

test('refuses a pick whose only possible tracks are in archives it cannot read', async () => {
  expect(await pickedTracks(picked('pack/huge.zip'), reader())).toEqual({ refused: 'pack/huge.zip' });
  expect(await pickedTracks(picked('pack/a.rar'), reader())).toEqual({ refused: 'pack/a.rar' });
});

/** What macOS writes beside `a.bms` and its folder on a disk without resource forks, or into a ZIP. */
const METADATA = ['._song', 'song/._a.bms', 'song/._a.wav', 'song/.DS_Store', '__MACOSX/song/._a.bms', 'apart/._b.bms'];

test('makes no track of the metadata macOS writes into a picked folder', async () => {
  const found = await tracksOf(picked('song/a.bms', 'song/a.wav', ...METADATA));
  expect(found.tracks.map(({ folder }) => folder)).toEqual(['song']);
  expect(paths(found.files)).toEqual(['song/a.bms', 'song/a.wav']);
  expect(await tracksOf(picked(...METADATA))).toEqual({ files: [], tracks: [], skipped: [], zipped: false });
});

test('leaves the metadata out of a folder of ZIPs, without reading it as a ZIP or naming it', async () => {
  const found = await tracksOf(
    picked(
      { path: 'pack/a.zip', holds: ['song/a.bms', ...METADATA] },
      'pack/._a.zip',
      { path: 'pack/b.zip', holds: ['b.bms', '._b.bms'] },
      'pack/._b.zip',
      'pack/._old.rar',
    ),
  );
  expect(found.tracks.map(({ folder }) => folder)).toEqual(['pack/a.zip', 'pack/b.zip']);
  expect(found.skipped).toEqual([]);
  expect(paths(await found.tracks[0]!.open!())).toEqual(['song/a.bms']);
  expect(paths(await found.tracks[1]!.open!())).toEqual(['b.bms']);
});

test('leaves the metadata out of a ZIP of ZIPs', async () => {
  // The outer ZIP is opened in place, so its files are the pick.
  const found = await tracksOf(
    picked({ path: 'a.zip', holds: ['a.bms', 'a.wav', '._a.bms', '._a.wav'] }, '._a.zip', '__MACOSX/._a.zip'),
  );
  expect(found.tracks).toHaveLength(1);
  expect(found.skipped).toEqual([]);
  expect(paths(found.files)).toEqual(['a/a.bms', 'a/a.wav']);
});
