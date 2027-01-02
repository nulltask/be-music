import { describe, expect, test } from 'vite-plus/test';
import { alignPaths, leftOut, PickedBMS } from './upload-align.ts';

const HELD = ['rain/rain_n.bms', 'rain/rain_h.bms', 'rain/kick.wav', 'rain/bga/back.png'];
const held = (paths: readonly string[]) => paths.map((path) => ({ id: `id:${path}`, path }));

describe('alignPaths', () => {
  test('puts files picked without their folder where the draft holds them', () => {
    expect(alignPaths(['rain_h.bms', 'back.png', 'new.wav'], HELD)).toEqual([
      'rain/rain_h.bms',
      'rain/bga/back.png',
      'rain/new.wav',
    ]);
  });

  test('takes a folder of another name for the BMS folder', () => {
    expect(alignPaths(['rain v2/rain_h.bms', 'rain v2/bga/back.png', 'rain v2/rain_x.bms'], HELD)).toEqual([
      'rain/rain_h.bms',
      'rain/bga/back.png',
      'rain/rain_x.bms',
    ]);
    expect(alignPaths(['fixed/other.bms'], HELD)).toEqual(['rain/other.bms']);
  });

  test('puts a folder from inside the BMS into it', () => {
    expect(alignPaths(['bga/back.png'], HELD)).toEqual(['rain/bga/back.png']);
    expect(alignPaths(['video/a.mp4'], HELD)).toEqual(['rain/video/a.mp4']);
  });

  test('keeps the paths of the same folder picked again, and of a draft without files', () => {
    expect(alignPaths(['rain/kick.wav', 'rain/new.wav'], HELD)).toEqual(['rain/kick.wav', 'rain/new.wav']);
    expect(alignPaths(['any/a.bms'], [])).toEqual(['any/a.bms']);
  });

  test('takes the spelling the draft holds for a name that differs in case', () => {
    expect(alignPaths(['Rain_N.BMS'], HELD)).toEqual(['rain/rain_n.bms']);
  });

  test('works for a draft whose files are in no folder', () => {
    expect(alignPaths(['rain/a.bms', 'rain/kick.wav'], ['a.bms', 'kick.wav'])).toEqual(['a.bms', 'kick.wav']);
  });

  test('leaves the picked paths alone when two files would take one path', () => {
    expect(alignPaths(['back.png', 'BACK.PNG'], HELD)).toEqual(['back.png', 'BACK.PNG']);
  });

  test('does not guess between two files of the same name', () => {
    expect(alignPaths(['x.png'], ['a.bms', 'one/x.png', 'two/x.png'])).toEqual(['x.png']);
  });
});

describe('leftOut', () => {
  const rest = (paths: string[], packed = false) => leftOut(paths, held(HELD), packed).map((file) => file.path);

  test('names what a folder, a ZIP or most of the files leave out', () => {
    expect(rest(['rain/rain_n.bms'], true)).toEqual(HELD.slice(1));
    expect(rest(HELD.slice(0, 3))).toEqual(['rain/bga/back.png']);
  });

  test('says nothing for a few files, for files without a chart, and for the whole BMS', () => {
    expect(rest(['rain/rain_n.bms'])).toEqual([]);
    expect(rest(['rain/bga/back.png', 'rain/kick.wav'], true)).toEqual([]);
    expect(rest(HELD, true)).toEqual([]);
  });
});

describe('PickedBMS', () => {
  const folder = () => new PickedBMS([{ path: 'rain v2/rain_n.bms' }, { path: 'rain v2/kick.wav' }], true);

  test('asks about the files left out, then removes them or keeps them', () => {
    const pick = folder();
    expect(pick.settle(held(HELD))).toBe(false);
    expect(pick.rest).toEqual(['rain/rain_h.bms', 'rain/bga/back.png']);
    pick.decide('replace');
    expect(pick.rest).toBeUndefined();
    expect(pick.settle(held(HELD))).toBe(true);
    expect(pick.files.map((file) => file.path)).toEqual(['rain/rain_n.bms', 'rain/kick.wav']);
    expect(pick.removing).toEqual(['id:rain/rain_h.bms', 'id:rain/bga/back.png']);

    const kept = folder();
    kept.settle(held(HELD));
    kept.decide('keep');
    expect(kept.settle(held(HELD))).toBe(true);
    expect(kept.removing).toEqual([]);
  });

  test('goes on at once when nothing is left out, and is empty once the author picks again', () => {
    const whole = new PickedBMS(held(HELD), true);
    expect(whole.settle(held(HELD))).toBe(true);
    expect(whole.removing).toEqual([]);
    const pick = folder();
    pick.settle(held(HELD));
    pick.decide('cancel');
    expect(pick.files).toEqual([]);
  });
});

describe('the files no picked chart names', () => {
  const pick = (...paths: string[]) => {
    const made = new PickedBMS(
      paths.map((path): { path: string; unreferenced?: boolean } => ({ path })),
      true,
    );
    made.markUnreferenced(new Set(['song/full.wav']));
    return made;
  };
  const paths = (made: ReturnType<typeof pick>) => made.files.map((file) => file.path);

  test('are left out of a draft that has no other chart, and leave it where it holds them', () => {
    const made = pick('song/a.bms', 'song/a.wav', 'song/full.wav');
    const existing = held(['rain/a.bms', 'rain/full.wav']);
    // A retry settles again, and gives the same answer without asking about the file.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(made.settle(existing)).toBe(true);
      expect(paths(made)).toEqual(['rain/a.bms', 'rain/a.wav']);
      expect(made.unreferenced).toEqual(['rain/full.wav']);
      expect(made.removing).toEqual(['id:rain/full.wav']);
    }
  });

  test('stay while a chart of the draft that the pick lacks stays', () => {
    const existing = held(['song/a.bms', 'song/b.bms']);
    const kept = pick('song/a.bms', 'song/full.wav');
    expect(kept.settle(existing)).toBe(false);
    kept.decide('keep');
    expect(kept.settle(existing)).toBe(true);
    expect(paths(kept)).toEqual(['song/a.bms', 'song/full.wav']);
    expect(kept.removing).toEqual([]);
    const replaced = pick('song/a.bms', 'song/full.wav');
    replaced.settle(existing);
    replaced.decide('replace');
    expect(replaced.settle(existing)).toBe(true);
    expect(paths(replaced)).toEqual(['song/a.bms']);
    expect(replaced.removing).toEqual(['id:song/b.bms']);
  });
});
