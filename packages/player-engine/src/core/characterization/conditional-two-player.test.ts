import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import {
  parseReplay,
  serializeReplay,
  simulateReplay,
  type BeMusicReplay,
  type ReplayRulesetResult,
} from '../../replay/index.ts';
import { resolveChart } from '@be-music/chart-model';
import { preparePlaybackChart } from '../bootstrap.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { command, observePlay, tap, type CharacterizationPlay, type ScriptStep } from './harness.ts';

/**
 * Two players on a chart with `#CONDITIONAL` blocks: each side's judge reads its own values, so the players can take
 * different branches of one block. Live play and re-judging agree for both players.
 */

type Ruleset = 'lr2' | 'beatoraja' | 'plugout';

/**
 * Notes at 1 s, 2 s and 5 s, and a block at 3 s: its `#WHEN` branch has four notes on key 3 and the sound `02`, its
 * `#DEFAULT` branch one note on key 1 and the sound `03`. `sides` are the sides the chart has notes on.
 */
function chartWith(condition: string, sides: readonly (1 | 2)[] = [1]) {
  const onSides = (measure: string, lane: number, notes: string): string[] =>
    sides.map((side) => `#${measure}${side}${lane}:${notes}`);
  const source = [
    `#PLAYER ${sides.length === 2 ? 3 : 1}`,
    '#BPM 240',
    '#RANK 3',
    '#TOTAL 300',
    '#WAV01 a.wav',
    '#WAV02 when.wav',
    '#WAV03 default.wav',
    ...onSides('001', 1, '01'),
    ...onSides('002', 1, '01'),
    '#CONDITIONAL 3',
    `#WHEN ${condition}`,
    '#00301:02',
    ...onSides('003', 3, '01010101'),
    '#DEFAULT',
    '#00301:03',
    ...onSides('003', 1, '01'),
    '#ENDCONDITIONAL',
    ...onSides('005', 1, '01'),
  ].join('\n');
  return resolvePlayChart(parseChart(source, 'bms'), { conditionalBranches: true });
}

function figuresOf(result: ReplayRulesetResult): Omit<ReplayRulesetResult, 'ruleset'> {
  const { ruleset: _ruleset, ...figures } = result;
  return figures;
}

const liveResults = (replay: BeMusicReplay) =>
  [figuresOf(replay.results!.native!), figuresOf(replay.results!.secondPlayer!)] as const;

const rejudge = (replay: BeMusicReplay, ruleset: Ruleset) =>
  ([1, 2] as const).map((player) => figuresOf(simulateReplay(replay, { ruleset, player })));

interface TwoPlayerPlay {
  readonly script?: readonly ScriptStep[];
  readonly condition?: string;
  readonly sides?: readonly (1 | 2)[];
  readonly driver?: CharacterizationPlay['driver'];
  readonly options?: PlayerOptions;
}

async function play(judgeRuleset: Ruleset, input: TwoPlayerPlay) {
  const { chart, randomDraws, conditionalChart } = chartWith(input.condition ?? 'MISS>0', input.sides);
  const observed = await observePlay({
    driver: input.driver ?? 'manual',
    chart,
    script: [...(input.script ?? [])].sort((left, right) => left.atMs - right.atMs),
    options: { judgeRuleset, randomDraws, conditionalChart, battleMode: 'TWO-PLAYER', ...input.options },
  });
  expect(observed.outcome).toBe('completed');
  return { observed, replay: observed.replay && parseReplay(serializeReplay(observed.replay)) };
}

const taps = (lane: string, ...times: readonly number[]): ScriptStep[] => times.flatMap((atMs) => tap(atMs, lane));
/** A player who hits everything of `#DEFAULT`. */
const clean = (side: 1 | 2): ScriptStep[] => taps(`${side}1`, 1000, 2000, 3000, 5000);
/** A player who misses the note at 1 s and hits everything of the `#WHEN MISS>0` branch. */
const missed = (side: 1 | 2): ScriptStep[] => [
  ...taps(`${side}1`, 2000, 5000),
  ...taps(`${side}3`, 3000, 3250, 3500, 3750),
];

const CLEAN = { fullCombo: true, playedNoteCount: 4, judge: { pgreat: 4, poor: 0 } };
const MISSED = { fullCombo: false, playedNoteCount: 7, judge: { pgreat: 6, poor: 1 } };

