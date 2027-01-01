import { expect, test } from 'vite-plus/test';
import { compareUpdate, type UpdateBase } from './update-files.ts';

const file = (path: string, sha256: string) => ({ path, size: 1, sha256, modifiedAt: null, uploadedAt: 0 });
const base: UpdateBase = {
  revision: 2,
  files: [file('n.bms', 'n'), file('h.bms', 'h'), file('a.bms', 'a'), file('kick.wav', 'k')],
  titles: new Map([['h.bms', 'Rain [HYPER]']]),
};

test('sorts the files of an update into replaced, added, removed and kept', () => {
  expect(
    compareUpdate(base, [
      { path: 'n.bms', sha256: 'n2' },
      { path: 'kick.wav', sha256: 'k' },
      { path: 'new.wav', sha256: 'w' },
    ]),
  ).toEqual({
    revision: 2,
    charts: { before: 3, after: 1 },
    added: ['new.wav'],
    replaced: ['n.bms'],
    removed: ['a.bms', 'h.bms'],
    removedCharts: [{ path: 'a.bms' }, { path: 'h.bms', title: 'Rain [HYPER]' }],
    kept: 1,
  });
});

test('a renamed chart does not leave the track, and a file with no hash yet counts as replaced', () => {
  const changes = compareUpdate(base, [
    { path: 'n.bms', sha256: null },
    { path: 'hyper.bms', sha256: 'h' },
    { path: 'a.bms', sha256: 'a' },
    { path: 'kick.wav', sha256: 'k' },
  ]);
  expect(changes).toMatchObject({ added: ['hyper.bms'], removed: ['h.bms'], replaced: ['n.bms'], removedCharts: [] });
});

test('a file whose name changed only in case is the same file', () => {
  const same = base.files.map(({ path, sha256 }) => ({ path: path.toUpperCase(), sha256 }));
  expect(compareUpdate(base, same)).toMatchObject({ added: [], removed: [], replaced: [], removedCharts: [], kept: 4 });
});
