import { createPlayFingerprintDocument, resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';
import { expect } from 'vite-plus/test';
import { prepareNonstopCourse } from '../../course/nonstop/pipeline.ts';
import { verifyReplayChart, type StitchedChart } from '../../replay/chart-verification.ts';
import { parseReplay, serializeReplay, simulateReplay, type BeMusicReplay } from '../../replay/index.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { writeOutBranches, type ConditionalRuleset } from './conditional.ts';
import { observePlay, type CharacterizationDriver, type CharacterizationPlay, type ScriptStep } from './harness.ts';

/**
 * Random plays from fixed seeds, and what every replay has to agree with: the result of the play it records, its own
 * file and the chart it was played on. A play that takes `#CONDITIONAL` branches is compared with the plain chart of
 * those branches as well, in what it judges and in the notes it draws.
 *
 * A block cannot change what is past, which that plain chart does not know: it has a FREE ZONE that was over before a
 * block with the end the branch gives it. Such a play is compared with the chart of the zone as it was played
 * (`writeOutPastZone`).
 */

/** What a random chart holds besides its taps. */
export type RandomChartPart =
  | 'long-notes'
  | 'mines'
  | 'potions'
  | 'stops'
  | 'negative-bpm'
  | 'zones'
  /** FREE ZONE notes that nothing judges (`17`), in the branches of the blocks too. */
  | 'plain-zones'
  /** Long notes that a `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` ends, on lane 13, some with a sound of their end. */
  | 'end-objects'
  /** Several sounds at one place of lane 14: taps, and long notes that start on one. */
  | 'stacked'
  /** Invisible notes, on lanes 13 and 15. */
  | 'invisible'
  /** Dummy taps, long notes, mines and potions, on lane 15. */
  | 'dummies'
  /** `#CONDITIONAL` blocks, whose branches hold the taps, long notes and mines of lanes 14 and 15. */
  | 'blocks'
  /** FREE ZONEs with both ends in a branch, in one block or in both. */
  | 'zones-of-blocks'
  /** A FREE ZONE that starts in a branch of the first block and ends in a branch of the second. */
  | 'zone-across-blocks'
  /** A FREE ZONE ahead of a block that lasts a beat and is over by then, for which branches of the block have an end. */
  | 'zone-before-block'
  /** Tempo changes and STOPs in the branches, which move the notes and blocks after them. */
  | 'tempo-of-blocks';

/** Who plays: a player who misses and presses at random, one who keeps off the keys ahead of a block, or AUTO. */
export type RandomPlayer = 'manual' | 'manual-off-blocks' | 'auto';

export interface RandomPlay {
  readonly lines: readonly string[];
  readonly script: ScriptStep[];
  readonly driver: CharacterizationDriver;
  /** The plain chart that has to give the same judgments, of the branches taken; absent for a player who tells nothing. */
  readonly writePlainChart?: (taken: readonly number[]) => readonly string[];
}

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Cells of 50 ms at BPM 240, where a measure lasts one second. */
const CELLS_PER_MEASURE = 20;
const MEASURES = 4;
const CELLS = CELLS_PER_MEASURE * MEASURES;
/** The cells of a FREE ZONE with both ends in a branch, and of one without an end, which lasts a beat. */
const ZONE_LENGTH = 6;
const BEAT = 5;
const HEADERS = [
  '#PLAYER 1',
  '#BPM 240',
  '#LNTYPE 1',
  '#WAV01 a.wav',
  '#WAV03 b.wav',
  '#BPM02 -240',
  '#STOP01 48',
  '#STOP02 12',
];
const TEMPO_HEADERS = ['#BPM03 160', '#BPM04 360', '#BPM05 240', '#STOP03 24'];
const END_OBJECTS = { YX: '#CNOBJ', YY: '#HCNOBJ', YZ: '#HLNOBJ' };
const CONDITIONS = ['COMBO>=0', 'COMBO>=2', 'MISS>0', 'MISS<1', 'GAUGE>=50', 'GREAT>0', 'MAXCOMBO<4', 'POOR>=1'];

/** A list of objects by cell and channel, from measure 1 on, written a line per measure and channel. */
function createObjects() {
  const rows = new Map<string, string[]>();
  return {
    add(cell: number, channel: string, value = '01'): void {
      const measure = String(1 + Math.floor(cell / CELLS_PER_MEASURE)).padStart(3, '0');
      const name = `#${measure}${channel}`;
      const row = rows.get(name) ?? Array.from({ length: CELLS_PER_MEASURE }, () => '00');
      row[cell % CELLS_PER_MEASURE] = value;
      rows.set(name, row);
    },
    lines: () => [...rows].map(([name, row]) => `${name}:${row.join('')}`),
  };
}

type Objects = ReturnType<typeof createObjects>;

/** A chart of four seconds with `parts`, and someone who plays it. The same seed gives the same play. */
export function createRandomPlay(
  seed: number,
  parts: readonly RandomChartPart[],
  player: RandomPlayer = 'manual',
): RandomPlay {
  const random = createSeededRandom(seed);
  const has = (part: RandomChartPart) => parts.includes(part);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const below = (limit: number) => Math.floor(random() * limit);

  /** Fills a key's lane from `from` up to `to`, an object in about `density` of its cells. */
  const fillLane = (objects: Objects, key: string, density: number, from = 0, to = CELLS): void => {
    for (let cell = from + below(4); cell < to; cell += 1) {
      if (random() >= density) continue;
      // Where a block cuts the zone, the branch taken tells whether a tap at the block is the zone's or not.
      if (has('zone-before-block') && key === '6' && blockCells.includes(cell)) continue;
      const roll = random();
      const length = 1 + below(12);
      if (key === '7') objects.add(cell, '17');
      else if (has('long-notes') && key !== '6' && roll < 0.35 && cell + length < to) {
        objects.add(cell, `5${key}`);
        objects.add(cell + length, `5${key}`);
        cell += length;
      } else if (has('mines') && roll < 0.5) objects.add(cell, `D${key}`, pick(['0A', '02', '1E', 'ZZ']));
      else if (has('potions') && roll < 0.65) objects.add(cell, `F${key}`, '0A');
      else objects.add(cell, `1${key}`);
    }
  };

  // Far enough apart that a zone can start in the first block and end in the second.
  const firstBlock = CELLS_PER_MEASURE + below(10);
  const blockCells = has('blocks') ? [firstBlock, firstBlock + 8 + below(14)] : [];
  const blocksWithZones = has('zone-across-blocks') ? [0, 1] : has('zones-of-blocks') ? pick([[0], [1], [0, 1]]) : [];

  const common = createObjects();
  for (const key of ['1', '2', '8']) fillLane(common, key, pick([0.1, 0.2, 0.4]));
  fillLane(common, '6', pick([0.1, 0.2, 0.4]));
  if (has('plain-zones')) fillLane(common, '7', 0.1);
  if (has('zones')) {
    const start = below(CELLS * 0.7);
    common.add(start, 'SG');
    common.add(Math.min(CELLS - 1, start + 4 + below(12)), 'SG');
  }
  const zoneStart = has('zone-before-block') ? pick(blockCells) - BEAT - 1 - below(6) : 0;
  if (has('zone-before-block')) common.add(zoneStart, 'SG');
  /** The ends the branches have for that zone, by block and branch. */
  const zoneEnds: Array<Array<number | undefined>> = [];
  if (has('stops')) for (let count = 0; count < 3; count += 1) common.add(below(CELLS), '09', pick(['01', '02']));
  if (has('negative-bpm')) common.add(Math.floor(CELLS * (0.4 + random() * 0.5)), '08', '02');

  // A second line of a lane puts its objects on those of the first.
  const second = createObjects();
  for (let cell = below(4); has('end-objects') && cell < CELLS - 12; cell += 2 + below(8)) {
    common.add(cell, '13');
    cell += 1 + below(10);
    common.add(cell, '13', pick(Object.keys(END_OBJECTS)));
    if (random() < 0.6) second.add(cell, '13', pick(['01', '03']));
  }
  for (let cell = below(4); has('stacked') && cell < CELLS - 6; cell += 1 + below(8)) {
    common.add(cell, '14');
    if (random() < 0.5) second.add(cell, '14', '03');
    else {
      common.add(cell, '54', '03');
      cell += 1 + below(5);
      common.add(cell, '54', '03');
    }
  }
  if (has('invisible'))
    for (let count = 0; count < 8; count += 1) common.add(below(CELLS), pick(['33', '35']), pick(['01', '03']));
  for (let cell = below(4); has('dummies') && cell < CELLS - 6; cell += 1 + below(8)) {
    const family = pick(['H5', 'J5', 'L5', 'N5']);
    common.add(cell, family);
    if (family !== 'J5') continue;
    cell += 1 + below(5);
    common.add(cell, family);
  }

  const longNoteMode = has('long-notes') ? [`#LNMODE ${pick([1, 2, 3, 4])}`] : [];
  const lines = [
    ...HEADERS,
    `#RANK ${below(4)}`,
    `#TOTAL ${pick([80, 160, 300, 500])}`,
    ...longNoteMode,
    ...(has('tempo-of-blocks') ? TEMPO_HEADERS : []),
    ...(has('end-objects') ? Object.entries(END_OBJECTS).map(([value, header]) => `${header} ${value}`) : []),
    ...common.lines(),
    ...second.lines(),
  ];

  // Blocks with notes on one lane are settled together for those alone, whatever else they hold.
  const blockKeys =
    random() < 0.5
      ? [
          ['4', '5'],
          ['4', '5'],
        ]
      : [['4'], ['5']];
  for (const [block, cell] of blockCells.entries()) {
    // The branches of this block that hold an end of the zone across the blocks.
    const endBranches = pick([[0], [1], [0, 1]]);
    zoneEnds.push([]);
    const branches = [0, 1].map((branch) => {
      const objects = createObjects();
      for (const key of blockKeys[block]!) fillLane(objects, key, 0.35, cell);
      if (has('plain-zones')) fillLane(objects, '7', 0.1, cell);
      const start = cell + 1 + below(6);
      if (has('zone-across-blocks')) {
        // The zone still goes on when the second block comes, which holds its end.
        const at = blockCells[1]! + (block === 0 ? 1 - BEAT + below(BEAT) : BEAT + below(8));
        if (endBranches.includes(branch)) objects.add(at, 'SG');
      } else if (has('zone-before-block')) {
        if (cell > zoneStart + BEAT && random() < 0.6) {
          objects.add(start, 'SG');
          zoneEnds[block]![branch] = start;
        }
      } else if (blocksWithZones.includes(block) && random() < 0.7) {
        objects.add(start, 'SG');
        objects.add(start + ZONE_LENGTH, 'SG');
      }
      for (let change = 0; has('tempo-of-blocks') && change < 2; change += 1)
        if (random() < 0.5) objects.add(cell + below(10), '09', '03');
        else objects.add(cell + below(10), '08', pick(['03', '04', '05']));
      return objects.lines();
    });
    lines.push(
      `#CONDITIONAL ${1 + cell / CELLS_PER_MEASURE}`,
      `#WHEN ${pick(CONDITIONS)}`,
      ...branches[0]!,
      '#DEFAULT',
      ...branches[1]!,
      '#ENDCONDITIONAL',
    );
  }

  // The notes of every branch: the player does not know which one comes.
  const everyBranch = lines.filter((line) => !/^#(?:CONDITIONAL|WHEN|DEFAULT|ENDCONDITIONAL)/u.test(line));
  // One tempo at a time: the player goes by the branches they expect.
  const expected = has('tempo-of-blocks')
    ? writeOutBranches(
        lines,
        blockCells.map(() => below(2)),
      )
    : everyBranch;
  const script = player === 'auto' ? [] : createPresses(random, parseBMS(expected.join('\n')));
  // A chart that turns back ends when its player leaves.
  if (has('negative-bpm'))
    script.push({ atMs: 5600 + random() * 1500, command: { kind: 'interrupt', reason: 'escape' } });
  return {
    lines,
    script: player === 'manual-off-blocks' ? keepOffBlocks(script, readBlockTimesMs(lines, blockCells)) : script,
    driver: player === 'auto' ? 'auto' : 'manual',
    ...(has('blocks') && player !== 'manual'
      ? {
          writePlainChart: (taken: readonly number[]) =>
            has('zone-before-block')
              ? writeOutPastZone(writeOutBranches(lines, taken), { zoneStart, zoneEnds, blockCells }, taken)
              : writeOutBranches(lines, taken),
        }
      : {}),
  };
}

/** When each block can come, in ms: the tempo of the first one's branches moves the second. */
function readBlockTimesMs(lines: readonly string[], blockCells: readonly number[]): number[] {
  const times = [0, 1].flatMap((branch) => {
    const { timing, beatResolver } = resolveChart(parseBMS(writeOutBranches(lines, [branch, branch]).join('\n')));
    return blockCells.map((cell) => {
      const measure = 1 + Math.floor(cell / CELLS_PER_MEASURE);
      const beat = beatResolver.measureToBeat(measure, (cell % CELLS_PER_MEASURE) / CELLS_PER_MEASURE);
      return timing.beatToSeconds(beat) * 1000;
    });
  });
  return [...new Set(times)];
}

/**
 * `lines`, the plain chart of the branches `taken`, with the zone that starts at `zoneStart` as a play has it. A block
 * cannot change what is past: a zone that is over by then keeps its end, and one that goes on ends at the block at the
 * earliest. What the branches make its end is no object of the play any more when it is another one.
 */
function writeOutPastZone(
  lines: readonly string[],
  {
    zoneStart,
    zoneEnds,
    blockCells,
  }: {
    readonly zoneStart: number;
    readonly zoneEnds: ReadonlyArray<ReadonlyArray<number | undefined>>;
    readonly blockCells: readonly number[];
  },
  taken: readonly number[],
): string[] {
  const endsOf = (branches: readonly number[]) =>
    zoneEnds.flatMap((ends, block) => ends[branches[block]!] ?? []).sort((left, right) => left - right);
  let end = endsOf([1, 1])[0] ?? zoneStart + BEAT;
  for (const [block, cell] of blockCells.entries()) {
    if (end < cell) break;
    end = Math.max(cell, endsOf([...taken.slice(0, block + 1), 1])[0] ?? zoneStart + BEAT);
  }
  const zones = createObjects();
  for (const cell of [zoneStart, end, ...endsOf(taken).slice(1)]) zones.add(cell, 'SG');
  return [...lines.filter((line) => !/^#\d{3}SG/u.test(line)), ...zones.lines()];
}

/** A key held from `downMs` to `upMs`, as {@link createPresses} writes it: the two steps next to each other. */
function hold(lane: string, downMs: number, upMs: number): ScriptStep[] {
  return [
    { atMs: downMs, down: [lane] },
    { atMs: upMs, up: [lane] },
  ];
}

/** Presses the notes of `chart` early, late or not at all, lets long notes go at random, and adds stray presses. */
function createPresses(random: () => number, chart: BeMusicJSON): ScriptStep[] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  const spread = (width: number) => (random() - 0.5) * 2 * width;
  const presses: Array<{ lane: string; downMs: number; upMs: number }> = [];
  for (const { channel, seconds, endSeconds } of resolveChart(chart).notes) {
    // A FREE ZONE is played with the scratch.
    const lane = channel === '17' ? '16' : channel;
    if (random() < 0.15) continue;
    const downMs = seconds * 1000 + spread(pick([4, 40, 120, 260]));
    const releaseMs =
      endSeconds === undefined
        ? downMs + 15 + random() * 90
        : random() < 0.6
          ? endSeconds * 1000 + spread(pick([10, 60, 250]))
          : downMs + 20 + random() * (endSeconds - seconds) * 1000;
    presses.push({ lane, downMs, upMs: Math.max(downMs + 10, releaseMs) });
  }
  for (let stray = 0; stray < 6; stray += 1) {
    const downMs = 900 + random() * 4200;
    presses.push({ lane: pick(['11', '12', '16', '18']), downMs, upMs: downMs + 15 + random() * 400 });
  }
  const freeFromMs = new Map<string, number>();
  return presses
    .sort((left, right) => left.downMs - right.downMs)
    .flatMap(({ lane, downMs, upMs }) => {
      if (downMs < Math.max(20, freeFromMs.get(lane) ?? 0)) return [];
      freeFromMs.set(lane, upMs + 5);
      return hold(lane, downMs, upMs);
    });
}

/**
 * Leaves out the presses in the second ahead of a block and across it. A press there can reach a note the block decides,
 * which waits for the block and so is not judged as the same note of a plain chart is.
 */
function keepOffBlocks(script: readonly ScriptStep[], blockTimesMs: readonly number[]): ScriptStep[] {
  const kept: ScriptStep[] = [];
  for (let index = 0; index + 1 < script.length; index += 2) {
    const [down, up] = [script[index]!, script[index + 1]!];
    if (blockTimesMs.every((atMs) => up.atMs < atMs - 1050 || down.atMs > atMs + 20)) kept.push(down, up);
  }
  return kept;
}

/** Without the digits that differ between a sum made live and the same one made again. */
const comparable = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, item) =>
      typeof item === 'number' ? Math.round(item * 1e6) / 1e6 : (item as unknown),
    ),
  );

