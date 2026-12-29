import { describe, expect, test } from 'vite-plus/test';
import {
  cloneJSON,
  type BeMusicJSON,
  type BeMusicEvent,
  type BMSConditionalBlock,
} from '../../chart-source/src/index.ts';
import { parseBMS, parseBmson, parseChart, parseLRX } from '../../chart-parser/src/index.ts';
import { resolveChart, resolveChartPlayVariant } from '../../chart-model/src/index.ts';
import { areBMSChartsEquivalent, areBmsonChartsEquivalent } from './equivalence.ts';
import { stringifyBMS, stringifyBmson, type ChartExportDiagnostic } from './index.ts';

/** `Value` with every optional field present, at every depth but that of unknown bmson fields. */
type EveryField<Value> = Value extends string | number | boolean
  ? Value
  : {
      [Key in keyof Value]-?: Key extends `${string}xtraFields` ? NonNullable<Value[Key]> : EveryField<Value[Key]>;
    };

const event: EveryField<BeMusicEvent> = {
  measure: 1,
  channel: '11',
  position: [1, 4],
  value: '01',
  bmsLineOrder: 3,
  bmson: {
    sampleOffsetSeconds: 0.5,
    sampleDurationSeconds: 0.25,
    up: true,
    l: 240,
    c: true,
    t: 2,
    damage: 5,
    recovery: 2.5,
    conditional: { block: 0, branch: 0 },
    freeZoneSound: true,
    extraFields: { vendor: 1 },
  },
  lrx: {
    length: 480,
    chain: true,
    lane: '11',
    keyVolume: true,
    volume: 50,
    pan: -20,
    frequency: 44100,
    attackMs: 1,
    releaseMs: 2,
    offsetMs: 3,
    lengthMs: 4,
    reverse: true,
    damage: 0,
    recover: 1,
  },
  conditional: { block: 0, branch: 0 },
};

/** Two blocks, the second in a branch of the first, since a branch has a `when` or is the default. */
const conditionalBlocks: EveryField<BMSConditionalBlock[]> = [
  {
    measure: 1,
    branches: [{ when: 'COMBO > 10' }, { default: true }],
  },
  {
    parent: { block: 0, branch: 0 },
    measureLengths: [{ index: 1, length: 0.5, bmsLineOrder: 7, branch: 0 }],
    measure: 1,
    branches: [{ default: true }],
  },
] as unknown as EveryField<BMSConditionalBlock[]>;

const bgaEvent = { y: 960, id: 1, idSet: [1, 2], condition: 'miss', interval: 100, extraFields: { vendor: 1 } };

/**
 * A chart with something in every field there is. The type asks for a field added to any chart type, and the tests below
 * then show where it is lost: when a chart is copied, read from Be-Music JSON, compared or exported.
 */