describe.each(['lr2', 'beatoraja', 'plugout'] as const)('two players on different branches under %s', (ruleset) => {
  test.each([
    ['1P', 1, 2],
    ['2P', 2, 1],
  ] as const)('re-judging agrees when %s keeps #DEFAULT', async (_name, cleanSide, missedSide) => {
    const { replay } = await play(ruleset, { script: [...clean(cleanSide), ...missed(missedSide)] });
    const live = liveResults(replay!);
    expect(live[cleanSide - 1]).toMatchObject(CLEAN);
    expect(live[missedSide - 1]).toMatchObject(MISSED);
    expect(rejudge(replay!, ruleset)).toEqual(live);
    const branches = [cleanSide === 1 ? 1 : 0, cleanSide === 1 ? 0 : 1] as const;
    expect(replay!.chart.conditionalBlocks).toEqual([
      { timeUs: 3_000_000, defaultBranch: 1, branch: branches[0], secondPlayer: { branch: branches[1] } },
    ]);
    // The chart is counted with its #DEFAULT branches, both sides.
    expect(replay!.chart.noteCount).toBe(8);
  });
});

test.each(['TWO-PLAYER', 'COUPLE'] as const)(
  '%s on a double-play chart keeps each side to its branch',
  async (mode) => {
    const script = [...missed(1), ...clean(2)];
    const { replay } = await play('lr2', { sides: [1, 2], script, options: { battleMode: mode } });
    expect(replay!.play.battleMode).toBe(mode);
    const live = liveResults(replay!);
    expect(live[0]).toMatchObject(MISSED);
    expect(live[1]).toMatchObject(CLEAN);
    expect(rejudge(replay!, 'lr2')).toEqual(live);
  },
);

test.each([
  ['#DEFAULT', 'the #WHEN branch', [...clean(1), ...missed(2)], '01:03@3+0/1'],
  ['the #WHEN branch', '#DEFAULT', [...missed(1), ...clean(2)], '01:02@3+0/1'],
])('the background sounds follow 1P on %s, not 2P on %s', async (_first, _second, script, sound) => {
  const { observed } = await play('lr2', { script });
  const background = observed.audio.filter((entry) => / 01:/.test(entry));
  expect(background.map((entry) => entry.split(' ').at(-1))).toEqual([sound]);
});

test('1P failing before a block still picks its branch, for the re-judging and the background sounds', async () => {
  // One miss empties the DEATH gauge at 1 s; the 2P player plays on.
  const { observed, replay } = await play('lr2', { script: clean(2), options: { gauge: 'DEATH', gauge2P: 'GROOVE' } });
  const live = liveResults(replay!);
  expect(live[0]).toMatchObject({ playedNoteCount: 7, gauge: { failedMidPlay: true } });
  expect(live[1]).toMatchObject(CLEAN);
  expect(rejudge(replay!, 'lr2')).toEqual(live);
  expect(replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 1 } }]);
  expect(observed.audio.filter((entry) => / 01:/.test(entry)).map((entry) => entry.split(' ').at(-1))).toEqual([
    '01:02@3+0/1',
  ]);
});

test("RATE is measured against the player's own notes", async () => {
  // Two PGREATs of four notes are 50%; measured against both sides' eight notes they would be 25%.
  const { replay } = await play('lr2', { condition: 'RATE>=50', script: [...taps('11', 1000, 2000), ...clean(2)] });
  expect(replay!.chart.conditionalBlocks).toMatchObject([{ branch: 0, secondPlayer: { branch: 0 } }]);
  const half = await play('lr2', { condition: 'RATE>=50', script: [...taps('11', 1000), ...clean(2)] });
  expect(half.replay!.chart.conditionalBlocks).toMatchObject([{ branch: 1, secondPlayer: { branch: 0 } }]);
});

test('a play that ends before a block records no branch for either player, and keeps the players apart', async () => {
  const { chart, randomDraws, conditionalChart } = chartWith('MISS>0');
  const observed = await observePlay({
    driver: 'manual',
    chart,
    script: [command(1500, { kind: 'interrupt', reason: 'escape' })],
    options: { judgeRuleset: 'lr2', randomDraws, conditionalChart, battleMode: 'TWO-PLAYER' },
  });
  const replay = parseReplay(serializeReplay(observed.replay!));
  expect(replay.chart.conditionalBlocks).toEqual([{ timeUs: 3_000_000, defaultBranch: 1, secondPlayer: {} }]);
  expect(rejudge(replay, 'lr2')).toEqual(liveResults(replay));
});

