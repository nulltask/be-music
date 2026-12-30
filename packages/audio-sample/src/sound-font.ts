import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DEFAULT_SOUND_FONT, loadSoundBank, type SoundBank } from '@be-music/audio-synth';
import { openChartFolder } from '@be-music/chart-model';
import { throwIfAborted } from '@be-music/shared-utils/core';
import { resolveBeMusicCacheDir } from './cache-dir.ts';

/** Where a chart's SoundFont comes from. */
export interface SoundFontSourceOptions {
  /** The chart's folder, where its `#SOUNDFONT` file is looked for. */
  baseDir: string;
  /**
   * A SoundFont file to use when the chart names none, or names one its folder does not hold. Without it the default
   * font is used ({@link loadDefaultSoundFontBytes}).
   */
  soundFontPath?: string;
  signal?: AbortSignal;
  /** Told when a font cannot be used; the sounds that need it then fall back to another or stay silent. */
  onWarning?: (message: string) => void;
  /** Supplies the default font's bytes in place of {@link loadDefaultSoundFontBytes}. */
  loadDefaultSoundFont?: (signal?: AbortSignal) => Promise<Uint8Array | undefined>;
}

/** Loaded fonts by absolute path: a font holds tens of megabytes, and a player opens chart after chart. */
const SOUND_BANKS = new Map<string, Promise<SoundBank | undefined>>();

/**
 * The font to render a chart's sounds with: the chart's `#SOUNDFONT` file, looked for as its MIDI file is, then
 * `soundFontPath`, then the default font. `undefined`, after a warning for each font that failed, when none loads.
 */
export async function resolveSoundBank(
  chartSoundFont: string | undefined,
  options: SoundFontSourceOptions,
): Promise<SoundBank | undefined> {
  const { baseDir, signal, onWarning } = options;
  if (chartSoundFont !== undefined) {
    const path = await openChartFolder(baseDir).findAsset(chartSoundFont, { signal });
    const bank = path === undefined ? undefined : await loadSoundBankFile(path, onWarning);
    if (bank !== undefined) return bank;
  }
  if (options.soundFontPath !== undefined) {
    const bank = await loadSoundBankFile(options.soundFontPath, onWarning);
    if (bank !== undefined) return bank;
  }
  const warn = (error: unknown): undefined => {
    onWarning?.(`The default SoundFont could not be loaded: ${describe(error)}`);
    return undefined;
  };
  // A caller's own loader is asked every time; only the built-in one is remembered.
  if (options.loadDefaultSoundFont !== undefined) {
    return options
      .loadDefaultSoundFont(signal)
      .then((bytes) => (bytes === undefined ? undefined : loadSoundBank(bytes)))
      .catch(warn);
  }
  let pending = SOUND_BANKS.get(DEFAULT_SOUND_FONT.fileName);
  if (pending === undefined) {
    pending = loadDefaultSoundFontBytes({ signal })
      .then((bytes) => loadSoundBank(bytes))
      .catch((error: unknown) => {
        // A failure is not remembered: the next chart tries again.
        SOUND_BANKS.delete(DEFAULT_SOUND_FONT.fileName);
        return warn(error);
      });
    SOUND_BANKS.set(DEFAULT_SOUND_FONT.fileName, pending);
  }
  return pending;
}

function loadSoundBankFile(path: string, onWarning?: (message: string) => void): Promise<SoundBank | undefined> {
  let pending = SOUND_BANKS.get(path);
  if (pending === undefined) {
    pending = readFile(path)
      .then((bytes) => loadSoundBank(bytes))
      .catch((error: unknown) => {
        onWarning?.(`The SoundFont ${path} could not be loaded: ${describe(error)}`);
        SOUND_BANKS.delete(path);
        return undefined;
      });
    SOUND_BANKS.set(path, pending);
  }
  return pending;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface LoadDefaultSoundFontOptions {
  /** Where the font is kept between runs; {@link resolveBeMusicCacheDir} by default. */
  cacheDir?: string;
  /** Where the font is fetched from when the cache has none; `DEFAULT_SOUND_FONT.url` by default. */
  url?: string;
  fetch?: typeof globalThis.fetch;
  signal?: AbortSignal;
}

/**
 * The bytes of the default SoundFont (`DEFAULT_SOUND_FONT`): read from the cache folder, or fetched from the Player's
 * host and stored there for the next run. `BE_MUSIC_SOUNDFONT` names a local file to use instead, and
 * `BE_MUSIC_SOUNDFONT_URL` another address. Rejects when the font is neither cached nor reachable.
 */
export async function loadDefaultSoundFontBytes(options: LoadDefaultSoundFontOptions = {}): Promise<Uint8Array> {
  const { signal } = options;
  const local = process.env.BE_MUSIC_SOUNDFONT;
  if (local !== undefined && local.length > 0) return readFile(local);
  const cachePath = join(options.cacheDir ?? resolveBeMusicCacheDir(), 'soundfont', DEFAULT_SOUND_FONT.fileName);
  try {
    return await readFile(cachePath);
  } catch {
    // Not cached yet.
  }
  throwIfAborted(signal);
  const url = options.url ?? process.env.BE_MUSIC_SOUNDFONT_URL ?? DEFAULT_SOUND_FONT.url;
  const response = await (options.fetch ?? globalThis.fetch)(url, { signal });
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  // Only a file that reads as a sound bank is kept, so an error page is never cached as the font.
  await loadSoundBank(bytes);
  try {
    await mkdir(dirname(cachePath), { recursive: true });
    const temporary = `${cachePath}.${process.pid}.tmp`;
    await writeFile(temporary, bytes);
    await rename(temporary, cachePath);
  } catch {
    // A read-only cache folder costs a download per run, not the sound.
  }
  return bytes;
}