const EVERY_FIELD: EveryField<BeMusicJSON> = {
  format: 'be-music-json/0.1.0',
  sourceFormat: 'json',
  diagnostics: [
    { code: 'missing-reference', message: 'm', subject: '#WAV01', position: { kind: 'field', path: 'info.title' } },
  ],
  metadata: {
    title: 'Title',
    subtitle: 'Subtitle',
    artist: 'Artist',
    genre: 'Genre',
    comment: 'Comment',
    stageFile: 'stage.png',
    titleImage: 'title.png',
    backBMP: 'back.png',
    banner: 'banner.png',
    playLevel: 7,
    rank: 2,
    total: 300,
    difficulty: 3,
    bpm: 155,
    extras: { MAKER: 'Maker' },
  },
  resources: {
    wav: { '01': 'a.wav', '02': 'b.wav' },
    wavGain: { '01': 0.5 },
    wavSourceFormat: { '01': 'bms' },
    wavSynthesis: { '01': { definition: 'P0 N60', bpm: 120, gateMs: 10, voice: '0:01', soundFont: 'a.sf2', rate: 2 } },
    bmp: { '01': 'a.png' },
    bmpSourceFormat: { '01': 'bms' },
    bpm: { '01': 180 },
    stop: { '01': 48 },
    text: { '01': 'Text' },
  },
  measures: [{ index: 2, length: 0.5, bmsLineOrder: 4 }],
  events: [event],
  bms: {
    controlFlow: [
      { kind: 'directive', command: 'RANDOM', value: '2' },
      { kind: 'header', command: 'TITLE', value: 'Branch', commandRaw: 'title', overriddenByLaterHeader: true },
      { kind: 'object', measure: 1, channel: '11', events: [event], measureLength: 2, bmsLineOrder: 9 },
    ],
    conditionalBlocks,
    conditionalReversals: [{ blocks: [{ branch: 0, defaultBranch: 0, timeUs: 1000 }], reversalTimeUs: 2000 }],
    preview: 'preview.wav',
    lnType: 1,
    lnMode: 2,
    lnObjs: ['02'],
    volWAV: 80,
    defExRank: 120,
    exRank: { '01': '50' },
    argb: { '01': '255,0,0,0' },
    player: 1,
    channel26Role: 'pedal',
    pathWAV: 'sounds',
    baseBPM: 140,
    stp: ['001.500 1000'],
    option: '774:NAME',
    options: ['774:NAME'],
    optionHeadersInControlFlow: true,
    changeOption: { '01': '774:NAME' },
    songText: { '02': 'Song' },
    wavCmd: '00 01 48',
    wavCmds: ['00 01 48'],
    exWAV: { '03': 'p 100 c.wav' },
    exWAVOverridden: ['03'],
    exBMP: { '02': '255,0,0,0 b.png' },
    bga: { '03': '01 0 0 128 128 0 0' },
    scroll: { '01': 2 },
    speed: { '01': 1.5 },
    poorBGA: '1',
    swBGA: { '01': '100:400:11:0:255,0,0,0 01' },
    videoFile: 'video.mpg',
    videoFPS: 29.97,
    videoDelay: 15,
    videoColors: 16,
    movie: 'movie.mpg',
    charFile: 'char.chp',
    midiFile: 'song.mid',
    materials: 'materials',
    divideProp: '192',
    charset: 'UTF-8',
    wavNameBytePrefixes: { 'a.wav': '61' },
    base: 62,
    bmd: true,
    cnObjs: ['04'],
    hcnObjs: ['05'],
    hlnObjs: ['06'],
    loadingFile: 'loading.png',
    readyFile: 'ready.png',
    decideFile: 'decide.wav',
    playStopFile: 'stop.wav',
    resultFile: 'result.png',
    resultClearFile: 'clear.png',
    resultFailFile: 'fail.png',
    resultFirstFile: 'first.png',
    songSoundMode: '1',
    bgaOverflow: 'Y',
    displayBPM: '100-200',
    targetHash: 'hash',
    soundFont: 'song.sf2',
    keyMode: 4,
  },
  bmson: {
    channelExtraFields: { 'a.wav': { vendor: 1 } },
    channelKinds: { '01': 'sound' },
    lineExtraFields: { '960': { vendor: 1 } },
    version: '1.0.0',
    info: {
      title: 'Info title',
      subtitle: 'Info subtitle',
      artist: 'Info artist',
      genre: 'Info genre',
      subartists: ['obj:Someone'],
      chartName: 'ANOTHER',
      level: 11,
      initBPM: 165,
      resolution: 240,
      modeHint: 'beat-14k',
      judgeRank: 80,
      totalUnit: 'percent',
      total: 130,
      lnType: 2,
      backImage: 'info-back.png',
      eyecatchImage: 'info-eyecatch.png',
      titleImage: 'info-title.png',
      bannerImage: 'info-banner.png',
      previewMusic: 'info-preview.wav',
      extraFields: { vendor: 1 },
    },
    bga: {
      sequences: [{ id: 2, sequence: [{ time: 0, id: 1, extraFields: { vendor: 1 } }], extraFields: { vendor: 1 } }],
      header: [{ id: 1, name: 'a.png', extraFields: { vendor: 1 } }],
      events: [bgaEvent],
      layerEvents: [bgaEvent],
      poorEvents: [bgaEvent],
      extraFields: { vendor: 1 },
    },
    barlinesSuppressed: true,
    conditional: { blocks: conditionalBlocks, events: [event], wavKeys: ['02'] },
    extraFields: { vendor: 1 },
  },
  lrx: {
    laneType: 3,
    category: 1,
    level: 12,
    bmsLevel: 6,
    sequenceTitle: 'Sequence',
    sequenceArtist: 'Sequencer',
    movieArtist: 'Animator',
    minBPM: 100,
    maxBPM: 200,
    baseBPM: 150,
    startBPM: 145,
    labelImage: 'label.png',
    phase: 1,
    unlock: 1,
    songId: 123,
    moviePath: 'movie.lrx',
    endTick: 9600,
    barTicks: [0, 1920],
    bga: [
      {
        slot: 0,
        tick: 480,
        endTick: 960,
        image: 1,
        key: '01',
        chain: true,
        src: [0, 0, 64, 64],
        dst: [1, 2, 3, 4],
        color: [255, 1, 2, 3],
        blend: 1,
        rotation: 90,
        center: 5,
        accel: 1,
      },
    ],
  },
  preservation: {
    bms: {
      sourceLines: [{ kind: 'directive', command: 'ENDIF', value: '1' }],
      objectLines: [{ measure: 1, channel: '11', events: [event], measureLength: 2 }],
    },
    bmson: {
      lines: [0, 960],
      bpmEvents: [{ y: 960, bpm: 180, extraFields: { vendor: 1 } }],
      stopEvents: [{ y: 960, duration: 240, extraFields: { vendor: 1 } }],
      scrollEvents: [{ y: 960, rate: 2, extraFields: { vendor: 1 } }],
      soundChannels: [
        {
          name: 'a.wav',
          notes: [{ x: 1, y: 960, l: 240, c: true, up: true, t: 2, extraFields: { vendor: 1 } }],
          extraFields: { vendor: 1 },
        },
      ],
    },
  },
};

