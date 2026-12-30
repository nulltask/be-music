import { describe, expect, test } from 'vite-plus/test';
import { resolveChart, type ResolveChartOptions } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';
import { branchChartOptions } from './conditional-branches.ts';
import {
  LANE_OBJECT_LISTS,
  collectBlockLanes,
  collectSharedObjects,
  createDecidingBlockReader,
  findDecidingBranch,
  findMeetingBlocks,
  selectContestedObjects,
} from './conditional-shared-objects.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import { resolvePlayChart } from './play-chart.ts';

function play(lines: readonly string[]) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS(lines.join('\n')), {
    conditionalBranches: true,
    random: () => 0,
  });
  return { chart, all: conditionalChart!, blocks: conditionalChart!.prepared!.conditionalBlocks! };
}

/** The lanes of each block of `lines`, sorted. */
function lanesOf(
  lines: readonly string[],
  options: ResolveChartOptions = { playVariant: '7' },
  change?: (all: BeMusicJSON) => void,
): string[][] | undefined {
  const { all, blocks } = play(lines);
  change?.(all);
  return collectBlockLanes(all, blocks, options)?.map((lanes) => [...lanes].sort());
}

const block = (measure: number, when: readonly string[], fallback: readonly string[] = []) => [
  `#CONDITIONAL ${measure}`,
  '#WHEN COMBO>0',
  ...when,
  '#DEFAULT',
  ...fallback,
  '#ENDCONDITIONAL',
];

describe('collectBlockLanes', () => {
  const LONG = '#LNTYPE 1';

  test('names the lanes of every branch by the channel of their notes', () => {
    const lines = [LONG, '#00114:01', ...block(1, ['#00111:01', '#00132:01'], ['#00153:0101', '#001D5:01'])];
    expect(lanesOf(lines)).toEqual([['11', '12', '13', '15']]);
  });

  test('leaves out what is on no lane', () => {
    expect(lanesOf(block(1, ['#00101:01', '#00103:78'], ['#00111:01']))).toEqual([['11']]);
  });

  test('keeps blocks apart, but not one from the block it is nested in', () => {
    const inner = block(1.5, ['#00112:01'], ['#00113:01']);
    expect(lanesOf([...block(1, ['#00111:01', ...inner]), ...block(2, ['#00218:01'])])).toEqual([
      ['11', '12', '13'],
      ['11', '12', '13'],
      ['18'],
    ]);
  });

  test('gives none where the objects of one lane can change another', () => {
    const taps = block(1, ['#00111:01'], ['#00112:01']);
    // A FREE ZONE holds the notes of the scratch beside it.
    expect(lanesOf([...taps, '#00117:01'])).toBeUndefined();
    expect(lanesOf([...taps, '#00117:01'], { playVariant: '9' })).toEqual([['11', '12']]);
    // The type of the long notes is read from all of them.
    const infers: ResolveChartOptions = { playVariant: '7', inferBmsLNTypeWhenMissing: true };
    expect(lanesOf([...taps, '#00153:0101'], infers)).toBeUndefined();
    expect(lanesOf([LONG, ...taps, '#00153:0101'], infers)).toEqual([['11', '12']]);
    expect(lanesOf(taps, infers)).toEqual([['11', '12']]);
    // Other lane names, and one sound cut across lanes.
    expect(lanesOf(taps, undefined, (all) => (all.bms.keyMode = 6))).toBeUndefined();
    expect(lanesOf(taps, undefined, (all) => (all.sourceFormat = 'bmson'))).toBeUndefined();
    expect(lanesOf(taps, {})).toBeUndefined();
  });
});

describe('findDecidingBranch', () => {
  /** What decides each object on lane 11 of `lines`, by its measure. */
  const deciding = (lines: readonly string[]) => {
    const { all } = play(lines);
    return Object.fromEntries(
      all.events
        .filter(({ channel }) => channel === '11')
        .map((event) => [event.measure, findDecidingBranch(all, event)]),
    );
  };

  test('is the branch of an object from its block on', () => {
    const lines = ['#00111:01', ...block(2, ['#00211:01'], ['#00311:01'])];
    expect(deciding(lines)).toEqual({ 1: 'always', 2: { block: 0, branch: 0 }, 3: { block: 0, branch: 1 } });
  });

  test('plays an object before its block with the default only', () => {
    expect(deciding(block(3, ['#00111:01'], ['#00211:01']))).toEqual({ 1: 'never', 2: 'always' });
    // The default of a nested block is there from the block around it on.
    const nested = block(2, block(4, ['#00211:01'], ['#00311:01']));
    expect(deciding(nested)).toEqual({ 2: 'never', 3: { block: 0, branch: 0 } });
  });
});

