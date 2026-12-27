import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { ffmpegCoreURLs } from '../src/service-worker/routes.ts';
import { FFMPEG_CORE_FILES, ffmpegCorePath, resolveFFmpegCore } from './ffmpeg-core.ts';

test('finds the installed core and its files', () => {
  const core = resolveFFmpegCore();
  expect(core.version).toMatch(/^\d+\.\d+\.\d+/);
  for (const file of FFMPEG_CORE_FILES) expect(existsSync(join(core.dir, file.name)), file.name).toBe(true);
});

test('the service worker asks for the files the sync uploads, at the path the Worker reads them from', () => {
  const { version } = resolveFFmpegCore();
  const keys = FFMPEG_CORE_FILES.map((file) => `${ffmpegCorePath(version)}/${file.name}`);
  const urls = ffmpegCoreURLs(version);
  expect([...urls].sort()).toEqual(keys.map((key) => `/${key}`).sort());
  // The Worker maps this path to the bucket key of the same name (`packages/worker-play/src/bucket-files.test.ts`).
  expect(ffmpegCorePath('0.12.10')).toBe('ffmpeg-core/0.12.10');
});
