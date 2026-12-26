import { computePlayFingerprint, createTimingResolver, resolveChart } from '@be-music/chart-model';
import { cloneJSON, type BeMusicJSON } from '@be-music/chart-source';
import { parseBMS, parseBmson, parseLRX } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { stringifyBMS, stringifyBmson, type ChartExportDiagnostic } from './index.ts';

/*
 * A written chart plays as the chart it was written from, whether its lines are kept, written anew after an edit, or
 * converted to another format; what the output format cannot hold is reported.
 */

const bms = (...lines: string[]): BeMusicJSON => parseBMS(['#TITLE t', '#BPM 120', ...lines, ''].join('\n'));
const bmson = (document: Record<string, unknown>, info: Record<string, unknown> = {}): BeMusicJSON =>
  parseBmson(
    JSON.stringify({ version: '1.0.0', info: { title: 't', init_bpm: 120, resolution: 240, ...info }, ...document }),
  );
const lrx = (...elements: string[]): BeMusicJSON =>
  parseLRX({
    lrs: `<?xml version="1.0"?><lrs><information rank="2" total="300"/><sound id="0" filename="a.wav"/><n c="301" s="0" p="120"/>${elements.join('')}</lrs>`,
  });

/** The chart with one more note, far behind the others, so its object lines are written anew. */
function withAddedNote(json: BeMusicJSON): BeMusicJSON {
  const edited = cloneJSON(json);
  edited.events.push({ measure: 9, channel: '11', position: [0, 1], value: '01' });
  return edited;
}

const objects = (json: BeMusicJSON): string[] =>
  json.events
    .map(({ measure, channel, position, value }) => `${measure}:${channel}:${position[0] / position[1]}:${value}`)
    .sort();
const objectLines = (text: string, place: string): string[] =>
  text.split('\n').filter((line) => line.startsWith(`#${place}:`));
const played = (json: BeMusicJSON) =>
  resolveChart(json).notes.map(({ kind, channel, seconds, endSeconds }) => [
    kind,
    channel,
    Number(seconds.toFixed(6)),
    endSeconds === undefined ? undefined : Number(endSeconds.toFixed(6)),
  ]);
const noteSeconds = (json: BeMusicJSON): number[] => resolveChart(json).notes.map(({ seconds }) => seconds);
const fingerprint = (json: BeMusicJSON): string => computePlayFingerprint(json, { chartPath: 'chart.bms' });

describe('sounds at one position', () => {
  test('stacked BGM objects keep a line each when an edited chart is written', () => {
    const json = withAddedNote(bms('#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav', '#00101:01', '#00101:0203'));
    const text = stringifyBMS(json);
    expect(objectLines(text, '00101')).toEqual(['#00101:0103', '#00101:02']);
    expect(objects(parseBMS(text))).toEqual(objects(json));
  });

  test('two bmson background sounds on one pulse both reach BMS', () => {
    const sound = (name: string) => ({ name, notes: [{ x: 0, y: 0, l: 0, c: false }] });
    const back = parseBMS(stringifyBMS(bmson({ sound_channels: [sound('a.wav'), sound('b.wav')] })));
    const names = back.events.filter(({ channel }) => channel === '01').map(({ value }) => back.resources.wav[value]);
    expect(names.sort()).toEqual(['a.wav', 'b.wav']);
  });

  test('of stacked objects on a playable lane only the last, which is the one played, is written', () => {
    const json = withAddedNote(bms('#WAV01 a.wav', '#WAV02 b.wav', '#00111:0100', '#00111:02'));
    expect(objectLines(stringifyBMS(json), '00111')).toEqual(['#00111:02']);
  });

  test('bmson long notes layered on one lane become one long note, not a pair of each other’s objects', () => {
    const sound = (name: string) => ({ name, notes: [{ x: 1, y: 960, l: 480, c: false }] });
    const json = bmson({ sound_channels: [sound('a.wav'), sound('b.wav')] });
    expect(played(json)).toEqual([['ln', '11', 2, 3]]);
    expect(played(parseBMS(stringifyBMS(json)))).toEqual([['ln', '11', 2, 3]]);
  });
});

