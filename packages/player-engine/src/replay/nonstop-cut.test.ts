import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  BE_MUSIC_REPLAY_FORMAT,
  BE_MUSIC_REPLAY_VERSION,
  parseReplay,
  serializeReplay,
  type BeMusicReplay,
  type ReplayNote,
} from './format.ts';
import { splitNonstopReplay, type ReplayNonstopStage } from './nonstop.ts';

const FIRST: ReplayNonstopStage = {
  chart: { title: 'A' },
  offsetUs: 0,
  windowStartUs: 0,
  windowEndUs: 5_000_000,
  rate: 1,
};
const SECOND: ReplayNonstopStage = {
  chart: { title: 'B' },
  offsetUs: 4_000_000,
  windowStartUs: 5_000_000,
  rate: 1,
  randomDraws: [{ command: 'RANDOM', range: 2, value: 2 }],
};

/** A stitched play of two stages, a note each. */
function stitchedReplay(
  chart: Partial<BeMusicReplay['chart']> = {},
  play: Partial<BeMusicReplay['play']> = {},
): BeMusicReplay {
  return {
    format: BE_MUSIC_REPLAY_FORMAT,
    version: BE_MUSIC_REPLAY_VERSION,
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      title: 'Nonstop',
      headerBPM: 130,
      bpmRange: { min: 120, max: 200 },
      playFingerprint: 'bmfp0:stitched',
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: {},
      notes: [
        { channel: '11', type: 'normal', timeUs: 1_000_000 },
        { channel: '12', type: 'normal', timeUs: 6_000_000 },
      ],
      ...chart,
    },
    inputs: [
      { timeUs: 1_000_000, action: 'down', channels: ['11'], source: 0 },
      { timeUs: 6_000_000, action: 'down', channels: ['12'], source: 0 },
    ],
    play: {
      inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
      rules: createReplayRules('lr2'),
      end: { reason: 'complete' },
      gauge: { p1: 'GROOVE' },
      course: { kind: 'nonstop' },
      ...play,
    },
  };
}

function cut(replay: BeMusicReplay): [BeMusicReplay, BeMusicReplay] {
  const [first, second] = splitNonstopReplay(
    { replay, stages: [FIRST, SECOND], noteStages: [0, 1] },
    { ruleset: 'lr2' },
  );
  // Whatever a cut-out stage holds can be read back.
  for (const log of [first!, second!]) expect(parseReplay(serializeReplay(log))).toEqual(log);
  return [first!, second!];
}

