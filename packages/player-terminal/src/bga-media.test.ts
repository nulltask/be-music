import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { openChartFolder } from '@be-music/chart-model';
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
    expect(await resolveMediaPath(openChartFolder(songDir), 'bga.bmp')).toBe(join(songDir, file));
  },
);

test('prefers the file as the chart names it, and finds none in another format than image or video', async () => {
  await writeFile(join(songDir, 'bga.ogg'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga.bmp')).toBeUndefined();
  await writeFile(join(songDir, 'bga.png'), '');
  await writeFile(join(songDir, 'bga.m1v'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga.m1v')).toBe(join(songDir, 'bga.m1v'));
});

test('passes over an image the terminal cannot decode', async () => {
  await writeFile(join(songDir, 'bga.webp'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga.bmp')).toBeUndefined();
  await writeFile(join(songDir, 'bga.jpg'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga.bmp')).toBe(join(songDir, 'bga.jpg'));
});

test('finds the images of a 差分 chart in a sub-folder beside its parent, whatever their letter case', async () => {
  const chartDir = join(songDir, 'another');
  await mkdir(chartDir);
  await writeFile(join(songDir, 'BGA.PNG'), '');
  expect(await resolveMediaPath(openChartFolder(chartDir), 'bga.bmp')).toBe(join(songDir, 'BGA.PNG'));
});

test('adds the extensions a name leaves out, images first', async () => {
  await writeFile(join(songDir, 'bga.mp4'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga')).toBe(join(songDir, 'bga.mp4'));
  await writeFile(join(songDir, 'bga.png'), '');
  expect(await resolveMediaPath(openChartFolder(songDir), 'bga')).toBe(join(songDir, 'bga.png'));
});
