import { parseBMDSoundDefinition, type BMDSoundDefinition } from '@be-music/chart-model';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { SpessaSynthProcessor, type MIDIController } from 'spessasynth_core';
import {
  BMD_HEADROOM_DB,
  bmdTickSeconds,
  curveValueAt,
  loadSoundBank,
  renderBMDSound,
  type SoundBank,
  type SynthesizedSound,
} from './index.ts';
import { synthesizerBankOf } from './sound-bank.ts';
import { buildTestSoundFont, TEST_FONT_DRUM_FRAMES, TEST_FONT_SAMPLE_RATE } from './test-sound-font.ts';

const SAMPLE_RATE = TEST_FONT_SAMPLE_RATE;
let soundBank: SoundBank;

beforeAll(async () => {
  soundBank = await loadSoundBank(buildTestSoundFont());
});

function definition(text: string): BMDSoundDefinition {
  const parsed = parseBMDSoundDefinition(text);
  if (parsed === undefined) throw new Error(`Not a definition: ${text}`);
  return parsed;
}

function render(text: string, bpm = 120): SynthesizedSound {
  return renderBMDSound(definition(text), { soundBank, sampleRate: SAMPLE_RATE, bpm });
}

function seconds(sound: SynthesizedSound): number {
  return sound.left.length / sound.sampleRate;
}

/** Rising zero crossings per second over a span given in seconds. */
function frequency(channel: Float32Array, fromSeconds: number, toSeconds: number): number {
  const from = Math.round(fromSeconds * SAMPLE_RATE);
  const to = Math.round(toSeconds * SAMPLE_RATE);
  let crossings = 0;
  for (let index = from + 1; index < to; index += 1) {
    if (channel[index - 1]! < 0 && channel[index]! >= 0) crossings += 1;
  }
  return crossings / (toSeconds - fromSeconds);
}

function rms(channel: Float32Array, from = 0, to = channel.length): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) sum += channel[index]! ** 2;
  return Math.sqrt(sum / Math.max(1, to - from));
}

