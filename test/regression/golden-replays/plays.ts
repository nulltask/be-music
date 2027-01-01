import type { BeMusicJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import type { PlayerOptions } from '@be-music/player-engine';
import {
  buildNonstopCourseReplay,
  prepareNonstopCourse,
  type PreparedNonstopCourse,
} from '@be-music/player-engine/course';
import type { BeMusicReplay, NonstopCourseReplay, ReplayInputEvent } from '@be-music/player-engine/replay';
import { ENGINE_REPLAY_SPEED, replayEngine } from '../play-scenarios.ts';

/**
 * The plays the golden replays were recorded from. Once the replays are recorded the tests read the files alone, so a
 * change here reaches them only when they are recorded again.
 */

/** An object on a sixteenth of the chart's second `at`: every chart is at 240 BPM, a measure a second. */
type ChartObject = readonly [at: number, channel: string, value?: string];

/** A key down at `downUs` and up at `upUs`. Another `source` is another key of the lane. */
interface Press {
  channel: string;
  downUs: number;
  upUs: number;
  source?: number;
}

export interface GoldenPlay {
  chart: BeMusicJSON;
  presses: readonly Press[];
  options?: PlayerOptions;
}

const SECOND = 1_000_000;
const TAP_US = 40_000;
const KEYS = ['11', '12', '13', '14', '15', '18', '19'] as const;
const SCRATCH = '16';

const HEADERS = ['#PLAYER 1', '#BPM 240', '#RANK 2', '#WAV01 a.wav'];

function writeChart(objects: readonly ChartObject[], headers: readonly string[]): BeMusicJSON {
  const rows = new Map<string, string[]>();
  for (const [at, channel, value = '01'] of objects) {
    const name = `#${String(Math.floor(at)).padStart(3, '0')}${channel}`;
    const cells = rows.get(name) ?? Array.from({ length: 16 }, () => '00');
    cells[Math.round((at % 1) * 16)] = value;
    rows.set(name, cells);
  }
  const lines = [...rows].map(([name, cells]) => `${name}:${cells.join('')}`);
  return parseChart([...HEADERS, ...headers, ...lines].join('\n'), 'bms');
}

const tap = (channel: string, at: number, offsetUs = 0): Press => {
  const downUs = Math.round(at * SECOND) + offsetUs;
  return { channel, downUs, upUs: downUs + TAP_US };
};

/** A play that clears: taps on every lane and LNs, most of them on time, with a BAD and a miss. */
function normalPlay(): GoldenPlay {
  const lanes = [...KEYS, SCRATCH];
  const offsetsUs = [0, 8_000, -8_000, 20_000, -20_000, 35_000, 0, 12_000, -60_000, 4_000];
  const objects: ChartObject[] = [];
  const presses: Press[] = [];
  for (let index = 0; index < 56; index += 1) {
    const at = 1 + index / 4;
    const channel = lanes[(index * 3) % lanes.length]!;
    objects.push([at, channel]);
    if (index === 30) continue;
    presses.push(tap(channel, at, index === 20 ? 180_000 : offsetsUs[index % offsetsUs.length]));
  }
  for (const [index, channel] of KEYS.entries()) {
    const at = 17 + index / 2;
    objects.push([at, channel], [at + 1, channel, 'ZZ']);
    presses.push({ channel, downUs: at * SECOND, upUs: (at + 1) * SECOND + offsetsUs[index]! });
  }
  return { chart: writeChart(objects, ['#TOTAL 300', '#LNOBJ ZZ']), presses };
}

/**
 * Where a press or a release goes from one judgment to the next under one of the rulesets, at `#RANK 2`. The plays below
 * press on each of them and a millisecond past it, early and late.
 */
const PRESS_EDGES_US = [
  15_000, 16_667, 18_000, 33_333, 40_000, 45_000, 100_000, 112_500, 116_667, 150_000, 165_000, 200_000, 210_000,
  250_000, 500_000, 999_999,
];
const RELEASE_EDGES_US = [90_000, 100_000, 120_000, 150_000, 165_000, 200_000, 210_000, 220_000, 280_000];

const aroundEdges = (edges: readonly number[]): number[] => [
  0,
  ...edges.flatMap((edge) => [edge, edge + 1_000, -edge, -edge - 1_000]),
];

/** Taps pressed on both sides of every edge of the windows. */
function pressTiming(): GoldenPlay {
  const objects: ChartObject[] = [];
  const presses: Press[] = [];
  aroundEdges(PRESS_EDGES_US).forEach((offsetUs, index) => {
    const channel = KEYS[index % KEYS.length]!;
    // A press a second off its note stays closer to it than to the lane's next one.
    const at = 2 + 3 * Math.floor(index / KEYS.length);
    objects.push([at, channel]);
    presses.push(tap(channel, at, offsetUs));
  });
  return { chart: writeChart(objects, ['#TOTAL 300']), presses };
}

/** Long notes of every kind, let go on both sides of every edge of their windows, and with heads hit late or missed. */
function longNotes(): GoldenPlay {
  const kinds = [
    ['11', 'ZZ'], // LN
    ['12', 'ZY'], // CN
    ['13', 'ZX'], // HCN
    ['14', 'ZW'], // HLN
    [SCRATCH, 'ZY'], // A back-spin scratch
  ] as const;
  const objects: ChartObject[] = [];
  const presses: Press[] = [];
  for (const [channel, end] of kinds) {
    let at = 1;
    const hold = (...holds: ReadonlyArray<readonly [down: number, up: number, source?: number]>): void => {
      objects.push([at, channel], [at + 1, channel, end]);
      for (const [down, up, source] of holds) {
        const startUs = at * SECOND;
        presses.push({
          channel,
          downUs: startUs + down,
          upUs: startUs + up,
          ...(source !== undefined ? { source } : {}),
        });
      }
      at += 3;
    };
    for (const offsetUs of aroundEdges(RELEASE_EDGES_US)) hold([0, SECOND + offsetUs]);
    hold(); // Missed.
    hold([150_000, SECOND]); // The head late.
    hold([-150_000, SECOND]); // The head early.
    hold([400_000, SECOND]); // Caught on the way.
    hold([0, 300_000], [500_000, SECOND]); // Let go and caught again.
    hold([0, SECOND + 1], [SECOND + 2, SECOND + TAP_US, 1]); // Ended by the lane's other key, as a scratch is.
    hold([0, SECOND + 400_000]); // Held on.
  }
  const headers = ['#TOTAL 300', '#LNOBJ ZZ', '#CNOBJ ZY', '#HCNOBJ ZX', '#HLNOBJ ZW'];
  return { chart: writeChart(objects, headers), presses };
}

/** Every judgment, presses that judge nothing, and mines pressed, held across and let by. No gauge stays at an end. */
function minesAndEmptyPoors(): GoldenPlay {
  const objects: ChartObject[] = [];
  const presses: Press[] = [];
  const note = (at: number, channel: string, ...offsetsUs: readonly number[]): void => {
    objects.push([at, channel]);
    for (const offsetUs of offsetsUs) presses.push(tap(channel, at, offsetUs));
  };
  const mine = (at: number, channel: string, value: string, downUs?: number, upUs?: number): void => {
    objects.push([at, `D${channel[1]}`, value]);
    if (downUs !== undefined && upUs !== undefined)
      presses.push({ channel, downUs: at * SECOND + downUs, upUs: at * SECOND + upUs });
  };
  // The survival gauges start full: the empty POORs come first, so that the gains show.
  note(2, '11', -600_000, -300_000, 0);
  note(3, '12', 0, 100_000);
  note(4, '13', 25_000);
  note(5, '14', -80_000);
  note(5, '15', 0);
  mine(6, '11', '05', 0, TAP_US);
  mine(6, '12', '0A', -200_000, 200_000);
  mine(6, '13', '0A', -100_000, -60_000);
  mine(6, '14', '0A');
  mine(6, SCRATCH, '05', -10_000, TAP_US);
  note(8, '11', 180_000);
  note(9, '12');
  note(10, SCRATCH, 0);
  note(11, '18', -180_000);
  for (let index = 0; index < 12; index += 1)
    note(12 + index / 2, KEYS[index % KEYS.length]!, index % 3 === 0 ? 30_000 : 0);
  // Nothing is left on the lane.
  presses.push(tap('19', 21));
  note(22, '11', 0);
  return { chart: writeChart(objects, ['#TOTAL 100']), presses };
}

/** HARD, with every note after the first ones missed: the play ends where the gauge empties. */
function gaugeFailure(): GoldenPlay {
  const objects: ChartObject[] = [];
  const presses: Press[] = [];
  for (let index = 0; index < 40; index += 1) {
    const at = 1 + index / 4;
    const channel = KEYS[index % KEYS.length]!;
    objects.push([at, channel]);
    if (index < 4) presses.push(tap(channel, at));
  }
  return {
    chart: writeChart(objects, ['#TOTAL 300']),
    presses,
    options: { gauge: 'HARD', gaugeAutoShift: 'NONE', endOnFailure: true },
  };
}

/** The plays by the name of their file in `replays/`. */
export const GOLDEN_PLAYS: Readonly<Record<string, () => GoldenPlay>> = {
  'normal-play': normalPlay,
  'press-timing': pressTiming,
  'long-notes': longNotes,
  'mines-and-empty-poors': minesAndEmptyPoors,
  'gauge-failure': gaugeFailure,
};

function toInputs(presses: readonly Press[]): ReplayInputEvent[] {
  return presses
    .flatMap(({ channel, downUs, upUs, source = 0 }): ReplayInputEvent[] => [
      { timeUs: downUs, action: 'down', channels: [channel], source },
      { timeUs: upUs, action: 'up', channels: [channel], source },
    ])
    .sort((left, right) => left.timeUs - right.timeUs);
}

/** Plays `play` through the engine under LR2's rules and returns its replay, without what differs from run to run. */
export async function recordGoldenPlay({ chart, presses, options }: GoldenPlay): Promise<BeMusicReplay> {
  const inputs = toInputs(presses);
  const sources = [...new Set(inputs.map((input) => input.source))].sort((left, right) => left - right);
  const { replay } = await replayEngine(chart, {
    randomDraws: [],
    inputs,
    inputSources: sources.map((id) => ({ id, kind: 'key', device: 'keyboard', label: `key-${id}` })),
    speed: ENGINE_REPLAY_SPEED,
    play: options,
  });
  const { createdAt: _createdAt, recorder: _recorder, results: _results, ...stored } = replay;
  return stored;
}

/** The NONSTOP courses by the name of their file in `replays/`: one course, its stages placed in each of the two ways. */
export const GOLDEN_COURSES = {
  'nonstop-course': 'intended',
  'nonstop-course-lr2': 'lr2',
} as const;

type GoldenPlacement = (typeof GOLDEN_COURSES)[keyof typeof GOLDEN_COURSES];

/**
 * Five stages of different tempo, `#RANK`, TOTAL and long-note kind, one with a STOP, joined in different ways. Their
 * first and last notes are where the placement rules decide: half a measure from a bar line.
 */
export function stitchGoldenCourse(placement: GoldenPlacement): PreparedNonstopCourse {
  const stage = (title: string, headers: readonly string[], lines: readonly string[]) => ({
    chart: parseChart(
      ['#PLAYER 1', `#TITLE ${title}`, '#WAV01 a.wav', '#LNOBJ ZZ', ...headers, ...lines].join('\n'),
      'bms',
    ),
    facts: { title },
  });
  const result = prepareNonstopCourse(
    [
      stage(
        'A',
        ['#BPM 240', '#RANK 3', '#TOTAL 200'],
        ['#00111:0101', '#00213:0001', '#00312:01000100', '#00416:0001'],
      ),
      stage(
        'B',
        ['#BPM 180', '#RANK 1', '#TOTAL 300', '#LNMODE 2', '#STOP01 48'],
        ['#00311:0001', '#00414:010000ZZ', '#00409:01', '#00415:0101', '#00518:01'],
      ),
      stage(
        'C',
        ['#BPM 150', '#RANK 2', '#LNMODE 3'],
        ['#00213:00000001', '#00312:010000ZZ', '#00419:0101', '#00511:0001'],
      ),
      stage('D', ['#BPM 200', '#RANK 0', '#TOTAL 250'], ['#00212:0001', '#00315:0100ZZ00', '#00416:01000100']),
      stage('E', ['#BPM 210', '#RANK 2'], ['#00318:0001', '#00411:01010101']),
    ],
    { constraints: [], connections: ['cut', 'fade-fit', 'blank1', 'blank2'], placement, title: 'Golden course' },
  );
  if (!result.ok) throw new Error(`The course is not stitched: ${result.reason}`);
  return result.course;
}

/** The options a stitched course is played with. */
export const goldenCourseOptions = ({ map }: PreparedNonstopCourse): PlayerOptions => ({
  course: { kind: 'nonstop' },
  stageRanks: map.stageRanks,
});

/** The replay of the course, played with every press a little off and one note in five missed. */
export async function recordGoldenCourse(placement: GoldenPlacement): Promise<NonstopCourseReplay> {
  const course = stitchGoldenCourse(placement);
  const options = goldenCourseOptions(course);
  const { chart } = await recordGoldenPlay({ chart: course.chart, presses: [], options });
  const presses = chart.notes.flatMap((note, index): Press[] => {
    if (index % 5 === 4) return [];
    const downUs = note.timeUs + ((index * 13) % 90) * 1_000 - 45_000;
    return [{ channel: note.channel, downUs, upUs: note.endTimeUs ?? downUs + TAP_US }];
  });
  const replay = await recordGoldenPlay({ chart: course.chart, presses, options });
  const { results: _results, ...stored } = buildNonstopCourseReplay(
    { name: 'Golden course', kind: 'nonstop', constraints: [], trophies: [], release: true },
    course,
    replay,
  );
  return stored;
}