type Path = readonly string[];

/** The path of every value of the chart that is no object or list. */
function leavesOf(value: unknown, path: Path = []): Path[] {
  if (typeof value !== 'object' || value === null) return [path];
  return Object.entries(value).flatMap(([key, child]) => leavesOf(child, [...path, key]));
}

function valueAt(value: unknown, path: Path): unknown {
  return path.reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], value);
}

/** A copy of the fixture that shares no part with another place in it. */
function everyField(): BeMusicJSON {
  return JSON.parse(JSON.stringify(EVERY_FIELD)) as BeMusicJSON;
}

/** The fixture with the value at `path` changed to another of its type. */
function changedAt(path: Path): BeMusicJSON {
  const chart = everyField();
  const parent = valueAt(chart, path.slice(0, -1)) as Record<string, unknown>;
  const key = path.at(-1)!;
  const value = parent[key];
  parent[key] = typeof value === 'number' ? value + 1 : typeof value === 'boolean' ? !value : `z${String(value)}`;
  return chart;
}

/** The first part of each path that is among `names`, or else the whole path. */
function grouped(paths: readonly Path[], names: readonly string[]): string[] {
  const groups = paths.map((path) => path.join('.')).map((path) => names.find((name) => path.startsWith(name)) ?? path);
  return [...new Set(groups)];
}

