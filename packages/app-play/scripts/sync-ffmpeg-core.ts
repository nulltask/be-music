// Syncs the ffmpeg.wasm core to the R2 bucket that backs `/ffmpeg-core/*` (served by
// packages/worker-play/src/bucket-files.ts), but only when the bucket lacks the installed version. The deploy workflow
// runs it before it deploys the Player, so the files are there when the new code asks for them.
//
// Each version has a folder of its own, `ffmpeg-core/<version>/`, and earlier versions stay: the files are cached for
// good under their URL, and pages opened before a deploy still ask for the version they were built with.
//
// Identity is tracked with a tiny `manifest.json` in the version's folder that records each core file's md5: `cf` has no
// cheap HEAD, and fetching the few-byte manifest avoids downloading the wasm. Pass `--force` to upload unconditionally
// (used by `cf:r2:push`).
//
// `cf` runs in `@be-music/worker-play`, whose `cloudflare.config.ts` pins the account the bucket belongs to.

import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FFMPEG_CORE_FILES, ffmpegCorePath, resolveFFmpegCore } from './ffmpeg-core.ts';

/** Each core file's md5, keyed by file name. */
type CoreManifest = Record<string, string>;

const BUCKET = process.argv.includes('--preview') ? 'play-preview' : 'play';
const core = resolveFFmpegCore();
const KEY_PREFIX = ffmpegCorePath(core.version);
const MANIFEST_KEY = `${KEY_PREFIX}/manifest.json`;

const force = process.argv.includes('--force');
const tmpDir = mkdtempSync(join(tmpdir(), 'ffmpeg-core-'));

function cf(args: string[], options: ExecFileSyncOptions = {}): string {
  return String(execFileSync('pnpm', ['--filter', '@be-music/worker-play', 'exec', 'cf', ...args], options));
}

function md5(path: string): string {
  return createHash('md5').update(readFileSync(path)).digest('hex');
}

const localManifest: CoreManifest = Object.fromEntries(
  FFMPEG_CORE_FILES.map((file) => [file.name, md5(join(core.dir, file.name))]),
);

function readRemoteManifest(): CoreManifest | null {
  try {
    // A missing object exits non-zero; we treat any read failure as "needs upload" — safe because the worst case is one
    // redundant upload, never a stale skip.
    const manifest = cf(['r2', 'objects', 'get', MANIFEST_KEY, '--bucket-name', BUCKET, '--text'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(manifest) as CoreManifest;
  } catch {
    return null;
  }
}

function put(key: string, file: string, contentType: string): void {
  cf(['r2', 'objects', 'put', key, '--bucket-name', BUCKET, '--file', file, '--content-type', contentType], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

try {
  if (!force) {
    const remote = readRemoteManifest();
    if (remote && FFMPEG_CORE_FILES.every((file) => remote[file.name] === localManifest[file.name])) {
      // eslint-disable-next-line no-console
      console.log(`[ffmpeg-core] r2://${BUCKET} already has ${core.version}: nothing to upload.`);
      process.exit(0);
    }
  }

  for (const file of FFMPEG_CORE_FILES) {
    // eslint-disable-next-line no-console
    console.log(`[ffmpeg-core] uploading ${KEY_PREFIX}/${file.name} -> r2://${BUCKET}`);
    put(`${KEY_PREFIX}/${file.name}`, join(core.dir, file.name), file.contentType);
  }

  // The manifest goes last: a sync that fails halfway uploads again.
  const manifestFile = join(tmpDir, 'manifest.json');
  writeFileSync(manifestFile, JSON.stringify(localManifest));
  put(MANIFEST_KEY, manifestFile, 'application/json');

  // eslint-disable-next-line no-console
  console.log('[ffmpeg-core] R2 sync complete.');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
