import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { resolveMediaPath } from './bga-media.ts';

let songDir: string;
beforeEach(async () => {
  songDir = await mkdtemp(join(tmpdir(), 'be-music-bga-media-'));
});
afterEach(() => rm(songDir, { recursive: true, force: true }));

test.each(['bga.mpg', 'bga.mpeg', 'bga.m1v', 'bga.m2v', 'bga.mp4', 'bga.wmv', 'bga.png'])(
  'finds %s for a BGA the chart names with another extension',
  async (file) => {
    await writeFile(join(songDir, file), '');
    expect(await resolveMediaPath(songDir, 'bga.bmp')).toBe(join(songDir, file));
  },
);

test('prefers the file as the chart names it, and finds none in another format than image or video', async () => {
  await writeFile(join(songDir, 'bga.ogg'), '');
  expect(await resolveMediaPath(songDir, 'bga.bmp')).toBeUndefined();
  await writeFile(join(songDir, 'bga.png'), '');
  await writeFile(join(songDir, 'bga.m1v'), '');
  expect(await resolveMediaPath(songDir, 'bga.m1v')).toBe(join(songDir, 'bga.m1v'));
});