describe('every field of a chart', () => {
  test('is copied by cloneJSON, and no part of the copy is shared', () => {
    const chart = everyField();
    const copy = cloneJSON(chart);
    expect(copy).toStrictEqual(EVERY_FIELD);
    const objectsOf = (value: unknown): object[] =>
      typeof value === 'object' && value !== null ? [value, ...Object.values(value).flatMap(objectsOf)] : [];
    const originals = new Set(objectsOf(chart));
    expect(objectsOf(copy).filter((object) => originals.has(object))).toEqual([]);
  });

  test('is read from Be-Music JSON, except the warnings about the file it was made from', () => {
    const read = parseChart(JSON.stringify(EVERY_FIELD), 'chart.json');
    const lost = leavesOf(EVERY_FIELD).filter((path) => valueAt(read, path) !== valueAt(EVERY_FIELD, path));
    expect(grouped(lost, ['diagnostics'])).toEqual(['diagnostics']);
  });

  test.each([
    { format: 'BMS', isEquivalent: areBMSChartsEquivalent, otherText: 'preservation.bmson' },
    { format: 'bmson', isEquivalent: areBmsonChartsEquivalent, otherText: 'preservation.bms.' },
  ])('counts when a chart is compared with the $format text it was read from', ({ isEquivalent, otherText }) => {
    expect(isEquivalent(everyField(), everyField())).toBe(true);
    const unnoticed = leavesOf(EVERY_FIELD).filter((path) => isEquivalent(everyField(), changedAt(path)));
    expect(grouped(unnoticed, ['diagnostics', otherText]).sort()).toEqual(
      [
        // What the chart was read as, and the warnings about it.
        'format',
        'sourceFormat',
        'diagnostics',
        // The numbers of lines.
        'measures.0.bmsLineOrder',
        'events.0.bmsLineOrder',
        'bms.controlFlow.2.bmsLineOrder',
        'bms.controlFlow.2.events.0.bmsLineOrder',
        ...(otherText === 'preservation.bmson' ? ['preservation.bms.objectLines.0.events.0.bmsLineOrder'] : []),
        // The last of `bms.options`, which counts.
        'bms.option',
        // The bytes of the file.
        'bms.wavNameBytePrefixes.a.wav',
        // The text of the other format.
        otherText,
      ].sort(),
    );
  });
});

