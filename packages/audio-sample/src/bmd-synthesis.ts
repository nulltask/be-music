import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  DEFAULT_SOUND_FONT,
  loadSoundBank,
  renderBMDSound,
  type SoundBank,
  type SynthesizedSound,
} from '@be-music/audio-synth';
import { planBMDSynthesis, type BMDSoundRender, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { throwIfAborted } from '@be-music/shared-utils/core';
import { resolveFirstExistingPath } from '@be-music/shared-utils/path';
import { resolveBeMusicCacheDir } from './cache-dir.ts';

export interface SynthesizeChartBMDSoundsOptions {
  /** The sample rate of the rendered sounds, in Hz. */
  sampleRate: number;
  /** The chart's folder, where its `#SOUNDFONT` file is looked for. */
  baseDir: string;
  /**
   * A SoundFont file to use when the chart names none, or names one its folder does not hold. Without it the default
   * font is used ({@link loadDefaultSoundFontBytes}).
   */
  soundFontPath?: string;
  signal?: AbortSignal;
  /** Told when a font cannot be used; the chart's synthesizer sounds then fall back or stay silent. */
  onWarning?: (message: string) => void;
  /** Supplies the default font's bytes in place of {@link loadDefaultSoundFontBytes}. */
  loadDefaultSoundFont?: (signal?: AbortSignal) => Promise<Uint8Array | undefined>;
}

/**
 * Renders the synthesizer sounds of a KaleidBeat `.bmd` chart and returns the sound of each sample object that plays
 * one, or `undefined` when the chart has none or no font could be loaded.
 *
 * The font is, in order: the chart's `#SOUNDFONT` file in its folder, `soundFontPath`, the default font. KaleidBeat
 * looks in the chart's folder, then in its own font folder, then uses the font the player picked; `soundFontPath` and
 * the default stand for the last two.
 */
export async function synthesizeChartBMDSounds(
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>,
  options: SynthesizeChartBMDSoundsOptions,
): Promise<Map<BeMusicEvent, SynthesizedSound> | undefined> {
  const plan = planBMDSynthesis(resolved);
  if (plan === undefined) return undefined;
  const { sampleRate, signal } = options;
  const soundBanks = new Map<string | undefined, SoundBank | undefined>();
  for (const { soundFont } of plan.renders) {
    if (!soundBanks.has(soundFont)) soundBanks.set(soundFont, await resolveSoundBank(soundFont, options));
  }
  if ([...soundBanks.values()].every((soundBank) => soundBank === undefined)) {
    options.onWarning?.('No SoundFont is available: the synthesizer sounds of this .bmd chart stay silent.');
    return undefined;
  }
  const sounds = new Map<BMDSoundRender, SynthesizedSound>();
  for (const render of plan.renders) {
    throwIfAborted(signal);
    const soundBank = soundBanks.get(render.soundFont);
    if (soundBank === undefined) continue;
    sounds.set(render, renderBMDSound(render.definition, { soundBank, sampleRate, bpm: render.bpm }));
    // Each render's synthesizer queues a promise job that holds it, some megabytes, until the job runs. Without a
    // pause here every synthesizer of the chart stays alive until the last sound is done.
    await Promise.resolve();
  }
  const byEvent = new Map<BeMusicEvent, SynthesizedSound>();
  for (const [event, render] of plan.renderByEvent) {
    const sound = sounds.get(render);
    if (sound !== undefined) byEvent.set(event, sound);
  }
  return byEvent;
}

/** Loaded fonts by absolute path: a font holds tens of megabytes, and a player opens chart after chart. */
const SOUND_BANKS = new Map<string, Promise<SoundBank | undefined>>();

async function resolveSoundBank(
  chartSoundFont: string | undefined,
  options: SynthesizeChartBMDSoundsOptions,
): Promise<SoundBank | undefined> {
  const { baseDir, signal, onWarning } = options;
  if (chartSoundFont !== undefined) {
    const path = await resolveFirstExistingPath(baseDir, [chartSoundFont], signal);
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
