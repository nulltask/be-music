/**
 * Every field of a chart, with what becomes of the fingerprint when the field changes. The fingerprint names what it reads,
 * so a field it does not know changes nothing, and two charts that play differently get one fingerprint without a word.
 *
 * A new field fails the type check here until it has a row. Say `read` when the field changes what a player plays or sees
 * in the lanes, and `ignored` otherwise (`docs/fingerprint-spec.md`, "What is included"), with a line or a value that
 * sets it. The tests check the row against the fingerprint.
 */
import { describe, expect, test } from 'vite-plus/test';
import type {
  BeMusicEvent,
  BeMusicJSON,
  BeMusicMetadata,
  BmsonEventExtensions,
  BmsonExtensions,
  BmsonInfoExtensions,
  BMSExtensions,
  BMSResources,
  LRXEventExtensions,
  LRXExtensions,
  PreparedChart,
  PreparedEvent,
} from '@be-music/chart-source';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseBMS, parseBmson } from '../../chart-parser/src/index.ts';
import { isSampleTriggerChannel } from './channels.ts';
import { bucketOfChannel } from './fingerprint-items.ts';
import { computeChartFingerprint, computePlayFingerprint } from './index.ts';

/**
 * How the row sets its field: a line of a BMS file, a value, or a change to the chart. `given` is what the chart needs for
 * the field to say anything, and is there before the change, too.
 */
type Setting<Value> =
  | { readonly line: string; readonly given?: string }
  | { readonly value: NonNullable<Value> }
  | { readonly change: (chart: BeMusicJSON) => void; readonly given?: (chart: BeMusicJSON) => void };
type Row<Value> = Setting<Value> & { readonly fate: 'read' | 'ignored' };
type Rows<Source> = { readonly [Key in keyof Required<Source>]: Row<Source[Key]> };

const read = <Value>(setting: Setting<Value>): Row<Value> => ({ ...setting, fate: 'read' });
const ignored = <Value>(setting: Setting<Value>): Row<Value> => ({ ...setting, fate: 'ignored' });

const BMS_LINES = [
  '#PLAYER 1',
  '#TITLE Coverage',
  '#BPM 150',
  '#BPM01 200',
  '#STOP01 48',
  '#SCROLL01 0.5',
  '#SPEED01 1',
  '#SPEED02 1.5',
  '#EXRANK01 75',
  '#WAV01 a.wav',
  '#WAV02 b.wav',
  '#00111:01020102',
  '#00112:01020102',
  '#00118:0001',
  '#00219:000100ZZ',
  '#00251:01020102',
  '#002D3:10',
  '#00308:01',
  '#00309:0001',
  '#003SC:01',
  '#003SP:0102',
  '#003A0:01',
  '#00411:01',
];
const BMS = BMS_LINES.join('\n');

const BMSON = JSON.stringify({
  version: '1.0.0',
  info: { title: 'coverage', init_bpm: 160, mode_hint: 'beat-7k', resolution: 240, judge_rank: 100 },
  lines: [{ y: 0 }, { y: 960 }, { y: 1920 }, { y: 2880 }],
  sound_channels: [
    {
      name: 'piano.wav',
      notes: [
        { x: 1, y: 960, l: 240, c: false },
        { x: 2, y: 1440, l: 0, c: false },
      ],
    },
  ],
  mine_channels: [{ name: 'mine.wav', notes: [{ x: 4, y: 1440, damage: 12 }] }],
});

/** An LRX chart of one long note and one normal note. */
function createLRX(): BeMusicJSON {
  const chart = createEmptyJSON('lrx');
  chart.lrx = {};
  chart.events = [
    { measure: 1, channel: '11', position: [0, 1], value: '01', lrx: { length: 480 } },
    { measure: 2, channel: '12', position: [0, 1], value: '02', lrx: {} },
  ];
  return chart;
}

/** The first object of `chart` on `channel`. */
function objectOn(chart: BeMusicJSON, channel: string): BeMusicEvent {
  return chart.events.find((event) => event.channel === channel)!;
}

