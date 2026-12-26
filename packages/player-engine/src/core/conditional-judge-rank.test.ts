import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { parseReplay, serializeReplay, simulateReplay } from '../replay/index.ts';
import { playConditional, writeOutBranches } from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * The `#EXRANKxx` changes (`A0`) of a chart with `#CONDITIONAL` blocks: a play judges by those of the branches it takes,
 * on their clock, and its replay records them. Only LR2 rules apply them. At BPM 240 a measure lasts one second.
 */

const HEADER = ['#BPM01 120', '#STOP01 96', '#RANK 3', '#EXRANK01 10', '#EXRANK02 60', '#EXRANK03 150'];

interface Request {
  readonly script: ScriptStep[];
  readonly judgeRuleset?: 'lr2' | 'beatoraja';
  readonly driver?: 'manual' | 'auto';
  readonly options?: Partial<PlayerOptions>;
}

/** {@link playConditional}, which also judges the replay again and checks it against the chart's fingerprint. */
const play = (lines: readonly string[], request: Request) =>
  playConditional({ judgeRuleset: 'lr2', ...request, lines: [...HEADER, ...lines] });

const timelineOf = ({ replay }: Awaited<ReturnType<typeof play>>) => replay.chart.judgeRank.timeline;

/** A press this late is a PGREAT on `#RANK 3` and on `#EXRANK03`, and none on `#EXRANK01`. */
const LATE_MS = 17;
const late = (...seconds: number[]) => seconds.flatMap((second) => tap(second * 1000 + LATE_MS, '11'));

const chartWith = (condition: string, when: readonly string[], otherwise: readonly string[]) => [
  '#00111:01',
  '#CONDITIONAL 2',
  `#WHEN ${condition}`,
  ...when,
  '#DEFAULT',
  ...otherwise,
  '#ENDCONDITIONAL',
  '#00311:01',
  '#00511:01',
];

describe('the judge rank of a play', () => {
  test.each([
    ['narrows with the branch taken', 'COMBO>=1', ['#003A0:01'], [], 0, 1],
    ['ignores the change of the #DEFAULT branch replaced', 'COMBO>=1', [], ['#003A0:01'], 0, 3],
    ['follows the #DEFAULT branch', 'COMBO>=9', [], ['#003A0:01'], 1, 1],
    ['ignores the change of the branch not taken', 'COMBO>=9', ['#003A0:01'], [], 1, 3],
    ['takes the change of its own branch', 'COMBO>=1', ['#002A0:03', '#004A0:01'], ['#002A0:01'], 0, 2],
  ] as const)('%s', async (_name, condition, when, otherwise, taken, pgreat) => {
    const lines = chartWith(condition, when, otherwise);
    const played = await play(lines, { script: late(1, 3, 5) });
    const written = await play(writeOutBranches(lines, [taken]), { script: late(1, 3, 5) });
    expect(played.counts.pgreat).toBe(pgreat);
    expect(played.counts).toEqual(written.counts);
    expect(played.judges).toEqual(written.judges);
    expect(timelineOf(played)).toEqual(timelineOf(written));
  });

  test('changes on the clock of the branch taken', async () => {
    // Behind the block the branch's tempo puts the shared change and its note at 6 s, not 4 s.
    const lines = [
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=1',
      '#00208:01',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00311:0001',
      '#004A0:01',
      '#00411:01',
    ];
    const taken = await play(lines, { script: late(1, 5, 6) });
    expect(taken.replay.chart.conditionalBlocks![0]!.branch).toBe(0);
    expect(timelineOf(taken)).toEqual([{ timeUs: 6_000_000, exRankValue: 10 }]);
    expect(taken.counts.pgreat).toBe(2);
    expect(taken.judges).toEqual((await play(writeOutBranches(lines, [0]), { script: late(1, 5, 6) })).judges);
    // The #DEFAULT branch, once the first note is missed.
    const kept = await play(lines, { script: late(3.5, 4) });
    expect(timelineOf(kept)).toEqual([{ timeUs: 4_000_000, exRankValue: 10 }]);
    expect(kept.counts.pgreat).toBe(1);
  });

  test.each([
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ])('follows blocks whose clocks meet again (%i, %i)', async (first, second) => {
    const lines = [
      '#CONDITIONAL 1',
      '#WHEN AUTO==1',
      '#00109:01',
      '#DEFAULT',
      '#00209:01',
      '#ENDCONDITIONAL',
      '#001A0:0002',
      '#00111:0001',
      '#CONDITIONAL 3',
      '#WHEN COMBO>=1',
      '#003A0:03',
      '#DEFAULT',
      '#003A0:01',
      '#ENDCONDITIONAL',
      '#00311:01',
    ];
    const written = writeOutBranches(lines, [first, second]);
    const options = { conditionalSelections: [first, second] };
    const played = await play(lines, { driver: 'auto', script: [], options });
    expect(timelineOf(played)).toEqual(timelineOf(await play(written, { driver: 'auto', script: [] })));
    expect(timelineOf(played)?.[0]).toEqual({ timeUs: first === 0 ? 2_000_000 : 1_500_000, exRankValue: 60 });
  });

  test('follows a nested block', async () => {
    const lines = (inner: string) => [
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=1',
      '#002A0:03',
      '#CONDITIONAL 3',
      `#WHEN ${inner}`,
      '#003A0:01',
      '#DEFAULT',
      '#003A0:02',
      '#ENDCONDITIONAL',
      '#DEFAULT',
      '#002A0:01',
      '#ENDCONDITIONAL',
      '#00411:01',
    ];
    const change = (seconds: number, exRankValue: number) => ({ timeUs: seconds * 1e6, exRankValue });
    const hit = late(1, 4);
    expect(timelineOf(await play(lines('COMBO>=1'), { script: hit }))).toEqual([change(2, 150), change(3, 10)]);
    expect(timelineOf(await play(lines('COMBO>=9'), { script: hit }))).toEqual([change(2, 150), change(3, 60)]);
    expect(timelineOf(await play(lines('COMBO>=1'), { script: late(4) }))).toEqual([change(2, 10)]);
  });

  test('stands as in a play up to there after a seek', async () => {
    const lines = chartWith('COMBO>=1', ['#002A0:01'], ['#002A0:03']);
    for (const [branch, perfect] of [
      [0, false],
      [1, true],
    ] as const) {
      const { chart, conditionalChart } = resolvePlayChart(
        parseBMS(['#BPM 240', '#WAV01 a.wav', ...HEADER, ...lines].join('\n')),
        { conditionalBranches: true },
      );
      const { judges } = await observePlay({
        driver: 'manual',
        chart,
        options: { judgeRuleset: 'lr2', conditionalChart, conditionalSelections: [branch] },
        script: [...tap(1000, '11'), command(3500, { kind: 'seek', seconds: 2.5 }), ...late(4)],
      });
      const [last] = judges.filter((line) => Number.parseFloat(line) >= 4000);
      expect(last!.includes('PERFECT')).toBe(perfect);
    }
  });
});

