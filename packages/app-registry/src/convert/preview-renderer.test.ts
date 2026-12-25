import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { encodeOggVorbis, renderPreview } from '../../container/preview-renderer.ts';
import { previewInput } from './preview-input.ts';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'preview-renderer-'));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

/** A mono 16-bit WAVE of `seconds` at a constant `level`. */
function wave(seconds: number, level: number, rate = 8000): Uint8Array {
  const frames = Math.round(seconds * rate);
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, 36 + frames * 2, true);
  bytes.set(new TextEncoder().encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, frames * 2, true);
  // A square wave, so no filter takes a constant level away.
  for (let frame = 0; frame < frames; frame += 1) {
    view.setInt16(44 + frame * 2, (Math.floor(frame / 20) % 2 === 0 ? 1 : -1) * level * 32767, true);
  }
  return bytes;
}

/** The preview of `files`, the chart first, through the input the Durable Object sends. */
async function render(files: Record<string, Uint8Array | string>) {
  const contents = new Map(
    Object.entries(files).map(([path, value]) => [
      path,
      typeof value === 'string' ? new TextEncoder().encode(value) : value,
    ]),
  );
  const listed = [...contents].map(([path, bytes]) => ({ path, key: path, size: bytes.length }));
  const stream = previewInput(listed, async (key) => {
    const blob = new Blob([new Uint8Array(contents.get(key)!)]);
    return { size: blob.size, body: blob.stream(), arrayBuffer: () => blob.arrayBuffer() };
  });
  const input = join(directory, 'in.bms');
  const bytes = await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer();
  writeFileSync(input, new Uint8Array(bytes));
  return renderPreview(input, join(directory, 'work'));
}

const peakOf = (samples: Float32Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

/** A chart at 120 BPM, a measure in two seconds, that plays `quiet.wav` but for `loud` measures of `LOUD.WAV`. */
function chartOf(measures: number, loud: (measure: number) => boolean): string {
  const lines = ['#TITLE Song', '#BPM 120', '#WAV01 quiet.wav', '#WAV02 LOUD.WAV'];
  for (let measure = 0; measure < measures; measure += 1) {
    lines.push(`#${String(measure).padStart(3, '0')}11:${loud(measure) ? '02' : '01'}`);
  }
  return lines.join('\n');
}

describe('renderPreview', () => {
  const sounds = { 'song/quiet.wav': wave(1.9, 0.05), 'song/Loud.wav': wave(1.9, 0.8) };

  test('renders the chart with its sounds and keeps 30 seconds from its loudest measure', async () => {
    const preview = await render({ 'song/a.bms': chartOf(40, (measure) => measure >= 20 && measure < 36), ...sounds });
    expect(preview.sampleRate).toBe(44_100);
    expect(preview.left).toHaveLength(30 * 44_100);
    // The loud part starts with the preview: its first second is as loud as the rest.
    const loudest = peakOf(preview.left);
    expect(peakOf(preview.left.subarray(2205, 44_100))).toBeCloseTo(loudest, 1);
    expect(loudest).toBeGreaterThan(0.3);
    expect(preview.left.at(-1)).toBe(0);
  });

  test('keeps the whole of a shorter song', async () => {
    const preview = await render({ 'song/a.bms': chartOf(4, () => true), ...sounds });
    expect(preview.left.length / 44_100).toBeGreaterThan(7);
    expect(preview.left.length / 44_100).toBeLessThan(30);
  });

  test('refuses a chart that is silent, plays without a SoundFont, or is far too long', async () => {
    await expect(render({ 'song/a.bms': chartOf(4, () => false), 'song/other.wav': wave(1, 0.5) })).rejects.toThrow(
      'silence',
    );
    await expect(render({ 'song/a.bmd': '#WAV01 P0 N60 V100\n#00111:01' })).rejects.toThrow('SoundFont');
    await expect(
      render({ 'song/a.bms': '#BPM 1\n#WAV01 quiet.wav\n#00011:01\n#99911:01', 'song/quiet.wav': wave(1, 0.5) }),
    ).rejects.toThrow('too long');
  });

  test('refuses an input that was cut short', async () => {
    writeFileSync(join(directory, 'in.bms'), '[{"path":"a.bms","size":40}]\n#TITLE');
    await expect(renderPreview(join(directory, 'in.bms'), join(directory, 'work'))).rejects.toThrow('bytes, not');
  });
});

describe('encodeOggVorbis', () => {
  afterEach(() => vi.unstubAllEnvs());

  /** Puts an `ffmpeg` before the real one that keeps its arguments and its standard input, and ends with `status`. */
  function stubFFmpeg(status: number): void {
    const script = `#!/bin/sh\nprintf '%s\\n' "$@" > '${directory}/args'\ncat > '${directory}/stdin'\nexit ${status}\n`;
    writeFileSync(join(directory, 'ffmpeg'), script, { mode: 0o755 });
    vi.stubEnv('PATH', `${directory}${delimiter}${process.env['PATH']}`);
  }
  const sound = {
    sampleRate: 44_100,
    left: Float32Array.from({ length: 100_000 }, (_, frame) => frame / 100_000),
    right: Float32Array.from({ length: 100_000 }, (_, frame) => -frame / 100_000),
  };

  test('pipes the interleaved samples into FFmpeg', () => {
    stubFFmpeg(0);
    encodeOggVorbis(sound, '/work/out.ogg', 4);
    const args = readFileSync(join(directory, 'args'), 'utf8').trimEnd().split('\n').join(' ');
    expect(args).toContain('-protocol_whitelist pipe -f f32le -ar 44100 -ac 2 -i pipe:0');
    expect(args).toMatch(/-c:a libvorbis -q:a 4 -f ogg -y \/work\/out\.ogg$/);
    const piped = new Uint8Array(readFileSync(join(directory, 'stdin')));
    const samples = new Float32Array(piped.buffer);
    expect(samples).toHaveLength(200_000);
    expect([samples.at(-2), samples.at(-1)]).toEqual([sound.left.at(-1), sound.right.at(-1)]);
  });

  test('fails when FFmpeg does', () => {
    stubFFmpeg(3);
    expect(() => encodeOggVorbis(sound, '/work/out.ogg', 4)).toThrow('ffmpeg exited with 3');
  });
});