const CONDITIONAL_BLOCK = { measure: 2, branches: [{ when: 'COMBO>10' }, { default: true as const }] };
const REVERSAL_PATH = { blocks: [{ branch: 0, defaultBranch: 1, timeUs: 1_000_000 }], reversalTimeUs: 2_000_000 };

/** The fields of the chart that other tables below go through one by one. */
type NestedField = 'metadata' | 'resources' | 'events' | 'bms' | 'bmson' | 'lrx' | 'prepared';

const CHART: Rows<Omit<BeMusicJSON, NestedField>> = {
  format: ignored({ value: 'be-music-json/9.9.9' as never }),
  // The judge rank and TOTAL of a bmson chart are read through other tables.
  sourceFormat: read({ value: 'bmson' }),
  diagnostics: ignored({ value: [] }),
  // Ids that differ in their case only name different resources, and which resource an object names is not included.
  idBase: ignored({ value: 62 }),
  measures: read({ line: '#00102:0.75' }),
  preservation: ignored({ change: (chart) => (chart.preservation.bms.sourceLines = []) }),
  editor: ignored({ value: { tool: { zoom: 2 } } }),
};

const METADATA: Rows<BeMusicMetadata> = {
  title: ignored({ line: '#TITLE Another' }),
  subtitle: ignored({ line: '#SUBTITLE [HYPER]' }),
  artist: ignored({ line: '#ARTIST someone' }),
  genre: ignored({ line: '#GENRE TRANCE' }),
  comment: ignored({ line: '#COMMENT hello' }),
  stageFile: ignored({ line: '#STAGEFILE stage.png' }),
  titleImage: ignored({ value: 'title.png' }),
  backBMP: ignored({ line: '#BACKBMP back.png' }),
  banner: ignored({ line: '#BANNER banner.png' }),
  preview: ignored({ line: '#PREVIEW preview.ogg' }),
  playLevel: ignored({ line: '#PLAYLEVEL 12' }),
  rank: read({ line: '#RANK 1' }),
  total: read({ line: '#TOTAL 300' }),
  lnMode: read({ line: '#LNMODE 3' }),
  difficulty: ignored({ line: '#DIFFICULTY 4' }),
  bpm: read({ line: '#BPM 160' }),
  extras: ignored({ line: '#UNKNOWNHEADER 1' }),
};

const RESOURCES: Rows<BMSResources> = {
  wav: ignored({ line: '#WAV01 other.wav' }),
  bmp: ignored({ line: '#BMP01 image.png' }),
  bpm: read({ line: '#BPM01 220' }),
  stop: read({ line: '#STOP01 96' }),
  scroll: read({ line: '#SCROLL01 2' }),
  speed: read({ line: '#SPEED02 3' }),
  exRank: read({ line: '#EXRANK01 50' }),
  text: ignored({ line: '#TEXT01 hello' }),
};

