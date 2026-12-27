// The synthesizer sounds of a KaleidBeat `.bmd` chart for the play session (`session/play/play-media.ts`): a `#WAVxx`
// that holds a definition (`P0 N60 V100 G48`) instead of a file name is rendered from a SoundFont into an
// `AudioBuffer`, one for each definition and each BPM that changes it (`planBMDSynthesis`, ADR 0057).
//
// The SoundFont is the chart's own `#SOUNDFONT` file from its folder, or else the default one the host serves at
// `DEFAULT_SOUND_FONT.servedPath`. The synthesizer and the font load only when a chart asks for them.

import {
  isBMDSoundTempoDependent,
  planBMDSynthesis,
  type BMDSoundRender,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { loadAssetBytes, resolveChartAsset } from '../collection/collection.ts';
import type { BrowserAssetEntry, BrowserAssetSource } from '../collection/types.ts';
import { logger } from '../logger.ts';

const log = logger('bmd-synthesis');

type AudioSynth = typeof import('@be-music/audio-synth');
type SoundBank = import('@be-music/audio-synth').SoundBank;

let audioSynth: Promise<AudioSynth> | undefined;
/** The synthesizer is a chunk of its own: only a `.bmd` chart with a definition downloads it. */
const loadAudioSynth = (): Promise<AudioSynth> => (audioSynth ??= import('@be-music/audio-synth'));

/** The default font, kept once it has loaded; a failure is not kept, so the next play tries again. */
let defaultSoundBank: Promise<SoundBank | undefined> | undefined;
/** A chart's own font, kept as long as its file is. */
const chartSoundBanks = new WeakMap<BrowserAssetEntry, Promise<SoundBank | undefined>>();

/**
 * The sounds of the chart rendered last, by the font they were rendered with: a retry, or a difficulty of the same
 * track, renders only what is new.
 */
let rendered: { sampleRate: number; buffers: Map<SoundBank, Map<string, AudioBuffer>> } | undefined;

/** How long the renders may hold the main thread before they let a frame through, in milliseconds. */
const RENDER_SLICE_MS = 12;

export interface LoadBMDSynthSamplesOptions {
  /** Makes the buffers; only its `createBuffer` and `sampleRate` are used. */
  audioContext: Pick<BaseAudioContext, 'createBuffer' | 'sampleRate'>;
  /** The chart as the play resolved it: its objects are the keys of the result. */
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>;
  source: BrowserAssetSource;
  chartPath: string;
  /**
   * Multiplies every BPM: the play tempo when the samples keep their pitch, so a gate ends on its tick at that tempo
   * while the sound keeps its own pitch. 1 when the samples' playback rate follows the tempo.
   */
  bpmScale?: number;
  /**
   * True when the samples keep their pitch: the sounds of a NONSTOP stage played with FIT are then rendered at the
   * stage's tempo as well ({@link BMDSoundRender.rate}). Otherwise their playback rate follows it.
   */
  keepPitch?: boolean;
  /** True once the play was abandoned: the remaining renders are skipped. */
  isCancelled?: () => boolean;
  /** Fraction of the sounds rendered. */
  onProgress?: (fraction: number) => void;
  /** Reads the default SoundFont; `fetch` of `DEFAULT_SOUND_FONT.servedPath` when absent. */
  fetchDefaultSoundFont?: (servedPath: string) => Promise<Uint8Array>;
}

export interface BMDSynthSamples {
  /** The buffer of each object that plays a synthesizer definition. */
  byEvent: Map<BeMusicEvent, AudioBuffer>;
  /** The first buffer rendered of each definition, by the `#WAVxx` text as the chart has it. */
  byDefinition: Map<string, AudioBuffer>;
  /** The voice each of those objects plays in, which a retrigger cuts in place of its `#WAVxx` slot (`bmdVoiceKey`). */
  voiceByEvent: ReadonlyMap<BeMusicEvent, string>;
}

/**
 * Renders the synthesizer sounds of a KaleidBeat `.bmd` chart. Resolves `undefined` for any other chart, when the
 * play was abandoned, and when no SoundFont could be loaded (the definitions then stay silent, as a missing file does).
 */
export async function loadBMDSynthSamples(options: LoadBMDSynthSamplesOptions): Promise<BMDSynthSamples | undefined> {
  const plan = planBMDSynthesis(options.resolved);
  if (plan === undefined) return undefined;
  const isCancelled = options.isCancelled ?? (() => false);
  const synth = await loadAudioSynth();
  const soundBanks = new Map<string | undefined, SoundBank | undefined>();
  for (const { soundFont } of plan.renders) {
    if (soundBanks.has(soundFont)) continue;
    soundBanks.set(soundFont, await resolveSoundBank(synth, soundFont, options));
    if (isCancelled()) return undefined;
  }
  if ([...soundBanks.values()].every((soundBank) => soundBank === undefined)) {
    log.warn('no SoundFont: the synthesizer sounds of this .bmd chart stay silent');
    return undefined;
  }
  const { sampleRate } = options.audioContext;
  const tempo = options.bpmScale !== undefined && options.bpmScale > 0 ? options.bpmScale : 1;
  const scaleOf = (render: BMDSoundRender): number => tempo * (options.keepPitch === true ? (render.rate ?? 1) : 1);
  // A sound with no tick in it is the same at every tempo.
  const keyOf = (render: BMDSoundRender): string =>
    scaleOf(render) === 1 || !isBMDSoundTempoDependent(render.definition)
      ? render.id
      : `${render.id}*${scaleOf(render)}`;
  const reusable = rendered !== undefined && rendered.sampleRate === sampleRate ? rendered.buffers : undefined;
  const buffers = new Map<SoundBank, Map<string, AudioBuffer>>();
  const bufferByRender = new Map<BMDSoundRender, AudioBuffer>();
  let sliceStart = performance.now();
  let done = 0;
  for (const render of plan.renders) {
    done += 1;
    const soundBank = soundBanks.get(render.soundFont);
    if (soundBank === undefined) continue;
    const key = keyOf(render);
    let ofBank = buffers.get(soundBank);
    if (ofBank === undefined) buffers.set(soundBank, (ofBank = new Map()));
    let buffer = ofBank.get(key) ?? reusable?.get(soundBank)?.get(key);
    if (buffer === undefined) {
      const sound = synth.renderBMDSound(render.definition, {
        soundBank,
        sampleRate,
        bpm: render.bpm * scaleOf(render),
      });
      buffer = options.audioContext.createBuffer(2, sound.left.length, sampleRate);
      buffer.copyToChannel(sound.left, 0);
      buffer.copyToChannel(sound.right, 1);
      if (performance.now() - sliceStart >= RENDER_SLICE_MS) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (isCancelled()) return undefined;
        sliceStart = performance.now();
      }
    }
    ofBank.set(key, buffer);
    bufferByRender.set(render, buffer);
    options.onProgress?.(done / plan.renders.length);
  }
  rendered = { sampleRate, buffers };
  const byEvent = new Map<BeMusicEvent, AudioBuffer>();
  for (const [event, render] of plan.renderByEvent) {
    const buffer = bufferByRender.get(render);
    if (buffer !== undefined) byEvent.set(event, buffer);
  }
  const byDefinition = new Map<string, AudioBuffer>();
  for (const trigger of options.resolved.sampleTriggers) {
    const buffer = byEvent.get(trigger.event);
    if (buffer !== undefined && trigger.samplePath !== undefined && !byDefinition.has(trigger.samplePath)) {
      byDefinition.set(trigger.samplePath, buffer);
    }
  }
  log.debug('synthesized', { sounds: bufferByRender.size, reused: reusable !== undefined });
  return { byEvent, byDefinition, voiceByEvent: plan.voiceByEvent };
}

