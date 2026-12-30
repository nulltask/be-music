import type { BeMusicEvent } from '@be-music/chart-source';
import { planBMDSynthesis } from './bmd-synthesis.ts';
import type { ResolvedChart, ResolvedVolumeChange } from './resolved-chart.ts';
import { isInvisibleNoteChannel } from './resolved-notes.ts';
import type { TimedSampleTrigger } from './sample-triggers.ts';
import { firesBeforeTempoReversal } from './timing.ts';
import { usesMonophonicWAVPlayback } from './wav-directives.ts';

/**
 * The sounds of a chart that plays itself, in the order of `sampleTriggers`: an AUTO play, a preview, an offline render
 * and a loudness measurement all sound these.
 *
 * An invisible note is left out: it only sets the sound a press on its lane plays. So is what LR2's event pump never
 * reaches at a negative-BPM reversal ({@link firesBeforeTempoReversal}).
 */
export function listAutoPlaySounds(resolved: Pick<ResolvedChart, 'sampleTriggers' | 'reversal'>): TimedSampleTrigger[] {
  const { reversal } = resolved;
  return resolved.sampleTriggers.filter(
    (trigger) =>
      !isInvisibleNoteChannel(trigger.channel) && firesBeforeTempoReversal(reversal, trigger.seconds, trigger.channel),
  );
}

/**
 * The BGM and key volume changes (`97` / `98`) a play of the chart reaches: those before a negative-BPM reversal, where
 * LR2's event pump stops.
 */
export function listPlayedVolumeChanges(
  resolved: Pick<ResolvedChart, 'volumeChanges' | 'reversal'>,
): ResolvedVolumeChange[] {
  const { reversal } = resolved;
  return resolved.volumeChanges.filter((change) =>
    firesBeforeTempoReversal(reversal, change.seconds, change.event.channel),
  );
}

/**
 * The voice an object's sound plays in, or `undefined` when it overlaps every other sound. A sound cuts the one still
 * playing in its voice, and no other. `sampleKey` is the object's normalized `#WAVxx` slot.
 */
export type SoundVoiceResolver = (event: BeMusicEvent, sampleKey: string) => string | undefined;

/**
 * Which sounds of a chart cut each other. Every audio backend asks this rather than telling the formats apart itself:
 *
 * - A BMS slot has one voice, as in LR2, so a retrigger cuts the slot's sound ({@link usesMonophonicWAVPlayback}).
 * - A synthesized sound of a KaleidBeat `.bmd` chart plays in the voice of its slot and the length of its gate
 *   (`BMDSynthesisPlan.voiceByEvent`): objects of one slot whose gates last different times sound together.
 * - The sounds of any other format overlap. What shares a bmson slice is a matter of the slice, not of a voice.
 *
 * An object is looked up by identity, so ask with the events of `resolved`.
 */
export function createSoundVoiceResolver(
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>,
): SoundVoiceResolver {
  const { source } = resolved;
  const synthesizedVoices = planBMDSynthesis(resolved)?.voiceByEvent;
  return (event, sampleKey) =>
    usesMonophonicWAVPlayback(source, sampleKey) ? (synthesizedVoices?.get(event) ?? sampleKey) : undefined;
}
