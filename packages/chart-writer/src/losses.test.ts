import { describe, expect, test } from 'vite-plus/test';
import { cloneJSON, type BeMusicJSON } from '../../chart-source/src/index.ts';
import { parseBMS, parseBmson, parseChart, parseLRX } from '../../chart-parser/src/index.ts';
import { stringifyBMS, stringifyBmson, type ChartExportDiagnostic } from './index.ts';

const bms = (...lines: string[]): BeMusicJSON =>
  parseBMS(['#TITLE t', '#BPM 150', '#WAV01 a.wav', '#00111:01', ...lines].join('\n'));
const bmson = (document: Record<string, unknown>, info: Record<string, unknown> = {}): BeMusicJSON =>
  parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 't', init_bpm: 150, resolution: 240, mode_hint: 'beat-7k', ...info },
      sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 0, c: false }] }],
      ...document,
    }),
  );

/** `code: what is lost`, without the sentence about what that does, of each report. */
function lost(write: typeof stringifyBMS | typeof stringifyBmson, chart: BeMusicJSON): string[] {
  const reported: ChartExportDiagnostic[] = [];
  write(chart, { onDiagnostic: (diagnostic) => void reported.push(diagnostic) });
  return reported.map(({ code, message }) => `${code}: ${message.split(/: (?:BMS|bmson) cannot hold/u)[0]}`);
}

describe('what a BMS chart loses in bmson', () => {
  test.each<{ lines: string[]; report: string }>([
    { lines: ['#COMMENT hello', '#DIFFICULTY 4', '#MAKER me'], report: 'metadata: #COMMENT, #DIFFICULTY, #MAKER' },
    { lines: ['#PLAYLEVEL ???'], report: 'metadata: #PLAYLEVEL' },
    { lines: ['#VOLWAV 50', '#WAVCMD 01 01 50'], report: 'sound-playback: #VOLWAV, #WAVCMD' },
    { lines: ['#PATH_WAV sounds'], report: 'sound-file: #PATH_WAV' },
    { lines: ['#BASEBPM 120'], report: 'speed: #BASEBPM' },
    { lines: ['#BGAOVERFLOW Y'], report: 'bga-extended: #BGAOVERFLOW' },
    { lines: ['#TEXT01 hi', '#00199:01'], report: 'text: 1 text(s) (channel 99), #TEXT01' },
    { lines: ['#00197:80', '#00198:80'], report: 'sound-playback: 2 volume change(s) (channel 97, 98)' },
    { lines: ['#001F1:0A'], report: 'potion: 1 potion(s) (channel F1)' },
    { lines: ['#001H2:01', '#001L3:01'], report: 'object: 2 dummy object(s) (channel H2, L3)' },
    { lines: ['#001SF:01'], report: 'free-zone: 1 judged FREE ZONE object(s) (channel SF)' },
    { lines: ['#001ST:01'], report: 'bar-lines: 1 bar line(s) (channel ST)' },
    { lines: ['#00105:01'], report: 'object: 1 object(s) no player reads (channel 05)' },
    { lines: ['#00116:01', '#00117:01'], report: 'play-mode: the play mode (5 becomes generic-3)' },
    {
      lines: ['#RANDOM 2', '#IF 1', '#00112:01', '#ENDIF', '#ENDRANDOM', '#SWITCH 2', '#CASE 1', '#SKIP', '#ENDSW'],
      report: 'control-flow: #RANDOM / #SWITCH branches',
    },
  ])('$report', ({ lines, report }) => {
    expect(lost(stringifyBmson, bms(...lines))).toEqual([report]);
  });

  test('nothing where bmson has a field for it', () => {
    const chart = bms(
      '#SUBTITLE s',
      '#ARTIST a',
      '#GENRE g',
      '#PLAYLEVEL 012',
      '#RANK 2',
      '#STAGEFILE s.png',
      '#BACKBMP b.png',
      '#BANNER n.png',
      '#PREVIEW p.wav',
      '#LNTYPE 1',
      '#00151:0101',
      '#CHARSET UTF-8',
      '#WAV0Z unused.wav',
    );
    expect(lost(stringifyBmson, chart)).toEqual([]);
  });

  test('a negative #BPM, which would start the chart backwards', () => {
    const chart = bms('#BPM -150');
    expect(lost(stringifyBmson, chart)).toEqual(['bpm: #BPM']);
    expect(parseBmson(stringifyBmson(chart)).metadata.bpm).toBe(150);
  });
});

