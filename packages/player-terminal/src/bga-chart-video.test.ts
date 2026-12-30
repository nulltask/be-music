import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openChartFolder } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { chartVideoSeconds, loadChartVideo } from './bga-chart-video.ts';
import { createBgaANSIRenderer, type BGAKittyImage } from './bga.ts';

const RED = 'red';
const BLUE = 'blue';
const GREEN = 'green';
const BLACK = 'black';

let baseDir: string;

beforeAll(async () => {
  baseDir = await mkdtemp(join(tmpdir(), 'be-music-chart-video-'));
  // 20 frames at 25 fps, the first half red and the rest blue.
  await copyFile(resolve(import.meta.dirname, '../../../test/fixtures/bga-mpeg2.m2v'), join(baseDir, 'clip.m2v'));
  await copyFile(
    resolve(import.meta.dirname, '../../../test/fixtures/bga-crop-colors.webm'),
    join(baseDir, 'hues.webm'),
  );
  await writeFile(join(baseDir, 'half.bmp'), halfGreenBMP());
});

afterAll(async () => {
  await rm(baseDir, { recursive: true, force: true });
});

/** A 256×256 24-bit BMP, green on the left half and black on the right. */
function halfGreenBMP(): Uint8Array {
  const bytes = new Uint8Array(54 + 256 * 256 * 3);
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, 256, true);
  view.setInt32(22, 256, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  for (let pixel = 0; pixel < 256 * 256; pixel += 1) if (pixel % 256 < 128) bytes[54 + pixel * 3 + 1] = 255;
  return bytes;
}

const render = async (lines: readonly string[], videoBGAStreaming = false) =>
  createBgaANSIRenderer(parseBMS(['#BPM 120', ...lines, '#00511:01'].join('\n')), {
    baseDir,
    width: 40,
    height: 20,
    imageResizeAlgorithm: 'nearest',
    videoBGAStreaming,
  });

/** What shows in the left and the right half of the picture. */
function halves(image: BGAKittyImage): string[] {
  return [0.25, 0.75].map((across) => {
    const at = (Math.floor(image.pixelHeight / 2) * image.pixelWidth + Math.floor(image.pixelWidth * across)) * 3;
    const [r, g, b] = image.rgb.subarray(at, at + 3) as unknown as [number, number, number];
    if (r > 128 && g < 100 && b < 100) return RED;
    if (b > 128 && g < 100 && r < 100) return BLUE;
    if (g > 128 && r < 100 && b < 100) return GREEN;
    return r + g + b < 60 ? BLACK : `${r},${g},${b}`;
  });
}

