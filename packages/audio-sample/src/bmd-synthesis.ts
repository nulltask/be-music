import { renderBMDSound, type SoundBank, type SynthesizedSound } from '@be-music/audio-synth';
import { planBMDSynthesis, type BMDSoundRender, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { throwIfAborted } from '@be-music/shared-utils/core';
import { resolveSoundBank, type SoundFontSourceOptions } from './sound-font.ts';

export interface SynthesizeChartBMDSoundsOptions extends SoundFontSourceOptions {
  /** The sample rate of the rendered sounds, in Hz. */
  sampleRate: number;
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