const inTimeOrder = (script: readonly ScriptStep[]) => [...script].sort((left, right) => left.atMs - right.atMs);

export interface ReplayAgreementRequest {
  readonly driver: CharacterizationDriver;
  readonly chart: BeMusicJSON;
  readonly script: readonly ScriptStep[];
  readonly options: PlayerOptions & { judgeRuleset: ConditionalRuleset };
  /** The stitched chart, for a NONSTOP play. */
  readonly stitched?: StitchedChart;
  readonly onFrame?: CharacterizationPlay['onFrame'];
}

/**
 * Plays `chart` and checks its replay: it reads back from its file as it was written, judging it again gives every field
 * of the live result, and it verifies against the chart.
 */
export async function expectReplayAgrees(request: ReplayAgreementRequest): Promise<BeMusicReplay> {
  const { driver, chart, script, options, stitched, onFrame } = request;
  const { outcome, replay } = await observePlay({ driver, chart, script: inTimeOrder(script), options, onFrame });
  expect(outcome).toMatch(/^(?:completed|interrupted: escape)$/u);
  const native = replay!.results!.native!;

  const read = parseReplay(serializeReplay(replay!));
  expect(read).toEqual(JSON.parse(JSON.stringify(replay)));

  // The live result names the engine it was made by, the other one the ruleset it was judged with.
  const { ruleset: _engine, ...live } = native;
  const { ruleset: _judged, ...again } = simulateReplay(read, { ruleset: options.judgeRuleset });
  expect(comparable(again)).toEqual(comparable(live));

  const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
  const leavesDefault = read.chart.conditionalBlocks?.some(
    ({ branch, defaultBranch }) => (branch ?? defaultBranch) !== defaultBranch,
  );
  const verification = verifyReplayChart(read, document, stitched);
  // A fingerprint document holds the `#DEFAULT` branches, and no times past a negative BPM: there is less to check.
  if (leavesDefault || read.chart.reversalActivationUs !== undefined)
    expect(verification.status, JSON.stringify(verification)).not.toBe('mismatch');
  else expect(verification).toEqual({ status: 'verified' });
  return read;
}

