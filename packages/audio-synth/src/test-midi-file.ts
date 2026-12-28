/** A note of {@link buildTestMIDIFile}, placed in beats (quarter notes). */
export interface TestMIDINote {
  readonly beat: number;
  readonly beats: number;
  readonly note: number;
  /** 0 to 15; 0 by default, 9 is the drum kit. */
  readonly channel?: number;
  readonly velocity?: number;
}

const TICKS_PER_BEAT = 480;

/** A one-track standard MIDI file built in a test: `tempos` in BPM (120 from beat 0 by default) and `notes`. */
export function buildTestMIDIFile(options: {
  readonly notes: readonly TestMIDINote[];
  readonly tempos?: readonly { readonly beat: number; readonly bpm: number }[];
}): Uint8Array<ArrayBuffer> {
  const events: { tick: number; order: number; bytes: number[] }[] = [];
  const at = (beat: number, order: number, bytes: number[]): void => {
    events.push({ tick: Math.round(beat * TICKS_PER_BEAT), order, bytes });
  };
  for (const { beat, bpm } of options.tempos ?? [{ beat: 0, bpm: 120 }]) {
    const micros = Math.round(60_000_000 / bpm);
    at(beat, 0, [0xff, 0x51, 3, (micros >> 16) & 0xff, (micros >> 8) & 0xff, micros & 0xff]);
  }
  for (const { beat, beats, note, channel = 0, velocity = 100 } of options.notes) {
    at(beat + beats, 1, [0x80 | channel, note, 0]);
    at(beat, 2, [0x90 | channel, note, velocity]);
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track: number[] = [];
  let tick = 0;
  for (const event of events) {
    track.push(...variableLength(event.tick - tick), ...event.bytes);
    tick = event.tick;
  }
  track.push(0, 0xff, 0x2f, 0);
  return Uint8Array.from([
    ...text('MThd'),
    ...u32(6),
    ...u32(1), // format 0, one track
    TICKS_PER_BEAT >> 8,
    TICKS_PER_BEAT & 0xff,
    ...text('MTrk'),
    ...u32(track.length),
    ...track,
  ]);
}

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

function u32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function text(value: string): number[] {
  return Array.from(value, (character) => character.charCodeAt(0));
}
