import type { BMDCurvePoint, BMDSoundDefinition } from '@be-music/chart-model';
import { SpessaSynthProcessor, type MIDIController } from 'spessasynth_core';
import { synthesizerBankOf, type SoundBank } from './sound-bank.ts';

/** A rendered sound: stereo PCM at `sampleRate`, both channels the same length. */
export interface SynthesizedSound {
  readonly sampleRate: number;
  readonly left: Float32Array<ArrayBuffer>;
  readonly right: Float32Array<ArrayBuffer>;
}

export interface RenderBMDSoundOptions {
  /** The font to play the definition with. */
  readonly soundBank: SoundBank;
  /** The sample rate of the result, in Hz. */
  readonly sampleRate: number;
  /**
   * The BPM at the object that triggers the sound. It turns the definition's ticks (1/192 of a whole note: the gate
   * and the curve positions) into time. A value that is not positive gives every tick no length.
   */
  readonly bpm: number;
}

/**
 * The headroom KaleidBeat's manual gives synthesized sounds against clipping when many of them mix, in dB. A rendered
 * sound is this much quieter than the synthesizer's output.
 */
export const BMD_HEADROOM_DB = -6;
const HEADROOM_GAIN = 10 ** (BMD_HEADROOM_DB / 20);

/** Ticks in a whole note, the unit of a definition's gate and curve positions. */
export const BMD_TICKS_PER_WHOLE_NOTE = 192;

/** Velocity of a definition that writes no `V`. The manual gives none; this is the usual MIDI default. */
export const BMD_DEFAULT_VELOCITY = 100;
/** The longest a key stays down. A gate past this is cut, so that one definition cannot ask for hours of audio. */
const MAX_HELD_SECONDS = 60;
/** How long a one-shot sound (no gate) holds its key when the instrument does not end by itself. */
const ONE_SHOT_HELD_SECONDS = 4;
/** The longest release and effect tail rendered after the key is let go. */
const MAX_TAIL_SECONDS = 10;
/** Frames rendered at a time; a curve is sampled once per block. */
const BLOCK_FRAMES = 128;
/** A block quieter than this counts as silent when waiting for an effect tail to end, and when trimming the end. */
const SILENCE_PEAK = 1e-5;
/** Silent blocks in a row that end an effect tail. */
const SILENT_BLOCKS_TO_END = 16;

const DRUM_CHANNEL = 9;
const MELODIC_CHANNEL = 0;
const CC_BANK_SELECT = 0;
const CC_DATA_ENTRY_MSB = 6;
const CC_PAN = 10;
const CC_EXPRESSION = 11;
const CC_DATA_ENTRY_LSB = 38;
const CC_REVERB_SEND = 91;
const CC_CHORUS_SEND = 93;
const CC_RPN_LSB = 100;
const CC_RPN_MSB = 101;
const PITCH_WHEEL_CENTER = 8192;

/** Seconds one tick lasts at `bpm`: a whole note is four beats. Zero for a BPM that is not positive. */
export function bmdTickSeconds(bpm: number): number {
  return bpm > 0 && Number.isFinite(bpm) ? 240 / (BMD_TICKS_PER_WHOLE_NOTE * bpm) : 0;
}

/**
 * Renders one `.bmd` sound definition: a single GM / GS note played on the font, from the key press to the end of its
 * release.
 *
 * What the definition's letters do follows KaleidBeat's manual. Where the manual is silent the choices are Be-Music's:
 * - A sound with no gate holds its key until the instrument ends by itself, for at most four seconds.
 * - A bank above 127, which General MIDI's bank select cannot carry, plays bank 0, as a bank the font lacks does.
 * - Reverb and chorus are heard only when the definition sets their sends (`C91`, `C93`).
 * - The vibrato curve (`M`) is not rendered: the manual says it works with the Windows synthesizer only.
 * - The pitch-bend curve (`W`) is used only with a gate, as the manual says; the pan and volume curves always are.
 *
 * The result is {@link BMD_HEADROOM_DB} below the synthesizer's output, as the manual says KaleidBeat's is.
 *
 * The result depends only on the arguments: the same definition, font, rate and BPM give the same samples.
 */
