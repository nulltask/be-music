import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SOUND_FONT } from '@be-music/audio-synth';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { buildTestSoundFont } from '../../audio-synth/src/test-sound-font.ts';
import { synthesizeChartBMDSounds } from './bmd-synthesis.ts';
import { resolveBeMusicCacheDir } from './cache-dir.ts';
import { loadDefaultSoundFontBytes } from './sound-font.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'be-music-bmd-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function chart(soundFont?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.base = 62;
  json.bms.bmd = true;
  if (soundFont !== undefined) json.bms.soundFont = soundFont;
  json.resources.wav = { '01': 'P0 N69 V100 G48', '02': 'D N38 V127', '03': 'hand.ogg' };
  json.events = [
    { measure: 0, channel: '11', position: [0, 4], value: '01' },
    { measure: 0, channel: '12', position: [1, 4], value: '02' },
    { measure: 0, channel: '13', position: [2, 4], value: '03' },
    { measure: 0, channel: '11', position: [3, 4], value: '01' },
  ];
  return json;
}

const noDefault = async (): Promise<undefined> => undefined;

describe('synthesizeChartBMDSounds', () => {
  test('renders each definition once and gives every object that plays it the same sound', async () => {
    await writeFile(join(dir, 'font.sf2'), buildTestSoundFont());
    const json = chart();
    const sounds = (await synthesizeChartBMDSounds(resolveChart(json), {
      sampleRate: 44100,
      baseDir: dir,
      soundFontPath: join(dir, 'font.sf2'),
      loadDefaultSoundFont: noDefault,
    }))!;
    expect(sounds.size).toBe(3);
    expect(sounds.get(json.events[0]!)).toBe(sounds.get(json.events[3]!));
    expect(sounds.get(json.events[0]!)!.left.length / 44100).toBeGreaterThan(0.5);
    expect(sounds.get(json.events[1]!)!.left.length).toBeGreaterThan(1000);
    expect(sounds.has(json.events[2]!)).toBe(false);
  });

  test('is undefined for a chart with no synthesizer sound', async () => {
    const json = chart();
    delete json.bms.bmd;
    expect(
      await synthesizeChartBMDSounds(resolveChart(json), {
        sampleRate: 44100,
        baseDir: dir,
        loadDefaultSoundFont: noDefault,
      }),
    ).toBeUndefined();
  });

  test('uses the chart’s #SOUNDFONT from its folder before the font it is given', async () => {
    await writeFile(join(dir, 'chart.sf2'), buildTestSoundFont());
    await writeFile(join(dir, 'broken.sf2'), new Uint8Array([1, 2, 3]));
    const warnings: string[] = [];
    const sounds = await synthesizeChartBMDSounds(resolveChart(chart('chart.sf2')), {
      sampleRate: 44100,
      baseDir: dir,
      soundFontPath: join(dir, 'broken.sf2'),
      loadDefaultSoundFont: noDefault,
      onWarning: (message) => warnings.push(message),
    });
    expect(sounds?.size).toBe(3);
    expect(warnings).toEqual([]);
  });

  test('falls back to the given font, then to the default, when the chart’s font is missing', async () => {
    await writeFile(join(dir, 'font.sf2'), buildTestSoundFont());
    const given = await synthesizeChartBMDSounds(resolveChart(chart('missing.sf2')), {
      sampleRate: 44100,
      baseDir: dir,
      soundFontPath: join(dir, 'font.sf2'),
      loadDefaultSoundFont: noDefault,
    });
    expect(given?.size).toBe(3);
    const fallback = await synthesizeChartBMDSounds(resolveChart(chart('missing.sf2')), {
      sampleRate: 44100,
      baseDir: dir,
      loadDefaultSoundFont: async () => buildTestSoundFont(),
    });
    expect(fallback?.size).toBe(3);
  });

  test('never reads a #SOUNDFONT outside the chart’s folder', async () => {
    await writeFile(join(dir, 'outside.sf2'), buildTestSoundFont());
    const inner = join(dir, 'chart');
    const warnings: string[] = [];
    const sounds = await synthesizeChartBMDSounds(resolveChart(chart('../outside.sf2')), {
      sampleRate: 44100,
      baseDir: inner,
      loadDefaultSoundFont: noDefault,
      onWarning: (message) => warnings.push(message),
    });
    expect(sounds).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  test('warns and stays silent when no font can be loaded', async () => {
    const warnings: string[] = [];
    const sounds = await synthesizeChartBMDSounds(resolveChart(chart()), {
      sampleRate: 44100,
      baseDir: dir,
      loadDefaultSoundFont: async () => {
        throw new Error('offline');
      },
      onWarning: (message) => warnings.push(message),
    });
    expect(sounds).toBeUndefined();
    expect(warnings).toEqual([
      'The default SoundFont could not be loaded: offline',
      'No SoundFont is available: the synthesizer sounds of this .bmd chart stay silent.',
    ]);
  });
});

describe('loadDefaultSoundFontBytes', () => {
  test('fetches the font once and reads it from the cache folder afterwards', async () => {
    const font = buildTestSoundFont();
    const requested: string[] = [];
    const fetch = (async (url: string) => {
      requested.push(url);
      return new Response(font.slice().buffer);
    }) as unknown as typeof globalThis.fetch;
    const first = await loadDefaultSoundFontBytes({ cacheDir: dir, url: 'https://example.test/font', fetch });
    expect(first).toEqual(font);
    expect(new Uint8Array(await readFile(join(dir, 'soundfont', DEFAULT_SOUND_FONT.fileName)))).toEqual(font);
    const second = await loadDefaultSoundFontBytes({ cacheDir: dir, url: 'https://example.test/font', fetch });
    expect(new Uint8Array(second)).toEqual(font);
    expect(requested).toEqual(['https://example.test/font']);
  });

  test('rejects an answer that is not the font and caches nothing', async () => {
    const notFound = (async () => new Response('missing', { status: 404 })) as unknown as typeof globalThis.fetch;
    await expect(
      loadDefaultSoundFontBytes({ cacheDir: dir, url: 'https://example.test/font', fetch: notFound }),
    ).rejects.toThrow('answered 404');
    const page = (async () => new Response('<html>')) as unknown as typeof globalThis.fetch;
    await expect(
      loadDefaultSoundFontBytes({ cacheDir: dir, url: 'https://example.test/font', fetch: page }),
    ).rejects.toThrow();
    await expect(readFile(join(dir, 'soundfont', DEFAULT_SOUND_FONT.fileName))).rejects.toThrow();
  });
});

describe('resolveBeMusicCacheDir', () => {
  test('follows the platform’s convention', () => {
    expect(resolveBeMusicCacheDir({}, 'darwin', '/Users/a')).toBe(join('/Users/a', 'Library', 'Caches', 'be-music'));
    expect(resolveBeMusicCacheDir({}, 'linux', '/home/a')).toBe(join('/home/a', '.cache', 'be-music'));
    expect(resolveBeMusicCacheDir({ XDG_CACHE_HOME: '/x' }, 'linux', '/home/a')).toBe(join('/x', 'be-music'));
    expect(resolveBeMusicCacheDir({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\U')).toBe(
      join('C:\\L', 'be-music', 'Cache'),
    );
  });
});
