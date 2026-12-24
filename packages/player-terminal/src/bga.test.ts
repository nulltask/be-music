import { createSolidANSIFrame, placeHDXBGAFrame } from './bga-frame.ts';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyJSON } from '../../chart-source/src/index.ts';
import { describe, expect, test, vi } from 'vite-plus/test';
import { encode as encodeBmp } from 'fast-bmp';
import { encode as encodePng } from 'fast-png';
import {
  BgaANSIRenderer,
  createBgaANSIRenderer,
  loadStageFileANSIImage,
  loadStageFileANSILines,
  loadTerminalANSIImage,
} from './bga.ts';
import { decodeVideoFramesStream, decodeVideoFramesToSourceFramesInWorker } from './bga-video.ts';

vi.mock('./bga-video.ts', () => ({
  decodeVideoFramesStream: vi.fn(
    async (
      videoPath: string,
      onFrame: (frame: unknown) => void,
      _signal: AbortSignal | undefined,
      options?: { onReady?: (info: { codecName: 'mpeg1video' | 'h264' | 'mjpeg'; durationSeconds?: number }) => void },
    ) => {
      const hasBlackBorder = videoPath.includes('bordered');
      const isPortrait = videoPath.includes('portrait');
      const width = isPortrait ? 180 : 320;
      const height = isPortrait ? 320 : 240;
      const rgba = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          const insideBorder = !hasBlackBorder || (x >= 32 && x < width - 32 && y >= 24 && y < height - 24);
          rgba[offset] = insideBorder ? 255 : 0;
          rgba[offset + 1] = 0;
          rgba[offset + 2] = 0;
          rgba[offset + 3] = 255;
        }
      }
      options?.onReady?.({
        codecName: 'h264',
        durationSeconds: 2.5,
      });
      onFrame({
        seconds: 0,
        width,
        height,
        rgba,
      });
      return {
        codecName: 'h264',
        frameCount: 1,
        durationSeconds: 2.5,
      };
    },
  ),
  decodeVideoFramesToSourceFramesInWorker: vi.fn(
    async (
      videoPath: string,
      _mode: 'base' | 'layer',
      onFrame: (frame: unknown) => void,
      _signal: AbortSignal | undefined,
      options?: { onReady?: (info: { codecName: 'mpeg1video' | 'h264' | 'mjpeg'; durationSeconds?: number }) => void },
    ) => {
      const hasBlackBorder = videoPath.includes('bordered');
      const isPortrait = videoPath.includes('portrait');
      const width = isPortrait ? 180 : 320;
      const height = isPortrait ? 320 : 240;
      options?.onReady?.({
        codecName: 'h264',
        durationSeconds: 2.5,
      });
      onFrame({
        seconds: 0,
        width,
        height,
        ...createSolidSourceVideoFrame(width, height, { r: hasBlackBorder ? 0 : 255, g: 0, b: 0 }),
      });
      return {
        codecName: 'h264',
        frameCount: 1,
        durationSeconds: 2.5,
      };
    },
  ),
}));

const decodeVideoFramesStreamMock = vi.mocked(decodeVideoFramesStream);
const decodeVideoFramesToSourceFramesInWorkerMock = vi.mocked(decodeVideoFramesToSourceFramesInWorker);

interface RGBColor {
  r: number;
  g: number;
  b: number;
}

type Pixel = RGBColor | undefined;

async function resolvePromiseState<T>(promise: Promise<T>, timeoutMs: number): Promise<'ready' | 'pending'> {
  return await Promise.race([
    promise.then(() => 'ready' as const),
    new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), timeoutMs)),
  ]);
}

function createSolidSourceVideoFrame(
  width: number,
  height: number,
  color: RGBColor,
): {
  rgb: Uint8Array;
  opaqueMask: Uint8Array;
} {
  const rgb = new Uint8Array(width * height * 3);
  const opaqueMask = new Uint8Array(width * height);
  for (let pixelOffset = 0; pixelOffset < width * height; pixelOffset += 1) {
    const rgbOffset = pixelOffset * 3;
    rgb[rgbOffset] = color.r;
    rgb[rgbOffset + 1] = color.g;
    rgb[rgbOffset + 2] = color.b;
    opaqueMask[pixelOffset] = 1;
  }
  return {
    rgb,
    opaqueMask,
  };
}