describe('createDecidingBlockReader', () => {
  /** The blocks that decide each object of `lines` on the lane of `channel`, as `channel@measure`. */
  const deciding = (lines: readonly string[]) => {
    const { all } = play(['#LNTYPE 1', ...lines]);
    const read = createDecidingBlockReader(all);
    return Object.fromEntries(
      all.events
        .filter(({ channel }) => /^[15DS]/u.test(channel))
        .map((event) => [`${event.channel}@${event.measure}`, read(event)]),
    );
  };

  test('is every block with an object at the place', () => {
    const lines = ['#00211:01', ...block(1, ['#00211:02', '#00311:01']), ...block(2, [], ['#002D1:01'])];
    expect(deciding(lines)).toEqual({ '11@2': [0, 1], 'D1@2': [0, 1], '11@3': [0] });
  });

  test('is a block around it too, but none that comes after it', () => {
    const nested = block(1, block(2, ['#00211:01']));
    expect(deciding([...nested, ...block(3, [], ['#00211:02'])])).toEqual({ '11@2': [0, 1] });
  });

  test('is a block that pairs up the long notes of the lane another way', () => {
    // An odd number of objects changes every pair behind them, an even number only up to the next object.
    const pairs = ['#00351:01', '#00451:01', '#00551:01', '#00651:01'];
    expect(deciding([...pairs, ...block(2, ['#00251:01'])])).toEqual({
      '51@2': [0],
      '51@3': [0],
      '51@4': [0],
      '51@5': [0],
      '51@6': [0],
    });
    expect(deciding([...pairs, ...block(2, ['#00251:0101']), '#00352:01'])).toEqual({
      '51@2': [0],
      '51@3': [0],
      '51@4': [],
      '51@5': [],
      '51@6': [],
      '52@3': [],
    });
  });

  test('is a block that pairs up the FREE ZONE objects of the lane another way', () => {
    const zones = ['#003SG:01', '#004SG:01', '#005SG:01'];
    expect(deciding([...zones, ...block(2, ['#002SG:01'])])).toEqual({
      'SG@2': [0],
      'SG@3': [0],
      'SG@4': [0],
      'SG@5': [0],
    });
    expect(deciding([...zones, ...block(2, ['#002SG:0101'])])).toMatchObject({ 'SG@3': [0], 'SG@4': [] });
    // Whether two `SF` objects join depends on how near they are: any of the lane can.
    expect(deciding(['#003SF:01', '#004SF:01', ...block(2, ['#002SF:0101'])])).toMatchObject({ 'SF@4': [0] });
  });
});

describe('findMeetingBlocks', () => {
  const meeting = (...lines: ReadonlyArray<readonly string[]>) => findMeetingBlocks(play(lines.flat()).all);

  test('finds the blocks with objects at one position of a lane', () => {
    expect(meeting(block(1, ['#00311:01']), block(2, ['#00311:02']))).toEqual([[0, 1]]);
    expect(meeting(block(1, ['#00311:01']), block(2, ['#00312:02']))).toEqual([]);
  });

  test('finds the blocks whose FREE ZONEs can hold one tap', () => {
    // From measure 2 to 4, and from 3 on to the end of measure 5.
    const zones = [block(1, ['#002SG:01', '#004SG:01']), block(2, ['#003SF:01'])];
    expect(meeting(...zones, ['#00316:01'])).toEqual([[0, 1]]);
    expect(meeting(...zones)).toEqual([]);
    // On the scratch of the other side.
    expect(meeting(...zones, ['#00326:01'])).toEqual([]);
  });

  test('finds the block of a tap and the one whose FREE ZONE can hold it', () => {
    const tap = block(2, ['#00316:01']);
    expect(meeting(block(1, ['#002SG:01', '#004SG:01']), tap)).toEqual([[0, 1]]);
    expect(meeting(block(1, ['#004SG:01', '#005SG:01']), tap)).toEqual([]);
  });

  test('finds the blocks that start FREE ZONEs of a column at one position', () => {
    for (const channel of ['SG', '17'])
      expect(meeting(block(1, ['#003SF:01']), block(2, [`#003${channel}:01`]))).toEqual([[0, 1]]);
    expect(meeting(block(1, ['#003SF:01']), block(2, ['#003SH:01']))).toEqual([]);
  });
});

