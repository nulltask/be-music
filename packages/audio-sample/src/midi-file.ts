import { readFile } from 'node:fs/promises';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { renderMIDIFile, type SoundBank, type SynthesizedSound } from '@be-music/audio-synth';
import { resolveChartMIDIFile } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { isAbortError, throwIfAborted } from '@be-music/shared-utils/core';
import { resolveFirstExistingPath } from '@be-music/shared-utils/path';
import { resolveSoundBank, type SoundFontSourceOptions } from './sound-font.ts';

export interface RenderChartMIDIFileOptions extends SoundFontSourceOptions {
  /** The sample rate of the rendered file, in Hz. */
  sampleRate: number;
}

/** The file rendered last: playing the same chart again does not render its song again. */
let rendered:
  | {
      readonly bytes: Uint8Array;
      readonly soundBank: SoundBank;
      readonly sampleRate: number;
      readonly sound: SynthesizedSound;
    }
  | undefined;

/**
 * Renders the MIDI file a chart names with `#MIDIFILE`, from its first tick. `undefined` for a chart that names none,
 * and, after a warning, when the file is missing or cannot be read as MIDI or no SoundFont loads: the chart then plays
 * without it.
 *
 * The file is looked for in the chart's folder and one folder up, as samples are, before any font is loaded. The font
 * is the one `synthesizeChartBMDSounds` would use.
 */
export async function renderChartMIDIFile(
  chart: BeMusicJSON,
  options: RenderChartMIDIFileOptions,
): Promise<SynthesizedSound | undefined> {
  const midiFile = resolveChartMIDIFile(chart);
  if (midiFile === undefined) return undefined;
  const { baseDir, sampleRate, signal, onWarning } = options;
  const names = [...new Set([midiFile.path, midiFile.path.replaceAll('\\', '/')])];
  const path =
    (await resolveFirstExistingPath(baseDir, names, signal)) ??
    (await resolveFirstExistingPath(`${baseDir.replace(/[\\/]+$/u, '')}/..`, names, signal));
  if (path === undefined) {
    onWarning?.(`The MIDI file ${midiFile.path} was not found: the chart plays without it.`);
    return undefined;
  }
  try {
    const bytes = await readFile(path);
    throwIfAborted(signal);
    const soundBank = await resolveSoundBank(midiFile.soundFont, options);
    if (soundBank === undefined) {
      onWarning?.(`No SoundFont is available: the chart plays without its MIDI file ${midiFile.path}.`);
      return undefined;
    }
    if (rendered?.soundBank === soundBank && rendered.sampleRate === sampleRate && bytes.equals(rendered.bytes)) {
      return rendered.sound;
    }
    const sound = await renderMIDIFile(bytes, {
      soundBank,
      sampleRate,
      yieldToHost: async () => {
        await nextTurn();
        throwIfAborted(signal);
      },
    });
    rendered = { bytes, soundBank, sampleRate, sound };
    return sound;
  } catch (error) {
    if (isAbortError(error)) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    onWarning?.(`The MIDI file ${midiFile.path} could not be played: ${reason}`);
    return undefined;
  }
}