/** The chart's `#SOUNDFONT` from its folder when it loads, or else the default font. */
async function resolveSoundBank(
  synth: AudioSynth,
  soundFont: string | undefined,
  options: Pick<LoadBMDSynthSamplesOptions, 'source' | 'chartPath' | 'fetchDefaultSoundFont'>,
): Promise<SoundBank | undefined> {
  const entry = soundFont === undefined ? undefined : resolveChartAsset(options.source, options.chartPath, soundFont);
  if (entry !== undefined) {
    let pending = chartSoundBanks.get(entry);
    if (pending === undefined) {
      pending = loadAssetBytes(entry)
        .then((bytes) => (bytes === undefined ? undefined : synth.loadSoundBank(bytes)))
        .catch((error: unknown) => {
          log.warn('the chart’s #SOUNDFONT could not be read; using the default', { soundFont, error });
          return undefined;
        });
      chartSoundBanks.set(entry, pending);
    }
    const soundBank = await pending;
    if (soundBank !== undefined) return soundBank;
  } else if (soundFont !== undefined) {
    log.info('the chart’s #SOUNDFONT is not in its folder; using the default', { soundFont });
  }
  if (defaultSoundBank === undefined) {
    const read = options.fetchDefaultSoundFont ?? fetchSoundFont;
    const pending = read(synth.DEFAULT_SOUND_FONT.servedPath)
      .then((bytes) => synth.loadSoundBank(bytes))
      .catch((error: unknown) => {
        log.warn('the default SoundFont could not be loaded', { error });
        if (defaultSoundBank === pending) defaultSoundBank = undefined;
        return undefined;
      });
    defaultSoundBank = pending;
  }
  return defaultSoundBank;
}

async function fetchSoundFont(servedPath: string): Promise<Uint8Array> {
  const response = await fetch(servedPath);
  if (!response.ok) throw new Error(`${servedPath} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Forgets the loaded fonts and the rendered sounds (tests). */
export function resetBMDSynthesisCaches(): void {
  defaultSoundBank = undefined;
  rendered = undefined;
}
