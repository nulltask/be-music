/**
 * The chart the size-dependent cases measure: as large as a real one, but made up by a fixed pattern, so it is the same
 * on every machine and no real chart is committed. {@link LARGE_BMS_TEXT} and {@link LARGE_BMSON_TEXT} hold the same
 * objects; `chart-fixtures.test.ts` holds them to the counts below.
 */
export const LARGE_CHART_SIZE = {
  measures: 100,
  /** Judged notes outside `#RANDOM`, a long note counting once: 20 in each measure. */
  notes: 2000,
  /** Of them, long notes: 200 on the `5x` channels and, in the BMS chart, 100 ended by `#LNOBJ`. */
  longNotes: 300,
  mines: 80,
  invisibleNotes: 200,
  bgmObjects: 1600,
  samples: 700,
  images: 50,
  /** `#RANDOM` blocks, each with two branches of 8 objects. */
  randomBlocks: 8,
} as const;

/** 7 KEYS and the scratch, left to right as bmson numbers them (`x` 1..7, then 8). */
const KEY_LANES = ['1', '2', '3', '4', '5', '8', '9'] as const;
const SCRATCH_LANE = '6';
/** Every object is written on a grid of sixteenths. */
const CELLS = 16;
const PULSES_PER_BEAT = 240;
const LNOBJ_ID = 'ZZ';
const TEMPOS = [165, 170, 82.5, 330, 160, 175.5, 40, 160.25] as const;

type ChartObjectKind = 'note' | 'long' | 'lnobj' | 'mine' | 'invisible' | 'bgm';

interface ChartObject {
  kind: ChartObjectKind;
  /** From 1: measure 0 is left empty, as charts leave it. */
  measure: number;
  cell: number;
  /** The BMS lane digit; none on a BGM object. */
  lane?: string;
  /** Tells apart the BGM lines of one measure. */
  line?: number;
  /** Index of the sample, 0 to 699. */
  sample: number;
  /** A long note's length in cells. It ends in its own measure. */
  length?: number;
}

function createLargeChartObjects(): ChartObject[] {
  const objects: ChartObject[] = [];
  let used = 0;
  const add = (object: Omit<ChartObject, 'sample'>): void => {
    objects.push({ ...object, sample: used % LARGE_CHART_SIZE.samples });
    used += 1;
  };
  for (let measure = 1; measure <= LARGE_CHART_SIZE.measures; measure += 1) {
    const longLane = measure % KEY_LANES.length;
    const lnobjLane = (measure + 3) % KEY_LANES.length;
    for (const [index, lane] of KEY_LANES.entries()) {
      if (index === longLane) {
        add({ kind: 'long', measure, lane, cell: 0, length: 6 });
        add({ kind: 'long', measure, lane, cell: 8, length: 4 });
      } else if (index === lnobjLane) {
        add({ kind: 'note', measure, lane, cell: 0 });
        add({ kind: 'lnobj', measure, lane, cell: 4, length: 8 });
      } else {
        // 5 and 16 have no common factor, so three cells of the sixteen pass on every lane.
        for (let cell = 0; cell < CELLS; cell += 1) {
          if ((cell * 5 + index * 3 + measure) % CELLS < 3) add({ kind: 'note', measure, lane, cell });
        }
      }
    }
    add({ kind: 'note', measure, lane: SCRATCH_LANE, cell: (measure * 4) % CELLS });
    // Mines and invisible notes go on the long note's lane, in the cells its two notes leave free.
    const freeLane = KEY_LANES[longLane]!;
    if (measure % 5 === 0) {
      for (const cell of [7, 13, 14, 15]) add({ kind: 'mine', measure, lane: freeLane, cell });
    } else if (measure % 5 <= 2) {
      for (const cell of [7, 13, 14, 15]) add({ kind: 'invisible', measure, lane: freeLane, cell });
    }
    if (measure % 10 === 3) {
      for (const cell of [1, 3, 9, 11]) add({ kind: 'invisible', measure, lane: SCRATCH_LANE, cell });
    }
    for (let line = 0; line < 2; line += 1) {
      for (let cell = line; cell < CELLS; cell += 2) add({ kind: 'bgm', measure, line, cell });
    }
  }
  return objects;
}

function toBase36Id(value: number): string {
  return value.toString(36).toUpperCase().padStart(2, '0');
}