describe('a stage cut out of a NONSTOP play', () => {
  test('names its own chart, and none of what only the stitched chart is', () => {
    const [first, second] = cut(stitchedReplay());
    expect([first.chart.title, second.chart.title]).toEqual(['A', 'B']);
    for (const { chart } of [first, second])
      for (const key of ['headerBPM', 'bpmRange', 'playFingerprint']) expect(chart).not.toHaveProperty(key);
    expect([first.play.randomDraws, second.play.randomDraws]).toEqual([undefined, SECOND.randomDraws]);
  });

  test('keeps the chart options the play was judged by', () => {
    const chartPlayOptions = { version: 0 as const, options: { judge: 'GOOD2BAD' as const, hellJudge: true as const } };
    const playerChartPlayOptions = { judge: 'GOOD2BAD' as const };
    for (const log of cut(stitchedReplay({ chartPlayOptions }, { playerChartPlayOptions }))) {
      expect(log.chart.chartPlayOptions).toEqual(chartPlayOptions);
      expect(log.play.playerChartPlayOptions).toEqual(playerChartPlayOptions);
    }
  });

  test('starts from the options, view and tempo in force at its window, and lists the changes in it', () => {
    const [first, second] = cut(
      stitchedReplay(
        {},
        {
          options: { hiSpeedFix: 'OFF', lift: 0 },
          optionChanges: [
            { timeUs: 2_000_000, values: { hiSpeedFix: 'MAX' } },
            { timeUs: 7_000_000, values: { lift: 1 } },
          ],
          view: { hiSpeed: 1 },
          viewChanges: [
            { timeUs: -500_000, hiSpeed: 2 },
            { timeUs: 5_000_000, hiSpeed: 3 },
            { timeUs: 7_000_000, hiSpeed: 4 },
          ],
          tempoChanges: [
            { timeUs: 2_000_000, tempo: 0.5 },
            { timeUs: 7_000_000, tempo: 1 },
          ],
        },
      ),
    );
    expect(first.play).toMatchObject({
      options: { hiSpeedFix: 'OFF', lift: 0 },
      optionChanges: [{ timeUs: 2_000_000, values: { hiSpeedFix: 'MAX' } }],
      view: { hiSpeed: 1 },
      viewChanges: [{ timeUs: -500_000, hiSpeed: 2 }],
      tempoChanges: [{ timeUs: 2_000_000, tempo: 0.5 }],
    });
    expect(first.play.tempo).toBeUndefined();
    expect(second.play).toMatchObject({
      options: { hiSpeedFix: 'MAX', lift: 0 },
      optionChanges: [{ timeUs: 3_000_000, values: { lift: 1 } }],
      view: { hiSpeed: 3 },
      viewChanges: [{ timeUs: 3_000_000, hiSpeed: 4 }],
      tempo: 0.5,
      tempoChanges: [{ timeUs: 3_000_000, tempo: 1 }],
    });
  });

  test('scrolls from the speed in force at its start, with the speeds drawn in its window', () => {
    const timeline = [
      { timeUs: 0, speed: 0.75 },
      { timeUs: 3_000_000, speed: 1.25 },
      { timeUs: 6_000_000, speed: 0.5 },
    ];
    const drawn = { modifier: 'ADD', section: 1, rate: 0.5 } as const;
    const [first, second] = cut(stitchedReplay({}, { scroll: { ...drawn, timeline } }));
    expect(first.play.scroll).toEqual({ ...drawn, timeline: timeline.slice(0, 2) });
    expect(second.play.scroll).toEqual({
      ...drawn,
      timeline: [
        { timeUs: 0, speed: 1.25 },
        { timeUs: 2_000_000, speed: 0.5 },
      ],
    });
    // The second stage starts at 4 s and its window opens at 5 s: it scrolls as the stitched play did by then.
    const between = [...timeline.slice(0, 2), { timeUs: 4_500_000, speed: 2 }, timeline[2]!];
    expect(cut(stitchedReplay({}, { scroll: { ...drawn, timeline: between } }))[1]!.play.scroll).toEqual({
      ...drawn,
      timeline: [
        { timeUs: 0, speed: 2 },
        { timeUs: 2_000_000, speed: 0.5 },
      ],
    });
    const removal = { modifier: 'REMOVE', changed: true } as const;
    expect(cut(stitchedReplay({}, { scroll: removal })).map(({ play }) => play.scroll)).toEqual([removal, removal]);
  });

  test('has no settings the play recorded none of', () => {
    for (const log of cut(stitchedReplay()))
      for (const key of ['options', 'optionChanges', 'view', 'viewChanges', 'tempo', 'tempoChanges', 'controlInputs'])
        expect(log.play).not.toHaveProperty(key);
  });

  test('gets the START / SELECT presses of its window, a release with its press', () => {
    const press = (timeUs: number, action: 'down' | 'up', code: string) => ({
      timeUs,
      action,
      button: '1P-start',
      code,
    });
    const [first, second] = cut(
      stitchedReplay(
        {},
        {
          controlInputs: [
            press(4_900_000, 'down', 'KeyQ'),
            press(5_100_000, 'down', 'Digit1'),
            press(5_200_000, 'up', 'KeyQ'),
            press(5_300_000, 'up', 'Digit1'),
          ],
        },
      ),
    );
    expect(first.play.controlInputs).toEqual([press(4_900_000, 'down', 'KeyQ'), press(5_200_000, 'up', 'KeyQ')]);
    expect(second.play.controlInputs).toEqual([press(1_100_000, 'down', 'Digit1'), press(1_300_000, 'up', 'Digit1')]);
  });

  test('has every time of its notes, inputs, judge rank and blocks on its own clock', () => {
    const replay = stitchedReplay({
      judgeRank: {
        timeline: [{ timeUs: 6_100_000, exRankValue: 100 }],
        stageRanks: [{ timeUs: 5_000_000, rank: 3, table: 'chart' }],
      },
      reversalTimeUs: 8_000_000,
      reversalActivationUs: 8_010_000,
      conditionalBlocks: [
        {
          timeUs: 5_500_000,
          defaultBranch: 0,
          branch: 1,
          secondPlayer: { branch: 0, timeUs: 5_600_000, earlierTimes: [{ timeUs: 5_650_000, until: 0 }] },
        },
        {
          timeUs: 5_700_000,
          defaultBranch: 0,
          branch: 1,
          previousReversal: { timeUs: 7_500_000 },
          parent: { block: 0, branch: 1 },
          earlierTimes: [{ timeUs: 5_900_000, until: 0 }],
        },
        { timeUs: 5_800_000, defaultBranch: 0, branch: 1, previousReversal: {} },
      ],
      conditionalLamp: 'NO_PLAY',
      arrangedNotes: {
        removed: [1],
        added: [
          {
            channel: '12',
            type: 'long',
            timeUs: 6_500_000,
            endTimeUs: 6_700_000,
            conditional: { block: 0, branch: 0 },
            deciding: { blocks: [0, 1] },
            changes: [
              { block: 0, timeUs: 6_600_000, endTimeUs: 6_800_000 },
              { block: 1, inPlay: false },
            ],
          },
        ],
        changesRecorded: true,
      },
    });
    Object.assign(replay.chart.notes[1]!, {
      type: 'long',
      lnMode: 1,
      endTimeUs: 7_000_000,
      playedEndTimeUs: 7_100_000,
      movedAtUs: 5_500_000,
      conditional: { block: 0, branch: 1 },
    });
    replay.inputs[1]!.undecided = { waited: true, noteTimeUs: 6_500_000 };
    const { chart, inputs } = cut(replay)[1];
    expect(chart).toMatchObject({
      judgeRank: {
        timeline: [{ timeUs: 2_100_000, exRankValue: 100 }],
        stageRanks: [{ timeUs: 1_000_000, rank: 3, table: 'chart' }],
      },
      reversalTimeUs: 4_000_000,
      reversalActivationUs: 4_010_000,
      conditionalBlocks: [
        {
          timeUs: 1_500_000,
          branch: 1,
          secondPlayer: { branch: 0, timeUs: 1_600_000, earlierTimes: [{ timeUs: 1_650_000, until: 0 }] },
        },
        {
          timeUs: 1_700_000,
          branch: 1,
          previousReversal: { timeUs: 3_500_000 },
          parent: { block: 0, branch: 1 },
          earlierTimes: [{ timeUs: 1_900_000, until: 0 }],
        },
        { timeUs: 1_800_000, branch: 1, previousReversal: {} },
      ],
      conditionalLamp: 'NO_PLAY',
      notes: [{ timeUs: 2_000_000, endTimeUs: 3_000_000, playedEndTimeUs: 3_100_000, movedAtUs: 1_500_000 }],
      arrangedNotes: {
        removed: [0],
        added: [
          {
            timeUs: 2_500_000,
            endTimeUs: 2_700_000,
            deciding: { blocks: [0, 1] },
            changes: [
              { block: 0, timeUs: 2_600_000, endTimeUs: 2_800_000 },
              { block: 1, inPlay: false },
            ],
          },
        ],
        changesRecorded: true,
      },
    });
    expect(inputs).toMatchObject([{ timeUs: 2_000_000, undecided: { waited: true, noteTimeUs: 2_500_000 } }]);
  });

  test('leaves out the beat of an added mine, which counts from the start of the course', () => {
    const replay = stitchedReplay();
    Object.assign(replay.chart.notes[1]!, { type: 'mine', damage: 10, silent: true, beat: 9 });
    const [note] = cut(replay)[1].chart.notes;
    expect(note).toMatchObject({ type: 'mine', damage: 10, silent: true });
    expect(note).not.toHaveProperty('beat');
  });

  test('has the long notes and mines added to its background scratch', () => {
    const backgroundNotes: ReplayNote[] = [
      { channel: '16', type: 'long', timeUs: 1_000_000, endTimeUs: 2_000_000, lnMode: 1, generatedLongNote: true },
      { channel: '16', type: 'mine', timeUs: 7_000_000, damage: 10, silent: true },
    ];
    const [first, second] = cut(stitchedReplay({ backgroundNotes }));
    expect(first.chart.backgroundNotes).toEqual([backgroundNotes[0]]);
    expect(second.chart.backgroundNotes).toEqual([{ ...backgroundNotes[1], timeUs: 3_000_000 }]);
  });

  test('is given up only where the play was', () => {
    const [first, second] = cut(
      stitchedReplay({ reversalTimeUs: 5_000_000 }, { end: { reason: 'quit-after-reversal', timeUs: 6_500_000 } }),
    );
    expect(first.play.end).toEqual({ reason: 'complete' });
    expect(second.play.end).toEqual({ reason: 'quit-after-reversal', timeUs: 2_500_000 });
  });
});
