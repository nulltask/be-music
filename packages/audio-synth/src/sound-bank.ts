import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';

/**
 * A loaded SoundFont: the instruments a `.bmd` sound definition or a MIDI file is rendered with. Load one with
 * {@link loadSoundBank} and pass it to `renderBMDSound` or `renderMIDIFile`; it holds the whole file in memory, so keep
 * one per font.
 */
export interface SoundBank {
  /** How many presets (instruments and drum kits) the font holds. */
  readonly presetCount: number;
}

const LOADED = new WeakMap<SoundBank, BasicSoundBank>();

/**
 * Reads a SoundFont file. SF2 is what KaleidBeat documents; SF3 and DLS load too, as the synthesizer reads them.
 * Rejects when the bytes are not a sound bank.
 */
export async function loadSoundBank(bytes: Uint8Array): Promise<SoundBank> {
  // The compressed-sample decoder starts asynchronously; an SF3 font read before it is ready would play silence.
  await BasicSoundBank.ready;
  // The loader keeps views into the buffer, so it gets a copy the caller cannot change.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const bank = SoundBankLoader.fromArrayBuffer(buffer);
  const soundBank: SoundBank = { presetCount: bank.presets.length };
  LOADED.set(soundBank, bank);
  return soundBank;
}

/** The synthesizer's own bank behind a {@link SoundBank}. */
export function synthesizerBankOf(soundBank: SoundBank): BasicSoundBank {
  const bank = LOADED.get(soundBank);
  if (bank === undefined) throw new TypeError('The sound bank was not loaded with loadSoundBank.');
  return bank;
}
