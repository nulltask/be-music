// The MIDI file a chart plays as its background music (`#MIDIFILE`, ADR 0069) for the play session
// (`session/play/play-media.ts`) and the select screen's preview (`preview.ts`): found in the chart's folder, rendered
// from a SoundFont in a worker, and handed to the audio session as a background sound of its own
// (`WebAudioSessionContext.midiFiles`). No object of the chart stands for it.

import { createMIDIFileEvent, resolveChartMIDIFile, type ChartMIDIFile } from '@be-music/chart-model';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import type { NonstopStitchMap } from '@be-music/player-engine/course';
import { loadAssetBytes, resolveChartAsset } from '../collection/collection.ts';
import type { BrowserAssetEntry, BrowserAssetSource } from '../collection/types.ts';
import { runBrowserTask } from '../compute/index.ts';
import { yieldToTask } from '../compute/yield.ts';
import { logger } from '../logger.ts';
import { chartTrackFolder } from '../runtime/chart-sample-cache.ts';
import { renderMIDITask, type RenderMIDITaskInput, type RenderMIDITaskResult } from '../runtime/midi-render.ts';
import type { WebAudioMIDIFile } from '../runtime/web-audio-session.ts';
import { readDefaultSoundFont, resolveChartSoundFont, type SoundFontSource } from './sound-font.ts';

const log = logger('midi-file');

/** One MIDI file a play sounds, and how. */
export interface MIDIFilePlan {
  readonly event: BeMusicEvent;
  readonly file: ChartMIDIFile;
  /** The chart second it starts at. */
  readonly seconds: number;
  /** How many times as fast it is rendered, its pitch unchanged; the audio session's own rates come on top. */
  readonly rate: number;
  /** How much of the file, in its own seconds, comes before {@link seconds} and is left out. */
  readonly skipSeconds: number;
}

export interface PlanMIDIFilesOptions {
  /** The stitch map of a NONSTOP course: each stage plays its own chart's file from where that stage's time starts. */
  readonly nonstop?: { readonly stages: readonly Pick<NonstopStitchMap['stages'][number], 'midiFile' | 'placement'>[] };
  /**
   * The play tempo when the samples keep their pitch: the file is then rendered at that tempo, and at a FIT stage's
   * rate, as a `.bmd` sound is. Without it the session's playback rate follows both.
   */
  readonly keepPitchTempo?: number;
}

/** The MIDI files a play of `chart` sounds: its own from second 0, or one for each stage of a NONSTOP course. */
export function planMIDIFiles(chart: BeMusicJSON, options: PlanMIDIFilesOptions = {}): MIDIFilePlan[] {
  const { nonstop, keepPitchTempo } = options;
  if (nonstop === undefined) {
    const file = resolveChartMIDIFile(chart);
    if (file === undefined) return [];
    return [{ event: createMIDIFileEvent(), file, seconds: 0, rate: keepPitchTempo ?? 1, skipSeconds: 0 }];
  }
  return nonstop.stages.flatMap(({ midiFile, placement }, stage) => {
    if (midiFile === undefined) return [];
    const { offsetSeconds, rate } = placement;
    return [
      {
        event: createMIDIFileEvent(stage),
        file: midiFile,
        // A stage cut to follow a short one can start before the course does.
        seconds: Math.max(0, offsetSeconds),
        rate: keepPitchTempo === undefined ? 1 : keepPitchTempo * rate,
        skipSeconds: Math.max(0, -offsetSeconds) * rate,
      },
    ];
  });
}

export interface LoadMIDIFilesOptions extends SoundFontSource {
  /** Makes the buffers; only its `createBuffer` and `sampleRate` are used. */
  readonly audioContext: Pick<BaseAudioContext, 'createBuffer' | 'sampleRate'>;
  /** For a preview: renders only this much of each file. The result is not kept for the next play. */
  readonly preview?: {
    readonly maxSeconds: number;
    /** True once the preview was left: a render that has not started is skipped. */
    readonly isCancelled: () => boolean;
  };
}

/** One rendered file and what its sound depends on. */
interface KeptRender {
  readonly midi: BrowserAssetEntry;
  readonly soundFont: BrowserAssetEntry | undefined;
  readonly sampleRate: number;
  readonly rate: number;
  readonly skipSeconds: number;
  buffer?: Promise<AudioBuffer | undefined>;
}

/**
 * The whole files of the play loaded last, under way or done: a retry, or another difficulty of the same track, does not
 * render its song again. They go with the decoded samples (`ChartSampleCache`).
 */
let kept: { source: BrowserAssetSource; folder: string; renders: KeptRender[] } | undefined;

/** Lets go of the rendered files kept from the last play. */
export function releaseMIDIFiles(): void {
  kept = undefined;
}

/** Lets go of them unless the chart in focus is of the same track (`ChartSampleCache.keepTrackOf`). */
export function keepMIDIFilesOfTrack(source: object | undefined, chartPath: string | undefined): void {
  if (kept?.source !== source || chartPath === undefined || kept?.folder !== chartTrackFolder(chartPath))
    kept = undefined;
}