describe('the cells of #LNTYPE 2 lines', () => {
  const lines = ['#WAV01 a.wav', '#00151:00000101000000000000000000000000', '#00251:00000100'];

  test.each([
    ['as it was read', (json: BeMusicJSON) => json],
    ['with an added note', withAddedNote],
  ])('keep the length of the long notes of a chart written %s', (_how, change) => {
    const json = change(bms('#LNTYPE 2', ...lines));
    expect(played(json).slice(0, 2)).toEqual([
      ['ln', '11', 2.25, 2.5],
      ['ln', '11', 5, 5.5],
    ]);
    const back = parseBMS(stringifyBMS(json));
    expect(played(back)).toEqual(played(json));
    expect(fingerprint(back)).toBe(fingerprint(json));
  });

  test('stay as they are without #LNTYPE too, which a player may read as type 2; under type 1 they are reduced', () => {
    expect(objectLines(stringifyBMS(withAddedNote(bms(...lines))), '00251')).toEqual(['#00251:00000100']);
    expect(objectLines(stringifyBMS(withAddedNote(bms('#LNTYPE 1', ...lines))), '00251')).toEqual(['#00251:0001']);
  });
});

describe('a #BASE 62 chart', () => {
  const source = ['#BASE 62', '#BPM 120', '#WAVaa a.wav', '#WAVAA b.wav', '#00101:aa', '#00101:AA', '#00111:aaAA'];

  test('is written with its own source lines when nothing was edited', () => {
    expect(stringifyBMS(parseBMS(source.join('\n'))).split('\n')).toEqual(source);
  });

  test('keeps its ids when the check of the preserved lines is skipped', () => {
    const text = stringifyBMS(parseBMS(source.join('\n')), { skipPreservationValidation: true });
    expect(objectLines(text, '00111')).toEqual(['#00111:aaAA']);
  });
});

test('BMS numbers are written with every digit and without an exponent', () => {
  const json = withAddedNote(bms('#WAV01 a.wav', '#00102:0.0000001', '#00302:0.0052083333', '#00211:01'));
  const text = stringifyBMS(json);
  expect(objectLines(text, '00102')).toEqual(['#00102:0.0000001']);
  expect(objectLines(text, '00302')).toEqual(['#00302:0.0052083333']);
  expect(noteSeconds(parseBMS(text))).toEqual(noteSeconds(json));
});

describe('artwork and preview', () => {
  const headers = ['#BANNER b.png', '#BACKBMP k.png', '#STAGEFILE e.png', '#PREVIEW p.ogg'];
  const artwork = ({ metadata, bms: { preview } }: BeMusicJSON) => [
    metadata.banner,
    metadata.backBMP,
    metadata.stageFile,
    preview,
  ];
  const files = ['b.png', 'k.png', 'e.png', 'p.ogg'];

  test('stay when another header of a BMS chart is edited', () => {
    const json = bms(...headers, '#00111:01');
    json.metadata.title = 'new';
    const back = parseBMS(stringifyBMS(json));
    expect(back.metadata.title).toBe('new');
    expect(artwork(back)).toEqual(files);
  });

  test.each([
    ['banner', 'BANNER'],
    ['backBMP', 'BACKBMP'],
  ] as const)('an edited %s is written', (field, command) => {
    const json = bms(...headers, '#00111:01');
    json.metadata[field] = 'new.png';
    expect(stringifyBMS(json).split('\n')).toContain(`#${command} new.png`);
  });

  test('of a bmson chart reach BMS', () => {
    const info = { banner_image: 'b.png', back_image: 'k.png', eyecatch_image: 'e.png', preview_music: 'p.ogg' };
    expect(artwork(parseBMS(stringifyBMS(bmson({ sound_channels: [] }, info))))).toEqual(files);
  });

  test('of a BMS chart reach bmson', () => {
    const { info } = JSON.parse(stringifyBmson(bms(...headers, '#00111:01'))) as { info: Record<string, unknown> };
    expect([info.banner_image, info.back_image, info.eyecatch_image, info.preview_music]).toEqual(files);
  });
});

