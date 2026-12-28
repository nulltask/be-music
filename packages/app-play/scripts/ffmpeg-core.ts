// The single-threaded ESM build of `@ffmpeg/core` the player serves under `/ffmpeg-core/<version>/`: read by the Vite
// config, which serves and emits it, and by `sync-ffmpeg-core.ts`, which uploads it to R2.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A file of the core, as it is served. */
export interface FFmpegCoreFile {
  name: string;
  contentType: string;
}

/** The files the player loads. */
export const FFMPEG_CORE_FILES: readonly FFmpegCoreFile[] = [
  { name: 'ffmpeg-core.wasm', contentType: 'application/wasm' },
  { name: 'ffmpeg-core.js', contentType: 'text/javascript' },
];

/** The installed core: its version and the folder of its ESM build. */
export interface FFmpegCorePackage {
  version: string;
  dir: string;
}

/**
 * Finds the installed `@ffmpeg/core`.
 *
 * It is a dependency of `@be-music/player-browser`, so pnpm doesn't hoist it to the workspace root; resolving through
 * that package's `require` finds the real path regardless of pnpm's virtual-store layout. The package's `exports`
 * doesn't expose `./package.json`, but `.` under `require` points at `dist/umd/ffmpeg-core.js`, which gives the package
 * root.
 */
export function resolveFFmpegCore(): FFmpegCorePackage {
  const playerBrowser = fileURLToPath(new URL('../../player-browser/package.json', import.meta.url));
  const root = resolve(dirname(createRequire(playerBrowser).resolve('@ffmpeg/core')), '../..');
  const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };
  return { version, dir: resolve(root, 'dist/esm') };
}

/**
 * The path, without a leading slash, of the folder that holds one version of the core: on the site, in the build output
 * and in the R2 bucket. The version is in the path because the files are cached for good.
 */
export function ffmpegCorePath(version: string): string {
  return `ffmpeg-core/${version}`;
}
