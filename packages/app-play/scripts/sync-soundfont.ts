// Syncs the default SoundFont of KaleidBeat `.bmd` charts to the R2 bucket that backs `/soundfont/*` (served by
// packages/worker-play/src/bucket-files.ts), the way `sync-ffmpeg-core.ts` syncs the ffmpeg.wasm core: only when the
// bucket lacks this build (docs/adr/0057-bmd-synthesis.md).
//
// The font is not in the repository. This script takes the pinned release of GeneralUser GS, checks its SHA-256,
// rewrites it as an SFe bank with Ogg Vorbis samples (`packages/audio-synth/scripts/build-soundfont.ts`, which runs
// FFmpeg's libvorbis) and uploads the result under the name `DEFAULT_SOUND_FONT.fileName`.
//
// Identity is tracked with a tiny `soundfont.manifest` object in the same bucket. A build is identified by its recipe
// and its source, not by its bytes (libvorbis's output varies with FFmpeg's version). So a deploy that changes
// nothing about the font reads one small object and stops.
//
//   node scripts/sync-soundfont.ts [--preview] [--check] [--force]
//
// `--check` only reports whether a build is needed (and writes `needed=true|false` and the source's hash to `$GITHUB_OUTPUT`), so the
// deploy workflow restores the source and installs FFmpeg only then. `--force` builds and uploads unconditionally
// (used by `cf:r2:push:soundfont`).
//
// The source release is kept in a folder and read from there when its SHA-256 matches, so that it is downloaded from
// the author's repository once and not for every build: `BE_MUSIC_SOUNDFONT_SOURCE_DIR`, which the deploy workflow
// saves with `actions/cache`, or `soundfont-source` in Be-Music's cache folder.
//
// `cf` runs in `@be-music/worker-play`, whose `cloudflare.config.ts` pins the account the bucket belongs to.

import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBeMusicCacheDir } from '../../audio-sample/src/cache-dir.ts';
import { DEFAULT_SOUND_FONT } from '../../audio-synth/src/default-sound-font.ts';
import { resolveSoundFontSource, sha256Of } from './soundfont-source.ts';
import { isSoundFontCurrent, soundFontManifest, type SoundFontManifest } from './soundfont-manifest.ts';

const BUCKET = process.argv.includes('--preview') ? 'play-preview' : 'play';
const MANIFEST_KEY = 'soundfont.manifest';
const BUILD_SCRIPT = fileURLToPath(new URL('../../audio-synth/scripts/build-soundfont.ts', import.meta.url));
const AUDIO_SYNTH_DIR = fileURLToPath(new URL('../../audio-synth/', import.meta.url));

/** Where the source release is kept between runs. */
const SOURCE_DIR = process.env.BE_MUSIC_SOUNDFONT_SOURCE_DIR || join(resolveBeMusicCacheDir(), 'soundfont-source');

const check = process.argv.includes('--check');
const force = process.argv.includes('--force');

function log(message: string): void {
  // eslint-disable-next-line no-console
  console.log(`[soundfont] ${message}`);
}

function cf(args: string[], options: ExecFileSyncOptions = {}): string {
  return String(execFileSync('pnpm', ['--filter', '@be-music/worker-play', 'exec', 'cf', ...args], options));
}

function readRemoteManifest(): SoundFontManifest | null {
  try {
    // A missing object exits non-zero; any read failure counts as "needs a build". The worst case is one build too
    // many, never a missing font.
    const manifest = cf(['r2', 'objects', 'get', MANIFEST_KEY, '--bucket-name', BUCKET, '--text'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(manifest) as SoundFontManifest;
  } catch {
    return null;
  }
}

function put(key: string, file: string, contentType: string): void {
  cf(['r2', 'objects', 'put', key, '--bucket-name', BUCKET, '--file', file, '--content-type', contentType], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

const needed = force || !isSoundFontCurrent(readRemoteManifest(), DEFAULT_SOUND_FONT);
if (check) {
  log(
    needed
      ? `r2://${BUCKET} lacks ${DEFAULT_SOUND_FONT.fileName}.`
      : `r2://${BUCKET} has ${DEFAULT_SOUND_FONT.fileName}.`,
  );
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `needed=${needed}\nsource=${DEFAULT_SOUND_FONT.source.sha256}\n`);
  }
  process.exit(0);
}
if (!needed) {
  log(`r2://${BUCKET} already has ${DEFAULT_SOUND_FONT.fileName}: nothing to upload.`);
  process.exit(0);
}

const tmpDir = mkdtempSync(join(tmpdir(), 'be-music-soundfont-'));
try {
  const input = await resolveSoundFontSource(SOURCE_DIR, DEFAULT_SOUND_FONT.source, { log });
  const output = join(tmpDir, DEFAULT_SOUND_FONT.fileName);

  log(`encoding the samples (${DEFAULT_SOUND_FONT.recipe})`);
  execFileSync(process.execPath, ['--conditions=source', BUILD_SCRIPT, '--input', input, '--output', output], {
    cwd: AUDIO_SYNTH_DIR,
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  log(`uploading ${DEFAULT_SOUND_FONT.fileName} (${statSync(output).size} bytes) -> r2://${BUCKET}`);
  put(`soundfont/${DEFAULT_SOUND_FONT.fileName}`, output, 'application/octet-stream');
  // The manifest goes last: a deploy that fails halfway builds again.
  const manifestFile = join(tmpDir, MANIFEST_KEY);
  const built = readFileSync(output);
  writeFileSync(
    manifestFile,
    JSON.stringify({
      ...soundFontManifest(DEFAULT_SOUND_FONT),
      bytes: built.length,
      sha256: sha256Of(built),
    }),
  );
  put(MANIFEST_KEY, manifestFile, 'application/json');
  log('R2 sync complete.');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
