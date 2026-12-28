import { BasicMIDI, SpessaSynthProcessor, SpessaSynthSequencer } from 'spessasynth_core';
import { synthesizerBankOf, type SoundBank } from './sound-bank.ts';
import type { SynthesizedSound } from './render.ts';

export interface RenderMIDIFileOptions {
  /** The font to play the file with. */
  readonly soundBank: SoundBank;
  /** The sample rate of the result, in Hz. */
  readonly sampleRate: number;
  /**
   * How many times as fast the file plays, its pitch unchanged: 1, the default, is its own tempo. A value that is not
   * positive counts as 1.
   */
  readonly rate?: number;
  /** The longest result, in seconds; {@link MIDI_FILE_MAX_SECONDS} by default, and never more than that. */
  readonly maxSeconds?: number;
  /**
   * Called after every quarter second of sound, some ten milliseconds of work: a host that renders on a thread with
   * other work lets that work run here. A rejection stops the render and passes on.
   */
  readonly yieldToHost?: () => Promise<void>;
}

/** The longest sound rendered from a MIDI file, in seconds: 15 minutes, 346 MB of samples at 48 kHz. */
export const MIDI_FILE_MAX_SECONDS: number = 15 * 60;

/** The longest release and effect tail rendered after the last event of the file. */
const MAX_TAIL_SECONDS = 10;
/** Frames rendered at a time; the file's events fall on these steps, under 3 ms at 44.1 kHz. */
const BLOCK_FRAMES = 128;
/** How much sound is rendered between two calls of `yieldToHost`. */
const YIELD_SECONDS = 0.25;
/** A sample quieter than this counts as silent, for the end of the tail and for trimming. */
const SILENCE_PEAK = 1e-5;
/** Silent blocks in a row that end the tail. */
const SILENT_BLOCKS_TO_END = 16;

/**
 * Renders a MIDI file from its first tick to the end of its last sound, at the file's own tempo and with its tempo
 * changes.
 *
 * The silence before the first note stays, so the file keeps its place against a chart. The file plays once: a loop
 * point in it is not followed. The level is the synthesizer's own, without the headroom of a `.bmd` sound, because one
 * file is a whole mix and not one of many voices.
 *
 * Rejects when the bytes are not a MIDI file or hold nothing to play. The result depends only on the arguments.
 */
export async function renderMIDIFile(bytes: Uint8Array, options: RenderMIDIFileOptions): Promise<SynthesizedSound> {
  const { sampleRate, yieldToHost } = options;
  const rate = options.rate !== undefined && options.rate > 0 && Number.isFinite(options.rate) ? options.rate : 1;
  // The parser keeps views into the buffer, so it gets a copy the caller cannot change.
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const midi = BasicMIDI.fromArrayBuffer(buffer);
  const songSeconds = midi.duration / rate;
  if (!(songSeconds > 0)) throw new Error('The MIDI file holds nothing to play.');

  // Not one of the processors `.bmd` sounds share: a file changes far more of a synthesizer's state than they reset.
  const synth = new SpessaSynthProcessor(sampleRate, {
    effectsEnabled: true,
    eventsEnabled: false,
    maxBufferSize: BLOCK_FRAMES,
  });
  synth.soundBankManager.addSoundBank(synthesizerBankOf(options.soundBank), 'main');
  const sequencer = new SpessaSynthSequencer(synth);
  sequencer.skipToFirstNoteOn = false;
  sequencer.loopCount = 0;
  sequencer.loadNewSongList([midi]);
  sequencer.playbackRate = rate;
  sequencer.play();

  const maxSeconds = Math.min(options.maxSeconds ?? MIDI_FILE_MAX_SECONDS, MIDI_FILE_MAX_SECONDS);
  const maxFrames = Math.max(1, Math.round(Math.min(maxSeconds, songSeconds + MAX_TAIL_SECONDS) * sampleRate));
  const left = new Float32Array(maxFrames);
  const right = new Float32Array(maxFrames);
  const yieldFrames = Math.round(YIELD_SECONDS * sampleRate);
  let yieldAt = yieldFrames;
  let frames = 0;
  let silentBlocks = 0;
  while (frames < maxFrames) {
    if (!sequencer.isFinished) sequencer.processTick();
    const count = Math.min(BLOCK_FRAMES, maxFrames - frames);
    synth.process(left, right, frames, count);
    if (sequencer.isFinished) {
      silentBlocks = isSilent(left, right, frames, count) ? silentBlocks + 1 : 0;
      if (synth.voiceCount === 0 && silentBlocks >= SILENT_BLOCKS_TO_END) break;
    }
    frames += count;
    if (yieldToHost !== undefined && frames >= yieldAt) {
      yieldAt = frames + yieldFrames;
      await yieldToHost();
    }
  }
  while (frames > 1 && isSilent(left, right, frames - 1, 1)) frames -= 1;
  return { sampleRate, left: left.slice(0, frames), right: right.slice(0, frames) };
}

function isSilent(left: Float32Array, right: Float32Array, start: number, count: number): boolean {
  for (let frame = start; frame < start + count; frame += 1) {
    if (Math.abs(left[frame]!) >= SILENCE_PEAK || Math.abs(right[frame]!) >= SILENCE_PEAK) return false;
  }
  return true;
}