const BMS_FIELDS: Rows<BMSExtensions> = {
  controlFlow: read({
    value: [
      { kind: 'directive', command: 'RANDOM', value: '2' },
      { kind: 'directive', command: 'IF', value: '1' },
      { kind: 'header', command: 'TOTAL', value: '400' },
      { kind: 'directive', command: 'ENDIF' },
      { kind: 'directive', command: 'ENDRANDOM' },
    ],
  }),
  lnType: read({ line: '#LNTYPE 2' }),
  lnObjs: read({ line: '#LNOBJ ZZ' }),
  volWAV: ignored({ line: '#VOLWAV 80' }),
  defExRank: read({ line: '#DEFEXRANK 120' }),
  argb: ignored({ line: '#ARGB01 255,0,0,0' }),
  // `#PLAYER 3` is DP or 9 KEY. Lane 17 without the lanes of a 2P side is 9 KEY.
  player: read({ line: '#PLAYER 3', given: '#00117:01' }),
  pathWAV: ignored({ line: '#PATH_WAV sounds' }),
  baseBPM: read({ line: '#BASEBPM 100' }),
  stp: read({ line: '#STP 002.500 250' }),
  options: read({ line: '#OPTION charatbeatHDX:LONGMODE 1' }),
  optionHeadersInControlFlow: ignored({ value: true }),
  // Its operations change what a player may set as well: HI-SPEED and the looks of the notes.
  changeOption: ignored({ line: '#CHANGEOPTION01 HS:2' }),
  songText: ignored({ line: '#SONG01 hello' }),
  wavCmds: ignored({ line: '#WAVCMD 00 01 3C' }),
  wavLines: ignored({ value: [{ id: '01' }] }),
  exWAV: ignored({ line: '#EXWAV03 p 0 c.wav' }),
  exWAVOverridden: ignored({ value: ['01'] }),
  exBMP: ignored({ line: '#EXBMP01 255,0,0,0 image.png' }),
  bga: ignored({ line: '#BGA01 02 0 0 100 100 0 0' }),
  poorBGA: ignored({ line: '#POORBGA 1' }),
  swBGA: ignored({ line: '#SWBGA01 100:400:16:0:255,255,255,255 0102' }),
  videoFile: ignored({ line: '#VIDEOFILE movie.mpg' }),
  videoFPS: ignored({ line: '#VIDEOF/S 30' }),
  videoDelay: ignored({ line: '#VIDEODLY 10' }),
  videoColors: ignored({ line: '#VIDEOCOLORS 16' }),
  movie: ignored({ line: '#MOVIE movie.mpg' }),
  charFile: ignored({ line: '#CHARFILE chara.chp' }),
  midiFile: ignored({ line: '#MIDIFILE song.mid' }),
  materials: ignored({ line: '#MATERIALS files' }),
  divideProp: ignored({ line: '#DIVIDEPROP 960' }),
  charset: ignored({ line: '#CHARSET UTF-8' }),
  wavNameBytePrefixes: ignored({ value: { 'a.wav': '8140' } }),
  // The id of a mine is read in base 62 in such a chart, which is its damage.
  bmd: read({ value: true }),
  cnObjs: read({ line: '#CNOBJ ZZ' }),
  hcnObjs: read({ line: '#HCNOBJ ZZ' }),
  hlnObjs: read({ line: '#HLNOBJ ZZ' }),
  loadingFile: ignored({ line: '#LOADINGFILE loading.png' }),
  readyFile: ignored({ line: '#READYFILE ready.png' }),
  decideFile: ignored({ line: '#DECIDEFILE decide.wav' }),
  playStopFile: ignored({ line: '#PLAYSTOPFILE stop.wav' }),
  resultFile: ignored({ line: '#RESULTFILE result.wav' }),
  resultClearFile: ignored({ line: '#RESULTCLEARFILE clear.wav' }),
  resultFailFile: ignored({ line: '#RESULTFAILFILE fail.wav' }),
  resultFirstFile: ignored({ line: '#RESULTFIRSTFILE first.wav' }),
  songSoundMode: ignored({ line: '#SONGSOUNDMODE MIX' }),
  bgaOverflow: ignored({ line: '#BGAOVERFLOW 1' }),
  displayBPM: ignored({ line: '#DISPLAYBPM 200' }),
  targetHash: ignored({ line: `#TARGETHASH ${'0'.repeat(64)}` }),
  soundFont: ignored({ line: '#SOUNDFONT font.sf2' }),
  keyMode: read({ line: '#6K' }),
};

const BMSON_FIELDS: Rows<Omit<BmsonExtensions, 'info'>> = {
  extraFields: ignored({ value: { x_tool: 1 } }),
  channelExtraFields: ignored({ value: { '01': { x_tool: 1 } } }),
  channelKinds: ignored({ value: { '01': 'sound' } }),
  lineExtraFields: ignored({ value: { 0: { x_tool: 1 } } }),
  version: ignored({ value: '0.21' }),
  bga: ignored({ value: { header: [{ id: 1, name: 'a.png' }], events: [], layerEvents: [], poorEvents: [] } }),
  // Only `0`, no bar line at all, says something the measures do not.
  barLines: read({ value: 0 }),
  conditional: read({
    change: (chart) => {
      const event = { ...objectOn(chart, '11'), channel: '08', value: '01' };
      chart.resources.bpm['01'] = -100;
      chart.bmson.conditional = {
        blocks: [CONDITIONAL_BLOCK],
        events: [{ ...event, measure: 2, bmson: { conditional: { block: 0, branch: 0 } } }],
        wavKeys: [],
      };
    },
  }),
};