test('a replay played back gives each player the branch they took, whatever the values say', async () => {
  const { observed } = await play('lr2', {
    options: { conditionalSelections: [1], conditionalSelections2P: [0], replayInputs: [] },
  });
  // Nobody hits anything, so both would take the #WHEN branch by their values.
  expect(observed.summary).toMatchObject({ playedNoteCount: 4, poor: 4 });
  expect(observed.summary!.secondPlayer).toMatchObject({ playedNoteCount: 7, poor: 7 });
});

test('a replay recorded with one branch for both players keeps it for both', async () => {
  const { replay } = await play('lr2', { script: [...clean(1), ...missed(2)] });
  const older = structuredClone(replay!);
  delete older.chart.conditionalBlocks![0]!.secondPlayer;
  const parsed = parseReplay(serializeReplay(older));
  expect(parsed.chart.conditionalBlocks).toEqual([{ timeUs: 3_000_000, defaultBranch: 1, branch: 1 }]);
  expect(rejudge(parsed, 'lr2').map((result) => result.playedNoteCount)).toEqual([4, 4]);
  const { observed } = await play('lr2', { options: { conditionalSelections: [1], replayInputs: [] } });
  expect(observed.summary!.playedNoteCount).toBe(4);
  expect(observed.summary!.secondPlayer!.playedNoteCount).toBe(4);
});

test('a seek past a block takes it again for both players', async () => {
  const straight = await play('lr2', { driver: 'auto', condition: 'COMBO>=2' });
  const sought = await play('lr2', {
    driver: 'auto',
    condition: 'COMBO>=2',
    script: [command(2700, { kind: 'seek', seconds: 4.5 })],
  });
  expect(straight.observed.summary!.secondPlayer).toMatchObject({ playedNoteCount: 7, perfect: 7, fullCombo: true });
  expect(sought.observed.summary).toMatchObject({ playedNoteCount: 7, perfect: 7, fullCombo: true });
  expect(sought.observed.summary!.secondPlayer).toMatchObject({ playedNoteCount: 7, perfect: 7, fullCombo: true });
});

test.each([
  ['forward, by the recorded branches', 300, true],
  ['back, by the recorded branches', 4700, true],
  ['back, by the values the rebuilt play reaches', 4700, false],
] as const)("a seek %s hands over each player's snapshot from their own branch", async (_name, atMs, recorded) => {
  const { replay } = await play('lr2', { script: [...missed(1), ...clean(2)] });
  const [block] = replay!.chart.conditionalBlocks!;
  const { observed } = await play('lr2', {
    script: [command(atMs, { kind: 'seek', seconds: 3.6 })],
    options: {
      replayInputs: replay!.inputs,
      replayInputSources: replay!.play.inputSources,
      ...(recorded
        ? { conditionalSelections: [block!.branch], conditionalSelections2P: [block!.secondPlayer!.branch] }
        : {}),
    },
  });
  // At 3.6 s 1P missed the note at 1 s and hit 2 s and three notes of the #WHEN branch; 2P hit 1, 2 and 3 s.
  const [first, second] = observed.ui.find((line) => line.includes(' seek '))!.split(' 2P: ');
  expect(first).toMatch(/combo=4 maxCombo=4 exScore=8 gauge=\S+ judgments=5 last=PERFECT@3\.5#4$/);
  expect(second).toMatch(/^combo=3 maxCombo=3 exScore=6 gauge=\S+ judgments=3 last=PERFECT@3#3$/);
  expect(observed.summary).toMatchObject({ playedNoteCount: 7, perfect: 6, poor: 1 });
  expect(observed.summary!.secondPlayer).toMatchObject({ playedNoteCount: 4, perfect: 4, poor: 0 });
});

test.each([
  ['1P', [[0, 1]]],
  ['2P', [[1, 0]]],
  ['neither', []],
] as const)("the host hears of each player's branches: %s misses", async (misses, reports) => {
  const { chart, conditionalChart } = chartWith('MISS>0');
  const preparedChart = preparePlaybackChart(
    resolveChart(chart),
    { conditionalChart, battleMode: 'TWO-PLAYER', judgeRuleset: 'lr2' },
    0,
    () => 0.5,
  );
  const heard: unknown[] = [];
  preparedChart.onConditionalTimeline = (_active, branches, secondPlayerBranches) =>
    heard.push([...branches, ...secondPlayerBranches!]);
  await play('lr2', {
    script: [...(misses === '1P' ? missed(1) : clean(1)), ...(misses === '2P' ? missed(2) : clean(2))],
    options: { preparedChart },
  });
  // The default path comes first, as the play starts.
  expect(heard).toEqual([[1, 1], ...reports]);
});
