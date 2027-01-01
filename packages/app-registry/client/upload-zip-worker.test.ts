import { strToU8, zipSync } from 'fflate';
import { resolveChartAudioKey } from '@be-music/chart-model';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import { caseInsensitiveLookup, parseChartBytes } from '../src/scan/analyze.ts';
import { distributionPathOf, prepareUploadPaths } from './upload-plan.ts';
import type { ListedZIP, UnpackedZIP, ZIPRequest } from './upload-zip-worker.ts';

afterEach(() => vi.unstubAllGlobals());

/** Puts `to` over every `from` of the same length: an entry name as an archiver without the UTF-8 flag writes it. */
function withRawName(archive: Uint8Array<ArrayBuffer>, from: string, to: readonly number[]): Uint8Array<ArrayBuffer> {
  const needle = strToU8(from);
  expect(to).toHaveLength(needle.length);
  for (let at = 0; at + needle.length <= archive.length; at += 1) {
    if (needle.every((value, index) => archive[at + index] === value)) archive.set(to, at);
  }
  return archive;
}

/** What the upload page makes of a ZIP: the worker's own message handler, run in place. */
async function ask(archive: Uint8Array<ArrayBuffer>, listOnly: boolean): Promise<UnpackedZIP | ListedZIP> {
  let handle: ((event: MessageEvent<ZIPRequest>) => void) | undefined;
  vi.resetModules();
  vi.stubGlobal('addEventListener', (_type: string, listener: (event: MessageEvent<ZIPRequest>) => void) => {
    handle = listener;
  });
  const answered = new Promise<UnpackedZIP | ListedZIP>((resolve) => vi.stubGlobal('postMessage', resolve));
  await import('./upload-zip-worker.ts');
  handle!({ data: { zip: new Blob([archive]), listOnly } } as MessageEvent<ZIPRequest>);
  return answered;
}

async function unpack(archive: Uint8Array<ArrayBuffer>): Promise<[path: string, modifiedAt: string | undefined][]> {
  const result = await ask(archive, false);
  if (!('files' in result)) throw new Error('The ZIP was not unpacked.');
  return result.files.map(([path, , modifiedAt]) => [distributionPathOf(path, path), modifiedAt]);
}

const CHART = '#TITLE t\n#WAV01 QZX.wav\n#00111:01\n';

test.each([
  // The names `zip` and `ditto` write on macOS: UTF-8 bytes, no flag.
  ['UTF-8', 'ガ', [0xe3, 0x82, 0xac]],
  // An older Windows archiver: Shift_JIS bytes, no flag. The second byte of `表` is a backslash.
  ['Shift_JIS', 'ｷｯｸ', [0xb7, 0xaf, 0xb8]],
  ['Shift_JIS', '表1', [0x95, 0x5c, 0x31]],
])(
  'a ZIP whose names lack the UTF-8 flag (%s, %s) is accepted, and its chart finds its sound',
  async (_encoding, name, raw) => {
    const chart = CHART.replace('QZX', name);
    const files = await unpack(
      withRawName(
        zipSync({
          'song/a.bms': strToU8(chart),
          'song/QZX.wav': [strToU8('x'), { mtime: new Date(2010, 0, 2, 3, 4, 6) }],
          '__MACOSX/song/._QZX.wav': strToU8('x'),
        }),
        'QZX',
        raw,
      ),
    );
    const paths = files.map(([path]) => path);
    expect(paths).toEqual(['song/a.bms', `song/${name}.wav`]);
    expect(prepareUploadPaths(paths.map((path) => ({ path }))).kind).toBe('ready');
    const wav = parseChartBytes('bms', strToU8(chart)).chart.resources.wav['01']!;
    expect(resolveChartAudioKey('song/a.bms', wav, caseInsensitiveLookup(paths))).toBe(`song/${name}.wav`);
    // The file keeps the date its entry records, which the archive's directory gives by the raw name.
    expect(files[1]![1]).toMatch(/^2010-01-02T03:04:06/);
  },
);

test('lists the files of a ZIP without its folders and resource forks, and reports one it cannot read', async () => {
  const archive = zipSync({
    'song/': new Uint8Array(),
    'song/a.bms': strToU8(CHART),
    '__MACOSX/song/._a.bms': strToU8('x'),
  });
  expect(await ask(archive, true)).toEqual({ names: ['song/a.bms'] });
  expect(await ask(new Uint8Array([1, 2, 3]), true)).toHaveProperty('error');
});

test('leaves out the metadata macOS writes, in a folder of its own or beside the files', async () => {
  const archive = zipSync({
    'song/a.bms': strToU8(CHART),
    'song/._a.bms': strToU8('x'),
    'song/._QZX.wav': strToU8('x'),
    'song/.DS_Store': strToU8('x'),
    'song/__MACOSX/._a.bms': strToU8('x'),
    'apart/._b.bms': strToU8('x'),
  });
  expect(await ask(archive, true)).toEqual({ names: ['song/a.bms'] });
  expect((await unpack(archive)).map(([path]) => path)).toEqual(['song/a.bms']);
});