function sampleName(sample: number): string {
  return `sample_${String(sample + 1).padStart(3, '0')}.wav`;
}

/** An object line `#mmmcc:` with `values` in the cells they are keyed by and `00` in the others. */
function objectLine(measure: number, channel: string, values: ReadonlyMap<number, string>, cells = CELLS): string {
  const data = Array.from({ length: cells }, (_, cell) => values.get(cell) ?? '00').join('');
  return `#${String(measure).padStart(3, '0')}${channel}:${data}`;
}

/** The BMS channel of an object's lane: `1x` notes, `5x` long notes, `3x` invisible notes, `Dx` mines. */
function bmsChannel({ kind, lane }: ChartObject): string {
  if (kind === 'bgm') return '01';
  const side = kind === 'long' ? '5' : kind === 'invisible' ? '3' : kind === 'mine' ? 'D' : '1';
  return `${side}${lane}`;
}

function createLargeBMSText(objects: readonly ChartObject[]): string {
  const { measures, samples, images, randomBlocks } = LARGE_CHART_SIZE;
  const lines = new Map<string, { measure: number; channel: string; values: Map<number, string> }>();
  for (const object of objects) {
    const channel = bmsChannel(object);
    const key = `${object.measure}/${channel}/${object.line ?? 0}`;
    let line = lines.get(key);
    if (line === undefined) lines.set(key, (line = { measure: object.measure, channel, values: new Map() }));
    // A mine's value is its damage, not a sample.
    const value = object.kind === 'mine' ? '0A' : toBase36Id(object.sample + 1);
    line.values.set(object.cell, value);
    if (object.kind === 'long') line.values.set(object.cell + object.length!, value);
    if (object.kind === 'lnobj') line.values.set(object.cell + object.length!, LNOBJ_ID);
  }
  const text = [
    '#PLAYER 1',
    '#GENRE Benchmark',
    '#TITLE Tinybench Benchmark [ANOTHER]',
    '#ARTIST Be-Music Dev Team',
    '#BPM 160',
    '#PLAYLEVEL 12',
    '#DIFFICULTY 4',
    '#RANK 2',
    '#TOTAL 400',
    '#LNTYPE 1',
    `#LNOBJ ${LNOBJ_ID}`,
    '#STAGEFILE stage.bmp',
    '#OPTION 774:HI-SPEED_x0.77',
    '#CHANGEOPTION01 774:HI-SPEED_x1.00',
    '#TEXT00 "MISS"',
    '#TEXT01 "bench text"',
    ...Array.from({ length: samples }, (_, sample) => `#WAV${toBase36Id(sample + 1)} ${sampleName(sample)}`),
    ...Array.from({ length: images }, (_, image) => `#BMP${toBase36Id(image + 1)} image_${image + 1}.bmp`),
    ...TEMPOS.map((bpm, index) => `#BPM${toBase36Id(index + 1)} ${bpm}`),
    '#STOP01 48',
    '#STOP02 96',
    '#SCROLL01 1',
    '#SCROLL02 0.5',
    '#SPEED01 1',
    '#SPEED02 1.5',
  ];
  let next = 0;
  const sorted = [...lines.values()];
  for (let measure = 1; measure <= measures; measure += 1) {
    const at = (channel: string, id: number, cell = 0): string =>
      objectLine(measure, channel, new Map([[cell, toBase36Id(id)]]), 4);
    if (measure % 10 === 0) text.push(`#${String(measure).padStart(3, '0')}02:0.75`);
    if (measure % 4 === 0) text.push(at('08', ((measure / 4) % TEMPOS.length) + 1, 2));
    if (measure % 10 === 5)
      text.push(at('09', ((measure - 5) / 10) % 2 === 0 ? 1 : 2, 1), at('SP', (measure % 4) + 1 > 2 ? 2 : 1));
    if (measure % 10 === 7) text.push(objectLine(measure, '03', new Map([[1, 'A0']]), 2));
    if (measure % 5 === 1) text.push(at('SC', measure % 2 === 0 ? 2 : 1));
    if (measure % 2 === 0) text.push(at('04', ((measure / 2 - 1) % images) + 1));
    if (measure % 4 === 1) text.push(at('07', (((measure - 1) / 4) % images) + 1, 1));
    if (measure % 20 === 0) text.push(at('99', 1), at('A6', 1));
    for (; next < sorted.length && sorted[next]!.measure === measure; next += 1) {
      const { channel, values } = sorted[next]!;
      text.push(objectLine(measure, channel, values));
    }
  }
  // The blocks add to measures of their own, so no branch depends on another block's.
  for (let block = 0; block < randomBlocks; block += 1) {
    const measure = block * 12 + 6;
    const branch = (offset: number): string[] => [
      objectLine(measure, '01', new Map([0, 4, 8, 12].map((cell) => [cell + offset, toBase36Id(cell + block + 1)]))),
      objectLine(measure, `1${SCRATCH_LANE}`, new Map([1, 5, 9, 13].map((cell) => [cell + offset, '01']))),
    ];
    text.push('#RANDOM 2', '#IF 1', ...branch(0), '#ELSE', ...branch(2), '#ENDIF', '#ENDRANDOM');
  }
  return `${text.join('\r\n')}\r\n`;
}

