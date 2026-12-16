import type { BMDSoundDefinition } from '@be-music/chart-model';
import { SpessaSynthProcessor, type BasicPreset, type BasicSoundBank } from 'spessasynth_core';
import { BMD_DEFAULT_VELOCITY, selectBMDInstrument } from './render.ts';

/** What {@link trimSoundBank} removed from a bank. */
export interface SoundBankTrim {
  presets: number;
  samples: number;
}

/** The rate the probing synthesizer runs at; it renders nothing, so any rate picks the same presets. */
const PROBE_SAMPLE_RATE = 44100;

/**
 * Removes from `bank`, in place, every preset, instrument zone and sample that none of `definitions` plays, so the
 * bank plays each of them as it did. The presets are the ones `renderBMDSound` selects, the synthesizer's own fallback
 * for a bank or program the font lacks included; a preset keeps the zones whose key and velocity ranges hold one of its
 * notes at its velocity (`BMD_DEFAULT_VELOCITY` without `V`). A pitch-bend curve or a controller does not change which
 * zone a note plays, so they keep nothing more.
 *
 * Returns what was removed, or undefined when the bank was left as it was: no definition plays any preset, or after
 * trimming one definition would select another preset than before. The bank may be changed in that second case, so
 * read it again before using it.
 */
export function trimSoundBank(
  bank: BasicSoundBank,
  definitions: readonly BMDSoundDefinition[],
): SoundBankTrim | undefined {
  const played = presetsPlayed(bank, definitions);
  const keys = new Map<BasicPreset, Map<number, Set<number>>>();
  definitions.forEach((definition, index) => {
    const preset = played[index];
    if (preset === undefined) return;
    let notes = keys.get(preset);
    if (notes === undefined) keys.set(preset, (notes = new Map()));
    let velocities = notes.get(definition.note);
    if (velocities === undefined) notes.set(definition.note, (velocities = new Set()));
    velocities.add(definition.velocity ?? BMD_DEFAULT_VELOCITY);
  });
  if (keys.size === 0) return undefined;
  const presets = bank.presets.length;
  const samples = bank.samples.length;
  const before = played.map(patchIdentity);
  bank.trim(keys);
  bank.removeUnusedElements();
  const after = presetsPlayed(bank, definitions).map(patchIdentity);
  if (after.some((identity, index) => identity !== before[index])) return undefined;
  return { presets: presets - bank.presets.length, samples: samples - bank.samples.length };
}

/** The preset of `bank` each definition plays, as `renderBMDSound` selects it; undefined where it plays none. */
function presetsPlayed(bank: BasicSoundBank, definitions: readonly BMDSoundDefinition[]): (BasicPreset | undefined)[] {
  const synth = new SpessaSynthProcessor(PROBE_SAMPLE_RATE, { effectsEnabled: false, eventsEnabled: false });
  // The processor is left to the garbage collector, as in renderBMDSound: destroying it would destroy the bank.
  synth.soundBankManager.addSoundBank(bank, 'main');
  return definitions.map((definition) => {
    const channel = selectBMDInstrument(synth, definition);
    const selected = synth.midiChannels[channel]?.preset;
    if (selected === undefined) return undefined;
    return (
      bank.presets.find((preset) => preset === selected) ??
      bank.presets.find((preset) => patchIdentity(preset) === patchIdentity(selected))
    );
  });
}

function patchIdentity(
  patch: { name: string; program: number; bankMSB: number; bankLSB: number; isGMGSDrum: boolean } | undefined,
): string {
  if (patch === undefined) return '';
  return `${patch.bankMSB}:${patch.bankLSB}:${patch.program}:${patch.isGMGSDrum ? 'd' : 'm'}:${patch.name}`;
}
