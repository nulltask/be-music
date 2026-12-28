import { expect, test } from 'vite-plus/test';
import { zipSync, strFromU8, strToU8 } from 'fflate';
import { parseBMS } from '@be-music/chart-parser';
import { readdirSync, readFileSync } from 'node:fs';
import { decodeUTF8Text, parseBMSBytes, parseBmson } from '@be-music/chart-parser';
import { compactChartPreservation } from '../collection/chart-preservation.ts';
import { md5HexOfBytes } from '../collection/md5.ts';
import { restoreDeferredChartFields, restorePackedCollectionChart } from '../collection/compact-chart.ts';
import { meterLoudnessPart } from '../runtime/loudness-meter.ts';
import { timeStretchChannels } from '../runtime/time-stretch.ts';
import { parseChartTask, unzipTask, stretchTask, executeBrowserTask } from './tasks.ts';
const TEXT = '#TITLE Worker\n#BPM 120\n#WAV01 kick.wav\n#WAV02 あ.wav\n#00111:0101\n#00231:01';
test('parse/count/pack survives a structured-clone boundary and restores lazy events', () => {
  const result = structuredClone(parseChartTask({ path: 'test.bms', bytes: strToU8(TEXT) }));
  expect(result.scored.notes).toBe(2);
  expect(result.chart.events).toEqual([]);
  expect(result.packed!.length).toBe(3);
  // What a chart list reads stays on the chart; the rest travels as JSON text until the collection puts it back.
  expect(Object.keys(result.chart)).toEqual(['format', 'sourceFormat', 'metadata', 'events']);
  expect(result.deferred!.keys).toEqual(['resources', 'measures', 'bms', 'bmson', 'preservation']);
  expect(typeof result.deferred!.json).toBe('string');
  expect(result.md5).toBe(md5HexOfBytes(strToU8(TEXT)));
  restorePackedCollectionChart(result.chart, result.packed, result.strings);
  restoreDeferredChartFields(result.chart, result.deferred);
  expect(result.chart.events).toEqual(parseBMS(TEXT).events);
  expect(result.chart.metadata.title).toBe('Worker');
  expect(result.chart.bms.wavNameBytePrefixes).toEqual({ 'あ.wav': 'e381' });
  expect(result.chart.preservation.bms).toEqual({
    sourceLines: [
      { kind: 'header', command: 'WAV01', value: 'kick.wav' },
      { kind: 'header', command: 'WAV02', value: 'あ.wav' },
    ],
    objectLines: [],
  });
});
test('a difficulty patch names its target beside the deferred fields', () => {
  const read = (text: string) => parseChartTask({ path: 'hard.bms', bytes: strToU8(text) });
  expect(read(`#TARGETHASH ${'AB'.repeat(32)}\n${TEXT}`).targetHash).toBe('ab'.repeat(32));
  expect(read(`#TARGETHASH abcd\n${TEXT}`)).not.toHaveProperty('targetHash');
  expect(read(TEXT)).not.toHaveProperty('targetHash');
});
test('an .n2s path is read as a Nanasi Groove 2 container', () => {
  expect(() => parseChartTask({ path: 'music/song/01_song_n.N2S', bytes: strToU8(TEXT) })).toThrow('missing ZEXA tag');
});
test('a .bmd path is read with the KaleidBeat .bmd rules and a .bmc path as plain BMS', () => {
  const bytes = strToU8('#WAV0a P0 N60 ; piano\n#WAV0A hand.ogg\n#00111:0a 0A ; spaced');
  const read = (path: string) => {
    const result = parseChartTask({ path, bytes });
    restorePackedCollectionChart(result.chart, result.packed, result.strings);
    restoreDeferredChartFields(result.chart, result.deferred);
    return result.chart;
  };
  const bmd = read('song/a.BMD');
  expect(bmd.resources.wav).toEqual({ '0a': 'P0 N60', '0A': 'hand.ogg' });
  expect(bmd.events.map((event) => event.value)).toEqual(['0a', '0A']);
  expect(read('song/a.bmc').resources.wav).toEqual({ '0A': 'hand.ogg' });
});
test('an .lrs path is read as LRX with the files beside it', () => {
  const lrs = strToU8('<LRS><n c="301" s="0" p="150" /><n c="1" s="0" p="0" /></LRS>');
  const lrh = strToU8('<LRH><information title="Side" lanetype="1" /></LRH>');
  const result = parseChartTask({ path: 'song/01.LRS', bytes: lrs, siblings: { lrh } });
  restorePackedCollectionChart(result.chart, result.packed, result.strings);
  restoreDeferredChartFields(result.chart, result.deferred);
  expect(result.chart.sourceFormat).toBe('lrx');
  expect(result.chart.metadata.title).toBe('Side');
  expect(result.scored).toEqual({ notes: 1, playVariant: '5' });
});
test('ZIP limits and skin filtering are applied inside the task', () => {
  const bytes = zipSync({ 'a.bms': strToU8(TEXT), '__MACOSX/junk': strToU8('junk') });
  const input = { bytes, limit: 4096, limitMessage: 'too big' };
  expect(Object.keys(unzipTask(input))).toEqual(['a.bms', '__MACOSX/junk']);
  expect(Object.keys(unzipTask({ ...input, skin: true }))).toEqual(['a.bms']);
  expect(() => unzipTask({ ...input, limit: 1 })).toThrow('too big');
  expect(() => unzipTask({ ...input, bytes: new Uint8Array([1, 2]) })).toThrow();
});
/** Replaces every occurrence of the ASCII `from` in `bytes` with `to`, of the same length. */
function replaceBytes(bytes: Uint8Array, from: string, to: readonly number[]): Uint8Array {
  const needle = strToU8(from);
  expect(to).toHaveLength(needle.length);
  for (let at = 0; at + needle.length <= bytes.length; at += 1) {
    if (needle.every((value, index) => bytes[at + index] === value)) bytes.set(to, at);
  }
  return bytes;
}
/** `name` in the archive as an old archiver writes it: its raw bytes, without the UTF-8 flag. */
const unflaggedZIP = (path: string, placeholder: string, bytes: readonly number[]) =>
  replaceBytes(zipSync({ [path]: strToU8('x') }), placeholder, bytes);
