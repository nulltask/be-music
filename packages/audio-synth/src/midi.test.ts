import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { loadSoundBank, renderMIDIFile, type SoundBank, type SynthesizedSound } from './index.ts';
import { buildTestMIDIFile } from './test-midi-file.ts';
import { buildTestSoundFont, TEST_FONT_SAMPLE_RATE } from './test-sound-font.ts';

const sampleRate = TEST_FONT_SAMPLE_RATE;
/** Events fall on the synthesizer's blocks, and an attack takes a moment to rise. */
const PLACE_TOLERANCE_SECONDS = 0.01;
let soundBank: SoundBank;

beforeAll(async () => {
  soundBank = await loadSoundBank(buildTestSoundFont());
});

/** Two half-second A4s at 120 BPM: from 1 s and from 2 s. */
const twoNotes = buildTestMIDIFile({
  notes: [
    { beat: 2, beats: 1, note: 69 },
    { beat: 4, beats: 1, note: 69 },
  ],
});

/** A level the notes of these files reach and the reverb after them does not. */
const NOTE_LEVEL = 0.03;

/** Where a note starts, in seconds: at least a tenth of a second below {@link NOTE_LEVEL} before each. */
function onsets(sound: SynthesizedSound): number[] {
  const found: number[] = [];
  let lastLoud = Number.NEGATIVE_INFINITY;
  for (let frame = 0; frame < sound.left.length; frame += 1) {
    if (Math.abs(sound.left[frame]!) < NOTE_LEVEL) continue;
    if (frame - lastLoud > sampleRate / 10) found.push(frame / sampleRate);
    lastLoud = frame;
  }
  return found;
}

function expectOnsets(sound: SynthesizedSound, expected: readonly number[]): void {
  const found = onsets(sound);
  expect(found).toHaveLength(expected.length);
  for (const [index, seconds] of expected.entries()) {
    expect(Math.abs(found[index]! - seconds)).toBeLessThan(PLACE_TOLERANCE_SECONDS);
  }
}

function frequency(channel: Float32Array, fromSeconds: number, toSeconds: number): number {
  let crossings = 0;
  for (let index = Math.round(fromSeconds * sampleRate) + 1; index < toSeconds * sampleRate; index += 1) {
    if (channel[index - 1]! < 0 && channel[index]! >= 0) crossings += 1;
  }
  return crossings / (toSeconds - fromSeconds);
}

describe('renderMIDIFile', () => {
  test('keeps the silence before the first note and places every note at the file’s tempo', async () => {
    const sound = await renderMIDIFile(twoNotes, { soundBank, sampleRate });
    expect(sound.sampleRate).toBe(sampleRate);
    expect(sound.right).toHaveLength(sound.left.length);
    expectOnsets(sound, [1, 2]);
  });

  test('follows the file’s tempo changes', async () => {
    const file = buildTestMIDIFile({
      tempos: [
        { beat: 0, bpm: 120 },
        { beat: 2, bpm: 60 },
      ],
      notes: [
        { beat: 0, beats: 1, note: 69 },
        { beat: 3, beats: 1, note: 69 },
      ],
    });
    expectOnsets(await renderMIDIFile(file, { soundBank, sampleRate }), [0, 2]);
  });

  test('plays faster at a rate, at the same pitch', async () => {
    const sound = await renderMIDIFile(twoNotes, { soundBank, sampleRate, rate: 2 });
    expectOnsets(sound, [0.5, 1]);
    expect(Math.abs(frequency(sound.left, 0.55, 0.7) - 440)).toBeLessThan(10);
  });

  test('ends with the last sound: nothing loops, and the end is not silence', async () => {
    const sound = await renderMIDIFile(twoNotes, { soundBank, sampleRate });
    const seconds = sound.left.length / sampleRate;
    expect(seconds).toBeGreaterThan(2.4);
    expect(seconds).toBeLessThan(13);
    const last = sound.left.length - 1;
    expect(Math.max(Math.abs(sound.left[last]!), Math.abs(sound.right[last]!))).toBeGreaterThan(0);
  });

  test('stops at the longest result asked for', async () => {
    const sound = await renderMIDIFile(twoNotes, { soundBank, sampleRate, maxSeconds: 1.25 });
    expect(sound.left).toHaveLength(1.25 * sampleRate);
    expectOnsets(sound, [1]);
  });

  test('gives the same samples each time, whatever the font played before', async () => {
    const first = await renderMIDIFile(twoNotes, { soundBank, sampleRate });
    await renderMIDIFile(buildTestMIDIFile({ notes: [{ beat: 0, beats: 1, note: 38, channel: 9 }] }), {
      soundBank,
      sampleRate,
    });
    const second = await renderMIDIFile(twoNotes, { soundBank, sampleRate });
    expect(second.left).toEqual(first.left);
    expect(second.right).toEqual(first.right);
  });

  test('yields as it renders, and a rejection there stops it', async () => {
    let yields = 0;
    await renderMIDIFile(twoNotes, {
      soundBank,
      sampleRate,
      yieldToHost: async () => {
        yields += 1;
      },
    });
    expect(yields).toBeGreaterThan(8);
    const abandoned = renderMIDIFile(twoNotes, {
      soundBank,
      sampleRate,
      yieldToHost: () => Promise.reject(new Error('abandoned')),
    });
    await expect(abandoned).rejects.toThrow('abandoned');
  });

  test('rejects bytes that are not a MIDI file, and a file with nothing to play', async () => {
    await expect(renderMIDIFile(new Uint8Array([1, 2, 3, 4]), { soundBank, sampleRate })).rejects.toThrow();
    await expect(renderMIDIFile(new Uint8Array(), { soundBank, sampleRate })).rejects.toThrow();
    await expect(renderMIDIFile(buildTestMIDIFile({ notes: [] }), { soundBank, sampleRate })).rejects.toThrow();
  });
});
