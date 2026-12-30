import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { resolveChartAudioKey, resolveChartBGAKey } from './asset-resolution.ts';
import { openChartFolder } from './node-chart-folder.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'be-music-chart-folder-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function write(...files: string[]): Promise<void> {
  for (const file of files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), '');
  }
}

/** The path below the root of what a search found. */
async function found(search: Promise<string | undefined>): Promise<string | undefined> {
  const path = await search;
  return path === undefined ? undefined : relative(root, path).replaceAll('\\', '/');
}

describe('openChartFolder', () => {
  test('finds a sound beside the chart, then one folder up for a 差分 chart in a sub-folder', async () => {
    await write('Song/kick.ogg', 'Song/sub/snare.wav');
    const folder = openChartFolder(join(root, 'Song', 'sub'));
    expect(await found(folder.findSound('snare.wav'))).toBe('Song/sub/snare.wav');
    expect(await found(folder.findSound('kick.wav'))).toBe('Song/kick.ogg');
  });

  test("tries every codec in the chart's folder before the parent", async () => {
    await write('Song/sub/kick.mp3', 'Song/kick.wav');
    expect(await found(openChartFolder(join(root, 'Song', 'sub')).findSound('kick.wav'))).toBe('Song/sub/kick.mp3');
  });

  test('goes up one folder only', async () => {
    await write('kick.wav', 'Song/sub/x');
    expect(await openChartFolder(join(root, 'Song', 'sub')).findSound('kick.wav')).toBeUndefined();
  });

  test.each(['kick.wav', 'kick.WAV', 'wav\\kick.wav', 'wav/snare', 'missing.wav'])(
    'finds %s where the browser and the Registry do',
    async (name) => {
      const files = ['Song/KICK.ogg', 'Song/kick.opus', 'Song/kick.mp3', 'Song/WAV/Kick.m4a', 'Song/WAV/Snare.OGG'];
      await write(...files);
      const index = new Map(files.map((file) => [file.toLowerCase(), file]));
      const shared = resolveChartAudioKey('Song/chart.bms', name, (candidate) => index.get(candidate.toLowerCase()));
      expect(await found(openChartFolder(join(root, 'Song')).findSound(name))).toBe(shared);
    },
  );

  test('tries the #PATH_WAV form of a name before the bare one', async () => {
    await write('Song/kick.wav', 'Song/wav/kick.wav');
    const folder = openChartFolder(join(root, 'Song'));
    expect(await found(folder.findSound('kick.wav', { pathPrefix: 'WAV/' }))).toBe('Song/wav/kick.wav');
    expect(await found(folder.findSound('kick.wav'))).toBe('Song/kick.wav');
  });

  test.each(['bga.bmp', 'bga.mpg', 'intro.wmv'])('finds the image or video %s where the browser does', async (name) => {
    const files = ['Song/BGA.png', 'Song/bga.jpg', 'Song/bga.mp4', 'Song/intro.png'];
    await write(...files);
    const index = new Map(files.map((file) => [file.toLowerCase(), file]));
    const shared = resolveChartBGAKey('Song/chart.bms', name, (candidate) => index.get(candidate.toLowerCase()));
    expect(await found(openChartFolder(join(root, 'Song')).findBGA(name))).toBe(shared?.key);
  });

  test('passes over a file the host cannot read', async () => {
    await write('Song/bg.webp', 'Song/bg.png');
    const folder = openChartFolder(join(root, 'Song'));
    expect(await found(folder.findBGA('bg.bmp'))).toBe('Song/bg.webp');
    expect(await found(folder.findBGA('bg.bmp', { accepts: (path) => !path.endsWith('.webp') }))).toBe('Song/bg.png');
  });

  test('finds a file by its name alone, whichever way its path and its accents are written', async () => {
    await write('Song/Font/Piano.sf2', `Song/${'ガ'.normalize('NFD')}.mid`);
    const folder = openChartFolder(join(root, 'Song'));
    expect(await found(folder.findAsset('font\\piano.SF2'))).toBe('Song/Font/Piano.sf2');
    expect(await folder.findAsset('ガ.mid'.normalize('NFC'))).toBeDefined();
    expect(await folder.findAsset('piano.ogg')).toBeUndefined();
  });

  test.skipIf(process.platform === 'win32')('finds a file a ZIP left with a backslash in its name', async () => {
    await write('Song/wav\\kick.wav');
    expect(await openChartFolder(join(root, 'Song')).findSound('wav\\kick.wav')).toBe(
      join(root, 'Song', 'wav\\kick.wav'),
    );
  });

  test('never leaves the chart folder and its parent, nor takes a folder for a file', async () => {
    await write('secret.wav', 'Song/sub/kick.wav/inside');
    const folder = openChartFolder(join(root, 'Song', 'sub'));
    expect(await folder.findSound('../../secret.wav')).toBeUndefined();
    expect(await folder.findSound(join(root, 'secret.wav'))).toBeUndefined();
    expect(await folder.findSound('kick.wav')).toBeUndefined();
    expect(await folder.findSound('kick.wav', { pathPrefix: '../..' })).toBeUndefined();
  });

  test('finds nothing in a folder that does not exist', async () => {
    expect(await openChartFolder(join(root, 'gone', 'chart')).findSound('kick.wav')).toBeUndefined();
  });

  test('stops when the search is given up', async () => {
    const controller = new AbortController();
    controller.abort();
    const search = openChartFolder(root).findSound('kick.wav', { signal: controller.signal });
    await expect(search).rejects.toMatchObject({ name: 'AbortError' });
  });
});
