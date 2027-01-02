import { computePlayFingerprint, createTimingResolver, resolveChart } from '@be-music/chart-model';
import { cloneJSON, createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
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

  test('stacked objects keep their lines where one of them tells LR2’s first note', () => {
    const json = withAddedNote(bms('#LNTYPE 1', '#00151:0102', '#00151:0300', '#00001:04'));
    expect(json.events.filter(({ lr2LineOrder }) => lr2LineOrder !== undefined)).toHaveLength(2);
    expect(objectLines(stringifyBMS(json), '00151')).toEqual(['#00151:0102', '#00151:03']);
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

describe('notes that share a lane and time', () => {
  type Note = readonly [name: string, y: number, l: number];
  /** A chart of notes on one key, each in a sound channel of its own, and what comes back from BMS. */
  const throughBMS = (...notes: Note[]) => {
    const json = bmson({
      sound_channels: notes.map(([name, y, l]) => ({ name, notes: [{ x: 1, y, l, c: false }] })),
    });
    const reported: ChartExportDiagnostic[] = [];
    const text = stringifyBMS(json, { onDiagnostic: (diagnostic) => reported.push(diagnostic) });
    return { source: heard(json), written: heard(parseBMS(text)), reported, text };
  };
  /** Every note with its times and its sound, then the sounds of the background. */
  const heard = (json: BeMusicJSON): string[] => {
    const { notes, coveredBmsonEvents } = resolveChart(json);
    return [
      ...notes.map(
        ({ seconds, endSeconds, event }) =>
          `${seconds}${endSeconds === undefined ? '' : `-${endSeconds}`} ${json.resources.wav[event.value]}`,
      ),
      ...json.events
        .filter((event) => event.channel === '01' || coveredBmsonEvents.has(event))
        .map(({ value }) => `background ${json.resources.wav[value]}`),
    ];
  };

  test.each<{ title: string; notes: Note[]; plays: string[] }>([
    {
      title: 'a long note after a tap at its start',
      notes: [
        ['a', 960, 0],
        ['b', 960, 480],
      ],
      plays: ['2 a'],
    },
    {
      title: 'a tap after a long note at its start',
      notes: [
        ['a', 960, 480],
        ['b', 960, 0],
      ],
      plays: ['2-3 a'],
    },
    {
      title: 'long notes with one start and two ends',
      notes: [
        ['a', 960, 480],
        ['b', 960, 960],
      ],
      plays: ['2-3 a'],
    },
    {
      title: 'a tap inside a long note',
      notes: [
        ['a', 960, 960],
        ['b', 1440, 0],
      ],
      plays: ['2-4 a', 'background b'],
    },
    {
      title: 'a tap at the end of a long note',
      notes: [
        ['a', 960, 480],
        ['b', 1440, 0],
      ],
      plays: ['2-3 a', 'background b'],
    },
    {
      title: 'a long note at the end of another',
      notes: [
        ['a', 960, 480],
        ['b', 1440, 480],
      ],
      plays: ['2-3 a', 'background b'],
    },
    {
      title: 'the same, listed the other way round',
      notes: [
        ['b', 1440, 480],
        ['a', 960, 480],
      ],
      plays: ['3-4 b', 'background a'],
    },
    {
      title: 'a long note that crosses the end of another',
      notes: [
        ['a', 960, 960],
        ['b', 1440, 960],
      ],
      plays: ['2-4 a', 'background b'],
    },
    {
      title: 'a long note inside another',
      notes: [
        ['a', 960, 1920],
        ['b', 1440, 480],
      ],
      plays: ['2-6 a', 'background b'],
    },
  ])('stay the ones bmson plays: $title', ({ notes, plays }) => {
    const { source, written, reported } = throughBMS(...notes);
    expect(source).toEqual(plays);
    expect(written).toEqual(plays);
    expect(reported).toEqual([]);
  });

  test('a sound layered on a note plays in the background and is reported', () => {
    const { written, reported } = throughBMS(['a', 960, 0], ['b', 960, 0], ['c', 1920, 480], ['d', 1920, 480]);
    expect(written).toEqual(['2 a', '4-5 c', 'background b', 'background d']);
    expect(reported.map(({ code }) => code)).toEqual(['layered-note']);
    expect(reported[0]!.message).toMatch(/^2 sound/);
  });

  describe('of an LRX chart, which judges a note inside a long note', () => {
    const longNote = '<n c="2" s="480" e="960" p="0"/>';
    const cases: Array<{ title: string; note: string; plays: unknown[][]; background: number; message: RegExp }> = [
      {
        title: 'a long note is cut before one that starts inside it',
        note: '<n c="2" s="720" e="1200" p="0"/>',
        plays: [
          ['ln', '12', 0.5, 'just before'],
          ['ln', '12', 0.75, 1.25],
        ],
        background: 0,
        message: /^1 long note\(s\) reach the next note/,
      },
      {
        title: 'a long note is cut before one that starts at its end',
        note: '<n c="2" s="960" e="1200" p="0"/>',
        plays: [
          ['ln', '12', 0.5, 'just before'],
          ['ln', '12', 1, 1.25],
        ],
        background: 0,
        message: /^1 long note\(s\) reach the next note/,
      },
      {
        title: 'a long note is cut before a tap at its end',
        note: '<n c="2" s="960" p="0"/>',
        plays: [
          ['ln', '12', 0.5, 'just before'],
          ['tap', '12', 1, undefined],
        ],
        background: 0,
        message: /^1 long note\(s\) reach the next note/,
      },
      {
        title: 'a tap inside a long note only sounds',
        note: '<n c="2" s="720" p="0"/>',
        plays: [['ln', '12', 0.5, 1]],
        background: 1,
        message: /^1 note\(s\) lie inside a long note/,
      },
    ];
    test.each(cases)('$title', ({ note, plays, background, message }) => {
      const json = lrx(longNote, note);
      // A pulse of LRX is 1/480 of a beat; bmson is written with 240.
      for (const [stringify, parse, pulse] of [
        [stringifyBMS, parseBMS, 1 / 960],
        [stringifyBmson, parseBmson, 1 / 480],
      ] as const) {
        const reported: ChartExportDiagnostic[] = [];
        const back = parse(stringify(json, { onDiagnostic: (diagnostic) => reported.push(diagnostic) }));
        const nextStart = plays[1]?.[2] as number;
        expect(played(back)).toEqual(
          plays.map((play) =>
            play.map((part) => (part === 'just before' ? Number((nextStart - pulse).toFixed(6)) : part)),
          ),
        );
        expect(back.events.filter(({ channel }) => channel === '01')).toHaveLength(background);
        const overlaps = reported.filter(({ code }) => code === 'long-note-overlap');
        expect(overlaps).toHaveLength(1);
        expect(overlaps[0]!.message).toMatch(message);
      }
    });
  });

  test('an edited bmson chart keeps the order of its sound channels, which decides the judged note', () => {
    const json = bmson({
      sound_channels: [
        { name: 'a', notes: [{ x: 1, y: 1440, l: 480, c: false }] },
        { name: 'b', notes: [{ x: 1, y: 960, l: 480, c: false }] },
      ],
    });
    expect(heard(json)).toEqual(['3-4 a', 'background b']);
    json.metadata.title = 'edited';
    expect(heard(parseBmson(stringifyBmson(json)))).toEqual(heard(json));
  });

  test('of an LRX chart keep the long note, with the other sound in the background as plugout plays it', () => {
    const reported: ChartExportDiagnostic[] = [];
    const json = lrx(
      '<n c="2" s="480" p="0"/>',
      '<n c="2" s="480" e="960" p="1"/>',
      '<sound id="1" filename="b.wav"/>',
    );
    const back = parseBMS(stringifyBMS(json, { onDiagnostic: (diagnostic) => reported.push(diagnostic) }));
    expect(played(back)).toEqual(played(json));
    expect(heard(back)).toEqual(['0.5-1 b.wav', 'background a.wav']);
    expect(reported).toEqual([]);
  });
});

describe('BMS objects that share a lane and time', () => {
  const heard = (json: BeMusicJSON): string[] => [
    ...resolveChart(json).notes.map(
      ({ kind, seconds, event }) => `${kind} ${seconds} ${json.resources.wav[event.value]}`,
    ),
    ...json.events
      .filter(({ channel }) => channel === '01')
      .map(({ value }) => `background ${json.resources.wav[value]}`),
  ];

  test.each([
    { title: 'the later of two taps', lines: ['#00111:01', '#00111:02'], plays: ['tap 2 b.wav'] },
    { title: 'the later of two taps with the lower id', lines: ['#00111:02', '#00111:01'], plays: ['tap 2 a.wav'] },
    {
      title: 'a long note over a tap at its start, which only sounds',
      lines: ['#LNTYPE 1', '#00151:0101', '#00111:02'],
      plays: ['ln 2 a.wav', 'background b.wav'],
    },
    {
      title: 'the same with the lower id on the tap',
      lines: ['#LNTYPE 1', '#00151:0202', '#00111:01'],
      plays: ['ln 2 b.wav', 'background a.wav'],
    },
    {
      title: 'a long note without the note at its #LNOBJ end',
      lines: ['#WAV03 c.wav', '#LNOBJ 02', '#00111:0002', '#00111:0103'],
      plays: ['ln 2 a.wav'],
    },
    {
      title: 'two taps where the #LNOBJ end comes after the line of the second',
      lines: ['#WAV03 c.wav', '#LNOBJ 02', '#00111:0103', '#00111:0002'],
      plays: ['tap 2 a.wav', 'tap 3 c.wav'],
    },
    {
      title: 'a long note without the notes it covers, which do not sound either',
      lines: ['#LNTYPE 1', '#00151:01000001', '#00111:00020000', '#00111:00000002'],
      plays: ['ln 2 a.wav'],
    },
  ])('go to bmson as $title', ({ lines, plays }) => {
    const back = parseBmson(stringifyBmson(bms('#WAV01 a.wav', '#WAV02 b.wav', ...lines)));
    expect(heard(back)).toEqual(plays);
    expect(resolveChart(back).notes.every(({ soundEvents }) => (soundEvents ?? []).length <= 1)).toBe(true);
  });
});

describe('objects without a line order that share a lane and time', () => {
  const at = (value: string, extra: Partial<BeMusicEvent> = {}): BeMusicEvent => ({
    measure: 1,
    channel: '11',
    position: [0, 4],
    value,
    ...extra,
  });
  const document = (...events: BeMusicEvent[]): BeMusicJSON => {
    const json = createEmptyJSON('bms');
    json.metadata.bpm = 120;
    json.resources.wav = { '01': 'a.wav', '02': 'b.wav', '03': 'c.wav' };
    json.events = events;
    return json;
  };
  const edited = (json: BeMusicJSON, ...events: BeMusicEvent[]): BeMusicJSON => {
    const copy = cloneJSON(json);
    copy.events.push(...events);
    return copy;
  };
  const wavs = ['#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav'];
  /** The judged notes, and the sounds that play by themselves. */
  const heard = (json: BeMusicJSON) => {
    const { notes, shadowedNotes, timing } = resolveChart(json);
    const sound = (seconds: number, { value }: BeMusicEvent) => `${seconds} ${json.resources.wav[value]}`;
    return {
      notes: notes.map((note) => `${note.kind} ${note.channel} ${sound(note.seconds, note.event)} ${note.endSeconds}`),
      background: [
        ...shadowedNotes.map((note) => sound(note.seconds, note.event)),
        ...json.events
          .filter(({ channel }) => channel === '01')
          .map((event) => sound(timing.eventToSeconds(event), event)),
      ].sort(),
    };
  };
  const write = (json: BeMusicJSON) => {
    const reported: string[] = [];
    const back = parseBMS(stringifyBMS(json, { onDiagnostic: ({ code }) => reported.push(code) }));
    return { back, reported };
  };

  test.each<{ title: string; json: BeMusicJSON; note: string; background: string[] }>([
    {
      title: 'two notes of Be-Music JSON',
      json: document(at('02'), at('01')),
      note: 'tap 11 2 a.wav undefined',
      background: ['2 b.wav'],
    },
    {
      title: 'three, one of them there twice',
      json: document(at('03'), at('02'), at('03'), at('02')),
      note: 'tap 11 2 b.wav undefined',
      background: ['2 c.wav'],
    },
    {
      title: 'a note added to a BMS chart on top of another',
      json: edited(bms(...wavs, '#00111:02'), at('01'), at('03')),
      note: 'tap 11 2 a.wav undefined',
      background: ['2 b.wav', '2 c.wav'],
    },
    {
      title: 'two taps added at the start of a long note',
      json: edited(bms(...wavs, '#LNTYPE 1', '#00151:0303'), at('01'), at('02')),
      note: 'ln 11 2 c.wav 3',
      background: ['2 a.wav', '2 b.wav'],
    },
  ])('keep the judged note and every sound in BMS: $title', ({ json, note, background }) => {
    expect(heard(json)).toEqual({ notes: [note], background });
    const { back, reported } = write(json);
    expect(heard(back)).toEqual(heard(json));
    // The other sounds play by themselves in the source as well, so nothing is lost.
    expect(reported).toEqual([]);
  });

  test('leave the last line’s note where the chart has the order of its lines', () => {
    const json = edited(bms(...wavs, '#00111:01', '#00111:02'), at('03'));
    expect(heard(json)).toEqual({ notes: ['tap 11 2 b.wav undefined'], background: [] });
    expect(heard(write(json).back)).toEqual(heard(json));
  });

  test('keep a long note whose #LNOBJ end has another note on it, which does not play', () => {
    const json = edited(bms(...wavs, '#LNOBJ 02', '#00111:0102'), at('03', { position: [2, 4] }));
    expect(heard(json)).toEqual({ notes: ['ln 11 2 a.wav 3'], background: [] });
    const { back, reported } = write(json);
    expect(heard(back)).toEqual(heard(json));
    expect(reported).toEqual([]);
  });

  test('cut a long note of Be-Music JSON just before the next one starts, which is reported', () => {
    const json = document(at('01', { bmson: { l: 480 } }), at('02', { position: [1, 4], bmson: { l: 480 } }));
    const { back, reported } = write(json);
    expect(played(back)).toEqual([
      ['ln', '11', 2, 2.497917],
      ['ln', '11', 2.5, 3.5],
    ]);
    expect(reported).toEqual(['long-note-overlap']);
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
  const artwork = ({ metadata }: BeMusicJSON) => [
    metadata.banner,
    metadata.backBMP,
    metadata.stageFile,
    metadata.preview,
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
    expect(asBMS.metadata.lnMode).toBe(2);
    const asBmson = parseBmson(stringifyBmson(chart(), { onDiagnostic }));
    expect(played(asBmson)).toEqual(notes);
    expect(asBmson.metadata.lnMode).toBe(2);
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

  test.each([
    { durations: [240, 480], units: 144 },
    { durations: [240, 240], units: 96 },
    // 1.2 + 1.8 units: rounded one by one they would be 1 + 2, together they are exactly 3.
    { durations: [6, 9], units: 3 },
    // 0.2 + 2.2 + 0.6, which floats add up to a step off 3.
    { durations: [1, 11, 3], units: 3 },
  ])('of bmson stops $durations on one pulse add up to one #STOP of $units', ({ durations, units }) => {
    const reported: ChartExportDiagnostic[] = [];
    const json = bmson({
      sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
      stop_events: durations.map((duration) => ({ y: 480, duration })),
    });
    const back = parseBMS(stringifyBMS(json, { onDiagnostic: (diagnostic) => reported.push(diagnostic) }));
    const stops = back.events.filter(({ channel }) => channel === '09');
    expect(stops.map(({ value }) => back.resources.stop[value])).toEqual([units]);
    expect(noteSeconds(back)[0]).toBeCloseTo(noteSeconds(json)[0]!, 9);
    expect(reported).toEqual([]);
  });

  test('of two BMS STOPs at one position only the later, which is the one that counts, goes to bmson', () => {
    const json = bms('#STOP01 48', '#STOP02 96', '#00109:01', '#00109:02', '#00211:01');
    const text = stringifyBmson(json);
    expect((JSON.parse(text) as { stop_events: unknown[] }).stop_events).toHaveLength(1);
    expect(noteSeconds(json)).toEqual([5]);
    expect(noteSeconds(parseBmson(text))).toEqual([5]);
  });
});

test('a BMS long note that ends on a STOP ends before it in bmson too', () => {
  const json = bms('#WAV01 a.wav', '#STOP01 96', '#LNTYPE 1', '#00151:01', '#00251:000001', '#00209:000001');
  expect(played(json)).toEqual([['ln', '11', 2, 5.333333]]);
  expect(played(parseBmson(stringifyBmson(json)))).toEqual(played(json));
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

test.each(['CNOBJ', 'HCNOBJ', 'HLNOBJ'])('the end sound of a #%s long note stays its end sound in bmson', (command) => {
  const wavs = ['#WAV01 a.wav', '#WAV02 b.wav', '#WAV09 end.wav'];
  const json = bms(...wavs, `#${command} 09`, '#00111:0109', '#00111:0002');
  const endSound = (chart: BeMusicJSON) => {
    const { notes } = resolveChart(chart);
    expect(notes).toHaveLength(1);
    return chart.resources.wav[notes[0]!.endSoundEvent!.value];
  };
  expect(endSound(json)).toBe('b.wav');
  expect(endSound(parseBmson(stringifyBmson(json)))).toBe('b.wav');
});
