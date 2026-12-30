// What render-preview.ts does, as functions its test can call: Node only, with the FFmpeg on the PATH for the sounds
// the renderer has no decoder for, and for the Ogg Vorbis it writes.

import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderJSON } from '@be-music/chart-audio-renderer';
import {
  createMeasureTimeline,
  listAutoPlaySounds,
  planBMDSynthesis,
  resolveChart,
  resolveChartAssetKey,
} from '@be-music/chart-model';
import { chartFormatOf } from '../src/scan/chart-format.ts';
import { caseInsensitiveLookup, parseChartBytes } from '../src/scan/analyze.ts';
import { previewChart, withResolvedSounds } from '../src/convert/preview-chart.ts';
import {
  MAX_PREVIEW_HEADER_BYTES,
  parsePreviewInputHeader,
  type PreviewInputEntry,
} from '../src/convert/preview-input.ts';
import { cutPreview, pickPreviewStart, type StereoPCM } from '../src/convert/preview-section.ts';
import { inputExtensionOf } from '../src/convert/recipes.ts';
import { rendererDecodesSound } from '../src/convert/source-probe.ts';

const SAMPLE_RATE = 44_100;
/** A chart whose last sound starts later than this is not rendered: the whole song is held in memory. */
const MAX_SONG_SECONDS = 30 * 60;
/** Below this peak (-60 dBFS) the preview is taken for silent: none of the chart's sounds could be read. */
const SILENT_PEAK = 0.001;
/** Sounds one FFmpeg process decodes: starting it costs more than a keysound does. */
const DECODE_BATCH = 16;

/** Writes the listed files under numbers in `directory` and returns the name of each by its path. */
function unpack(input: string, directory: string): { entries: PreviewInputEntry[]; names: Map<string, string> } {
  mkdirSync(directory, { recursive: true });
  const { size } = statSync(input);
  const file = openSync(input, 'r');
  try {
    const read = (offset: number, length: number) => {
      const bytes = new Uint8Array(length);
      for (let done = 0; done < length;) {
        const count = readSync(file, bytes, done, length - done, offset + done);
        if (count === 0) throw new Error('The preview input ended early.');
        done += count;
      }
      return bytes;
    };
    const entries = parsePreviewInputHeader(read(0, Math.min(size, MAX_PREVIEW_HEADER_BYTES)), size);
    const names = new Map<string, string>();
    for (const [index, entry] of entries.entries()) {
      // A number and a checked extension: nothing of a path of the draft becomes a path here.
      const name = `${index}.${inputExtensionOf(entry.path)}`;
      writeFileSync(join(directory, name), read(entry.offset, entry.size));
      names.set(entry.path, name);
    }
    return { entries, names };
  } finally {
    closeSync(file);
  }
}

/** Decodes `names` to WAV with FFmpeg and returns the new name of each one it could read. */
function decodeWithFFmpeg(directory: string, names: readonly string[]): Map<string, string> {
  const decoded = new Map<string, string>();
  const run = (batch: readonly string[]) => {
    const args = ['-hide_banner', '-nostdin', '-loglevel', 'error'];
    for (const name of batch) args.push('-protocol_whitelist', 'file', '-i', join(directory, name));
    for (const [index, name] of batch.entries()) {
      args.push('-map', `${index}:a:0`, '-c:a', 'pcm_f32le', '-f', 'wav', '-y', join(directory, `${name}.wav`));
    }
    const result = spawnSync('ffmpeg', args, { stdio: 'ignore' });
    if (result.error !== undefined) throw result.error;
    if (result.status === 0) for (const name of batch) decoded.set(name, `${name}.wav`);
    // One refused file fails the run: each is tried on its own, and the refused one stays silent.
    else if (batch.length > 1) for (const name of batch) run([name]);
  };
  for (let start = 0; start < names.length; start += DECODE_BATCH) run(names.slice(start, start + DECODE_BATCH));
  return decoded;
}

/**
 * The preview of the chart in `input` (`previewInput`): the chart is rendered as it plays, every note hit, and cut to
 * its loudest stretch from a measure line. `directory` is made and receives the unpacked files.
 */
export async function renderPreview(input: string, directory: string): Promise<StereoPCM> {
  const { entries, names } = unpack(input, directory);
  const chartPath = entries[0]!.path;
  const format = chartFormatOf(chartPath);
  if (format === undefined) throw new Error('The first file is not a chart.');
  const parsed = parseChartBytes(format, readFileSync(join(directory, names.get(chartPath)!)));
  const lookup = caseInsensitiveLookup(names.keys());
  const played = previewChart(parsed.chart);
  const font = played.bms.soundFont?.trim();
  const fontPath = font ? resolveChartAssetKey(chartPath, font, lookup) : undefined;
  const fontName = fontPath === undefined ? undefined : names.get(fontPath);
  const sounds = entries.slice(1).map((entry) => names.get(entry.path)!);
  const decoded = decodeWithFFmpeg(
    directory,
    sounds.filter((name) => name !== fontName && !rendererDecodesSound(readFileSync(join(directory, name)))),
  );
  const chart = withResolvedSounds(played, chartPath, lookup, (path) => {
    const name = names.get(path);
    return name === undefined ? undefined : (decoded.get(name) ?? name);
  });
  const resolved = resolveChart(chart, { chartPath });
  // The renderer would fetch its default font, and the Container has no network.
  if (planBMDSynthesis(resolved) !== undefined && fontName === undefined) {
    throw new Error('The chart plays synthesizer sounds and names no SoundFont of the draft.');
  }
  const last = listAutoPlaySounds(resolved).reduce((latest, trigger) => Math.max(latest, trigger.seconds), 0);
  if (!(last <= MAX_SONG_SECONDS)) throw new Error('The song is too long to render.');
  const warnings: string[] = [];
  const song = await renderJSON(chart, {
    sampleRate: SAMPLE_RATE,
    baseDir: directory,
    tailSeconds: 0,
    onWarning: (message) => warnings.push(message),
    ...(fontName === undefined ? {} : { soundFontPath: join(directory, fontName) }),
  });
  if (warnings.length > 0) throw new Error(warnings.join(' '));
  if (song.peak < SILENT_PEAK) throw new Error('The chart renders to silence.');
  const measures = createMeasureTimeline(chart, resolved.timing, resolved.beatResolver).map((point) => point.seconds);
  return cutPreview(song, pickPreviewStart(song, measures));
}

/**
 * Writes `sound` as Ogg Vorbis of `quality` to `output`: FFmpeg reads the samples from its standard input, so they
 * never touch the disk.
 */
export function encodeOggVorbis(sound: StereoPCM, output: string, quality: number): void {
  const interleaved = new Float32Array(sound.left.length * 2);
  for (let frame = 0; frame < sound.left.length; frame += 1) {
    interleaved[frame * 2] = sound.left[frame]!;
    interleaved[frame * 2 + 1] = sound.right[frame]!;
  }
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'pipe'];
  args.push('-f', 'f32le', '-ar', String(sound.sampleRate), '-ac', '2', '-i', 'pipe:0');
  args.push('-map_metadata', '-1', '-c:a', 'libvorbis', '-q:a', String(quality), '-f', 'ogg', '-y', output);
  const input = new Uint8Array(interleaved.buffer);
  const result = spawnSync('ffmpeg', args, { input, stdio: ['pipe', 'ignore', 'inherit'] });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) throw new Error(`ffmpeg exited with ${result.status}.`);
}