describe('player bga', () => {
  test('loads bmson header filenames for base, opaque-black layer and POOR without a BMS resource table', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bmson-bga-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'layer.png'), 256, 256, (x) => ({ r: 0, g: x < 128 ? 0 : 255, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));
      const json = createEmptyJSON('bmson');
      json.metadata.bpm = 120;
      json.bmson.info.resolution = 240;
      json.bmson.bga = {
        header: [
          { id: 1, name: 'base.png' },
          { id: 2, name: 'layer.png' },
          { id: 3, name: 'poor.png' },
        ],
        events: [{ y: 0, id: 1 }],
        layerEvents: [{ y: 0, id: 2 }],
        poorEvents: [{ y: 0, id: 3 }],
      };
      const progress: string[] = [];
      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
        onLoadProgress: ({ detail }) => progress.push(detail),
      });
      expect(renderer).toBeDefined();
      expect(progress.sort()).toEqual(['base.png', 'layer.png', 'poor.png']);
      const normal = parseANSIPixels(renderer!.getANSILines(0) ?? []);
      expect(normal[10]?.[5]).toEqual({ r: 0, g: 0, b: 0 });
      expect(normal[10]?.[35]).toEqual({ r: 0, g: 255, b: 0 });
      renderer!.triggerPoor(0);
      expect(parseANSIPixels(renderer!.getANSILines(0) ?? [])[10]?.[5]).toEqual({ r: 0, g: 0, b: 255 });
      expect(Array.from(renderer!.getKittyImage(0).rgb.slice(0, 3))).toEqual([0, 0, 255]);
      expect(json.resources.bmp).toEqual({});
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: reports loading progress details with target file names', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-progress-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'stage.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';
      json.resources.bmp['01'] = 'base.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const progressDetails: string[] = [];
      const progressRatios: number[] = [];
      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
        onLoadProgress: (progress) => {
          progressRatios.push(progress.ratio);
          progressDetails.push(progress.detail);
        },
      });

      expect(renderer).toBeDefined();
      expect(progressDetails).toContain('base.png');
      expect(progressDetails).not.toContain('stage.png');
      expect(progressRatios.at(-1)).toBeCloseTo(1, 6);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: reuses identical base-mode assets across layers during initialization', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-shared-load-'));
    try {
      const sharedPath = join(baseDir, 'shared.png');
      await writePNG(sharedPath, 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'shared.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '06', position: [0, 1], value: '01' },
      ];

      const fsPromises = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
      const readFileMock = vi.fn(fsPromises.readFile);
      vi.resetModules();
      vi.doMock('node:fs/promises', () => ({
        ...fsPromises,
        readFile: readFileMock,
      }));
      const { createBgaANSIRenderer: createBgaANSIRendererWithMock } = await import('./bga.ts');

      const renderer = await createBgaANSIRendererWithMock(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer).toBeDefined();
      const sharedReads = readFileMock.mock.calls.filter(([filePath]) => filePath === sharedPath);
      expect(sharedReads).toHaveLength(1);
    } finally {
      vi.doUnmock('node:fs/promises');
      vi.resetModules();
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: loads STAGEFILE splash lines as a full-screen cover image', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-stagefile-splash-'));
    try {
      await writePNG(join(baseDir, 'stage.png'), 64, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';

      const lines = await loadStageFileANSILines(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);
      expect(pixels[10]?.[20]).toEqual({ r: 0, g: 0, b: 255 });
      expect(pixels[0]?.[0]).toEqual({ r: 0, g: 0, b: 255 });
      expect(pixels[19]?.[39]).toEqual({ r: 0, g: 0, b: 255 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: prepares kitty graphics data for STAGEFILE splash images', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-stagefile-kitty-'));
    try {
      await writePNG(join(baseDir, 'stage.png'), 64, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';

      const image = await loadStageFileANSIImage(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(image?.kittyImage).toEqual(
        expect.objectContaining({
          pixelWidth: 160,
          pixelHeight: 80,
          cellWidth: 40,
          cellHeight: 20,
        }),
      );
      expect(image?.kittyImage?.rgb.length).toBe(160 * 80 * 3);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: supports lanczos resizing for STAGEFILE images', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-stagefile-lanczos-'));
    try {
      await writePNG(join(baseDir, 'stage.png'), 512, 512, (x) =>
        x < 256 ? { r: 255, g: 0, b: 0, a: 255 } : { r: 0, g: 0, b: 255, a: 255 },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';

      const nearest = await loadStageFileANSIImage(json, {
        baseDir,
        width: 8,
        height: 6,
        imageResizeAlgorithm: 'nearest',
      });
      const lanczos = await loadStageFileANSIImage(json, {
        baseDir,
        width: 8,
        height: 6,
        imageResizeAlgorithm: 'lanczos',
      });

      const nearestPixels = parseANSIPixels(nearest?.lines ?? []);
      const lanczosPixels = parseANSIPixels(lanczos?.lines ?? []);
      expect(nearestPixels[3]?.[3]).toEqual({ r: 255, g: 0, b: 0 });
      expect(nearestPixels[3]?.[4]).toEqual({ r: 0, g: 0, b: 255 });
      expect((lanczosPixels[3]?.[3]?.r ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[3]?.b ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[4]?.r ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[4]?.b ?? 0) > 0).toBe(true);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: loads banner images with contain sizing for music-select metadata blocks', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-banner-ansi-'));
    try {
      await writePNG(join(baseDir, 'banner.png'), 300, 80, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const image = await loadTerminalANSIImage(baseDir, 'banner.png', {
        width: 16,
        height: 4,
        fitMode: 'contain',
      });

      expect(image).toBeDefined();
      expect(image?.width).toBe(16);
      expect(image?.height).toBe(2);
      const pixels = parseANSIPixels(image?.lines ?? []);
      expect(pixels[0]?.[0]).toEqual({ r: 0, g: 0, b: 255 });
      expect(pixels[1]?.[8]).toEqual({ r: 0, g: 0, b: 255 });
      expect(pixels[0]?.[15]).toEqual({ r: 0, g: 0, b: 255 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: prepares kitty graphics data for music-select banners', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-banner-kitty-'));
    try {
      await writePNG(join(baseDir, 'banner.png'), 300, 80, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const image = await loadTerminalANSIImage(baseDir, 'banner.png', {
        width: 16,
        height: 4,
        fitMode: 'contain',
        includeKittyImage: true,
      });

      expect(image).toBeDefined();
      expect(image?.kittyImage).toEqual(
        expect.objectContaining({
          pixelWidth: 64,
          pixelHeight: 8,
          cellWidth: 16,
          cellHeight: 2,
        }),
      );
      expect(image?.kittyImage?.rgb.length).toBe(64 * 8 * 3);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: supports lanczos resizing for banner images', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-banner-lanczos-'));
    try {
      await writePNG(join(baseDir, 'banner.png'), 512, 64, (x) =>
        x < 256 ? { r: 255, g: 0, b: 0, a: 255 } : { r: 0, g: 0, b: 255, a: 255 },
      );

      const nearest = await loadTerminalANSIImage(baseDir, 'banner.png', {
        width: 1,
        height: 1,
        fitMode: 'contain',
        imageResizeAlgorithm: 'nearest',
      });
      const lanczos = await loadTerminalANSIImage(baseDir, 'banner.png', {
        width: 1,
        height: 1,
        fitMode: 'contain',
        imageResizeAlgorithm: 'lanczos',
      });

      const nearestPixels = parseANSIPixels(nearest?.lines ?? []);
      const lanczosPixels = parseANSIPixels(lanczos?.lines ?? []);
      expect(nearestPixels[0]?.[0]).toEqual({ r: 0, g: 0, b: 255 });
      expect((lanczosPixels[0]?.[0]?.r ?? 0) > 0).toBe(true);
      expect((lanczosPixels[0]?.[0]?.b ?? 0) > 0).toBe(true);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: does not create a gameplay renderer for STAGEFILE-only charts', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-stagefile-only-'));
    try {
      await writePNG(join(baseDir, 'stage.png'), 64, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer).toBeUndefined();
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: composites layer with black treated as transparent', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-layer-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writeBMP(join(baseDir, 'layer.bmp'), 256, 256, (x) =>
        x < 128 ? { r: 0, g: 0, b: 0, a: 255 } : { r: 0, g: 255, b: 0, a: 255 },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'layer.bmp';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '07', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);

      expect(pixels[10]?.[5]).toEqual({ r: 255, g: 0, b: 0 });
      expect(pixels[10]?.[30]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: composites 4-bit indexed bmp layer with black treated as transparent', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-layer-indexed-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writeIndexed4BitBMP(join(baseDir, 'layer4.bmp'), 256, 256, (x) => (x < 128 ? 0 : 1));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'layer4.bmp';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '07', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);

      expect(pixels[10]?.[5]).toEqual({ r: 255, g: 0, b: 0 });
      expect(pixels[10]?.[30]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: composites channel 0A above channel 07', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-layer2-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writeBMP(join(baseDir, 'layer.bmp'), 256, 256, (x) =>
        x < 128 ? { r: 0, g: 0, b: 0, a: 255 } : { r: 0, g: 255, b: 0, a: 255 },
      );
      await writePNG(join(baseDir, 'layer2.png'), 256, 256, (x) =>
        x < 128 ? { r: 0, g: 0, b: 255, a: 255 } : { r: 0, g: 0, b: 0, a: 0 },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'layer.bmp';
      json.resources.bmp['03'] = 'layer2.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '07', position: [0, 1], value: '02' },
        { measure: 0, channel: '0A', position: [0, 1], value: '03' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);

      expect(pixels[10]?.[5]).toEqual({ r: 0, g: 0, b: 255 });
      expect(pixels[10]?.[30]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: renders images smaller than 256x256 centered on X and top-aligned on Y', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-small-'));
    try {
      await writePNG(join(baseDir, 'small.png'), 128, 128, () => ({ r: 255, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'small.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const bounds = findOpaqueBounds(parseANSIPixels(lines ?? []));
      expect(bounds).toBeDefined();
      expect(bounds?.minY).toBe(0);
      expect(bounds?.maxY).toBeGreaterThanOrEqual(9);
      expect(bounds?.maxY).toBeLessThanOrEqual(10);
      expect(bounds?.minX).toBeGreaterThanOrEqual(9);
      expect(bounds?.minX).toBeLessThanOrEqual(10);
      expect(bounds?.maxX).toBeGreaterThanOrEqual(29);
      expect(bounds?.maxX).toBeLessThanOrEqual(30);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: scales down sources larger than 256x256 without clipping bottom area', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-large-square-'));
    try {
      await writePNG(join(baseDir, 'large-square.png'), 512, 512, (_x, y) =>
        y < 256 ? { r: 255, g: 0, b: 0, a: 255 } : { r: 0, g: 0, b: 255, a: 255 },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'large-square.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);

      expect(pixels[4]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
      expect(pixels[16]?.[20]).toEqual({ r: 0, g: 0, b: 255 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: supports lanczos resizing for gameplay image BGA', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-lanczos-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 512, 512, (x) =>
        x < 256 ? { r: 255, g: 0, b: 0, a: 255 } : { r: 0, g: 0, b: 255, a: 255 },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const nearest = await createBgaANSIRenderer(json, {
        baseDir,
        width: 8,
        height: 6,
        imageResizeAlgorithm: 'nearest',
      });
      const lanczos = await createBgaANSIRenderer(json, {
        baseDir,
        width: 8,
        height: 6,
        imageResizeAlgorithm: 'lanczos',
      });

      const nearestPixels = parseANSIPixels(nearest?.getANSILines(0) ?? []);
      const lanczosPixels = parseANSIPixels(lanczos?.getANSILines(0) ?? []);
      expect(nearestPixels[3]?.[3]).toEqual({ r: 255, g: 0, b: 0 });
      expect(nearestPixels[3]?.[4]).toEqual({ r: 0, g: 0, b: 255 });
      expect((lanczosPixels[3]?.[3]?.r ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[3]?.b ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[4]?.r ?? 0) > 0).toBe(true);
      expect((lanczosPixels[3]?.[4]?.b ?? 0) > 0).toBe(true);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: fits landscape video frames into the BGA region with contain sizing', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-size-'));
    try {
      await writeFile(join(baseDir, 'movie.mp4'), '');

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'movie.mp4';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer).toBeDefined();
      const pixels = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      const bounds = findOpaqueBounds(pixels);
      expect(bounds).toBeDefined();
      expect(bounds).toMatchObject({
        minX: 0,
        minY: 2,
        maxX: 39,
        maxY: 16,
      });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: fits portrait video frames into the BGA region with contain sizing', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-size-'));
    try {
      await writeFile(join(baseDir, 'portrait.mp4'), '');

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'portrait.mp4';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer).toBeDefined();
      const pixels = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      const bounds = findOpaqueBounds(pixels);
      expect(bounds).toBeDefined();
      expect(bounds).toMatchObject({
        minX: 9,
        minY: 0,
        maxX: 30,
        maxY: 19,
      });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: trims black video borders before fitting into the BGA region', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-size-'));
    try {
      await writeFile(join(baseDir, 'bordered.mp4'), '');

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'bordered.mp4';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer).toBeDefined();
      const pixels = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      const bounds = findOpaqueBounds(pixels);
      expect(bounds).toBeDefined();
      expect(bounds).toMatchObject({
        minX: 0,
        minY: 2,
        maxX: 39,
        maxY: 16,
      });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: tracks gameplay playback end through the last BGA video cue duration', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-size-'));
    try {
      await writeFile(join(baseDir, 'movie.mp4'), '');

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'movie.mp4';
      json.events = [{ measure: 0, channel: '04', position: [1, 2], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });

      expect(renderer?.playbackEndSeconds).toBeCloseTo(3.5, 6);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: returns after the first decoded video frame and only streams later frames after startStreaming', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-stream-'));
    let releaseRemainingFrames: (() => void) | undefined;
    try {
      await writeFile(join(baseDir, 'streaming.mp4'), '');
      const initialDecodeCallCount = decodeVideoFramesStreamMock.mock.calls.length;
      const initialWorkerDecodeCallCount = decodeVideoFramesToSourceFramesInWorkerMock.mock.calls.length;
      decodeVideoFramesStreamMock.mockImplementationOnce(async (_videoPath, onFrame, _signal, options) => {
        options?.onReady?.({
          codecName: 'h264',
          durationSeconds: 2.5,
        });
        onFrame({
          seconds: 0,
          width: 320,
          height: 240,
          rgba: createSolidVideoRGBA(320, 240, { r: 255, g: 0, b: 0 }),
        });
        await new Promise<void>((resolve) => {
          releaseRemainingFrames = resolve;
        });
        onFrame({
          seconds: 1,
          width: 320,
          height: 240,
          rgba: createSolidVideoRGBA(320, 240, { r: 0, g: 255, b: 0 }),
        });
        return {
          codecName: 'h264',
          frameCount: 1,
          durationSeconds: 2.5,
        };
      });
      decodeVideoFramesToSourceFramesInWorkerMock.mockImplementationOnce(
        async (_videoPath, _mode, onFrame, _signal, options) => {
          options?.onReady?.({
            codecName: 'h264',
            durationSeconds: 2.5,
          });
          onFrame({
            seconds: 0,
            width: 320,
            height: 240,
            ...createSolidSourceVideoFrame(320, 240, { r: 255, g: 0, b: 0 }),
          });
          await new Promise<void>((resolve) => {
            releaseRemainingFrames = resolve;
          });
          onFrame({
            seconds: 1,
            width: 320,
            height: 240,
            ...createSolidSourceVideoFrame(320, 240, { r: 0, g: 255, b: 0 }),
          });
          return {
            codecName: 'h264',
            frameCount: 2,
            durationSeconds: 2.5,
          };
        },
      );

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'streaming.mp4';
      json.events = [{ measure: 0, channel: '04', position: [1, 2], value: '01' }];

      const rendererPromise = createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      const readyState = await resolvePromiseState(rendererPromise, 50);
      expect(readyState).toBe('ready');

      const renderer = await rendererPromise;
      expect(renderer?.playbackEndSeconds).toBeCloseTo(3.5, 6);
      expect(parseANSIPixels(renderer?.getANSILines(1.1) ?? [])[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
      expect(decodeVideoFramesStreamMock.mock.calls.length - initialDecodeCallCount).toBe(1);

      renderer?.startStreaming();
      expect(decodeVideoFramesToSourceFramesInWorkerMock.mock.calls.length - initialWorkerDecodeCallCount).toBe(1);
      releaseRemainingFrames?.();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(parseANSIPixels(renderer?.getANSILines(2.1) ?? [])[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      releaseRemainingFrames?.();
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: waits for full video decode when streaming is disabled', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-video-legacy-'));
    let releaseRemainingFrames: (() => void) | undefined;
    try {
      await writeFile(join(baseDir, 'legacy.mp4'), '');
      const initialDecodeCallCount = decodeVideoFramesStreamMock.mock.calls.length;
      decodeVideoFramesStreamMock.mockImplementationOnce(async (_videoPath, onFrame, _signal, options) => {
        options?.onReady?.({
          codecName: 'h264',
          durationSeconds: 2.5,
        });
        onFrame({
          seconds: 0,
          width: 320,
          height: 240,
          rgba: createSolidVideoRGBA(320, 240, { r: 255, g: 0, b: 0 }),
        });
        await new Promise<void>((resolve) => {
          releaseRemainingFrames = resolve;
        });
        onFrame({
          seconds: 1,
          width: 320,
          height: 240,
          rgba: createSolidVideoRGBA(320, 240, { r: 0, g: 255, b: 0 }),
        });
        return {
          codecName: 'h264',
          frameCount: 2,
          durationSeconds: 2.5,
        };
      });

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'legacy.mp4';
      json.events = [{ measure: 0, channel: '04', position: [1, 2], value: '01' }];

      const rendererPromise = createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
        videoBGAStreaming: false,
      });
      for (let attempt = 0; attempt < 10 && !releaseRemainingFrames; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      const readyState = await resolvePromiseState(rendererPromise, 50);
      expect(readyState).toBe('pending');

      releaseRemainingFrames?.();
      const renderer = await rendererPromise;

      expect(decodeVideoFramesStreamMock.mock.calls.length - initialDecodeCallCount).toBe(1);
      expect(renderer?.playbackEndSeconds).toBeCloseTo(3.5, 6);
      expect(parseANSIPixels(renderer?.getANSILines(2.1) ?? [])[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      releaseRemainingFrames?.();
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: renders undefined base keys as black instead of STAGEFILE', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-undefined-base-'));
    try {
      await writePNG(join(baseDir, 'stage.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '02' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const lines = renderer?.getANSILines(0);
      expect(lines).toBeDefined();
      const pixels = parseANSIPixels(lines ?? []);
      expect(pixels[10]?.[20]).toEqual({ r: 0, g: 0, b: 0 });
      expect(countColor(pixels, { r: 0, g: 0, b: 255 })).toBe(0);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: uses black viewport background before first BGA cue', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-black-viewport-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'stage.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.metadata.stageFile = 'stage.png';
      json.resources.bmp['01'] = 'base.png';
      json.events = [{ measure: 1, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const beforeCue = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(beforeCue[10]?.[20]).toEqual({ r: 0, g: 0, b: 0 });

      const afterCue = parseANSIPixels(renderer?.getANSILines(2.1) ?? []);
      expect(afterCue[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: switches to channel 06 frame when POOR is triggered', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'poor.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '06', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const beforePoor = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(beforePoor[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });

      renderer?.triggerPoor(0);
      const duringPoor = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(duringPoor[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });

      const afterPoor = parseANSIPixels(renderer?.getANSILines(2.1) ?? []);
      expect(afterPoor[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: clears POOR overlay and resumes normal BGA', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-clear-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'poor.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '06', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      renderer?.triggerPoor(0);
      const duringPoor = parseANSIPixels(renderer?.getANSILines(0.3) ?? []);
      expect(duringPoor[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });

      renderer?.clearPoor();
      const resumed = parseANSIPixels(renderer?.getANSILines(0.3) ?? []);
      expect(resumed[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: POOR overlay expires exactly at the 500 ms LR2 default window', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-window-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'poor.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '06', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      renderer?.triggerPoor(0);
      // The window is DEFAULT_POOR_BGA_DISPLAY_SECONDS (0.5 s, LR2's `<poorbga>` default) with a strict `<`
      // expiry: the overlay is still visible just before the boundary and gone exactly at it.
      const justBefore = parseANSIPixels(renderer?.getANSILines(0.49) ?? []);
      expect(justBefore[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });

      const atBoundary = parseANSIPixels(renderer?.getANSILines(0.5) ?? []);
      expect(atBoundary[10]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: prioritizes POOR over 04/07/0A while active', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-priority-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'layer.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'layer2.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 255, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'layer.png';
      json.resources.bmp['03'] = 'layer2.png';
      json.resources.bmp['04'] = 'poor.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '07', position: [0, 1], value: '02' },
        { measure: 0, channel: '0A', position: [0, 1], value: '03' },
        { measure: 0, channel: '06', position: [0, 1], value: '04' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const beforePoor = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(beforePoor[10]?.[20]).toEqual({ r: 0, g: 0, b: 255 });

      renderer?.triggerPoor(0);
      const duringPoor = parseANSIPixels(renderer?.getANSILines(0.3) ?? []);
      expect(duringPoor[10]?.[20]).toEqual({ r: 255, g: 255, b: 0 });

      const afterPoor = parseANSIPixels(renderer?.getANSILines(2.1) ?? []);
      expect(afterPoor[10]?.[20]).toEqual({ r: 0, g: 0, b: 255 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: uses #BMP00 as default POOR image before first channel 06 cue when #POORBGA is unspecified', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-bmp00-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'fallback.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['00'] = 'fallback.png';
      json.resources.bmp['01'] = 'base.png';
      json.resources.bmp['02'] = 'poor.png';
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 1, channel: '06', position: [0, 1], value: '02' },
      ];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      renderer?.triggerPoor(0);
      const beforeFirstPoorCue = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(beforeFirstPoorCue[10]?.[20]).toEqual({ r: 0, g: 0, b: 255 });

      renderer?.triggerPoor(2.1);
      const afterFirstPoorCue = parseANSIPixels(renderer?.getANSILines(2.1) ?? []);
      expect(afterFirstPoorCue[10]?.[20]).toEqual({ r: 0, g: 255, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test.each([
    { poorBGA: '2', expected: { r: 255, g: 0, b: 0 } },
    { poorBGA: '0', expected: { r: 0, g: 0, b: 255 } },
    { poorBGA: 'x', expected: { r: 0, g: 0, b: 255 } },
  ])(
    'player bga: only #POORBGA 2 turns off the #BMP00 POOR fallback (#POORBGA $poorBGA)',
    async ({ poorBGA, expected }) => {
      const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-poor-no-fallback-'));
      try {
        await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
        await writePNG(join(baseDir, 'fallback.png'), 256, 256, () => ({ r: 0, g: 0, b: 255, a: 255 }));
        await writePNG(join(baseDir, 'poor.png'), 256, 256, () => ({ r: 0, g: 255, b: 0, a: 255 }));

        const json = createEmptyJSON('bms');
        json.metadata.bpm = 120;
        json.bms.poorBGA = poorBGA;
        json.resources.bmp['00'] = 'fallback.png';
        json.resources.bmp['01'] = 'base.png';
        json.resources.bmp['02'] = 'poor.png';
        json.events = [
          { measure: 0, channel: '04', position: [0, 1], value: '01' },
          { measure: 1, channel: '06', position: [0, 1], value: '02' },
        ];

        const renderer = await createBgaANSIRenderer(json, {
          baseDir,
          width: 40,
          height: 20,
        });
        expect(renderer).toBeDefined();

        renderer?.triggerPoor(0);
        const beforeFirstPoorCue = parseANSIPixels(renderer?.getANSILines(0) ?? []);
        expect(beforeFirstPoorCue[10]?.[20]).toEqual(expected);
        renderer?.triggerPoor(2.1);
        const explicit = parseANSIPixels(renderer?.getANSILines(2.1) ?? []);
        expect(explicit[10]?.[20]).toEqual(poorBGA === '2' ? { r: 255, g: 0, b: 0 } : { r: 0, g: 255, b: 0 });
      } finally {
        await rm(baseDir, { recursive: true, force: true });
      }
    },
  );

  test('player bga: updates output size when display size changes', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-bga-resize-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));

      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.resources.bmp['01'] = 'base.png';
      json.events = [{ measure: 0, channel: '04', position: [0, 1], value: '01' }];

      const renderer = await createBgaANSIRenderer(json, {
        baseDir,
        width: 40,
        height: 20,
      });
      expect(renderer).toBeDefined();

      const before = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(before.length).toBe(20);
      expect(before[0]?.length).toBe(40);

      renderer?.setDisplaySize(60, 24);
      const after = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(after.length).toBe(24);
      expect(after[0]?.length).toBe(60);
      expect(after[12]?.[30]).toEqual({ r: 255, g: 0, b: 0 });
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  test('player bga: past an LR2 reversal, freezes cue changes but keeps a playing movie and the POOR window on the true clock', () => {
    // LR2's event pump stops firing BGA cues at a negative-BPM reversal, but a movie that is already playing keeps
    // running, and the POOR overlay times out on the real clock. Reversal at 1 s; the movie on `01` turns green at
    // 2 s; the 3 s cue to `02` never fires.
    const solid = (color: RGBColor) => createOpaqueANSIFrame(40, 20, () => color);
    const red = { r: 255, g: 0, b: 0 };
    const green = { r: 0, g: 255, b: 0 };
    const blue = { r: 0, g: 0, b: 255 };
    const yellow = { r: 255, g: 255, b: 0 };
    const renderer = new BgaANSIRenderer({
      baseTimeline: [
        { seconds: 0, key: '01' },
        { seconds: 3, key: '02' },
      ],
      poorTimeline: [{ seconds: 0, key: 'PP' }],
      layerTimeline: [],
      layer2Timeline: [],
      baseSourceFramesByKey: new Map([
        [
          '01',
          {
            kind: 'video',
            frames: [
              { seconds: 0, frame: solid(red) },
              { seconds: 2, frame: solid(green) },
            ],
          },
        ],
        ['02', { kind: 'static', frame: solid(blue) }],
      ]) as any,
      poorSourceFramesByKey: new Map([['PP', { kind: 'static', frame: solid(yellow) }]]) as any,
      layerSourceFramesByKey: new Map(),
      layer2SourceFramesByKey: new Map(),
      missingBaseSourceFrame: createOpaqueANSIFrame(256, 256, () => ({ r: 0, g: 0, b: 0 })),
      missingPoorSourceFrame: createOpaqueANSIFrame(256, 256, () => ({ r: 0, g: 0, b: 0 })),
      missingLayerSourceFrame: createTransparentANSIFrame(256, 256),
      poorFallbackKey: undefined,
      poorFallbackUntilSeconds: Number.POSITIVE_INFINITY,
      playbackEndSeconds: 0,
      cueFreezeSeconds: 1,
      width: 40,
      height: 20,
      resizeAlgorithm: 'nearest',
    });

    expect(parseANSIPixels(renderer.getANSILines(0.5) ?? [])[10]?.[20]).toEqual(red);
    // The movie keeps running past the reversal...
    expect(parseANSIPixels(renderer.getANSILines(2.5) ?? [])[10]?.[20]).toEqual(green);
    // ...but the 3 s cue never fires.
    expect(parseANSIPixels(renderer.getANSILines(3.5) ?? [])[10]?.[20]).toEqual(green);
    // A POOR after the reversal shows, then clears on the true clock instead of sticking.
    renderer.triggerPoor(4);
    expect(parseANSIPixels(renderer.getANSILines(4.1) ?? [])[10]?.[20]).toEqual(yellow);
    expect(parseANSIPixels(renderer.getANSILines(5) ?? [])[10]?.[20]).toEqual(green);
  });

  test('player bga: fits raw video frames with terminal aspect correction once', () => {
    const frame = createOpaqueANSIFrame(40, 20, (_x, y) => (y < 10 ? { r: 255, g: 0, b: 0 } : { r: 0, g: 0, b: 255 }));
    const renderer = new BgaANSIRenderer({
      baseTimeline: [{ seconds: 0, key: '01' }],
      poorTimeline: [],
      layerTimeline: [],
      layer2Timeline: [],
      baseSourceFramesByKey: new Map([
        [
          '01',
          {
            kind: 'video',
            frames: [{ seconds: 0, frame }],
          },
        ],
      ]) as any,
      poorSourceFramesByKey: new Map(),
      layerSourceFramesByKey: new Map(),
      layer2SourceFramesByKey: new Map(),
      missingBaseSourceFrame: createOpaqueANSIFrame(256, 256, () => ({ r: 0, g: 0, b: 0 })),
      missingPoorSourceFrame: createOpaqueANSIFrame(256, 256, () => ({ r: 0, g: 0, b: 0 })),
      missingLayerSourceFrame: createTransparentANSIFrame(256, 256),
      poorFallbackKey: undefined,
      poorFallbackUntilSeconds: Number.POSITIVE_INFINITY,
      playbackEndSeconds: 0,
      width: 40,
      height: 20,
      resizeAlgorithm: 'nearest',
    });

    const pixels = parseANSIPixels(renderer.getANSILines(0) ?? []);
    expect(pixels[7]?.[20]).toEqual({ r: 255, g: 0, b: 0 });
    expect(pixels[12]?.[20]).toEqual({ r: 0, g: 0, b: 255 });
    expect(pixels[4]?.[20]).toBeUndefined();
    expect(pixels[15]?.[20]).toBeUndefined();
  });

  async function writePNG(
    path: string,
    width: number,
    height: number,
    pixel: (x: number, y: number) => { r: number; g: number; b: number; a: number },
  ): Promise<void> {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const value = pixel(x, y);
        const offset = (y * width + x) * 4;
        data[offset] = value.r;
        data[offset + 1] = value.g;
        data[offset + 2] = value.b;
        data[offset + 3] = value.a;
      }
    }
    await writeFile(
      path,
      encodePng({
        width,
        height,
        data,
        depth: 8,
        channels: 4,
      }),
    );
  }

  async function writeBMP(
    path: string,
    width: number,
    height: number,
    pixel: (x: number, y: number) => { r: number; g: number; b: number; a: number },
  ): Promise<void> {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const value = pixel(x, y);
        const offset = (y * width + x) * 4;
        data[offset] = value.r;
        data[offset + 1] = value.g;
        data[offset + 2] = value.b;
        data[offset + 3] = value.a;
      }
    }
    await writeFile(
      path,
      encodeBmp({
        width,
        height,
        data,
        channels: 4,
        components: 3,
        bitsPerPixel: 32,
      }),
    );
  }

  async function writeIndexed4BitBMP(
    path: string,
    width: number,
    height: number,
    pixel: (x: number, y: number) => number,
  ): Promise<void> {
    const rowStride = Math.floor((Math.max(1, width) * 4 + 31) / 32) * 4;
    const imageSize = rowStride * Math.max(1, height);
    const paletteEntryCount = 16;
    const paletteSize = paletteEntryCount * 4;
    const pixelDataOffset = 14 + 40 + paletteSize;
    const fileSize = pixelDataOffset + imageSize;
    const data = new Uint8Array(fileSize);
    const view = new DataView(data.buffer);

    data[0] = 0x42;
    data[1] = 0x4d;
    view.setUint32(2, fileSize, true);
    view.setUint32(10, pixelDataOffset, true);
    view.setUint32(14, 40, true);
    view.setInt32(18, width, true);
    view.setInt32(22, height, true);
    view.setUint16(26, 1, true);
    view.setUint16(28, 4, true);
    view.setUint32(30, 0, true);
    view.setUint32(34, imageSize, true);
    view.setInt32(38, 2835, true);
    view.setInt32(42, 2835, true);
    view.setUint32(46, paletteEntryCount, true);
    view.setUint32(50, paletteEntryCount, true);

    const paletteOffset = 14 + 40;
    // Palette index 0: black (transparent key for layer BMP)
    data[paletteOffset] = 0;
    data[paletteOffset + 1] = 0;
    data[paletteOffset + 2] = 0;
    data[paletteOffset + 3] = 0;
    // Palette index 1: green
    data[paletteOffset + 4] = 0;
    data[paletteOffset + 5] = 255;
    data[paletteOffset + 6] = 0;
    data[paletteOffset + 7] = 0;

    for (let row = 0; row < height; row += 1) {
      const sourceY = height - 1 - row;
      const rowOffset = pixelDataOffset + row * rowStride;
      let byteOffset = 0;
      for (let x = 0; x < width; x += 2) {
        const left = pixel(x, sourceY) & 0x0f;
        const right = x + 1 < width ? pixel(x + 1, sourceY) & 0x0f : 0;
        data[rowOffset + byteOffset] = (left << 4) | right;
        byteOffset += 1;
      }
    }

    await writeFile(path, data);
  }

  function createSolidVideoRGBA(width: number, height: number, color: RGBColor): Uint8Array {
    const rgba = new Uint8Array(width * height * 4);
    for (let index = 0; index < rgba.length; index += 4) {
      rgba[index] = color.r;
      rgba[index + 1] = color.g;
      rgba[index + 2] = color.b;
      rgba[index + 3] = 255;
    }
    return rgba;
  }

  function parseANSIPixels(lines: string[]): Pixel[][] {
    return lines.map(parseANSIPixelLine);
  }

  function parseANSIPixelLine(line: string): Pixel[] {
    const pixels: Pixel[] = [];
    let currentColor: Pixel = undefined;
    let index = 0;
    while (index < line.length) {
      if (line.charCodeAt(index) === 0x1b && index + 1 < line.length && line[index + 1] === '[') {
        const sequenceEnd = line.indexOf('m', index + 2);
        if (sequenceEnd < 0) {
          index += 1;
          continue;
        }
        const sequence = line.slice(index + 2, sequenceEnd);
        currentColor = applySGR(currentColor, sequence);
        index = sequenceEnd + 1;
        continue;
      }
      pixels.push(currentColor ? { ...currentColor } : undefined);
      index += 1;
    }
    return pixels;
  }

  function applySGR(currentColor: Pixel, sequence: string): Pixel {
    if (sequence === '0') {
      return undefined;
    }
    const parts = sequence.split(';').map((part) => Number.parseInt(part, 10));
    if (parts.length >= 5 && parts[0] === 48 && parts[1] === 2) {
      const r = parts[2] ?? 0;
      const g = parts[3] ?? 0;
      const b = parts[4] ?? 0;
      return { r, g, b };
    }
    return currentColor;
  }

  function findOpaqueBounds(pixels: Pixel[][]): { minX: number; minY: number; maxX: number; maxY: number } | undefined {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < pixels.length; y += 1) {
      const row = pixels[y] ?? [];
      for (let x = 0; x < row.length; x += 1) {
        if (!row[x]) {
          continue;
        }
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }

    if (maxX < 0 || maxY < 0) {
      return undefined;
    }
    return { minX, minY, maxX, maxY };
  }

  function countColor(pixels: Pixel[][], color: RGBColor): number {
    let count = 0;
    for (const row of pixels) {
      for (const pixel of row) {
        if (!pixel) {
          continue;
        }
        if (pixel.r === color.r && pixel.g === color.g && pixel.b === color.b) {
          count += 1;
        }
      }
    }
    return count;
  }

  function createOpaqueANSIFrame(
    width: number,
    height: number,
    pixel: (x: number, y: number) => RGBColor,
  ): {
    width: number;
    height: number;
    rgb: Uint8Array;
    opaqueMask: Uint8Array;
  } {
    const rgb = new Uint8Array(width * height * 3);
    const opaqueMask = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const color = pixel(x, y);
        const pixelOffset = y * width + x;
        const rgbOffset = pixelOffset * 3;
        rgb[rgbOffset] = color.r;
        rgb[rgbOffset + 1] = color.g;
        rgb[rgbOffset + 2] = color.b;
        opaqueMask[pixelOffset] = 1;
      }
    }
    return { width, height, rgb, opaqueMask };
  }

  function createTransparentANSIFrame(
    width: number,
    height: number,
  ): {
    width: number;
    height: number;
    rgb: Uint8Array;
    opaqueMask: Uint8Array;
  } {
    return {
      width,
      height,
      rgb: new Uint8Array(width * height * 3),
      opaqueMask: new Uint8Array(width * height),
    };
  }
  test('POORBGA 1 overlays transparent POOR pixels on the normal BGA in ANSI and Kitty output', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'be-music-poor-overlay-'));
    try {
      await writePNG(join(baseDir, 'base.png'), 256, 256, () => ({ r: 255, g: 0, b: 0, a: 255 }));
      await writePNG(join(baseDir, 'poor.png'), 256, 256, (x) => ({ r: 0, g: 255, b: 0, a: x < 128 ? 0 : 255 }));
      const json = createEmptyJSON('bms');
      json.metadata.bpm = 120;
      json.bms.poorBGA = '1';
      json.resources.bmp = { '01': 'base.png', '02': 'poor.png' };
      json.events = [
        { measure: 0, channel: '04', position: [0, 1], value: '01' },
        { measure: 0, channel: '06', position: [0, 1], value: '02' },
      ];
      const renderer = await createBgaANSIRenderer(json, { baseDir, width: 40, height: 20 });
      expect(renderer).toBeDefined();
      renderer?.triggerPoor(0);
      const pixels = parseANSIPixels(renderer?.getANSILines(0) ?? []);
      expect(pixels[10]?.[5]).toEqual({ r: 255, g: 0, b: 0 });
      expect(pixels[10]?.[35]).toEqual({ r: 0, g: 255, b: 0 });
      const kitty = renderer!.getKittyImage(0);
      const rgb = (x: number) =>
        Array.from(
          kitty.rgb.slice(
            (Math.floor(kitty.pixelHeight / 2) * kitty.pixelWidth + x) * 3,
            (Math.floor(kitty.pixelHeight / 2) * kitty.pixelWidth + x) * 3 + 3,
          ),
        );
      expect(rgb(5)).toEqual([255, 0, 0]);
      expect(rgb(kitty.pixelWidth - 5)).toEqual([0, 255, 0]);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });
});

test('HDX terminal BGA uses the full viewport or clips a top-centred source', () => {
  const source = createSolidANSIFrame(320, 128, 255, 0, 0, 1);
  const filled = placeHDXBGAFrame(source, 16, 16, 0);
  expect([...filled.opaqueMask]).toEqual(Array(256).fill(1));
  const original = placeHDXBGAFrame(source, 16, 16, 1);
  expect(Array.from(original.opaqueMask).slice(0, 16)).toEqual(Array(16).fill(1));
  expect(original.opaqueMask[8 * 16]).toBe(0);
  const smaller = placeHDXBGAFrame(createSolidANSIFrame(160, 80, 255, 0, 0, 1), 16, 16, 2);
  expect(Array.from(smaller.opaqueMask).slice(0, 16)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
  expect(smaller.opaqueMask[4 * 16 + 4]).toBe(0);
});
