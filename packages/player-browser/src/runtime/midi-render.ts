/**
 * A chart's `#MIDIFILE` rendered to PCM with a SoundFont. It runs as the `render-midi` compute task: a song of some
 * minutes takes seconds to render, which would block the page on its own thread (ADR 0069). The synthesizer loads only
 * when a chart first needs it.
 */
import type { SynthesizedSound } from '@be-music/audio-synth';

export interface RenderMIDITaskInput {
  midi: Uint8Array;
  soundFont: Uint8Array;
  sampleRate: number;
  /** How many times as fast the file plays, its pitch unchanged. */
  rate: number;
  /** The longest result, in seconds; the whole file when absent. */
  maxSeconds?: number;
}

/** The rendered file, or why the font could not be read: the caller may have another font to try. */
export type RenderMIDITaskResult = { sound: SynthesizedSound } | { soundFontError: string };

/**
 * Renders the file from its first tick. Rejects when it is not a MIDI file. `yieldToHost` is for a render on the page's
 * own thread, where there is no worker: it lets the page draw between slices.
 */
export async function renderMIDITask(
  input: RenderMIDITaskInput,
  yieldToHost?: () => Promise<void>,
): Promise<RenderMIDITaskResult> {
  const { loadSoundBank, renderMIDIFile } = await import('@be-music/audio-synth');
  let soundBank;
  try {
    soundBank = await loadSoundBank(input.soundFont);
  } catch (error) {
    return { soundFontError: error instanceof Error ? error.message : String(error) };
  }
  const sound = await renderMIDIFile(input.midi, {
    soundBank,
    sampleRate: input.sampleRate,
    rate: input.rate,
    ...(input.maxSeconds !== undefined ? { maxSeconds: input.maxSeconds } : {}),
    ...(yieldToHost !== undefined ? { yieldToHost } : {}),
  });
  return { sound };
}
