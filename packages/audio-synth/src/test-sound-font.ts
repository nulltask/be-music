/**
 * A SoundFont 2 file small enough to build in a test: bank 0 program 0 is a looped sine at A4 (key 69), and the drum
 * kit (bank 128 program 0) is a short burst that ends by itself.
 */
export const TEST_FONT_SAMPLE_RATE = 44100;
/** Frames of the drum burst. */
export const TEST_FONT_DRUM_FRAMES = 4410;

const SINE_CYCLES = 100;
/** A loop of whole cycles at exactly 441 Hz, which the root key's pitch correction leaves as A4 within a few cents. */
const SINE_FRAMES = SINE_CYCLES * 100;
const GEN_RELEASE_VOL_ENV = 38;
const GEN_INSTRUMENT = 41;
const GEN_SAMPLE_ID = 53;
const GEN_SAMPLE_MODES = 54;
const GEN_OVERRIDING_ROOT_KEY = 58;
/** About 20 ms, in timecents. */
const SHORT_RELEASE = -6800;

export function buildTestSoundFont(): Uint8Array<ArrayBuffer> {
  const sine = new Int16Array(SINE_FRAMES);
  for (let frame = 0; frame < SINE_FRAMES; frame += 1) {
    sine[frame] = Math.round(Math.sin((2 * Math.PI * frame) / 100) * 16000);
  }
  const drum = new Int16Array(TEST_FONT_DRUM_FRAMES);
  for (let frame = 0; frame < TEST_FONT_DRUM_FRAMES; frame += 1) {
    const decay = 1 - frame / TEST_FONT_DRUM_FRAMES;
    drum[frame] = Math.round(Math.sin((2 * Math.PI * frame) / 50) * 16000 * decay);
  }
  // Each sample is followed by 46 zero frames, as the format asks.
  const gap = 46;
  const drumStart = SINE_FRAMES + gap;
  const pcm = new Int16Array(drumStart + TEST_FONT_DRUM_FRAMES + gap);
  pcm.set(sine, 0);
  pcm.set(drum, drumStart);

  const info = list('INFO', [
    chunk('ifil', u16s(2, 1)),
    chunk('isng', text('EMU8000', 8)),
    chunk('INAM', text('Be-Music test', 14)),
  ]);
  const sdta = list('sdta', [chunk('smpl', new Uint8Array(pcm.buffer))]);
  const pdta = list('pdta', [
    chunk(
      'phdr',
      concat([presetHeader('Sine', 0, 0, 0), presetHeader('Kit', 0, 128, 1), presetHeader('EOP', 0, 0, 2)]),
    ),
    chunk('pbag', u16s(0, 0, 1, 0, 2, 0)),
    chunk('pmod', new Uint8Array(10)),
    chunk('pgen', u16s(GEN_INSTRUMENT, 0, GEN_INSTRUMENT, 1, 0, 0)),
    chunk('inst', concat([instrument('Sine', 0), instrument('Kit', 1), instrument('EOI', 2)])),
    chunk('ibag', u16s(0, 0, 4, 0, 7, 0)),
    chunk('imod', new Uint8Array(10)),
    chunk(
      'igen',
      concat([
        u16s(GEN_RELEASE_VOL_ENV, SHORT_RELEASE & 0xffff, GEN_SAMPLE_MODES, 1, GEN_OVERRIDING_ROOT_KEY, 69),
        u16s(GEN_SAMPLE_ID, 0),
        u16s(GEN_RELEASE_VOL_ENV, SHORT_RELEASE & 0xffff, GEN_OVERRIDING_ROOT_KEY, 38, GEN_SAMPLE_ID, 1),
        u16s(0, 0),
      ]),
    ),
    chunk(
      'shdr',
      concat([
        sampleHeader('Sine', 0, SINE_FRAMES, 0, SINE_FRAMES, 69),
        sampleHeader('Drum', drumStart, drumStart + TEST_FONT_DRUM_FRAMES, drumStart, drumStart + 8, 38),
        sampleHeader('EOS', 0, 0, 0, 0, 0),
      ]),
    ),
  ]);
  return chunk('RIFF', concat([ascii('sfbk'), info, sdta, pdta]));
}

function ascii(value: string): Uint8Array {
  return Uint8Array.from(value, (character) => character.charCodeAt(0));
}

function text(value: string, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  bytes.set(ascii(value).subarray(0, length - 1));
  return bytes;
}

function u16s(...values: number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setUint16(index * 2, value, true));
  return bytes;
}

function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

function chunk(id: string, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const padding = body.length % 2;
  return concat([ascii(id), u32(body.length), body, new Uint8Array(padding)]);
}

function list(type: string, chunks: readonly Uint8Array[]): Uint8Array {
  return chunk('LIST', concat([ascii(type), ...chunks]));
}

function presetHeader(name: string, program: number, bank: number, bagIndex: number): Uint8Array {
  return concat([text(name, 20), u16s(program, bank, bagIndex), new Uint8Array(12)]);
}

function instrument(name: string, bagIndex: number): Uint8Array {
  return concat([text(name, 20), u16s(bagIndex)]);
}

function sampleHeader(
  name: string,
  start: number,
  end: number,
  loopStart: number,
  loopEnd: number,
  rootKey: number,
): Uint8Array {
  return concat([
    text(name, 20),
    u32(start),
    u32(end),
    u32(loopStart),
    u32(loopEnd),
    u32(TEST_FONT_SAMPLE_RATE),
    Uint8Array.of(rootKey, 0),
    u16s(0, 1),
  ]);
}