export function renderBMDSound(definition: BMDSoundDefinition, options: RenderBMDSoundOptions): SynthesizedSound {
  const { sampleRate } = options;
  const tickSeconds = bmdTickSeconds(options.bpm);
  const controllers = definition.controllers ?? {};
  const reverb = controllers[CC_REVERB_SEND] ?? 0;
  const chorus = controllers[CC_CHORUS_SEND] ?? 0;
  const effects = reverb > 0 || chorus > 0;

  const synth = processorFor(options.soundBank, sampleRate, effects);
  const channel = selectBMDInstrument(synth, definition);
  const send = (controller: number, value: number): void =>
    synth.controllerChange(channel, controller as MIDIController, value);

  send(CC_REVERB_SEND, 0);
  send(CC_CHORUS_SEND, 0);
  for (const [controller, value] of Object.entries(controllers)) send(Number(controller), value);

  const panCurve = typeof definition.pan === 'object' ? sortCurve(definition.pan) : undefined;
  if (typeof definition.pan === 'number') send(CC_PAN, definition.pan);
  const expressionCurve = definition.expression === undefined ? undefined : sortCurve(definition.expression);
  const bendCurve =
    definition.gate === undefined || definition.pitchBend === undefined ? undefined : sortCurve(definition.pitchBend);
  const bendRangeCents = bendCurve === undefined ? 0 : setPitchBendRange(send, bendCurve);

  let pan = -1;
  let expression = -1;
  let bend = -1;
  const applyCurves = (seconds: number): void => {
    const tick = tickSeconds > 0 ? seconds / tickSeconds : 0;
    if (panCurve !== undefined) {
      const next = Math.round(curveValueAt(panCurve, tick));
      if (next !== pan) send(CC_PAN, (pan = next));
    }
    if (expressionCurve !== undefined) {
      const next = Math.round(curveValueAt(expressionCurve, tick));
      if (next !== expression) send(CC_EXPRESSION, (expression = next));
    }
    if (bendCurve !== undefined) {
      const cents = curveValueAt(bendCurve, tick);
      const next = clampInteger(PITCH_WHEEL_CENTER + (cents / bendRangeCents) * PITCH_WHEEL_CENTER, 0, 16383);
      if (next !== bend) synth.pitchWheel(channel, (bend = next));
    }
  };

  const gateSeconds =
    definition.gate === undefined ? undefined : Math.min(definition.gate * tickSeconds, MAX_HELD_SECONDS);
  const heldFrames = Math.round((gateSeconds ?? ONE_SHOT_HELD_SECONDS) * sampleRate);
  const maxTailFrames = Math.round(MAX_TAIL_SECONDS * sampleRate);

  applyCurves(0);
  synth.noteOn(channel, definition.note, definition.velocity ?? BMD_DEFAULT_VELOCITY);

  const blocks: Float32Array[] = [];
  let frames = 0;
  let released = false;
  let releasedAt = 0;
  let silentBlocks = 0;
  for (;;) {
    if (!released && (frames >= heldFrames || (gateSeconds === undefined && frames > 0 && synth.voiceCount === 0))) {
      synth.noteOff(channel, definition.note);
      released = true;
      releasedAt = frames;
    }
    if (frames > 0) applyCurves(frames / sampleRate);
    // One block holds both channels: left in the first half, right in the second.
    const block = new Float32Array(BLOCK_FRAMES * 2);
    const left = block.subarray(0, BLOCK_FRAMES);
    const right = block.subarray(BLOCK_FRAMES);
    synth.process(left, right, 0, BLOCK_FRAMES);
    blocks.push(block);
    frames += BLOCK_FRAMES;
    if (!released) continue;
    silentBlocks = peakOf(block) < SILENCE_PEAK ? silentBlocks + 1 : 0;
    const voicesEnded = synth.voiceCount === 0;
    if (voicesEnded && (!effects || silentBlocks >= SILENT_BLOCKS_TO_END)) break;
    if (frames - releasedAt >= maxTailFrames) break;
  }
  return joinBlocks(blocks, sampleRate);
}

/**
 * The processors renders reuse, by font and then by sample rate and effects: building one sets up its effects and its
 * voices, which takes longer than rendering a short sound. A processor is left to the garbage collector with its font:
 * destroying it would destroy the shared sound bank with it.
 */
const PROCESSORS = new WeakMap<SoundBank, Map<string, SpessaSynthProcessor>>();