describe('what a bmson chart loses in BMS', () => {
  test.each<{ document?: Record<string, unknown>; info?: Record<string, unknown>; report: string }>([
    {
      info: { subartists: ['obj:x'], chart_name: 'HYPER', title_image: 't.png' },
      report: 'metadata: info.title_image, info.subartists, info.chart_name',
    },
    { document: { lines: [] }, report: 'bar-lines: lines: []' },
    {
      document: {
        vendor: 1,
        lines: [{ y: 0, k: 0 }],
        sound_channels: [{ name: 'a.wav', id: 3, notes: [{ x: 1, y: 0 }] }],
      },
      report: 'unknown-field: vendor, channels[].id, lines[].k',
    },
    { info: { mode_hint: 'keyboard-24k' }, report: 'play-mode: the play mode (24 becomes 5)' },
    {
      document: { potion_notes: [{ x: 1, y: 0, recovery: 2.5 }] },
      report: 'potion: a recovery that is not a whole number (1 object(s))',
    },
    {
      document: {
        conditional_blocks: [
          {
            y: 960,
            branches: [
              { when: 'MISS>=1', sound_channels: [{ name: 'b.wav', notes: [{ x: 2, y: 960, l: 0, c: false }] }] },
              { default: true, sound_channels: [{ name: 'c.wav', notes: [{ x: 3, y: 960, l: 0, c: false }] }] },
            ],
          },
        ],
      },
      report: 'control-flow: conditional_blocks',
    },
  ])('$report', ({ document, info, report }) => {
    expect(lost(stringifyBMS, bmson(document ?? {}, info))).toEqual([report]);
  });

  test('nothing of the fields the parser reads as BMS headers and objects', () => {
    const chart = bmson(
      { text_events: [{ y: 0, text: 'Intro' }], bga: { bga_header: [], bga_events: [], poor_mode: 1 } },
      { comment: 'c', difficulty: 'hyper', eyecatch_image: 'e.png', back_image: 'b.png', preview_music: 'p.wav' },
    );
    expect(lost(stringifyBMS, chart)).toEqual([]);
  });
});

test('an LRX chart loses the sound settings of its notes in both formats', () => {
  const chart = parseLRX({
    lrs: '<?xml version="1.0"?><lrs><information rank="2"/><sound id="0" filename="a.wav"/><n c="301" s="0" p="150"/><n c="2" s="480" p="0" vol="50" pan="20"/></lrs>',
  });
  for (const write of [stringifyBMS, stringifyBmson])
    expect(lost(write, chart)).toContainEqual(expect.stringMatching(/^sound-playback: .*vol \(1 object\(s\)\).*pan/u));
});

describe('an edit the format of the chart has no field for', () => {
  test('is reported when a bmson chart is written as bmson again', () => {
    const chart = cloneJSON(bmson({ speed_events: [{ y: 0, rate: 2 }] }));
    expect(lost(stringifyBmson, chart)).toEqual([]);
    chart.resources.speed['01'] = 3;
    chart.events.push({ measure: 1, channel: '99', position: [0, 1], value: '01' });
    expect(lost(stringifyBmson, chart)).toEqual([
      'speed: 1 SPEED change(s) (channel SP)',
      'text: 1 text(s) (channel 99)',
    ]);
  });

  test('has no copy of the title or the TOTAL to write instead of the edited one', () => {
    const chart = cloneJSON(bmson({}, { total: 130 }));
    chart.metadata.title = 'New title';
    chart.metadata.total = { value: 150, unit: 'percent' };
    expect(lost(stringifyBmson, chart)).toEqual([]);
    expect(JSON.parse(stringifyBmson(chart)).info).toMatchObject({ title: 'New title', total: 150 });
  });
});

describe('the TOTAL of a stitched bmson course, which is absolute', () => {
  const course = (): BeMusicJSON => {
    const chart = cloneJSON(bmson({}, { total: 130 }));
    chart.metadata.total = { value: 420, unit: 'absolute' };
    return chart;
  };

  test('is the #TOTAL of the BMS output', () => {
    expect(lost(stringifyBMS, course())).toEqual([]);
    expect(parseChart(stringifyBMS(course()), 'chart.bms').metadata.total).toEqual({ value: 420, unit: 'absolute' });
  });

  test('is reported, not written as a percentage, in the bmson output', () => {
    expect(lost(stringifyBmson, course())).toEqual([expect.stringMatching(/^total: #TOTAL 420 is an absolute/u)]);
    expect(JSON.parse(stringifyBmson(course())).info).not.toHaveProperty('total');
  });
});

// What a chart stitched as BMS has where a stage that names LN is beside one that names no mode.
describe('the mode a long note keeps from its NONSTOP stage', () => {
  const stitched = (): BeMusicJSON => {
    const chart = bms('#LNTYPE 1', '#00151:0101', '#00251:0101');
    chart.events.find(({ channel }) => channel === '51')!.prepared = { lnMode: 1 };
    return chart;
  };

  test('is the type of the bmson note, and the others stay without one', () => {
    expect(lost(stringifyBmson, stitched())).toEqual([]);
    const { info, sound_channels } = JSON.parse(stringifyBmson(stitched())) as {
      info: object;
      sound_channels: { notes: { l: number; t?: number }[] }[];
    };
    expect(info).not.toHaveProperty('ln_type');
    const longNotes = sound_channels.flatMap(({ notes }) => notes).filter(({ l }) => l > 0);
    expect(longNotes.map(({ t }) => t)).toEqual([1, undefined]);
  });

  test('is reported in the BMS output, which has one mode for all of them', () => {
    expect(lost(stringifyBMS, stitched())).toEqual(['long-note-mode: the mode of a long note (1 object(s))']);
  });
});