/** {@link expectReplayAgrees} for a random play, and the plain chart of the branches it took. */
export async function expectRandomPlayAgrees(
  play: RandomPlay,
  judgeRuleset: ConditionalRuleset,
): Promise<BeMusicReplay> {
  const { lines, script, driver, writePlainChart } = play;
  const run = async (source: readonly string[]) => {
    const { chart, conditionalChart } = resolvePlayChart(parseBMS(source.join('\n')), { conditionalBranches: true });
    let drawn: string[] = [];
    const replay = await expectReplayAgrees({
      driver,
      chart,
      script,
      options: { judgeRuleset, endOnFailure: false, conditionalChart },
      onFrame: ({ notes }) => {
        drawn = notes.map(({ channel, beat, endBeat }) => `${channel}@${beat}-${endBeat ?? ''}`).sort();
      },
    });
    return { replay, drawn };
  };
  const { replay, drawn } = await run(lines);
  if (writePlainChart !== undefined) {
    const taken = replay.chart.conditionalBlocks!.map(({ branch, defaultBranch }) => branch ?? defaultBranch);
    const plain = await run(writePlainChart(taken));
    const judged = ({ results }: BeMusicReplay) => ({
      judge: results!.native!.judge,
      maxCombo: results!.native!.maxCombo,
    });
    expect(judged(replay), 'the plain chart of the branches taken').toEqual(judged(plain.replay));
    expect(drawn, 'the notes the plain chart draws').toEqual(plain.drawn);
  }
  return replay;
}

/** A NONSTOP course of two random charts, stitched and played as one. */
export async function expectRandomCourseAgrees(
  seed: number,
  parts: readonly RandomChartPart[],
  judgeRuleset: ConditionalRuleset,
): Promise<BeMusicReplay> {
  const random = createSeededRandom(seed);
  const connections = ['fade', 'fade-fit', 'cut', 'cut-fit', 'blank1', 'blank2'] as const;
  const stages = [0, 1].map((stage) => ({
    chart: parseBMS(createRandomPlay(seed * 10 + stage, parts, 'auto').lines.join('\n')),
  }));
  const prepared = prepareNonstopCourse(stages, {
    constraints: [],
    connections: [connections[Math.floor(random() * connections.length)]!],
    random,
  });
  if (!prepared.ok) throw new Error(prepared.reason);
  const { chart, map } = prepared.course;
  return expectReplayAgrees({
    driver: 'manual',
    chart,
    script: createPresses(random, chart),
    options: { judgeRuleset, endOnFailure: false, course: { kind: 'nonstop' }, stageRanks: map.stageRanks },
    stitched: { chart, stageRanks: map.stageRanks },
  });
}