describe('loadSoundBank', () => {
  test('reads the presets of a SoundFont', () => {
    expect(soundBank.presetCount).toBe(2);
  });

  test('rejects bytes that are not a sound bank', async () => {
    await expect(loadSoundBank(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });
});

describe('renderBMDSound', () => {
  test('plays the note at its pitch', () => {
    const a4 = render('P0 N69 V100 G48');
    const a5 = render('P0 N81 V100 G48');
    expect(frequency(a4.left, 0.1, 0.4)).toBeCloseTo(441, -1);
    expect(frequency(a5.left, 0.1, 0.4)).toBeCloseTo(882, -1);
    expect(a4.left.length).toBe(a4.right.length);
    expect(a4.sampleRate).toBe(SAMPLE_RATE);
  });

  test('holds the key for the gate, at the BPM of the object', () => {
    // 48 ticks are a quarter note: 0.5 s at 120 BPM and 0.25 s at 240 BPM, each followed by a short release.
    expect(seconds(render('P0 N69 V100 G48', 120))).toBeGreaterThan(0.5);
    expect(seconds(render('P0 N69 V100 G48', 120))).toBeLessThan(0.56);
    expect(seconds(render('P0 N69 V100 G48', 240))).toBeGreaterThan(0.25);
    expect(seconds(render('P0 N69 V100 G48', 240))).toBeLessThan(0.31);
    expect(seconds(render('P0 N69 V100 G96', 120))).toBeGreaterThan(1);
  });

  test('gives a gate no length at a BPM that is not positive', () => {
    expect(seconds(render('P0 N69 V100 G48', 0))).toBeLessThan(0.06);
    expect(seconds(render('P0 N69 V100 G48', Number.NaN))).toBeLessThan(0.06);
  });

  test('cuts a gate longer than a minute', () => {
    const sound = render('P0 N69 V100 G1000000', 120);
    expect(seconds(sound)).toBeGreaterThan(60);
    expect(seconds(sound)).toBeLessThan(61);
  });

  test('plays louder at a higher velocity', () => {
    const loud = render('P0 N69 V127 G48');
    const soft = render('P0 N69 V40 G48');
    expect(rms(loud.left)).toBeGreaterThan(rms(soft.left) * 4);
  });

  test('uses velocity 100 when none is written', () => {
    expect(render('P0 N69 G48').left).toEqual(render('P0 N69 V100 G48').left);
  });

  test('places the sound with a fixed pan', () => {
    const left = render('P0 N69 V100 G48 A0');
    const right = render('P0 N69 V100 G48 A127');
    const center = render('P0 N69 V100 G48 A64');
    expect(rms(left.right)).toBeLessThan(rms(left.left) * 0.01);
    expect(rms(right.left)).toBeLessThan(rms(right.right) * 0.01);
    expect(rms(center.left)).toBeCloseTo(rms(center.right), 3);
  });

  test('moves the sound along a pan curve', () => {
    const sound = render('P0 N69 V100 G96 A0=0,96=127');
    const quarter = sound.left.length >> 2;
    expect(rms(sound.left, 0, quarter)).toBeGreaterThan(rms(sound.right, 0, quarter) * 2);
    expect(rms(sound.right, quarter * 3)).toBeGreaterThan(rms(sound.left, quarter * 3) * 2);
  });

  test('fades along the volume curve', () => {
    const sound = render('P0 N69 V100 G96 E0=127,96=0');
    const half = sound.left.length >> 1;
    expect(rms(sound.left, 0, half)).toBeGreaterThan(rms(sound.left, half) * 3);
  });

  test('bends the pitch along the curve, in cents', () => {
    const sound = render('P0 N69 V100 G96 W0=0,96=1200');
    expect(frequency(sound.left, 0, 0.1)).toBeLessThan(500);
    expect(frequency(sound.left, 0.9, 1)).toBeGreaterThan(780);
    expect(frequency(sound.left, 0.9, 1)).toBeLessThan(900);
  });

  test('leaves the pitch-bend curve out of a sound with no gate', () => {
    const sound = render('D N38 V127 W0=1200,96=1200');
    expect(sound.left).toEqual(render('D N38 V127').left);
  });

  test('plays a drum sound once, to its own end', () => {
    const sound = render('D N38 V127');
    expect(sound.left.length).toBeGreaterThan(TEST_FONT_DRUM_FRAMES * 0.8);
    expect(sound.left.length).toBeLessThan(TEST_FONT_DRUM_FRAMES * 1.2);
    expect(rms(sound.left)).toBeGreaterThan(0.01);
  });

  test('holds a sound with no gate for four seconds when the instrument does not end', () => {
    const sound = render('P0 N69 V100');
    expect(seconds(sound)).toBeGreaterThan(4);
    expect(seconds(sound)).toBeLessThan(4.1);
  });

  test('plays bank 0 for a bank the font lacks or bank select cannot carry', () => {
    const base = render('P0 N69 V100 G48');
    expect(render('P0 B5 N69 V100 G48').left).toEqual(base.left);
    expect(render('P0 B16383 N69 V100 G48').left).toEqual(base.left);
  });

  test('adds a reverb tail only when the definition sets the send', () => {
    const dry = render('P0 N69 V100 G48');
    const wet = render('P0 N69 V100 G48 C91=127');
    expect(seconds(wet)).toBeGreaterThan(seconds(dry) + 0.5);
    expect(render('P0 N69 V100 G48 C91=0').left).toEqual(dry.left);
  });

  test('applies a controller written at the start', () => {
    const full = render('P0 N69 V100 G48');
    const quiet = render('P0 N69 V100 G48 C7=30');
    expect(rms(quiet.left)).toBeLessThan(rms(full.left) * 0.5);
  });

  test('is 6 dB below the synthesizer, for headroom', () => {
    // The same note straight from the synthesizer, set up as the renderer sets it up.
    const synth = new SpessaSynthProcessor(SAMPLE_RATE, {
      effectsEnabled: false,
      eventsEnabled: false,
      maxBufferSize: 128,
    });
    synth.soundBankManager.addSoundBank(synthesizerBankOf(soundBank), 'main');
    synth.controllerChange(0, 0 as MIDIController, 0);
    synth.programChange(0, 0);
    synth.controllerChange(0, 91 as MIDIController, 0);
    synth.controllerChange(0, 93 as MIDIController, 0);
    synth.noteOn(0, 69, 100);
    const left = new Float32Array(128);
    synth.process(left, new Float32Array(128), 0, 128);
    const rendered = render('P0 N69 V100 G48').left.subarray(0, 128);
    expect(BMD_HEADROOM_DB).toBe(-6);
    expect(rms(rendered) / rms(left)).toBeCloseTo(10 ** (-6 / 20), 4);
  });

  test('does not render the vibrato curve', () => {
    expect(render('P0 N69 V100 G48 M0=127,48=127').left).toEqual(render('P0 N69 V100 G48').left);
  });

  test('gives the same samples for the same arguments, whatever was rendered before', () => {
    const first = render('P0 N69 V100 G48 C91=64');
    render('D N38 V127');
    const second = render('P0 N69 V100 G48 C91=64');
    expect(second.left).toEqual(first.left);
    expect(second.right).toEqual(first.right);
  });

  test('gives a sound rendered after others the samples a font of its own gives', async () => {
    // A processor is reused across renders: what an earlier sound set (curves, bends, sends, an unfinished tail) is
    // reset before the next.
    render('P0 N69 V100 G96 A0=0,96=127 E0=127,96=0 W0=0,96=1200 C91=127,93=127');
    render('D N38 V127');
    const reused = render('P0 N69 V100 G48');
    const own = renderBMDSound(definition('P0 N69 V100 G48'), {
      soundBank: await loadSoundBank(buildTestSoundFont()),
      sampleRate: SAMPLE_RATE,
      bpm: 120,
    });
    expect(reused.left).toEqual(own.left);
    expect(reused.right).toEqual(own.right);
  });

  test('renders at the sample rate asked for', () => {
    const sound = renderBMDSound(definition('P0 N69 V100 G48'), { soundBank, sampleRate: 48000, bpm: 120 });
    expect(sound.sampleRate).toBe(48000);
    expect(sound.left.length / 48000).toBeGreaterThan(0.5);
    expect(sound.left.length / 48000).toBeLessThan(0.56);
  });

  test('keeps one frame of a sound that is silent', () => {
    expect(render('P0 N69 V100 G48 C7=0').left.length).toBe(1);
  });
});

describe('bmdTickSeconds', () => {
  test('is a 192nd of a whole note', () => {
    expect(bmdTickSeconds(120) * 192).toBeCloseTo(2);
    expect(bmdTickSeconds(60) * 48).toBeCloseTo(1);
  });

  test('is zero for a BPM that is not positive', () => {
    expect(bmdTickSeconds(0)).toBe(0);
    expect(bmdTickSeconds(-120)).toBe(0);
    expect(bmdTickSeconds(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('curveValueAt', () => {
  test('joins the points with straight lines and holds the ends', () => {
    const curve = [
      [10, 0],
      [20, 100],
      [40, 50],
    ] as const;
    expect(curveValueAt(curve, 0)).toBe(0);
    expect(curveValueAt(curve, 15)).toBe(50);
    expect(curveValueAt(curve, 30)).toBe(75);
    expect(curveValueAt(curve, 99)).toBe(50);
  });

  test('reaches the earlier value where two points share a tick', () => {
    expect(
      curveValueAt(
        [
          [0, 10],
          [0, 90],
        ],
        0,
      ),
    ).toBe(10);
    expect(
      curveValueAt(
        [
          [0, 0],
          [8, 10],
          [8, 90],
        ],
        8,
      ),
    ).toBe(10);
  });

  test('is zero for an empty curve', () => {
    expect(curveValueAt([], 5)).toBe(0);
  });
});