test('a replay played under beatoraja rules records the changes LR2 judges it by', async () => {
  const lines = chartWith('COMBO>=1', ['#003A0:01'], ['#003A0:03']);
  const lr2 = await play(lines, { script: late(1, 3, 5) });
  const beatoraja = await play(lines, { script: late(1, 3, 5), judgeRuleset: 'beatoraja' });
  expect(timelineOf(beatoraja)).toEqual([{ timeUs: 3_000_000, exRankValue: 10 }]);
  const { pgreat, great, good, bad, poor } = simulateReplay(beatoraja.replay, { ruleset: 'lr2' }).judge;
  expect({ pgreat, great, good, bad, poor }).toMatchObject(
    Object.fromEntries(['pgreat', 'great', 'good', 'bad', 'poor'].map((name) => [name, lr2.counts[name as 'pgreat']])),
  );
});

test('a play that stops before the block keeps the changes of the #DEFAULT branch', async () => {
  const lines = chartWith('COMBO>=1', ['#003A0:01'], ['#003A0:03']);
  const { chart, conditionalChart } = resolvePlayChart(
    parseBMS(['#BPM 240', '#WAV01 a.wav', ...HEADER, ...lines].join('\n')),
    { conditionalBranches: true },
  );
  const { replay } = await observePlay({
    driver: 'manual',
    chart,
    options: { judgeRuleset: 'lr2', conditionalChart },
    script: [...tap(1000, '11'), command(1500, { kind: 'interrupt', reason: 'escape' })],
  });
  expect(parseReplay(serializeReplay(replay!)).chart.judgeRank.timeline).toEqual([
    { timeUs: 3_000_000, exRankValue: 150 },
  ]);
});

test('both players of a two-player play are judged by the changes of the 1P branches', async () => {
  const lines = ['#PLAYER 3', '#00121:01', '#00321:01', ...chartWith('COMBO>=1', ['#003A0:01'], [])];
  const at = (atMs: number, lane: string) => tap(atMs + LATE_MS, lane);
  const pgreats = async (first: readonly ScriptStep[]) => {
    const { counts, summary, replay } = await play(lines, {
      script: [...first, ...at(3000, '11'), ...at(3000, '21')].sort((left, right) => left.atMs - right.atMs),
      options: { battleMode: 'TWO-PLAYER' },
    });
    const [block] = replay.chart.conditionalBlocks!;
    return [block!.branch, block!.secondPlayer!.branch, counts.pgreat, summary.secondPlayer!.perfect];
  };
  // Each player's hit at 1 s is a PGREAT; at 3 s both or neither get one.
  expect(await pgreats(at(1000, '11'))).toEqual([0, 1, 1, 0]);
  expect(await pgreats(at(1000, '21'))).toEqual([1, 0, 1, 2]);
});
