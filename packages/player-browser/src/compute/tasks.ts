import { countScoredNotes } from '@be-music/chart-model';
import {
  decodeUTF8Text,
  parseBMSBytes,
  parseBmson,
  parseLRXBytes,
  parseN2SBytes,
  resolveUndrawnControlFlow,
} from '@be-music/chart-parser/core';
import { type BeMusicJSON } from '@be-music/chart-source';
import { listedPreservation } from '../collection/chart-preservation.ts';
import { md5HexOfBytes } from '../collection/md5.ts';
import { deferChartFields, type DeferredChartFields } from '../collection/compact-chart.ts';
import { normalizePath } from '@be-music/shared-utils/core';
import { unzipEntries } from '@be-music/shared-utils/zip';
import { packEvents, PackedEventStrings, type PackedEvents } from '../collection/packed-events.ts';
import { meterLoudnessPart, type LoudnessMeterInput } from '../runtime/loudness-meter.ts';
import { renderMIDITask, type RenderMIDITaskInput } from '../runtime/midi-render.ts';
import { timeStretchChannels } from '../runtime/time-stretch.ts';
import { decodeVorbisTask, type DecodeVorbisTaskInput } from '../runtime/vorbis-decode.ts';

export interface ParseChartTaskInput {
  path: string;
  bytes: Uint8Array;
  /** The files an LRX `.lrs` chart reads beside it: its `.lrh` header and its `.lrm` BGA file, when present. */
  siblings?: ChartSiblingBytes;
}
export interface ChartSiblingBytes {
  lrh?: Uint8Array;
  lrm?: Uint8Array;
}
export interface ParseChartTaskResult {
  chart: BeMusicJSON;
  scored: ReturnType<typeof countScoredNotes>;
  packed?: PackedEvents;
  strings: string[];
  /**
   * The chart's fields a listing does not read, taken out of `chart` as JSON text (`deferChartFields`); the collection
   * puts them back as it lists the chart (`restoreDeferredChartFields`).
   */
  deferred?: DeferredChartFields;
  /**
   * The MD5 (lowercase hex) of the chart file, worked out beside the parse while its bytes are in hand: with the
   * SHA-256 of its cache key it makes the chart's file hashes, so matching courses and records reads no file again.
   */
  md5?: string;
  /**
   * The SHA-256 (lowercase hex) a difficulty patch names its target by (`#TARGETHASH`), beside {@link deferred} so that
   * a load finds the patches of a collection without reading any chart's deferred fields.
   */
  targetHash?: string;
}
export function parseChartTask(input: ParseChartTaskInput): ParseChartTaskResult {
  const path = input.path.toLowerCase();
  const chart = path.endsWith('.bmson')
    ? parseBmson(decodeUTF8Text(input.bytes))
    : path.endsWith('.n2s')
      ? parseN2SBytes(input.bytes)
      : path.endsWith('.lrs')
        ? parseLRXBytes({ lrs: input.bytes, ...input.siblings })
        : parseBMSBytes(input.bytes, { bmd: path.endsWith('.bmd'), preserveObjectLines: false });
  // The song list shows the `#DEFAULT` branches of `#CONDITIONAL` blocks, which every play starts from.
  const scored = countScoredNotes(resolveUndrawnControlFlow(chart), {
    chartPath: input.path,
    inferBmsLNTypeWhenMissing: false,
  });
  // Not copied: the deferred fields leave as text, which holds nothing of the source.
  chart.preservation = listedPreservation(chart);
  const strings = new PackedEventStrings();
  const packed = packEvents(chart.events, strings);
  if (packed) chart.events = [];
  const { chart: listing, deferred } = deferChartFields(chart);
  const targetHash = chart.bms.targetHash?.toLowerCase();
  return {
    chart: listing,
    scored,
    packed,
    strings: packed ? strings.snapshot() : [],
    deferred,
    md5: md5HexOfBytes(input.bytes),
    ...(targetHash !== undefined && /^[a-f0-9]{64}$/u.test(targetHash) ? { targetHash } : {}),
  };
}
export interface ZipTaskInput {
  bytes: Uint8Array;
  limit: number;
  limitMessage: string;
  skin?: boolean;
}
/** The files of a ZIP by path, named as the archive's maker wrote them (`unzipEntries`). */
export function unzipTask(input: ZipTaskInput): Record<string, Uint8Array> {
  let total = 0;
  const entries = unzipEntries(input.bytes, ({ name, originalSize }) => {
    const path = input.skin ? name.replace(/\\/g, '/').replace(/^\.?\//, '') : normalizePath(name);
    if (!path || name.endsWith('/') || (input.skin && path.startsWith('__MACOSX/'))) return false;
    total += originalSize;
    if (total > input.limit) throw new Error(input.limitMessage);
    return true;
  });
  return Object.fromEntries(entries.map(({ name, bytes }) => [name, bytes]));
}
export interface StretchTaskInput {
  channels: Float32Array[];
  sampleRate: number;
  rate: number;
}
export function stretchTask(input: StretchTaskInput): Float32Array[] {
  return timeStretchChannels(input.channels, input.sampleRate, input.rate);
}
/** Only explicit data-only operations can be requested by a host. */
export function executeBrowserTask(name: string, input: unknown): unknown {
  switch (name) {
    case 'parse-chart':
      return parseChartTask(input as ParseChartTaskInput);
    case 'unzip':
      return unzipTask(input as ZipTaskInput);
    case 'stretch':
      return stretchTask(input as StretchTaskInput);
    case 'decode-vorbis':
      // Resolves later: the worker entry and `runBrowserTask` both wait for it.
      return decodeVorbisTask(input as DecodeVorbisTaskInput);
    case 'render-midi':
      return renderMIDITask(input as RenderMIDITaskInput);
    case 'loudness-meter':
      return meterLoudnessPart(input as LoudnessMeterInput);
    default:
      throw new Error(`Unknown browser task: ${name}`);
  }
}
