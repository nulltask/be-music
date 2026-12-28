import { describe, expect, test } from 'vite-plus/test';
import { ffmpegCoreBucketKey, serveBucketFile, soundFontBucketKey } from './bucket-files.ts';

function bucket(objects: Record<string, string>): R2Bucket {
  return {
    get: async (key: string) => {
      const text = objects[key];
      if (text === undefined) return null;
      const bytes = new TextEncoder().encode(text);
      return {
        body: new Blob([bytes]).stream(),
        size: bytes.length,
        httpEtag: '"etag"',
        writeHttpMetadata: () => undefined,
      };
    },
  } as unknown as R2Bucket;
}

describe('soundFontBucketKey', () => {
  test('maps a SoundFont directly under /soundfont/ to its key', () => {
    expect(soundFontBucketKey('/soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe')).toBe(
      'soundfont/GeneralUser-GS-2.0.3-vorbis-q5.sfe',
    );
    expect(soundFontBucketKey('/soundfont/font.sf2')).toBe('soundfont/font.sf2');
  });

  test('rejects anything else, so the bucket’s other objects stay out of reach', () => {
    for (const path of [
      '/soundfont/',
      '/soundfont/a/b.sfe',
      '/soundfont/../ffmpeg-core.wasm',
      '/soundfont/%2e%2e/x.sfe',
      '/soundfont/.hidden.sfe',
      '/soundfont/font.txt',
      '/soundfont/player-settings.json',
      '/other/font.sfe',
    ]) {
      expect(soundFontBucketKey(path), path).toBeUndefined();
    }
  });
});

describe('ffmpegCoreBucketKey', () => {
  test('maps the files of a version to their keys', () => {
    expect(ffmpegCoreBucketKey('/ffmpeg-core/0.12.10/ffmpeg-core.js')).toBe('ffmpeg-core/0.12.10/ffmpeg-core.js');
    expect(ffmpegCoreBucketKey('/ffmpeg-core/0.13.0-alpha.2/ffmpeg-core.wasm')).toBe(
      'ffmpeg-core/0.13.0-alpha.2/ffmpeg-core.wasm',
    );
  });

  test('keeps the earlier paths without a version', () => {
    expect(ffmpegCoreBucketKey('/ffmpeg-core/ffmpeg-core.js')).toBe('ffmpeg-core.js');
    expect(ffmpegCoreBucketKey('/ffmpeg-core/ffmpeg-core.wasm')).toBe('ffmpeg-core.wasm');
  });

  test('rejects anything else, so the bucket’s other objects stay out of reach', () => {
    for (const path of [
      '/ffmpeg-core/',
      '/ffmpeg-core/0.12.10/',
      '/ffmpeg-core/0.12.10/manifest.json',
      '/ffmpeg-core/0.12.10/x/ffmpeg-core.js',
      '/ffmpeg-core/../ffmpeg-core.js',
      '/ffmpeg-core/%2e%2e/ffmpeg-core.js',
      '/ffmpeg-core/ffmpeg-core.manifest',
      '/ffmpeg-core/player-settings/ffmpeg-core.js',
      '/ffmpeg-core/player-settings/devices/x',
      '/other/ffmpeg-core.js',
    ]) {
      expect(ffmpegCoreBucketKey(path), path).toBeUndefined();
    }
  });
});

describe('serveBucketFile', () => {
  const files = bucket({ 'soundfont/font.sfe': 'RIFF' });

  test('serves an object with its length, cached for good', async () => {
    const response = await serveBucketFile(
      new Request('https://play.test/soundfont/font.sfe'),
      files,
      'soundfont/font.sfe',
      'application/octet-stream',
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('RIFF');
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('content-length')).toBe('4');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('etag')).toBe('"etag"');
  });

  test('answers HEAD without a body', async () => {
    const response = await serveBucketFile(
      new Request('https://play.test/soundfont/font.sfe', { method: 'HEAD' }),
      files,
      'soundfont/font.sfe',
      undefined,
    );
    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(response.headers.has('content-type')).toBe(false);
  });

  test('answers 404 for a missing object and 405 for another method', async () => {
    const missing = await serveBucketFile(new Request('https://play.test/x'), files, 'soundfont/none.sfe', undefined);
    expect(missing.status).toBe(404);
    const post = await serveBucketFile(
      new Request('https://play.test/x', { method: 'POST' }),
      files,
      'soundfont/font.sfe',
      undefined,
    );
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
  });
});