const BMSON_INFO: Rows<BmsonInfoExtensions> = {
  extraFields: ignored({ value: { x_tool: 1 } }),
  subartists: ignored({ value: ['illust:someone'] }),
  chartName: ignored({ value: 'ANOTHER' }),
  // The length of a long note is in pulses.
  resolution: read({ value: 480 }),
  modeHint: read({ value: 'keyboard-24k' }),
};

const LRX_FIELDS: Rows<LRXExtensions> = {
  laneType: read({ value: 4 }),
  category: ignored({ value: 3 }),
  bmsLevel: ignored({ value: 12 }),
  sequenceTitle: ignored({ value: 'HARD' }),
  sequenceArtist: ignored({ value: 'someone' }),
  movieArtist: ignored({ value: 'someone' }),
  minBPM: ignored({ value: 100 }),
  maxBPM: ignored({ value: 200 }),
  baseBPM: ignored({ value: 150 }),
  startBPM: ignored({ value: 150 }),
  labelImage: ignored({ value: 'label.png' }),
  phase: ignored({ value: 1 }),
  unlock: ignored({ value: 1 }),
  songId: ignored({ value: 1 }),
  moviePath: ignored({ value: 'movie.mp4' }),
  endTick: ignored({ value: 9_600 }),
  barTicks: ignored({ value: [0, 1_920] }),
  bga: ignored({ value: [{ slot: 0, tick: 0, image: 1, key: '01' }] }),
};

const PREPARED: Rows<PreparedChart> = {
  wavGain: ignored({ value: { '01': 0.5 } }),
  wavSourceFormat: ignored({ value: { '01': 'bmson' } }),
  wavSynthesis: ignored({ value: { '01': { definition: '', bpm: 120, voice: '' } } }),
  bmpSourceFormat: ignored({ value: { '01': 'bmson' } }),
  channel26Role: read({
    given: (chart) => chart.events.push({ measure: 1, channel: '26', position: [0, 1], value: '01' }),
    change: (chart) => (chart.prepared = { channel26Role: 'scratch' }),
  }),
  conditionalBlocks: ignored({ value: [CONDITIONAL_BLOCK] }),
  conditionalReversals: read({ value: [REVERSAL_PATH] }),
};

const EVENT: Rows<Omit<BeMusicEvent, 'bmson' | 'lrx' | 'prepared'>> = {
  measure: read({ change: (chart) => (objectOn(chart, '11').measure = 5) }),
  channel: read({ change: (chart) => (objectOn(chart, '11').channel = '13') }),
  position: read({ change: (chart) => (objectOn(chart, '11').position = [1, 16]) }),
  // The damage of a mine. That of a note names its sound.
  value: read({ change: (chart) => (objectOn(chart, 'D3').value = '0B') }),
  // Of two BPM changes at one position, the one of the later line counts.
  bmsLineOrder: read({
    given: (chart) => {
      const event = objectOn(chart, '08');
      event.bmsLineOrder = 2;
      chart.resources.bpm['02'] = 300;
      chart.events.push({ ...event, value: '02', bmsLineOrder: 1 });
    },
    change: (chart) => (objectOn(chart, '08').bmsLineOrder = 0),
  }),
  lr2LineOrder: ignored({ change: (chart) => (objectOn(chart, '11').lr2LineOrder = 3) }),
};