describe('#VIDEOFILE in the terminal', () => {
  test('plays from the head of a chart with no BGA of its own, and repeats', async () => {
    const renderer = (await render(['#VIDEOFILE clip.m2v']))!;
    const at = (seconds: number) => halves(renderer.getKittyImage(seconds))[0];
    expect([at(-0.1), at(0), at(0.3), at(0.5), at(0.79)]).toEqual([BLACK, RED, RED, BLUE, BLUE]);
    // The file lasts 0.8 s.
    expect([at(0.85), at(1.3), at(8.1)]).toEqual([RED, BLUE, RED]);
    expect(renderer.getANSILines(1.3)![10]).toMatch(/48;2;\d;\d;2\d\d/);
    // It does not keep the play going.
    expect(renderer.playbackEndSeconds).toBe(0);
  });

  test('shows through the black of the base images, and stays under a POOR', async () => {
    const renderer = (await render(['#VIDEOFILE clip.m2v', '#BMP01 half.bmp', '#00004:01', '#00006:01']))!;
    expect(halves(renderer.getKittyImage(0.1))).toEqual([GREEN, RED]);
    renderer.triggerPoor(0.1);
    expect(halves(renderer.getKittyImage(0.1))).toEqual([GREEN, RED]);
    expect(renderer.getANSILines(0.1)![10]).toMatch(/48;2;2\d\d;\d+;\d/);
  });

  test('shows through a base image that is missing', async () => {
    const renderer = (await render(['#VIDEOFILE clip.m2v', '#BMP01 gone.png', '#00004:01']))!;
    expect(halves(renderer.getKittyImage(0.1))).toEqual([RED, RED]);
  });

  test('runs at #VIDEOf/s from the frame of #VIDEODLY', async () => {
    // Twice as fast, from frame 5: 0.2 s + 2 × elapsed.
    const renderer = (await render(['#VIDEOFILE clip.m2v', '#VIDEOf/s 50', '#VIDEODLY 5']))!;
    const at = (seconds: number) => halves(renderer.getKittyImage(seconds))[0];
    expect([at(0), at(0.09), at(0.11), at(0.29), at(0.31), at(0.49), at(0.51)]).toEqual([
      RED,
      RED,
      BLUE,
      BLUE,
      RED,
      RED,
      BLUE,
    ]);
  });

  test('keeps the black of the images when the video is missing', async () => {
    const renderer = (await render(['#VIDEOFILE gone.mpg', '#BMP01 half.bmp', '#00004:01']))!;
    expect(halves(renderer.getKittyImage(0.1))).toEqual([GREEN, BLACK]);
    expect(await render(['#VIDEOFILE gone.mpg'])).toBeUndefined();
  });

  test('repeats once the whole video is decoded in the background', async () => {
    const renderer = (await render(['#VIDEOFILE clip.m2v'], true))!;
    expect(halves(renderer.getKittyImage(0))[0]).toBe(RED);
    renderer.startStreaming();
    await expect.poll(() => halves(renderer.getKittyImage(0.5))[0], { timeout: 10_000 }).toBe(BLUE);
    await expect.poll(() => halves(renderer.getKittyImage(0.9))[0], { timeout: 10_000 }).toBe(RED);
  });
});

describe('#MOVIE in the terminal', () => {
  test('plays once in the place of the still base images, and stops on its last frame', async () => {
    const renderer = (await render(['#MOVIE clip.m2v', '#BMP01 half.bmp', '#00004:01']))!;
    const at = (seconds: number) => halves(renderer.getKittyImage(seconds));
    expect([at(0.1), at(0.5), at(0.9), at(9)]).toEqual([
      [RED, RED],
      [BLUE, BLUE],
      [BLUE, BLUE],
      [BLUE, BLUE],
    ]);
  });

  test('gives way to a base video', async () => {
    const renderer = (await render(['#MOVIE clip.m2v', '#BMP01 clip.m2v', '#00104:01']))!;
    expect(halves(renderer.getKittyImage(1.9))[0]).toBe(BLUE);
    // The base video starts over at its own cue.
    expect(halves(renderer.getKittyImage(2.1))[0]).toBe(RED);
  });
});

test('reduces the colours of the video to its #VIDEOCOLORS', async () => {
  const colours = async (lines: string) => {
    const { source } = (await loadChartVideo(parseBMS(lines), { folder: openChartFolder(baseDir) }))!;
    if (source.kind !== 'video') throw new Error('not a video');
    return new Set(source.frames[0]!.frame.rgb);
  };
  const full = await colours('#VIDEOFILE hues.webm');
  const reduced = await colours('#VIDEOFILE hues.webm\n#VIDEOCOLORS 8');
  // 3 bits of red and green, 2 of blue.
  const levels = new Set([0, 36, 73, 109, 146, 182, 219, 255, 85, 170]);
  expect([...reduced].every((value) => levels.has(value))).toBe(true);
  expect([...full].every((value) => levels.has(value))).toBe(false);
});

test('holds the video where it stands while its end is not known', () => {
  const playback = { command: 'VIDEOFILE', rate: 2, startSeconds: 1 } as const;
  const source = { kind: 'video', frames: [] } as const;
  expect(chartVideoSeconds({ playback, source: { ...source, frames: [] } }, 5)).toBe(11);
  expect(chartVideoSeconds({ playback, source: { ...source, frames: [], endSeconds: 4 } }, 5)).toBe(3);
});