const unzipNames = (bytes: Uint8Array, skin?: boolean) =>
  Object.keys(unzipTask({ bytes, limit: 4096, limitMessage: 'too big', ...(skin === true ? { skin } : {}) }));
test.each([
  // `ドン` ends a character in 0x93; `表` is 0x95 0x5C, whose second byte is no path separator.
  ['ドン', [0x83, 0x68, 0x83, 0x93]],
  ['表.', [0x95, 0x5c, 0x2e]],
  ['ｷｯｸ', [0xb7, 0xaf, 0xb8]],
])('a ZIP name without the UTF-8 flag is read as Shift_JIS: %s', (name, bytes) => {
  const placeholder = 'QZXJ'.slice(0, bytes.length);
  expect(unzipNames(unflaggedZIP(`song/${placeholder}/a.wav`, placeholder, bytes))).toEqual([`song/${name}/a.wav`]);
  expect(unzipNames(unflaggedZIP(`song/${placeholder}/a.png`, placeholder, bytes), true)).toEqual([
    `song/${name}/a.png`,
  ]);
});
test('a ZIP name without the UTF-8 flag that is valid UTF-8 is read as UTF-8', () => {
  expect(unzipNames(unflaggedZIP('song/QZX.wav', 'QZX', [0xe3, 0x83, 0x89]))).toEqual(['song/ド.wav']);
});
test('a flagged ZIP name, an ASCII one and one in neither encoding keep the name the archive reader gives', () => {
  const flagged = ['song/é.wav', 'song/ドン.wav', 'song\\kick.wav', '10.wav'];
  const names = unzipNames(zipSync(Object.fromEntries(flagged.map((name) => [name, strToU8('x')]))));
  expect([...names].sort()).toEqual([...flagged].sort());
  expect(unzipNames(unflaggedZIP('song/QZ.wav', 'QZ', [0xff, 0xfe]))).toEqual(['song/\u00ff\u00fe.wav']);
});
test('each ZIP name is read by its own flag, after a skipped folder and in an archive with a comment', () => {
  const bytes = zipSync(
    { 'dir/': new Uint8Array(), 'dir/é.wav': strToU8('flagged'), 'dir/QZXJ.wav': strToU8('unflagged') },
    { comment: 'pack' },
  );
  const files = unzipTask({
    bytes: replaceBytes(bytes, 'QZXJ', [0x83, 0x68, 0x83, 0x93]),
    limit: 4096,
    limitMessage: 'too big',
  });
  expect(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strFromU8(content)]))).toEqual({
    'dir/é.wav': 'flagged',
    'dir/ドン.wav': 'unflagged',
  });
});
test('stereo WSOLA and task dispatch use the same algorithm', () => {
  const input = {
    channels: [Float32Array.from({ length: 512 }, (_, i) => Math.sin(i / 4)), new Float32Array(512)],
    sampleRate: 8000,
    rate: 0.75,
  };
  expect(structuredClone(stretchTask(input))).toEqual(
    timeStretchChannels(input.channels, input.sampleRate, input.rate),
  );
  expect(executeBrowserTask('stretch', input)).toEqual(stretchTask(input));
  expect(() => executeBrowserTask('arbitrary', {})).toThrow('Unknown browser task');
});

