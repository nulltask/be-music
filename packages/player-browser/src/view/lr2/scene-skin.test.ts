import { parseChart } from '@be-music/chart-parser';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayResult } from '@be-music/player-scene-model';
import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { readLR2ResultSkin, readLR2SelectSkin, readLR2SongSkin } from './scene-skin.ts';

/** A skin of `kind` whose images say which `#IF` rows held. */
function skinOf(kind: 'play' | 'decide' | 'result' | 'select', type: number, ops: readonly number[]): LR2Skin {
  const rows = [
    `#INFORMATION,${type},Skin,Me,`,
    ...ops.flatMap((op) => [
      `#IF,${op}`,
      `#IMAGE,LR2files/Theme/T/${op}.png`,
      '#SRC_IMAGE,0,0,0,0,10,10,1,1',
      '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255',
      '#ENDIF',
    ]),
  ];
  const path = `LR2files/Theme/T/${kind}/${kind}.lr2skin`;
  return loadLR2SkinFromSourceFiles(new Map([[path, new TextEncoder().encode(rows.join('\n'))]]), { kind })!;
}

const held = (skin: LR2Skin): string[] => skin.resources!.images.map((path) => /(\d+)\.png$/.exec(path)![1]!);

function chartOf(text: string): LibraryChart {
  return { id: 'a', title: 'a', chart: parseChart(text, 'bms') } as LibraryChart;
}

describe('the LR2 skin read for its scene', () => {
  test('a play skin takes the rows of the chart’s difficulty and the options', () => {
    const skin = skinOf('play', 0, [30, 31, 38, 39, 42, 43, 151, 152, 153, 154, 155]);
    const chart = chartOf('#DIFFICULTY 4\n#00111:01');
    const normal = { ...DEFAULT_PLAY_OPTIONS, bgaSize: 'NORMAL', scoreGraph: false } as const;
    expect(held(readLR2SongSkin(skin, { chart, options: normal }))).toEqual(['30', '38', '42', '154']);
    const extended = { ...DEFAULT_PLAY_OPTIONS, bgaSize: 'EXTEND', scoreGraph: true, gauge1P: 'HARD' } as const;
    expect(held(readLR2SongSkin(skin, { chart, options: extended }))).toEqual(['31', '39', '43', '154']);
  });

  test('a course stage takes the rows of its course and its stage', () => {
    const skin = skinOf('decide', 6, [280, 281, 283, 290, 293]);
    const course = {
      title: 'Dan',
      kind: 'grade',
      stages: [{ title: 'a' }, { title: 'b' }, { title: 'c' }],
      stageIndex: 1,
    } as never;
    const chart = chartOf('#00111:01');
    expect(held(readLR2SongSkin(skin, { chart, course }))).toEqual(['281', '290', '293']);
    expect(held(readLR2SongSkin(skin, { chart }))).toEqual([]);
  });

  test('a result skin takes either the clear or the failed rows', () => {
    const skin = skinOf('result', 7, [90, 91]);
    // Read for no result yet, it keeps the images of both.
    expect(held(skin)).toEqual(['90', '91']);
    const score = { total: 1, perfect: 1, great: 0, good: 0, bad: 0, poor: 0, exScore: 2 };
    const result = { chart: chartOf('#00111:01'), cleared: true, score, maxCombo: 1 } as unknown as PlayResult;
    expect(held(readLR2ResultSkin(skin, { result }))).toEqual(['90']);
    expect(held(readLR2ResultSkin(skin, { result: { ...result, cleared: false } }))).toEqual(['91']);
  });

  test('a select skin takes the rows of the options the screen starts with', () => {
    const skin = skinOf('select', 5, [38, 39]);
    expect(held(readLR2SelectSkin(skin, { ...DEFAULT_PLAY_OPTIONS, scoreGraph: true }))).toEqual(['39']);
  });
});