const onNote = (bmson: BmsonEventExtensions) => ({
  change: (chart: BeMusicJSON) => {
    const event = objectOn(chart, '11');
    event.bmson = { ...event.bmson, ...bmson };
  },
});
const BMSON_EVENT: Rows<BmsonEventExtensions> = {
  extraFields: ignored(onNote({ extraFields: { x_tool: 1 } })),
  up: read(onNote({ up: true })),
  l: read(onNote({ l: 480 })),
  c: ignored(onNote({ c: true })),
  t: read(onNote({ t: 3 })),
  damage: read({ change: (chart) => (objectOn(chart, 'D4').bmson = { damage: 50 }) }),
  recovery: read({
    given: (chart) => chart.events.push({ ...objectOn(chart, 'D4'), channel: 'F5', value: '05', bmson: {} }),
    change: (chart) => (objectOn(chart, 'F5').bmson = { recovery: 2.5 }),
  }),
  conditional: ignored(onNote({ conditional: { block: 0, branch: 0 } })),
  freeZoneSound: ignored(onNote({ freeZoneSound: true })),
};

const onLRXNote = (lrx: LRXEventExtensions) => ({
  change: (chart: BeMusicJSON) => {
    const event = objectOn(chart, '11');
    event.lrx = { ...event.lrx, ...lrx };
  },
});
const LRX_EVENT: Rows<LRXEventExtensions> = {
  length: read(onLRXNote({ length: 960 })),
  chain: ignored(onLRXNote({ chain: true })),
  lane: ignored(onLRXNote({ lane: '12' })),
  keyVolume: ignored(onLRXNote({ keyVolume: true })),
  volume: ignored(onLRXNote({ volume: 64 })),
  pan: ignored(onLRXNote({ pan: 0 })),
  frequency: ignored(onLRXNote({ frequency: 22_050 })),
  attackMs: ignored(onLRXNote({ attackMs: 10 })),
  releaseMs: ignored(onLRXNote({ releaseMs: 10 })),
  offsetMs: ignored(onLRXNote({ offsetMs: 10 })),
  lengthMs: ignored(onLRXNote({ lengthMs: 10 })),
  reverse: ignored(onLRXNote({ reverse: true })),
  damage: ignored(onLRXNote({ damage: 50 })),
  recover: ignored(onLRXNote({ recover: 50 })),
};

const onPrepared = (prepared: PreparedEvent) => ({
  change: (chart: BeMusicJSON) => {
    objectOn(chart, '51').prepared = prepared;
  },
});
const PREPARED_EVENT: Rows<PreparedEvent> = {
  conditional: ignored(onPrepared({ conditional: { block: 0, branch: 0 } })),
  sampleOffsetSeconds: ignored(onPrepared({ sampleOffsetSeconds: 1 })),
  sampleDurationSeconds: ignored(onPrepared({ sampleDurationSeconds: 1 })),
  lnMode: read(onPrepared({ lnMode: 3 })),
};

interface Table {
  readonly name: string;
  readonly rows: Readonly<Record<string, Row<unknown>>>;
  readonly create: () => BeMusicJSON;
  /** The object of the chart the fields are on. */
  readonly at: (chart: BeMusicJSON) => object;
}

const bms = () => parseBMS(BMS);
const bmson = () => parseBmson(BMSON);
const TABLES: readonly Table[] = [
  { name: 'chart', rows: CHART, create: bms, at: (chart) => chart },
  { name: 'metadata', rows: METADATA, create: bms, at: (chart) => chart.metadata },
  { name: 'resources', rows: RESOURCES, create: bms, at: (chart) => chart.resources },
  { name: 'bms', rows: BMS_FIELDS, create: bms, at: (chart) => chart.bms },
  { name: 'bmson', rows: BMSON_FIELDS, create: bmson, at: (chart) => chart.bmson },
  { name: 'bmson.info', rows: BMSON_INFO, create: bmson, at: (chart) => chart.bmson.info },
  { name: 'lrx', rows: LRX_FIELDS, create: createLRX, at: (chart) => chart.lrx! },
  { name: 'prepared', rows: PREPARED, create: bms, at: (chart) => (chart.prepared ??= {}) },
  { name: 'event', rows: EVENT, create: bms, at: (chart) => chart },
  { name: 'event.bmson', rows: BMSON_EVENT, create: bmson, at: (chart) => chart },
  { name: 'event.lrx', rows: LRX_EVENT, create: createLRX, at: (chart) => chart },
  { name: 'event.prepared', rows: PREPARED_EVENT, create: bms, at: (chart) => chart },
];