describe('every field a chart can have', () => {
  /** Charts whose text no longer is the one they were read from, with an object for most of the definitions. */
  const SOURCES = {
    BMS: () => {
      const text = [
        '#TITLE T',
        '#BPM 150',
        '#WAV01 c.wav',
        '#WAV02 d.wav',
        '#BMP01 c.png',
        '#00204:01',
        '#00212:0302',
        '#00253:0101',
        '#00214:0104',
        '#00215:0105',
        '#00218:0106',
        '#00208:01',
        '#00209:01',
        '#002SC:01',
        '#002SP:01',
      ].join('\n');
      const chart = parseChart(text, 'chart.bms');
      chart.metadata.title = 'Edited';
      return chart;
    },
    bmson: () => {
      const text = JSON.stringify({
        version: '1.0.0+c',
        info: { title: 'T', init_bpm: 150, resolution: 480, mode_hint: 'beat-7k' },
        bga: { bga_header: [{ id: 1, name: 'c.png' }], bga_events: [{ y: 0, id: 1 }] },
        lines: [{ y: 0 }, { y: 1920 }],
        sound_channels: [{ name: 'c.wav', notes: [{ x: 2, y: 480, l: 480, c: false }] }],
      });
      const chart = parseChart(text, 'chart.bmson');
      chart.metadata.title = 'Edited';
      chart.bmson.info.title = 'Edited';
      return chart;
    },
    LRX: () => {
      const lrs = [
        '<?xml version="1.0"?><lrs><information rank="2" total="300"/><sound id="0" filename="c.wav"/>',
        '<n c="301" s="0" p="150"/><n c="2" s="2400" e="3000" p="0"/></lrs>',
      ];
      return parseLRX({ lrs: lrs.join('\n') });
    },
  };

  const noteOf = ({ events }: BeMusicJSON): BeMusicEvent => events.find(({ channel }) => /^1[12]$/u.test(channel))!;

  const PARTS: Record<string, (chart: BeMusicJSON) => object> = {
    metadata: (chart) => chart.metadata,
    resources: (chart) => chart.resources,
    bms: (chart) => chart.bms,
    bmson: (chart) => chart.bmson,
    'bmson.info': (chart) => chart.bmson.info,
    'bmson.bga': (chart) => chart.bmson.bga,
    lrx: (chart) => (chart.lrx ??= {}),
    event: (chart) => noteOf(chart),
    'event.bmson': (chart) => (noteOf(chart).bmson ??= {}),
    'event.lrx': (chart) => (noteOf(chart).lrx ??= {}),
  };

  /** The fields that, set in the chart, change neither the text it is written as nor what is reported. */
  function silentFields(source: () => BeMusicJSON, parts: readonly string[], format: 'BMS' | 'bmson'): string[] {
    const write = (edit?: (chart: BeMusicJSON) => void): string => {
      const chart = source();
      edit?.(chart);
      const reports: ChartExportDiagnostic[] = [];
      const options = { onDiagnostic: (report: ChartExportDiagnostic) => void reports.push(report) };
      const text = format === 'BMS' ? stringifyBMS(chart, options) : stringifyBmson(chart, options);
      return JSON.stringify([text, reports]);
    };
    const before = write();
    return parts.flatMap((part) => {
      const fields = PARTS[part]!(everyField()) as Record<string, unknown>;
      const isSilent = (key: string): boolean => {
        try {
          return write((chart) => Object.assign(PARTS[part]!(chart), { [key]: fields[key] })) === before;
        } catch (error) {
          expect(error).toBeInstanceOf(RangeError);
          return false;
        }
      };
      return Object.keys(fields)
        .filter(isSilent)
        .map((key) => `${part}.${key}`);
    });
  }

  const BMS_FIELDS = ['metadata', 'resources', 'bms', 'event'];
  const BMSON_FIELDS = ['metadata', 'resources', 'bmson', 'bmson.info', 'bmson.bga', 'event.bmson'];
  const LRX_FIELDS = ['lrx', 'event.lrx'];
  /** What says nothing of the chart itself: worked out from another field, or taken from the file it was read from. */
  const BMS_INTERNAL = [
    'bms.conditionalReversals',
    'bms.optionHeadersInControlFlow',
    'bms.exWAVOverridden',
    'bms.wavNameBytePrefixes',
    'event.bmsLineOrder',
  ];
  const LRX_SILENT = [
    // The file the BGA was read from.
    'lrx.moviePath',
    // Where the measures start, which the measure lengths say too.
    'lrx.barTicks',
    // The lane of the note says it: one that does no damage is background sound. plugout does nothing with the others.
    'event.lrx.damage',
    'event.lrx.reverse',
    'event.lrx.recover',
  ];

  test.each<{
    source: keyof typeof SOURCES;
    format: 'BMS' | 'bmson';
    parts: readonly string[];
    silent: readonly string[];
  }>([
    {
      source: 'BMS',
      format: 'BMS',
      parts: BMS_FIELDS,
      silent: [
        ...BMS_INTERNAL,
        // The name of the file says both: `.pms` and `.bmd`.
        'bms.channel26Role',
        'bms.bmd',
      ],
    },
    {
      source: 'BMS',
      format: 'bmson',
      parts: BMS_FIELDS,
      silent: [
        ...BMS_INTERNAL,
        // How the BMS text is written.
        'bms.charset',
        'bms.base',
        // The way `5x` / `6x` objects make long notes; each note has its length. `1` is the default.
        'bms.lnType',
        // The lanes say it, or the report on the play mode where they do not.
        'bms.player',
        'bms.channel26Role',
        // Reported with the objects that use them.
        'bms.exRank',
        'bms.speed',
        'bms.argb',
        'bms.poorBGA',
        // Reported with the synthesizer sounds such a chart defines.
        'bms.bmd',
      ],
    },
    {
      source: 'bmson',
      format: 'BMS',
      parts: BMSON_FIELDS,
      silent: [
        'bmson.channelKinds',
        'bmson.version',
        // The lanes say it, or the report on the play mode where they do not.
        'bmson.info.modeHint',
        // The default.
        'bmson.info.totalUnit',
        // Of a mine, of an object in a branch, and of the sound of a FREE ZONE.
        'event.bmson.damage',
        'event.bmson.conditional',
        'event.bmson.freeZoneSound',
      ],
    },
    { source: 'bmson', format: 'bmson', parts: BMSON_FIELDS, silent: [] },
    { source: 'LRX', format: 'BMS', parts: LRX_FIELDS, silent: LRX_SILENT },
    { source: 'LRX', format: 'bmson', parts: LRX_FIELDS, silent: LRX_SILENT },
  ])('of $source is written as $format or reported', ({ source, format, parts, silent }) => {
    expect(silentFields(SOURCES[source], parts, format).sort()).toEqual([...silent].sort());
  });
});