test.each([null, undefined, 'broken', '2.0.0'])(
  'browser chart loading propagates invalid bmson version %s',
  (version) => {
    const input = {
      path: 'chart.bmson',
      bytes: strToU8(JSON.stringify({ version, info: { init_bpm: 120 }, sound_channels: [] })),
    };
    expect(() => parseChartTask(input)).toThrow(/bmson.*version|legacy bmson/);
    expect(() => executeBrowserTask('parse-chart', input)).toThrow();
  },
);

test('a loudness meter task measures as the meter does, across a structured-clone boundary', () => {
  const tone = Float32Array.from(
    { length: 48_000 },
    (_, index) => 0.5 * Math.sin((2 * Math.PI * 997 * index) / 48_000),
  );
  const input = structuredClone({
    channels: [tone, tone],
    sampleRate: 48_000,
    measureFrom: 0,
    measureTo: 48_000,
    startFrame: 0,
  });
  expect(structuredClone(executeBrowserTask('loudness-meter', input))).toEqual(meterLoudnessPart(input));
});

test('browser chart loading accepts stable bmson with build metadata', () => {
  const result = parseChartTask({
    path: 'chart.bmson',
    bytes: strToU8(JSON.stringify({ version: '1.0.0+local', info: { init_bpm: 120 }, sound_channels: [] })),
  });
  restoreDeferredChartFields(result.chart, result.deferred);
  expect(result.chart.bmson.version).toBe('1.0.0+local');
});

const FIXTURES = new URL('../../../../test/fixtures/', import.meta.url);
const CHART_FIXTURES = readdirSync(FIXTURES).filter((name) => /\.(bms|bme|bml|pms|bmson)$/i.test(name));

test.each(CHART_FIXTURES)('a chart listed from the task result equals the chart parsed in place: %s', (name) => {
  const bytes = new Uint8Array(readFileSync(new URL(name, FIXTURES)));
  const expected = name.endsWith('.bmson') ? parseBmson(decodeUTF8Text(bytes)) : parseBMSBytes(bytes);
  compactChartPreservation(expected);
  // As the collection lists it: across a worker (or the parsed-chart cache), then its events and fields put back.
  const result = structuredClone(parseChartTask({ path: name, bytes }));
  restorePackedCollectionChart(result.chart, result.packed, result.strings);
  restoreDeferredChartFields(result.chart, result.deferred);
  expect(result.chart).toEqual(expected);
  expect(JSON.parse(JSON.stringify(result.chart))).toEqual(JSON.parse(JSON.stringify(expected)));
});
/** 8 notes outside the blocks and 3 in their `#DEFAULT` branches, which alone use the 7 KEY lanes. */
const CONDITIONAL = [
  '#BPM 240',
  '#WAV01 a.wav',
  '#00111:01010101',
  '#00211:01010101',
  '#CONDITIONAL 4',
  '#WHEN MISS>=1',
  '#00411:01010101',
  '#DEFAULT',
  '#00418:0101',
  '#ENDCONDITIONAL',
  '#CONDITIONAL 9',
  '#DEFAULT',
  '#00919:01',
  '#ENDCONDITIONAL',
].join('\n');
test('counts the #DEFAULT branches of #CONDITIONAL blocks and keeps the blocks on the chart', () => {
  const result = parseChartTask({ path: 'test.bms', bytes: strToU8(CONDITIONAL) });
  expect(result.scored).toEqual({ notes: 11, playVariant: '7' });
  restorePackedCollectionChart(result.chart, result.packed, result.strings);
  restoreDeferredChartFields(result.chart, result.deferred);
  const source = parseBMS(CONDITIONAL);
  expect(result.chart.events).toEqual(source.events);
  expect(result.chart.bms.controlFlow).toEqual(source.bms.controlFlow);
});
test('leaves out a #CONDITIONAL block a #RANDOM draw decides', () => {
  const text = `#RANDOM 2\n#IF 1\n${CONDITIONAL}\n#ENDIF\n#ENDRANDOM\n#01011:0101`;
  expect(parseChartTask({ path: 'test.bms', bytes: strToU8(text) }).scored).toEqual({ notes: 2, playVariant: '5' });
});
