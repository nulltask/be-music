import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  BGA_TRANSCODE_QUALITIES,
  buildBGAStreamArgs,
  buildScaleFilterArg,
  estimateBGATranscodeBitrate,
  readAVCCodecString,
  resolveBGATranscodeCRF,
} from './ffmpeg-args.ts';
import { pickInputExtension } from './stream.ts';

describe('the core URLs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('default to /ffmpeg-core/ and follow the folder the host defines', async () => {
    vi.resetModules();
    const plain = await import('./ffmpeg-args.ts');
    expect(plain.FFMPEG_CORE_URL).toBe('/ffmpeg-core/ffmpeg-core.js');
    expect(plain.FFMPEG_WASM_URL).toBe('/ffmpeg-core/ffmpeg-core.wasm');

    vi.resetModules();
    vi.stubGlobal('__BE_MUSIC_FFMPEG_CORE_BASE__', '/ffmpeg-core/1.2.3');
    const versioned = await import('./ffmpeg-args.ts');
    expect(versioned.FFMPEG_CORE_URL).toBe('/ffmpeg-core/1.2.3/ffmpeg-core.js');
    expect(versioned.FFMPEG_WASM_URL).toBe('/ffmpeg-core/1.2.3/ffmpeg-core.wasm');
  });
});

describe('buildBGAStreamArgs', () => {
  it('writes constant-rate y4m at even dimensions with the frame rate capped', () => {
    expect(buildBGAStreamArgs({ input: '/in.wmv', output: '/dev/out', mode: 'raw' })).toEqual([
      '-i',
      '/in.wmv',
      '-vf',
      "scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=fast_bilinear,fps=fps='min(source_fps\\,60)'",
      '-fps_mode',
      'cfr',
      '-an',
      '-sn',
      '-dn',
      '-pix_fmt',
      'yuv420p',
      '-f',
      'yuv4mpegpipe',
      '/dev/out',
    ]);
  });

  it('caps the long edge when asked', () => {
    const args = buildBGAStreamArgs({ input: 'i', output: 'o', mode: 'raw', maxLongEdge: 480 });
    expect(args[3]).toBe(`${buildScaleFilterArg(480)},fps=fps='min(source_fps\\,60)'`);
  });

  it('writes fragmented MP4 from libx264 with a key frame (and fragment) every second', () => {
    const args = buildBGAStreamArgs({ input: 'i', output: 'o', mode: 'h264' });
    expect(args).toEqual(expect.arrayContaining(['libx264', 'expr:gte(t,n_forced*1)', 'mp4']));
    expect(args[args.indexOf('-movflags') + 1]).toBe('frag_keyframe+empty_moov+default_base_moof');
    expect(args.at(-1)).toBe('o');
  });
});

describe('readAVCCodecString', () => {
  it('reads profile, compatibility and level from the avcC box', () => {
    const bytes = new Uint8Array([0, 0, 0, 0x20, 0x61, 0x76, 0x63, 0x43, 1, 0x42, 0xc0, 0x1e, 0xff]);
    expect(readAVCCodecString(bytes)).toBe('avc1.42C01E');
  });

  it('waits for a complete box', () => {
    expect(readAVCCodecString(new Uint8Array([0x61, 0x76, 0x63, 0x43, 1, 0x42]))).toBeUndefined();
    expect(readAVCCodecString(new Uint8Array(16))).toBeUndefined();
  });
});

describe('estimateBGATranscodeBitrate', () => {
  it('spends 0.08 bits per pixel per frame at standard, with a floor', () => {
    expect(estimateBGATranscodeBitrate(1920, 1080, 30)).toBe(4_976_640);
    expect(estimateBGATranscodeBitrate(256, 256, 30)).toBe(500_000);
  });

  it('spends more for each step up in quality', () => {
    const rates = BGA_TRANSCODE_QUALITIES.map((quality) => estimateBGATranscodeBitrate(1280, 720, 30, quality));
    expect(rates).toEqual([1_382_400, 2_211_840, 4_147_200, 6_912_000]);
  });
});

describe('resolveBGATranscodeCRF', () => {
  it('keeps -crf 30 at standard and lowers it for sharper qualities', () => {
    expect(resolveBGATranscodeCRF()).toBe(30);
    expect(BGA_TRANSCODE_QUALITIES.map(resolveBGATranscodeCRF)).toEqual([34, 30, 25, 21]);
  });

  it('puts the quality in the streaming libx264 command line', () => {
    const args = buildBGAStreamArgs({ input: '/in.wmv', output: '/dev/out', mode: 'h264', quality: 'high' });
    expect(args[args.indexOf('-crf') + 1]).toBe('25');
  });
});

describe('pickInputExtension', () => {
  it('keeps known video extensions and falls back to .mpg', () => {
    expect(pickInputExtension('bga/MOVIE.WMV')).toBe('.wmv');
    expect(pickInputExtension('a.avi')).toBe('.avi');
    expect(pickInputExtension('a.m1v')).toBe('.m1v');
    expect(pickInputExtension('a.M2V')).toBe('.m2v');
    expect(pickInputExtension('a.exe/../x')).toBe('.mpg');
    expect(pickInputExtension('noext')).toBe('.mpg');
  });
});