describe('selectContestedObjects', () => {
  const channels = (...lines: ReadonlyArray<readonly string[]>) =>
    selectContestedObjects(play(lines.flat()).all).map(({ channel }) => channel);

  test('is the objects of the lanes that two blocks have objects on', () => {
    expect(channels(['#00111:01', '#00112:01'], block(1, ['#00211:01']), block(2, ['#00311:01']))).toEqual([
      '11',
      '11',
      '11',
    ]);
  });

  test('is every one when a scratch and the FREE ZONEs beside it are of two blocks', () => {
    const [zone, tap] = [block(1, ['#002SG:01']), block(2, ['#00316:01'])];
    expect(channels(['#00111:01'], zone, tap)).toHaveLength(3);
    expect(channels(['#00111:01'], zone, block(2, ['#00326:01']))).toEqual([]);
    expect(channels(['#00111:01'], block(1, ['#00216:01']), tap)).toEqual(['16', '16']);
  });
});

describe('collectSharedObjects', () => {
  const HEAD = ['#LNTYPE 1', '#LNOBJ ZZ', '#WAV01 a.wav', '#WAV02 b.wav'];
  const CHARTS: ReadonlyArray<readonly [string, readonly string[]]> = [
    ['a note replaced on its lane', ['#00211:01', '#00212:01', ...block(1, ['#00211:02'], ['#00213:01'])]],
    ['a tail moved', ['#00151:01', '#00112:01', ...block(2, ['#00251:0001'], ['#00351:01'])]],
    ['a note an end object makes long', ['#00211:01', '#00212:01', ...block(2, ['#00211:00ZZ'], ['#00218:01'])]],
    ['an invisible object and a mine', ['#00211:01', ...block(1, ['#00231:02', '#00251:0101'], ['#002D1:01'])]],
    ['two blocks on one lane', ['#00311:01', ...block(1, ['#00311:02']), ...block(2, ['#00311:0002'])]],
    ['a nested block', ['#00312:01', ...block(1, ['#00211:01', ...block(1.5, ['#00312:02'], ['#00313:01'])])]],
  ];

  test.each(CHARTS)('finds the same with the lanes of the blocks as over the whole chart: %s', (_name, lines) => {
    const { chart, all, blocks } = play([...HEAD, '#00114:01010101', '#00214:0100ZZ01', ...lines]);
    const resolved = resolveChart(chart);
    const options = branchChartOptions(resolved);
    const lanes = collectBlockLanes(all, blocks, options);
    expect(lanes).toBeDefined();
    const whole = collectSharedObjects(resolved, blocks);
    const byLane = collectSharedObjects(resolved, blocks, lanes);
    for (const index of blocks.keys()) {
      const alternative = resolveChart(
        {
          ...all,
          events: all.events.filter(
            ({ prepared: { conditional: tag } = {} }) => !tag || (tag.block === index && !tag.branch),
          ),
        },
        options,
      );
      whole.compare(index, alternative);
      byLane.compare(index, alternative);
    }
    const every = resolveChart(all, options);
    const read = (shared: typeof whole) =>
      LANE_OBJECT_LISTS.flatMap((list) =>
        [...resolved[list], ...every[list]].map((item) => [
          shared.decidingBlock(list, item),
          blocks.map((_, index) => shared.isDecidedBy(index, list, item)),
        ]),
      );
    expect(read(byLane)).toEqual(read(whole));
    expect(byLane.settles).toBe(whole.settles);
    expect(read(whole).some(([owner]) => owner !== undefined) || whole.settles).toBe(true);
  });
});

test('the objects that share a place and a tag are numbered', () => {
  const branches = ['#WHEN MISS>=3', '#00314:01', '#WHEN RATE<80', '#00314:02', '#ENDCONDITIONAL'];
  const { chart, all } = play([
    '#BPM 120',
    '#00454:0001',
    '#CONDITIONAL 1',
    ...branches,
    '#CONDITIONAL 2',
    '#DEFAULT',
    '#00254:0001',
    '#ENDCONDITIONAL',
  ]);
  const { notes } = preparePlaybackChart(resolveChart(chart, { playVariant: '7' }), { conditionalChart: all }, 0);
  const covered = notes.filter(({ endSeconds, event }) => endSeconds === undefined && event.measure === 3);
  // The long note of block 1 covers both, so that no branch alone plays them.
  expect(covered.map(({ event, alternate }) => [event.value, event.prepared?.conditional, alternate])).toEqual([
    ['01', { block: 0, branch: 3 }, undefined],
    ['02', { block: 0, branch: 3 }, 1],
  ]);
  expect(notes.filter((note) => !covered.includes(note)).every(({ alternate }) => alternate === undefined)).toBe(true);
});