const NO_PATH = { chartPath: undefined };
const fingerprints = (chart: BeMusicJSON): readonly string[] => [
  computeChartFingerprint(chart, NO_PATH),
  computePlayFingerprint(chart, NO_PATH),
];

/** `table`'s chart before and after its field `key` is set as `row` says. */
function applyRow({ create, at }: Table, key: string, row: Row<unknown>): readonly [BeMusicJSON, BeMusicJSON] {
  if ('line' in row) {
    const given = `${BMS}\n${row.given ?? ''}`;
    return [parseBMS(given), parseBMS(`${given}\n${row.line}`)];
  }
  const [before, after] = [create(), create()];
  if ('value' in row) Object.assign(at(after), { [key]: row.value });
  else {
    for (const chart of [before, after]) row.given?.(chart);
    row.change(after);
  }
  return [before, after];
}

const ROWS = TABLES.flatMap((table) =>
  Object.entries(table.rows).map(([key, row]) => ({ field: `${table.name}.${key}`, fate: row.fate, table, key, row })),
);

describe('what the fingerprint makes of a field', () => {
  test.each(ROWS)('$field is $fate', ({ table, key, row }) => {
    const [before, after] = applyRow(table, key, row);
    expect(after).not.toEqual(before);
    if ('line' in row) expect(Reflect.get(table.at(after), key)).not.toEqual(Reflect.get(table.at(before), key));
    const [chart, play] = fingerprints(after);
    const [chartBefore, playBefore] = fingerprints(before);
    expect(chart !== chartBefore).toBe(row.fate === 'read');
    // A play fingerprint is taken of a chart whose control flow is resolved.
    if (key !== 'controlFlow') expect(play !== playBefore).toBe(row.fate === 'read');
  });

  test.each(
    ROWS.flatMap(({ field, fate, row }) => ('line' in row ? [{ field, fate, line: row.line, given: row.given }] : [])),
  )('$field is $fate in a branch, too', ({ fate, line, given = '' }) => {
    const branch = parseBMS([BMS, given, '#RANDOM 2', '#IF 1', line, '#ENDIF', '#ENDRANDOM'].join('\n'));
    const without = computeChartFingerprint(parseBMS(`${BMS}\n${given}`), NO_PATH);
    expect(computeChartFingerprint(branch, NO_PATH) !== without).toBe(fate === 'read');
  });
});

/** The channels that hold no sound, and that say nothing of what is played or seen in the lanes. */
const IGNORED_CHANNELS = [
  // The length of a measure, which the parser puts in `measures`.
  '02',
  // The BGA: its images, their opacity and colour, and what a press shows.
  ...'04 05 06 07 0A 0B 0C 0D 0E A1 A2 A3 A4 A5'.split(' '),
  // The volume of the BGM and of the keys, the text, and `#CHANGEOPTION`.
  ...'97 98 99 A6'.split(' '),
  // KaleidBeat's extra bar line, and its dummy objects on lanes 17 and 27, which take no part in the lane mode.
  'ST',
  ...'H I J K L M N O'.split(' ').map((high) => `${high}7`),
  // No format has a meaning for these.
  '00',
  ...'FGHIJKLMNOPQRSTUVWXYZ'.split('').map((low) => `0${low}`),
];

test('leaves out no channel but the ones known to say nothing of the lanes', () => {
  const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const channels = digits.flatMap((high) => digits.map((low) => `${high}${low}`));
  // A channel no one knows is a sound of the background. One that gets a meaning of its own stops being one.
  const leftOut = channels.filter(
    (channel) => bucketOfChannel(channel) === undefined && !isSampleTriggerChannel(channel),
  );
  expect(leftOut).toEqual([...IGNORED_CHANNELS].sort());
});
