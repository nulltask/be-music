// Puts the default SoundFont of KaleidBeat `.bmd` charts into the R2 bucket that backs `/soundfont/*` (served by
// packages/worker-play/src/bucket-files.ts), as the deploy workflow runs it (docs/adr/0057-bmd-synthesis.md).
//
// The font is not in the repository. This script downloads the pinned release of GeneralUser GS, checks its SHA-256,
// rewrites it as an SFe bank with Ogg Vorbis samples (`packages/audio-synth/scripts/build-soundfont.ts`, which runs
// FFmpeg's libvorbis) and uploads the result under the name `DEFAULT_SOUND_FONT.fileName`.
//
// That happens only when the bucket lacks this build: a `soundfont.manifest` object records what was uploaded, and a
// build is identified by its recipe and its source, not by its bytes (libvorbis's output varies with FFmpeg's
// version). So a deploy that changes nothing about the font reads one small object and stops.
//
//   node scripts/sync-soundfont.ts [--preview] [--check] [--force]
//
// `--check` only reports whether a build is needed (and writes `needed=true|false` to `$GITHUB_OUTPUT`), so the
// workflow installs FFmpeg only then. `--force` builds and uploads whatever the manifest says.
//
// `cf` runs in `@be-music/worker-play`, whose `cloudflare.config.ts` pins the account the bucket belongs to.

import { type ExecFileSyncOptions, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SOUND_FONT } from '../../audio-synth/src/default-sound-font.ts';
import { isSoundFontCurrent, soundFontManifest, type SoundFontManifest } from './soundfont-manifest.ts';

const BUCKET = process.argv.includes('--preview') ? 'play-preview' : 'play';
const MANIFEST_KEY = 'soundfont.manifest';
const BUILD_SCRIPT = fileURLToPath(new URL('../../audio-synth/scripts/build-soundfont.ts', import.meta.url));
const AUDIO_SYNTH_DIR = fileURLToPath(new URL('../../audio-synth/', import.meta.url));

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
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needed=${needed}\n`);
  process.exit(0);
}
if (!needed) {
  log(`r2://${BUCKET} already has ${DEFAULT_SOUND_FONT.fileName}: nothing to upload.`);
  process.exit(0);
}

const tmpDir = mkdtempSync(join(tmpdir(), 'be-music-soundfont-'));
try {
  const { source } = DEFAULT_SOUND_FONT;
  log(`downloading ${source.name} (${source.bytes} bytes)`);
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`${source.url} answered ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== source.sha256) {
    throw new Error(`${source.url} is not ${source.name}: its SHA-256 is ${sha256}, not ${source.sha256}.`);
  }
  const input = join(tmpDir, 'source.sf2');
  const output = join(tmpDir, DEFAULT_SOUND_FONT.fileName);
  writeFileSync(input, bytes);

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
      sha256: createHash('sha256').update(built).digest('hex'),
    }),
  );
  put(MANIFEST_KEY, manifestFile, 'application/json');
  log('R2 sync complete.');
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