/**
 * Loads and renders `plans`. A file that is missing, is not MIDI, or has no font to play with is left out after a
 * warning: the chart plays without it.
 */
export async function loadMIDIFiles(
  plans: readonly MIDIFilePlan[],
  options: LoadMIDIFilesOptions,
): Promise<WebAudioMIDIFile[]> {
  const { source, chartPath, preview } = options;
  const reusable = kept?.source === source ? kept.renders : [];
  const renders: KeptRender[] = [];
  const loading = plans.map(async (plan): Promise<WebAudioMIDIFile | undefined> => {
    const { event, file, seconds } = plan;
    const midi = resolveChartAsset(source, chartPath, file.path);
    if (midi === undefined) {
      log.warn('the chart’s #MIDIFILE is not in its folder; playing without it', { path: file.path });
      return undefined;
    }
    const wanted: KeptRender = {
      midi,
      soundFont: resolveChartSoundFont(file.soundFont, options),
      sampleRate: options.audioContext.sampleRate,
      rate: plan.rate,
      skipSeconds: plan.skipSeconds,
    };
    const render = reusable.find((candidate) => isSameRender(candidate, wanted)) ?? wanted;
    renders.push(render);
    // A play's render goes on for as long as it is kept, whichever play started it: a retry may be waiting for it.
    render.buffer ??= renderMIDIFileBuffer(render, file, options, () =>
      preview === undefined ? kept?.renders.includes(render) !== true : preview.isCancelled(),
    );
    const buffer = await render.buffer;
    return buffer === undefined ? undefined : { event, seconds, path: file.path, buffer };
  });
  // Everything above ran up to its first wait, so `renders` is whole here. A preview leaves what the last play kept.
  if (preview === undefined) {
    kept = renders.length === 0 ? undefined : { source, folder: chartTrackFolder(chartPath), renders };
  }
  return (await Promise.all(loading)).filter((file) => file !== undefined);
}

function isSameRender(a: KeptRender, b: KeptRender): boolean {
  return (
    a.midi === b.midi &&
    a.soundFont === b.soundFont &&
    a.sampleRate === b.sampleRate &&
    a.rate === b.rate &&
    a.skipSeconds === b.skipSeconds
  );
}

/** Never rejects: a file that cannot be played resolves `undefined`, and is not kept, so the next play tries again. */
async function renderMIDIFileBuffer(
  wanted: KeptRender,
  file: ChartMIDIFile,
  options: LoadMIDIFilesOptions,
  isCancelled: () => boolean,
): Promise<AudioBuffer | undefined> {
  const { midi, soundFont, sampleRate, rate, skipSeconds } = wanted;
  const { audioContext, preview } = options;
  try {
    const bytes = await loadAssetBytes(midi);
    if (bytes === undefined) throw new Error('the file could not be read');
    const render = async (font: Uint8Array): Promise<RenderMIDITaskResult> => {
      const input: RenderMIDITaskInput = {
        midi: bytes,
        soundFont: font,
        sampleRate,
        rate,
        ...(preview !== undefined ? { maxSeconds: preview.maxSeconds } : {}),
      };
      return runBrowserTask<RenderMIDITaskResult>('render-midi', input, () => renderMIDITask(input, yieldToTask));
    };
    let result: RenderMIDITaskResult | undefined;
    const ownFont = soundFont === undefined ? undefined : await loadAssetBytes(soundFont).catch(() => undefined);
    if (isCancelled()) return forget(wanted);
    if (ownFont !== undefined) result = await render(ownFont);
    if (soundFont !== undefined && (result === undefined || 'soundFontError' in result)) {
      log.warn('the chart’s #SOUNDFONT could not be read; using the default', { soundFont: file.soundFont, ...result });
      result = undefined;
    }
    if (result === undefined) {
      const { DEFAULT_SOUND_FONT } = await import('@be-music/audio-synth/default-sound-font');
      const defaultFont = await readDefaultSoundFont(DEFAULT_SOUND_FONT.servedPath, options);
      if (isCancelled()) return forget(wanted);
      result = await render(defaultFont);
    }
    if ('soundFontError' in result) throw new Error(`no SoundFont could be loaded: ${result.soundFontError}`);
    const { left, right } = result.sound;
    // What comes before the start of the course is dropped here, in the rendered file's own time.
    const from = Math.min(left.length - 1, Math.round((skipSeconds / rate) * sampleRate));
    const buffer = audioContext.createBuffer(2, left.length - from, sampleRate);
    buffer.copyToChannel(from > 0 ? left.subarray(from) : left, 0);
    buffer.copyToChannel(from > 0 ? right.subarray(from) : right, 1);
    log.debug('rendered', { path: file.path, seconds: buffer.duration });
    return buffer;
  } catch (error) {
    log.warn('the chart’s #MIDIFILE could not be played; playing without it', { path: file.path, error });
    return forget(wanted);
  }
}

/** Drops a render that gave no sound from what is kept. */
function forget(render: KeptRender): undefined {
  if (kept !== undefined) kept.renders = kept.renders.filter((candidate) => candidate !== render);
  return undefined;
}