test('`charset` names the encoding on the chart’s own #CHARSET line, and adds none', () => {
  const json = bms('#CHARSET Shift_JIS', '#00111:01');
  const charsets = (text: string) => text.split('\n').filter((line) => line.startsWith('#CHARSET'));
  expect(charsets(stringifyBMS(json))).toEqual(['#CHARSET Shift_JIS']);
  expect(charsets(stringifyBMS(json, { charset: 'UTF-8' }))).toEqual(['#CHARSET UTF-8']);
  expect(charsets(stringifyBMS(withAddedNote(json), { charset: 'UTF-8' }))).toEqual(['#CHARSET UTF-8']);
  expect(charsets(stringifyBMS(bms('#00111:01'), { charset: 'UTF-8' }))).toEqual([]);
});

describe('LRX long notes', () => {
  const chart = () => lrx('<n c="300" s="0"/>', '<n c="2" s="480" e="970" p="0"/>', '<n c="3" s="960" p="0"/>');

  test('stay charge notes of their length in BMS and bmson', () => {
    const reported: string[] = [];
    const onDiagnostic = ({ code }: ChartExportDiagnostic) => reported.push(code);
    const notes = played(chart());
    expect(notes).toEqual([
      ['ln', '12', 0.5, Number((970 / 960).toFixed(6))],
      ['tap', '13', 1, undefined],
    ]);
    const asBMS = parseBMS(stringifyBMS(chart(), { onDiagnostic }));
    expect(played(asBMS)).toEqual(notes);
    expect(asBMS.bms.lnMode).toBe(2);
    const asBmson = parseBmson(stringifyBmson(chart(), { onDiagnostic }));
    expect(played(asBmson)).toEqual(notes);
    expect(asBmson.bmson.info.lnType).toBe(2);
    // The absolute gauge total, in bmson; nothing about the notes.
    expect(reported).toEqual(['total']);
  });
});

describe('STOP lengths', () => {
  const stopped = (duration: number) =>
    bmson({
      sound_channels: [
        {
          name: 'a.wav',
          notes: [
            { x: 1, y: 0, l: 0, c: false },
            { x: 1, y: 1920, l: 0, c: false },
          ],
        },
      ],
      stop_events: [{ y: 480, duration }],
    });

  test.each([
    // At resolution 240, 1/192 of a measure is 5 pulses.
    { duration: 250, written: '50', codes: [] },
    { duration: 248, written: '50', codes: ['stop'] },
    { duration: 4, written: '1', codes: ['stop'] },
    { duration: 1, written: '1', codes: ['stop'] },
  ])('of $duration pulses become #STOP $written, and a rounded one is reported', ({ duration, written, codes }) => {
    const reported: ChartExportDiagnostic[] = [];
    const json = stopped(duration);
    const text = stringifyBMS(json, { onDiagnostic: (diagnostic) => reported.push(diagnostic) });
    expect(text.split('\n').filter((line) => line.startsWith('#STOP'))).toEqual([`#STOP01 ${written}`]);
    expect(reported.map(({ code }) => code)).toEqual(codes);
    // Rounding moves the notes behind the STOP by less than one of its units.
    const unitSeconds = 2 / 192;
    expect(Math.abs(noteSeconds(parseBMS(text))[1]! - noteSeconds(json)[1]!)).toBeLessThan(unitSeconds);
  });

  test('of two BMS STOPs at one position only the later, which is the one that counts, goes to bmson', () => {
    const json = bms('#STOP01 48', '#STOP02 96', '#00109:01', '#00109:02', '#00211:01');
    const text = stringifyBmson(json);
    expect((JSON.parse(text) as { stop_events: unknown[] }).stop_events).toHaveLength(1);
    expect(noteSeconds(json)).toEqual([5]);
    expect(noteSeconds(parseBmson(text))).toEqual([5]);
  });
});

test('bmson bar lines follow an edited measure length, and stay as they were otherwise', () => {
  const lines = [{ y: 0 }, { y: 960 }, { y: 1920 }];
  const json = bmson({ lines, sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }] });
  const barLines = (chart: BeMusicJSON) => (JSON.parse(stringifyBmson(chart)) as { lines: unknown }).lines;
  expect(barLines(json)).toEqual(lines);
  const edited = cloneJSON(json);
  edited.measures = [{ index: 0, length: 0.5 }];
  const back = parseBmson(stringifyBmson(edited));
  expect(back.measures.find(({ index }) => index === 0)?.length).toBe(0.5);
  const seconds = (chart: BeMusicJSON) => createTimingResolver(chart).eventToSeconds(chart.events[0]!);
  expect(seconds(back)).toBe(seconds(edited));
});