function createLargeBmsonText(objects: readonly ChartObject[]): string {
  const { measures, samples, images } = LARGE_CHART_SIZE;
  const pulsesPerMeasure = PULSES_PER_BEAT * 4;
  const pulse = (measure: number, cell = 0): number => measure * pulsesPerMeasure + (cell * pulsesPerMeasure) / CELLS;
  const laneX = (lane: string): number =>
    lane === SCRATCH_LANE ? 8 : KEY_LANES.indexOf(lane as (typeof KEY_LANES)[number]) + 1;
  const channels = Array.from({ length: samples }, (_, sample) => ({
    name: sampleName(sample),
    notes: [] as Array<{ x: number; y: number; l: number; c: boolean }>,
  }));
  const hidden: Array<{ x: number; y: number }> = [];
  const mines: Array<{ x: number; y: number; damage: number }> = [];
  for (const { kind, measure, cell, lane, sample, length } of objects) {
    const y = pulse(measure, cell);
    const x = lane === undefined ? 0 : laneX(lane);
    if (kind === 'invisible') hidden.push({ x, y });
    else if (kind === 'mine') mines.push({ x, y, damage: 10 });
    else channels[sample]!.notes.push({ x, y, l: length === undefined ? 0 : pulse(0, length), c: false });
  }
  const everyMeasure = <T>(step: number, start: number, make: (measure: number, index: number) => T): T[] =>
    Array.from({ length: Math.floor((measures - start) / step) + 1 }, (_, index) => make(start + index * step, index));
  return JSON.stringify({
    version: '1.0.0',
    info: {
      title: 'Tinybench BMSON',
      artist: 'be-music',
      genre: 'Benchmark',
      init_bpm: 160,
      level: 12,
      mode_hint: 'beat-7k',
      resolution: PULSES_PER_BEAT,
      judge_rank: 100,
      total: 100,
    },
    lines: Array.from({ length: measures + 2 }, (_, measure) => ({ y: pulse(measure) })),
    bpm_events: everyMeasure(4, 4, (measure, index) => ({ y: pulse(measure, 8), bpm: TEMPOS[index % TEMPOS.length]! })),
    stop_events: everyMeasure(10, 5, (measure, index) => ({
      y: pulse(measure, 4),
      duration: index % 2 === 0 ? 60 : 120,
    })),
    scroll_events: everyMeasure(5, 1, (measure, index) => ({ y: pulse(measure), rate: index % 2 === 0 ? 1 : 0.5 })),
    sound_channels: channels,
    key_channels: [{ name: 'hidden.wav', notes: hidden }],
    mine_channels: [{ name: 'mine.wav', notes: mines }],
    bga: {
      bga_header: Array.from({ length: images }, (_, image) => ({ id: image + 1, name: `image_${image + 1}.bmp` })),
      bga_events: everyMeasure(2, 2, (measure, index) => ({ y: pulse(measure), id: (index % images) + 1 })),
      layer_events: everyMeasure(4, 1, (measure, index) => ({ y: pulse(measure, 4), id: (index % images) + 1 })),
      poor_events: [],
    },
  });
}

const LARGE_CHART_OBJECTS = createLargeChartObjects();
export const LARGE_BMS_TEXT = createLargeBMSText(LARGE_CHART_OBJECTS);
export const LARGE_BMSON_TEXT = createLargeBmsonText(LARGE_CHART_OBJECTS);
