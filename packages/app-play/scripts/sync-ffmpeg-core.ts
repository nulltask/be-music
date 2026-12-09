// Syncs the ffmpeg.wasm core to the R2 bucket that backs `/ffmpeg-core/*` (served by packages/worker-play/src/index.ts), but
// only when the freshly built bytes differ from what's already there. The ~31 MB wasm only changes when the pinned `@ffmpeg/core`
// version does, so re-uploading it on every deploy would be pure waste — and in Workers Builds CI it would also hit R2
// on every push, where the auto-generated token may not even have R2 write access.
//
// Identity is tracked with a tiny `ffmpeg-core.manifest` object in the same bucket that records each core file's md5.
// R2's ETag is the md5 for single-part uploads, but `cf` has no cheap HEAD — fetching the few-byte manifest lets us
// decide without downloading the 31 MB wasm. Pass `--force` to upload unconditionally (used by `cf:r2:push`).
//
// `cf` runs in `@be-music/worker-play`, whose `cloudflare.config.ts` pins the account the bucket belongs to.
// Run from the package root (the npm scripts do); `dist/ffmpeg-core/` must already be built.

import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUCKET = process.argv.includes('--preview') ? 'play-preview' : 'play';
const MANIFEST_KEY = 'ffmpeg-core.manifest';
const CORE_DIR = fileURLToPath(new URL('../dist/ffmpeg-core/', import.meta.url));
/** A core file uploaded to the bucket, keyed by its file name. */
interface CoreFile {
  name: string;
  contentType: string;
}

/** Each core file's md5, keyed by file name. */
type CoreManifest = Record<string, string>;

const FILES: readonly CoreFile[] = [
  { name: 'ffmpeg-core.wasm', contentType: 'application/wasm' },
  { name: 'ffmpeg-core.js', contentType: 'text/javascript' },
];

const force = process.argv.includes('--force');
const tmpDir = mkdtempSync(join(tmpdir(), 'ffmpeg-core-'));

function cf(args: string[], options: ExecFileSyncOptions = {}): string {
  return String(execFileSync('pnpm', ['--filter', '@be-music/worker-play', 'exec', 'cf', ...args], options));
}

function md5(path: string): string {
  return createHash('md5').update(readFileSync(path)).digest('hex');
}

const localManifest: CoreManifest = Object.fromEntries(
  FILES.map((file) => [file.name, md5(join(CORE_DIR, file.name))]),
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
    if (remote && FILES.every((file) => remote[file.name] === localManifest[file.name])) {
      // eslint-disable-next-line no-console
      console.log('[ffmpeg-core] R2 already matches the built core — skipping upload.');
      process.exit(0);
    }
  }

  for (const file of FILES) {
    // eslint-disable-next-line no-console
    console.log(`[ffmpeg-core] uploading ${file.name} -> r2://${BUCKET}`);
    put(file.name, join(CORE_DIR, file.name), file.contentType);
  }

  const manifestFile = join(tmpDir, MANIFEST_KEY);
  writeFileSync(manifestFile, JSON.stringify(localManifest));
  put(MANIFEST_KEY, manifestFile, 'application/json');

  // eslint-disable-next-line no-console
  console.log('[ffmpeg-core] R2 sync complete.');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