describe('objects on every channel there can be', () => {
  const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = Array.from(DIGITS);
  const CHANNELS = digits.flatMap((high) => digits.map((low) => high + low)).filter((name) => name !== '02');
  const notesOf = (chart: BeMusicJSON): string =>
    `${resolveChart(chart).notes.length} notes, ${resolveChartPlayVariant(chart)} KEY`;
  const objectsOf = ({ events, bmson: { bga } }: BeMusicJSON): number =>
    events.length + bga.events.length + bga.layerEvents.length + bga.poorEvents.length;

  test('are the same notes in bmson as in BMS, or their loss is reported', () => {
    const silent: string[] = [];
    for (const channel of CHANNELS) {
      const text = ['#BPM 150', '#WAV01 a.wav', '#BMP01 a.png', '#BPM01 180', '#STOP01 48', '#SCROLL01 2'];
      const chart = parseBMS([...text, '#00211:01', '#00218:01', `#001${channel}:01`].join('\n'));
      const reported: string[] = [];
      const output = parseBmson(stringifyBmson(chart, { onDiagnostic: ({ code }) => reported.push(code) }));
      const isSame = notesOf(chart) === notesOf(output) && objectsOf(chart) <= objectsOf(output);
      if (!isSame && reported.length === 0) silent.push(channel);
    }
    expect(silent).toEqual([]);
  });

  test('on a channel no format defines are sounds in the background, as they are when BMS plays them', () => {
    const chart = parseBMS(['#BPM 150', '#WAV01 a.wav', '#00111:01', '#00116:01', '#0017A:01', '#001AA:01'].join('\n'));
    const document = JSON.parse(stringifyBmson(chart)) as {
      info: { mode_hint: string };
      sound_channels: Array<{ notes: Array<{ x: number }> }>;
    };
    expect(document.info.mode_hint).toBe('beat-5k');
    expect(document.sound_channels.flatMap(({ notes }) => notes.map(({ x }) => x)).sort((a, b) => a - b)).toEqual([
      0, 0, 1, 8,
    ]);
  });

  test('on a lane the keyboard of the play mode does not have are reported', () => {
    const chart = parseBMS(['#BPM 150', '#WAV01 a.wav', '#00111:01', '#0011A:01', '#0011Z:01'].join('\n'));
    const reported: ChartExportDiagnostic[] = [];
    stringifyBmson(chart, { onDiagnostic: (diagnostic) => void reported.push(diagnostic) });
    expect(reported.map(({ code }) => code)).toEqual(['play-mode']);
    expect(reported[0]!.message).toMatch(/^1 note\(s\) on lanes mode_hint keyboard-24k has no key for/u);
  });
});
