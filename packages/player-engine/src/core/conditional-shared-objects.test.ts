import { describe, expect, test } from 'vite-plus/test';
import { resolveChart, type ResolveChartOptions } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';
import { branchChartOptions } from './conditional-branches.ts';
import { LANE_OBJECT_LISTS, collectBlockLanes, collectSharedObjects } from './conditional-shared-objects.ts';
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