/** A processor for the font, rate and effects, reset to the state a new one starts in. */
function processorFor(soundBank: SoundBank, sampleRate: number, effects: boolean): SpessaSynthProcessor {
  let byKind = PROCESSORS.get(soundBank);
  if (byKind === undefined) PROCESSORS.set(soundBank, (byKind = new Map()));
  const key = `${sampleRate}:${effects}`;
  let synth = byKind.get(key);
  if (synth === undefined) {
    synth = new SpessaSynthProcessor(sampleRate, {
      effectsEnabled: effects,
      eventsEnabled: false,
      maxBufferSize: BLOCK_FRAMES,
    });
    synth.soundBankManager.addSoundBank(synthesizerBankOf(soundBank), 'main');
    byKind.set(key, synth);
  } else {
    synth.stopAll(true);
    synth.reset();
  }
  return synth;
}

/**
 * Selects the definition's instrument on the channel it plays on, and returns that channel: a drum sound plays on the
 * GM drum channel (program 0), any other on the first channel with its program. A bank above 127 selects bank 0. The
 * synthesizer picks the preset, falling back as it does for a bank or program the font lacks. Shared with
 * `trimSoundBank`, which keeps the presets this picks.
 */
export function selectBMDInstrument(synth: SpessaSynthProcessor, definition: BMDSoundDefinition): number {
  const channel = definition.drum ? DRUM_CHANNEL : MELODIC_CHANNEL;
  synth.controllerChange(channel, CC_BANK_SELECT as MIDIController, definition.bank <= 127 ? definition.bank : 0);
  synth.programChange(channel, definition.drum ? 0 : (definition.program ?? 0));
  return channel;
}

type Send = (controller: number, value: number) => void;

/** Sets the pitch-bend range (RPN 0) wide enough for the curve, and returns it in cents. Two semitones at least. */
function setPitchBendRange(send: Send, curve: readonly BMDCurvePoint[]): number {
  let widest = 0;
  for (const [, cents] of curve) widest = Math.max(widest, Math.abs(cents));
  const semitones = clampInteger(Math.ceil(widest / 100), 2, 127);
  send(CC_RPN_MSB, 0);
  send(CC_RPN_LSB, 0);
  send(CC_DATA_ENTRY_MSB, semitones);
  send(CC_DATA_ENTRY_LSB, 0);
  // Close the parameter, so that a later data entry cannot change the range.
  send(CC_RPN_MSB, 127);
  send(CC_RPN_LSB, 127);
  return semitones * 100;
}

function sortCurve(points: readonly BMDCurvePoint[]): readonly BMDCurvePoint[] {
  return [...points].sort((a, b) => a[0] - b[0]);
}

/**
 * The value of a curve at a tick: the points joined by straight lines, the first value before the first point and the
 * last value after the last.
 */
export function curveValueAt(points: readonly BMDCurvePoint[], tick: number): number {
  const first = points[0];
  if (first === undefined) return 0;
  if (tick <= first[0]) return first[1];
  for (let index = 1; index < points.length; index += 1) {
    const [endTick, endValue] = points[index]!;
    if (tick > endTick) continue;
    const [startTick, startValue] = points[index - 1]!;
    if (endTick === startTick) return endValue;
    return startValue + ((endValue - startValue) * (tick - startTick)) / (endTick - startTick);
  }
  return points[points.length - 1]![1];
}

function clampInteger(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function peakOf(block: Float32Array): number {
  let peak = 0;
  for (let index = 0; index < block.length; index += 1) {
    const value = Math.abs(block[index]!);
    if (value > peak) peak = value;
  }
  return peak;
}

/**
 * Joins the blocks, drops the silence at the end and applies the headroom. A sound that is silent throughout keeps one
 * frame.
 */
function joinBlocks(blocks: readonly Float32Array[], sampleRate: number): SynthesizedSound {
  let frames = blocks.length * BLOCK_FRAMES;
  trim: for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
    const block = blocks[blockIndex]!;
    for (let frame = BLOCK_FRAMES - 1; frame >= 0; frame -= 1) {
      if (Math.abs(block[frame]!) >= SILENCE_PEAK || Math.abs(block[BLOCK_FRAMES + frame]!) >= SILENCE_PEAK) break trim;
      frames -= 1;
    }
  }
  frames = Math.max(1, frames);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let blockIndex = 0; blockIndex * BLOCK_FRAMES < frames; blockIndex += 1) {
    const block = blocks[blockIndex]!;
    const offset = blockIndex * BLOCK_FRAMES;
    const count = Math.min(BLOCK_FRAMES, frames - offset);
    for (let frame = 0; frame < count; frame += 1) {
      left[offset + frame] = block[frame]! * HEADROOM_GAIN;
      right[offset + frame] = block[BLOCK_FRAMES + frame]! * HEADROOM_GAIN;
    }
  }
  return { sampleRate, left, right };
}
