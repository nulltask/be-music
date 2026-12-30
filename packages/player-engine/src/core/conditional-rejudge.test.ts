import { describe, expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser/core';
import { resolveReplayJudgmentTimeline, simulateReplay, type BeMusicReplay } from '../replay/index.ts';
import {
  at,
  playConditional,
  writeOutBranches,
  type ConditionalPlayRequest,
  type ConditionalRuleset,
} from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

/**
 * Presses near a `#CONDITIONAL` block, whose notes the replay records as the branches taken left them.
 * `playConditional` judges the replay again and fails when it gives other counts or another gauge than the play.
 */

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
const RULESETS: readonly ConditionalRuleset[] = ['lr2', 'beatoraja'];

function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: ConditionalRuleset,
  options?: ConditionalPlayRequest['options'],
) {
  return playConditional({ lines, script, judgeRuleset, ...(options !== undefined ? { options } : {}) });
}

/** The notes whose recorded state no tag tells: what the blocks did to them and which have a say in them. */
const recordedChanges = ({ chart }: BeMusicReplay, channel?: string) =>
  (chart.arrangedNotes?.added ?? [])
    .filter((note) => note.changes !== undefined && (channel === undefined || note.channel === channel))
    .map(({ timeUs, changes }) => ({ timeUs, changes }));

/** The judgments made at chart µs `atUs`, the time of a block: of the presses that waited for it. */
const judgedAt = (replay: BeMusicReplay, ruleset: ConditionalRuleset, atUs: number) =>
  resolveReplayJudgmentTimeline(replay, { ruleset }).events.filter((event) => event.atUs === atUs);

test('a note of a `#WHEN` branch in front of its block charges no empty POOR', async () => {
  // The first block halves the tempo at 2 s and moves the note of the second one, which stands a half measure before it.
  const lines = [
    '#00114:00000001',
    '#BPM05 120',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    '#00208:05',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    '#00214:0001',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  // The second press is still ahead of the note that the first one hit, so LR2 looks at the one behind it.
  const script = [...tap(1740, '14', 5), ...tap(1748, '14', 5)];
  const { counts, replay } = await play(lines, script, 'lr2');

  expect(replay.chart.conditionalBlocks).toMatchObject([{ branch: 0 }, { timeUs: 4_000_000, branch: 0 }]);
  expect(counts).toMatchObject({ pgreat: 1, poor: 1, emptyPoor: 0 });
});

describe('a play that ends on failure before a block', () => {
  // Sixteen notes nobody hits empty the gauge between 2 s and 3 s, where the block is.
  const lines = [
    '#TOTAL 300',
    '#00211:' + '01'.repeat(16),
    '#CONDITIONAL 3',
    '#WHEN POOR>=1',
    '#00312:01010101',
    '#DEFAULT',
    '#00313:01',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  const options = { gauge: 'HARD', endOnFailure: true } as const;

  test('charges the empty POOR of a press near a note of the block', async () => {
    expect((await play(lines, tap(2100, '13', 40), 'lr2', options)).counts.emptyPoor).toBe(1);
  });

  test('charges every one of them before the gauge empties', async () => {
    const presses = [...tap(2600, '13', 20), ...tap(2640, '13', 20), ...tap(2680, '13', 20)];
    expect((await play(lines, presses, 'beatoraja', options)).counts.emptyPoor).toBe(2);
  });

  test('counts a press that waited for the block when the gauge emptied', async () => {
    // 60 ms early for the first note of the branch, which only the block brings in.
    const branch = ['#CONDITIONAL 3', '#WHEN POOR>=1', '#00312:01', '#DEFAULT', '#00313:01', '#ENDCONDITIONAL'];
    const chart = ['#TOTAL 300', '#RANK 3', '#00211:' + '01'.repeat(16), ...branch, '#00511:01'];
    for (const ruleset of RULESETS) await play(chart, tap(2940, '12', 20), ruleset, options);
  });
});

test.each(['TWO-PLAYER', 'OFF'] as const)(
  'a play that ended on failure takes no block it never reached: %s',
  async (battleMode) => {
    // The gauge empties before the block at measure 3; a seek past it rebuilds the play to its end.
    const lines = [
      '#TOTAL 300',
      '#00111:' + '01'.repeat(16),
      '#CONDITIONAL 3',
      '#WHEN POOR>=1',
      '#00312:01010101',
      '#DEFAULT',
      '#00313:01',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    const options = { gauge: 'HARD', endOnFailure: true, battleMode, judgeRuleset: 'lr2' } as const;
    const source = parseBMS(['#BPM 240', '#WAV01 a.wav', ...lines].join('\n'));
    const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
    const played = await observePlay({
      driver: 'manual',
      chart,
      options: { ...options, conditionalChart },
      script: [],
    });
    const { inputs, chart: recorded } = played.replay!;
    expect(recorded.conditionalBlocks![0]!.branch).toBeUndefined();
    const view = {
      ...options,
      conditionalChart,
      replayInputs: inputs,
      conditionalSelections: [undefined],
      conditionalSelections2P: [undefined],
    };
    for (const script of [[], [command(500, { kind: 'seek', seconds: 4.5 })]]) {
      const { summary } = await observePlay({ driver: 'manual', chart, options: view, script });
      expect(summary).toEqual(played.summary);
    }
  },
);

test('a press on a shared tap goes to it, not to a long note of the branch at the same instant', async () => {
  const lines = [
    '#LNTYPE 1',
    '#00111:01',
    '#00311:01',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=1',
    '#00351:0101',
    '#DEFAULT',
    '#00312:01',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  for (const ruleset of RULESETS) {
    const { counts } = await play(lines, [...tap(1000, '11', 20), ...tap(2985, '11', 20)], ruleset);
    expect(counts.pgreat).toBe(2);
  }
});

test('an empty POOR breaks the combo where the press was', async () => {
  const lines = [
    '#TOTAL 500',
    '#RANK 3',
    '#00111:0000000000000001',
    '#CONDITIONAL 2',
    '#WHEN MISS==0',
    '#00213:00010000',
    '#DEFAULT',
    '#00215:00000001',
    '#ENDCONDITIONAL',
    '#00311:01010101',
    '#00411:01010101',
  ];
  const script = [...tap(1800, '13', 20), ...tap(1875, '11', 20), ...tap(2250, '13', 20)];
  for (let atMs = 3000; atMs <= 4750; atMs += 250) script.push(...tap(atMs, '11', 20));
  for (const ruleset of RULESETS) {
    const { counts, replay, summary } = await play(lines, script, ruleset);
    expect(counts).toMatchObject({ pgreat: 10, poor: 0 });
    const again = simulateReplay(replay, { ruleset });
    expect({ maxCombo: again.maxCombo, fullCombo: again.fullCombo }).toEqual({
      maxCombo: replay.results!.native!.maxCombo,
      fullCombo: summary.fullCombo,
    });
  }
});

describe('a block at a rounded position', () => {
  // `2.666667` is past two thirds of measure 2, by more than a microsecond where a measure is long.
  test.each([60, 90, 120, 240, 300])('switches the notes at the position it means at BPM %i', async (bpm) => {
    const lines = [
      `#BPM ${bpm}`,
      '#00111:01',
      '#CONDITIONAL 2.666667',
      '#WHEN MISS>0',
      '#00213:000001',
      '#DEFAULT',
      '#00211:000001',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    const at = (measure: number) => (measure * 240_000) / bpm;
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, [...tap(at(2 + 2 / 3), '13'), ...tap(at(5), '11')], ruleset);
      expect(counts).toEqual({ ...NONE, pgreat: 2, poor: 1 });
    }
  });

  test('takes the tempo a branch sets at the position it means', async () => {
    const lines = [
      '#BPM01 480',
      '#00111:01',
      '#CONDITIONAL 2.666667',
      '#WHEN MISS>0',
      '#00208:000001',
      '#DEFAULT',
      '#ENDCONDITIONAL',
      '#00511:01',
    ];
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, tap(2666.667 + (7 / 3) * 500, '11'), ruleset);
      expect(counts).toEqual({ ...NONE, pgreat: 1, poor: 1 });
    }
  });
});

test('an empty POOR is charged near a note that leaves with the block its own is nested in', async () => {
  const lines = [
    '#CONDITIONAL 2.75',
    '#WHEN MAXCOMBO<4',
    '#DEFAULT',
    '#CONDITIONAL 3.25',
    '#DEFAULT',
    '#00316:01000000',
    '#ENDCONDITIONAL',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  expect((await play(lines, tap(2254, '16', 20), 'lr2')).counts.emptyPoor).toBe(1);
  expect((await play(lines, tap(2700, '16', 20), 'beatoraja')).counts.emptyPoor).toBe(1);
});

test('a press takes the note it saw, not one the tempo of the branch brings nearer', async () => {
  const lines = [
    '#RANK 3',
    '#BPM01 720',
    '#00212:000101' + '00'.repeat(13),
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    '#00208:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 6',
    '#WHEN COMBO>=99',
    '#00608:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00714:01',
  ];
  for (const ruleset of RULESETS) await play(lines, [...tap(1995, '12', 20), ...tap(2041, '12', 20)], ruleset);
});

describe('a press that waited for a block comes after the judgments made meanwhile', () => {
  const branch = (measure: number, ...lines: string[]): string[] => [
    `#CONDITIONAL ${measure}`,
    '#WHEN COMBO>=0',
    ...lines,
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const combo = [...tap(1000, '11', 20), ...tap(1250, '11', 20), ...tap(1500, '11', 20)];
  // The note on 12 is missed at 1990 ms, between the press at 1985 ms and the block at 2 s it waits for.
  const missed = ['#RANK 3', '#TOTAL 300', '#00111:01010100', at(1, '12', 790)];

  test.each(['OFF', 'TWO-PLAYER'] as const)('the combo and the gauge: %s', async (battleMode) => {
    const lines = [...missed, ...branch(2, '#00211:01')];
    const { replay } = await play(lines, [...combo, ...tap(1985, '11', 20)], 'lr2', { battleMode });
    expect(judgedAt(replay, 'lr2', 2_000_000)).toMatchObject([{ judgment: 'pgreat', noteTimeUs: 2_000_000 }]);
    expect(replay.results!.native!.maxCombo).toBe(3);
  });

  test('the counts of a play the gauge ends', async () => {
    // Four notes missed early leave the gauge at 60. The press at 2840 ms is a BAD for the branch's note at 3 s, and the
    // four notes missed at 2920 ms take the gauge past 30, where LR2 lowers the damage: the BAD costs less after them, so
    // the gauge outlives one more POOR. The notes at the end keep LR2 from raising the damage of a short chart.
    const lines = [
      '#RANK 3',
      '#TOTAL 300',
      ...[0, 50, 100, 150].map((atMs) => at(1, '12', atMs)),
      ...['12', '13', '14', '15'].map((channel) => at(2, channel, 720)),
      ...branch(3, '#00311:01'),
      '#00412:' + '01'.repeat(16),
      ...Array.from({ length: 16 }, (_, index) => `#0${10 + index}11:${'01'.repeat(64)}`),
    ];
    for (const ruleset of RULESETS)
      for (const battleMode of ['OFF', 'TWO-PLAYER'] as const) {
        const options = { gauge: 'HARD', endOnFailure: true, battleMode } as const;
        const { counts } = await play(lines, tap(2840, '11', 20), ruleset, options);
        if (ruleset === 'lr2') expect(counts).toEqual({ ...NONE, bad: 1, poor: 12 });
      }
  });

  test('a later press and the releases on its lane', async () => {
    const lines = [
      ...missed,
      '#LNTYPE 1',
      '#00151:' + '00'.repeat(200),
      ...branch(2, at(2, '51', 0), at(2, '51', 500)),
    ];
    for (const lnMode of [1, 2, 3])
      for (const ruleset of RULESETS)
        for (const holdMs of [5, 100, 520])
          await play(
            [...lines, `#LNMODE ${lnMode}`],
            [...combo, ...tap(1985, '11', holdMs), ...tap(1985 + holdMs + 5, '11', 20)],
            ruleset,
          );
  });

  test('across two blocks', async () => {
    const lines = [
      ...missed,
      at(2, '12', 40),
      ...branch(2, '#00213:01'),
      ...branch(2.05, at(2, '11', 60)),
      '#00311:01',
    ];
    const script = [...combo, ...tap(1985, '11', 10), ...tap(1997, '13', 10), ...tap(2045, '12', 10)];
    for (const ruleset of RULESETS) await play(lines, script, ruleset);
  });

  test.each([
    // The LN is in play until the block, so the press judges it as it goes on, a BAD, and the tap behind it.
    { lnMode: 1, bad: 3, poor: 1 },
    // A charge note stops it.
    { lnMode: 2, bad: 1, poor: 2 },
  ])('LR2 goes on through a long note the block takes away in #LNMODE $lnMode', async ({ lnMode, bad, poor }) => {
    const fallback = [
      '#CONDITIONAL 2',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00251:' + '00'.repeat(8) + '0101' + '00'.repeat(190),
    ];
    const lines = [
      '#RANK 3',
      '#LNTYPE 1',
      `#LNMODE ${lnMode}`,
      at(1, '11', 985),
      ...fallback,
      '#ENDCONDITIONAL',
      at(2, '11', 50),
      '#00411:01',
    ];
    const { counts } = await play(lines, tap(1855, '11', 20), 'lr2');
    expect(counts).toEqual({ ...NONE, bad, poor });
  });

  test('a charge note the block takes away stops them before a tap of the branch at the same instant', async () => {
    // The press is a late BAD for the note before the block. Both notes stand 20 ms after the press.
    const fallback = ['#DEFAULT', at(2, '51', 0), at(2, '51', 500), '#ENDCONDITIONAL'];
    const head = ['#RANK 3', '#LNTYPE 1', '#LNMODE 2'];
    const lines = [...head, at(1, '11', 830), '#CONDITIONAL 2', '#WHEN COMBO>=0', '#00211:01'];
    const { counts } = await play([...lines, ...fallback, '#00411:01'], tap(1980, '11', 10), 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 2 });
  });

  test('a note of the branch in the place of the one a press hit holds up the BADs of LR2 after it', async () => {
    // Before the block the next note is the long one, which would stop them. After it, it is the tap of the branch.
    const branch = ['#CONDITIONAL 2', '#WHEN COMBO>=0', at(2, '11', 0), at(2, '11', 60)];
    const fallback = ['#DEFAULT', at(2, '11', 0), at(2, '51', 25), at(2, '51', 30), '#ENDCONDITIONAL'];
    const lines = ['#RANK 0', '#LNTYPE 1', ...branch, ...fallback, '#00411:01'];
    const { counts } = await play(lines, tap(1948, '11', 10), 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 2, poor: 1 });
  });

  test('a long note at the instant of the tap a press hit does not hold up the BADs of LR2 after it', async () => {
    // The press is an early BAD for both taps, and the note on the other lane comes before the block.
    const branch = ['#CONDITIONAL 2', '#WHEN COMBO>=9', at(2, '51', 10), at(2, '51', 15)];
    const fallback = ['#DEFAULT', at(2, '11', 20), '#ENDCONDITIONAL'];
    const lines = ['#RANK 3', '#LNTYPE 1', at(1, '12', 900), at(2, '11', 10), ...branch, ...fallback, '#00411:01'];
    const script = [...tap(1830, '11', 10), ...tap(1900, '12', 10), ...tap(4000, '11', 10)];
    const { counts, replay } = await play(lines, script, 'lr2');
    expect(counts).toEqual({ ...NONE, pgreat: 2, bad: 2 });
    expect(replay.results!.native!.maxCombo).toBe(2);
  });

  test('an ANY KEY press takes its lane once the block has taken a note away, and finds none there', async () => {
    // Under STRICTMINE the mine of the default could take the press as well. Neither the lane of the key nor the one the
    // press would have gone to has a note then.
    const fallback = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#DEFAULT', '#00211:01', at(2, 'D1', 40), '#ENDCONDITIONAL'];
    const lines = ['#BMD', '#OPTION STRICTMINE', ...fallback, '#00413:01'];
    for (const judgeRuleset of RULESETS) {
      const options = { anyKey: true };
      const { counts } = await play(lines, tap(1960, '15', 20), judgeRuleset, options);
      expect(counts).toEqual(
        (await play(writeOutBranches(lines, [0]), tap(1960, '15', 20), judgeRuleset, options)).counts,
      );
      expect(counts).toEqual({ ...NONE, poor: 1 });
    }
  });

  test('under another ruleset, as the play under it', async () => {
    const lines = [...missed, ...branch(2, '#00211:01'), '#00311:01'];
    const script = [...combo, ...tap(1985, '11', 20), ...tap(3000, '11', 20)];
    const plays: Awaited<ReturnType<typeof play>>[] = [];
    for (const ruleset of RULESETS) plays.push(await play(lines, script, ruleset));
    for (const { replay } of plays)
      for (const [index, ruleset] of RULESETS.entries()) {
        const { judge, maxCombo } = simulateReplay(replay, { ruleset });
        const { native } = plays[index]!.replay.results!;
        expect({ ruleset, judge, maxCombo }).toEqual({ ruleset, judge: native!.judge, maxCombo: native!.maxCombo });
      }
  });
});

test('under another ruleset, a press waits for a block that could have taken its note away and did not', async () => {
  // The branch has the start of a long note alone, which would pair up with whatever long-note object is on the lane. LR2
  // does not give the press to the mine or to the note in front of it before the block has decided about that note. The
  // second block has a note on the lane too, so the tags alone do not tell which notes are in play.
  const lines = [
    '#RANK 3',
    '#LNTYPE 1',
    '#00211:01',
    at(2, '13', 950),
    '#00314:01',
    '#003D4:0001',
    '#CONDITIONAL 3',
    '#WHEN POOR>=1',
    '#00454:02000000',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 5',
    '#WHEN POOR>=99',
    '#00514:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
  ];
  const script = [...tap(2000, '11', 20), ...tap(2820, '14', 20), ...tap(2950, '13', 20)];
  const [lr2, beatoraja] = [await play(lines, script, 'lr2'), await play(lines, script, 'beatoraja')];

  // Its BAD comes after the hit on the other lane.
  expect(lr2.replay.results!.native).toMatchObject({ judge: { pgreat: 2, bad: 1 }, maxCombo: 2 });
  for (const { replay } of [lr2, beatoraja]) {
    expect(simulateReplay(replay, { ruleset: 'lr2' })).toMatchObject({ judge: { pgreat: 2, bad: 1 }, maxCombo: 2 });
    expect(judgedAt(replay, 'lr2', 3_000_000)).toMatchObject([{ judgment: 'bad', channel: '14' }]);
    expect(replay.chart.notes.filter(({ deciding }) => deciding !== undefined)).toMatchObject([
      { channel: '14', timeUs: 3_000_000, deciding: { blocks: [0] } },
      { channel: '14', type: 'mine', deciding: { blocks: [0] } },
      { channel: '14', timeUs: 5_000_000, deciding: { blocks: [0, 1] } },
    ]);
  }
});

test('under another ruleset, a press waits for a block that has a note where one of a later block is in play', async () => {
  // The default note of the second block stands before that block, so it is in play whatever happens. The first block has
  // a note in the same place.
  const lines = [
    '#RANK 3',
    '#00211:01',
    at(2, '13', 950),
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    '#00314:01',
    '#003D4:0001',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 4',
    '#DEFAULT',
    '#00314:02',
    '#ENDCONDITIONAL',
  ];
  const script = [...tap(2000, '11', 20), ...tap(2820, '14', 20), ...tap(2950, '13', 20)];
  for (const { replay } of [await play(lines, script, 'lr2'), await play(lines, script, 'beatoraja')])
    expect(simulateReplay(replay, { ruleset: 'lr2' })).toMatchObject({ judge: { pgreat: 2, bad: 1 }, maxCombo: 2 });
});

test('an empty POOR is measured against no note that a later block could still have brought back', async () => {
  // The first block leaves the object at 3 s alone, so it is a note, and the second one could have ended a long note that
  // it starts. The first press takes the note, and the second one has nothing ahead.
  const lines = [
    '#RANK 3',
    '#LNTYPE 1',
    '#CONDITIONAL 1',
    '#WHEN COMBO>=0',
    '#00353:02000000',
    '#DEFAULT',
    '#00311:0002',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 3',
    '#WHEN POOR>=1',
    '#00353:00020000',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  const { counts, replay } = await play(lines, [...tap(2900, '13', 20), ...tap(2990, '13', 5)], 'lr2');
  expect(replay.chart.notes.filter(({ deciding }) => deciding?.blocks.includes(1))).not.toHaveLength(0);
  expect(counts).toMatchObject({ emptyPoor: 0 });
});

describe('a press before the tempo of a branch moves the notes sees them where they stood', () => {
  const strict = ['#BMD', '#OPTION STRICTMINE'];
  /** A block at `measure` whose branch makes the measure last half a second, and takes `lines`. */
  const halved = (
    measure: number,
    lines: readonly string[] = [],
    when = 'COMBO>=0',
    fallback: readonly string[] = [],
  ): string[] => [
    `#CONDITIONAL ${measure}`,
    `#WHEN ${when}`,
    `#${String(measure).padStart(3, '0')}02:0.5`,
    ...lines,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
  ];
  const anyKey = { anyKey: true };

  test('the note an ANY KEY press would go to', async () => {
    // The press is nearer to the shared note after the block than to the one before it, so it waits for the branch,
    // which brings a nearer one still. The note before the block alone would not make it wait: it is missed by then.
    for (const [ruleset, missMs] of [
      ['lr2', 200],
      ['beatoraja', 150],
    ] as const) {
      const pressMs = 2000 - missMs + 135;
      const shared = [at(1, '13', 995 - missMs), at(2, '11', pressMs + 120 - 2000), '#00411:01'];
      const lines = ['#RANK 3', ...shared, ...halved(2, ['#00212:01'])];
      const { counts, judges } = await play(lines, tap(pressMs, '15', 20), ruleset, anyKey);
      expect(counts).toMatchObject({ bad: 0, poor: 3 });
      expect(judges.filter((line) => line.includes('ch=12') && !line.includes('POOR'))).toHaveLength(1);
    }
  });

  test('the STRICTMINE item that takes it', async () => {
    // The mine at 2080 ms moves to 2040 ms, ahead of the note, and takes the press.
    const lines = [...strict, '#RANK 3', at(2, 'D1', 80), at(2, '11', 100), ...halved(2), '#00411:01'];
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, tap(1970, '11', 20), ruleset);
      expect(counts).toEqual({ ...NONE, poor: 2 });
    }
  });

  test('the note LR2 carries a BAD on to', async () => {
    // The branch's note stands 250 ms from the press until the block, out of the BAD window, and 200 ms - 5 ms after it.
    const lines = ['#RANK 3', at(1, '11', 985), ...halved(2, [at(2, '11', 100)]), '#00411:01'];
    const { counts } = await play(lines, tap(1855, '11', 20), 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 2 });
  });

  test.each([
    ['shared', [at(2, '11', 75)], []],
    ['default', [], [at(2, '11', 75)]],
  ])(
    'the note LR2 carries a BAD on to, when the branch has one where the %s note hit was',
    async (_, shared, fallback) => {
      // The branch doubles the tempo from its start and has a note where the press hit one. The next one stands 288 ms
      // from the press until the block, out of the BAD window, and 163 ms after it.
      const branch = ['#00208:01', at(2, '11', 75), at(2, '11', 250)];
      const block = ['#CONDITIONAL 2', '#WHEN COMBO>=0', ...branch, '#DEFAULT', ...fallback, '#00602:1.5'];
      const lines = ['#RANK 2', '#BPM01 480', ...shared, ...block, '#ENDCONDITIONAL', '#00411:01'];
      const { counts } = await play(lines, tap(1962, '11', 10), 'lr2');
      expect(counts.bad).toBe(2);
    },
  );

  test('a note an earlier block took away', async () => {
    // The block at 2 s leaves the note at 3020 ms out, so the press goes to the one at 3040 ms.
    const first = ['#CONDITIONAL 2', '#WHEN COMBO>=0', at(3, '12', 40), '#DEFAULT', at(3, '13', 20), '#ENDCONDITIONAL'];
    const lines = ['#RANK 3', ...first, ...halved(3), '#00511:01'];
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, tap(2900, '15', 20), ruleset, anyKey);
      expect(counts).toEqual({ ...NONE, bad: 1, poor: 1 });
    }
  });

  test('a mine that passed on the lane an earlier press got from the block', async () => {
    // Both presses wait for the note of the branch. The mine at 1950 ms takes the first one, which then holds the lane
    // as the mine passes, so it is gone for the second.
    const branch = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00211:01', '#DEFAULT', '#ENDCONDITIONAL'];
    const lines = [...strict, '#RANK 2', at(1, 'D1', 950), ...branch, '#00411:01'];
    const script = [...tap(1900, '15', 300), ...tap(1970, '16', 20)];
    for (const ruleset of RULESETS) {
      const { counts } = await play(lines, script, ruleset, anyKey);
      expect(counts).toMatchObject({ great: 1, bad: 0 });
    }
  });

  test('a press that waited though an item takes it', async () => {
    // The first block makes measure 2 half a second long, so the second one is at 3500 ms. It may take the mine after it
    // away, so the first press waits, and the second one, which reaches no note, waits behind it on no lane. The third
    // one takes its note at once: the note would be missed before the block.
    const second = halved(4, [], 'MISS>=99', [at(4, 'D5', 100)]);
    const lines = [...strict, '#RANK 3', at(3, '11', 750), ...halved(2), ...second, '#00611:01'];
    const script = [...tap(3000, '15', 20), ...tap(3030, '11', 20), ...tap(3260, '13', 20)];
    for (const ruleset of RULESETS) {
      const { counts, replay } = await play(lines, script, ruleset, anyKey);
      // The first two waited for the block: only the second of them draws an empty POOR there, and the third took its
      // note before.
      const events = resolveReplayJudgmentTimeline(replay, { ruleset }).events.slice(0, 2);
      expect(events.map(({ atUs, judgment }) => [atUs, judgment])).toEqual([
        [3_260_000, 'pgreat'],
        [3_500_000, 'empty-poor'],
      ]);
      expect(counts).toMatchObject({ pgreat: 1 });
    }
  });
});

test("a BAD's chain waits for a block that can bring another note back at the place it comes to", async () => {
  // The long note at 2 s ends at 2.5 s, or at 2.25 s in the branch of the block at 1 s, and the block at 2 s can change
  // that again. The press at 1.83 s is a BAD on the note at 1.96 s and goes on to the long note once that block is past,
  // so the press at 1.97 s still has it ahead.
  const lines = [
    '#LNTYPE 1',
    at(1, '11', 960),
    '#00251:0001',
    '#00251:01',
    '#CONDITIONAL 1',
    '#WHEN COMBO>=0',
    '#00251:00010000',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    '#00351:01',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#00512:01',
  ];
  const { counts, judges } = await play(lines, [...tap(1830, '11', 10), ...tap(1970, '11', 10)], 'lr2');
  expect(counts).toEqual({ ...NONE, bad: 2, poor: 2, emptyPoor: 1 });
  expect(judges[2]).toMatch(/^2000\.000 BAD .*delta=-170/);
});

test('an empty POOR is charged against no note that one block took away and the next brings back', async () => {
  // The block at 1 s starts a long note at 2.5 s, which ends at 4 s, over the note at 3 s. The one at 3 s takes its end
  // away, and the note is back. LR2 looks at the next note not judged yet: after the BAD of the long note there is none.
  const lines = [
    '#LNTYPE 1',
    '#00315:01',
    '#CONDITIONAL 1',
    '#WHEN COMBO>=0',
    '#00255:0001',
    '#DEFAULT',
    '#ENDCONDITIONAL',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    '#DEFAULT',
    '#00455:01',
    '#ENDCONDITIONAL',
    '#00511:01',
  ];
  const { counts, replay } = await play(lines, [...tap(2500, '15', 10), ...tap(2530, '15', 10)], 'lr2');
  expect(counts).toEqual({ ...NONE, bad: 1, poor: 2 });
  expect(recordedChanges(replay, '15')).toEqual([
    { timeUs: 3_000_000, changes: [{ block: 1, inPlay: true }] },
    { timeUs: 4_000_000, changes: [{ block: 0, inPlay: false }] },
  ]);
});

describe('an input before a block whose branch changes the reversal is judged by the one of then', () => {
  const block = (when: readonly string[], otherwise: readonly string[] = []) => [
    '#BPM05 -120',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    ...when,
    '#DEFAULT',
    ...otherwise,
    '#ENDCONDITIONAL',
  ];
  // Leaves the play, which a reversal keeps going.
  const quit = command(9000, { kind: 'interrupt', reason: 'escape' });

  test.each([
    // The mine ahead takes the press before the block brings the reversal in front of it, and no note charges one.
    ['brings one', block([at(3, '08', 0, '05')]), {}, 0],
    // The mine is past the reversal the block takes away, so the press charges an empty POOR on the note behind it.
    ['takes one away', block([], [at(3, '08', 0, '05')]), { timeUs: 3_000_000 }, 1],
  ])('a press ahead of a mine: the block %s', async (_name, lines, previousReversal, emptyPoor) => {
    const chart = [...lines, at(3, 'D3', 150), at(3, '13', 250), '#00511:01'];
    const { counts, replay } = await play(chart, [...tap(2950, '13', 20), quit], 'lr2');
    expect(replay.chart.conditionalBlocks).toMatchObject([{ branch: 0, previousReversal }]);
    expect(counts.emptyPoor).toBe(emptyPoor);
  });

  test('a long note let go before its tail waits for it, though the block then puts the reversal before the tail', async () => {
    const lines = ['#RANK 3', '#LNMODE 1', at(2, '51', 0), at(3, '51', 100), ...block([at(3, '08', 0, '05')])];
    const { replay } = await play([...lines, '#00511:01'], [...tap(2000, '11', 960), quit], 'beatoraja');
    expect(replay.chart).toMatchObject({ reversalTimeUs: 3_000_000, conditionalBlocks: [{ previousReversal: {} }] });
  });
});

test('a note that a block moves in front of its own never comes in', async () => {
  // The mine at 1250 ms stands in front of its own block at 1500 ms. The first block doubles the tempo and brings them to
  // 1125 ms and 1250 ms, so the block is due where the mine was. A press there finds no mine.
  const nested = [
    '#BPM09 480',
    '#CONDITIONAL 1',
    '#WHEN COMBO>=0',
    '#00108:0900',
    '#CONDITIONAL 1.5',
    '#WHEN COMBO>=0',
    '#001D1:00ZZ0000',
    '#ENDCONDITIONAL',
    '#ENDCONDITIONAL',
    '#00311:01',
  ];
  const { counts, replay } = await play(nested, tap(1255, '11', 5), 'lr2');
  expect(counts).toMatchObject({ bad: 0, poor: 1 });
  expect(recordedChanges(replay, '11')).toContainEqual({
    timeUs: 1_250_000,
    changes: [{ block: 0, timeUs: 1_125_000 }],
  });
});

test('a press ahead of a mine that two blocks move', async () => {
  // The mine goes from 3500 ms to 3250 ms, and from 3031.25 ms on to 3906.25 ms. A press between the two blocks finds it
  // 235 ms ahead, before the note, so the note charges no empty POOR.
  const first = ['#CONDITIONAL 3', '#WHEN COMBO>=0', '#00308:01', '#ENDCONDITIONAL'];
  const second = ['#CONDITIONAL 3.0625', '#WHEN COMBO>=0', `#00308:0002${'00'.repeat(14)}`, '#ENDCONDITIONAL'];
  const lines = ['#BPM01 480', '#BPM02 120', '#003D4:0001', '#00314:00000001', ...first, ...second, '#00511:01'];
  const { counts, replay } = await play(lines, tap(3015, '14', 5), 'lr2');
  expect(counts).toEqual({ ...NONE, poor: 2 });
  expect(recordedChanges(replay, '14')[0]).toEqual({
    timeUs: 3_500_000,
    changes: [
      { block: 0, timeUs: 3_250_000 },
      { block: 1, timeUs: 3_906_250 },
    ],
  });
});

describe('a press between a block that moves an object and the one that decides it', () => {
  // The block at 3 s doubles the tempo, so the next one is at 3031.25 ms and an object half a measure on at 3250 ms.
  // One object lies between the two, on another lane.
  const first = [
    '#BPM01 480',
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    '#00308:01',
    '#ENDCONDITIONAL',
    `#003D1:0001${'00'.repeat(30)}`,
  ];
  const second = (when: readonly string[], otherwise: readonly string[] = []) => [
    '#CONDITIONAL 3.0625',
    '#WHEN COMBO>=0',
    ...when,
    '#DEFAULT',
    ...otherwise,
    '#ENDCONDITIONAL',
  ];
  const press = tap(3015, '14', 5);

  test('waits for the block behind a mine it may take away', async () => {
    // The mine is 235 ms ahead, in front of a note. The block takes both away, and brings the next mine from more than a
    // second ahead to 320 ms, where it takes the press.
    const [when, otherwise] = [[`#00308:0002${'00'.repeat(14)}`], ['#003D4:0001', '#00314:00000001']];
    const lines = ['#BPM02 1920', ...first, ...second(when, otherwise), '#005D4:0001', '#00611:01'];
    const { counts, replay } = await play(lines, press, 'lr2');
    expect(counts).toEqual({ ...NONE, poor: 1 });
    // The block switches the mine off by its tag.
    expect(recordedChanges(replay, '14')[0]).toEqual({
      timeUs: 3_500_000,
      changes: [{ block: 0, timeUs: 3_250_000 }],
    });
  });

  test("ends the chain of its BAD ahead of a note that only the block moves into LR2's reach", async () => {
    // The press is 110 ms early for the note at 3125 ms. The next note is 454 ms ahead, and 126 ms once the block has made
    // the tempo four times as fast.
    const branch = [`#00308:0002${'00'.repeat(14)}`, `#00314:${'00'.repeat(15)}01`];
    const lines = ['#BPM02 1920', ...first, '#00314:00010000', ...second(branch), '#00511:01'];
    const { counts } = await play(lines, press, 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 2 });
  });

  test('finds no note that the first block took out and the last one could still bring back', async () => {
    // The object of the block at 1.25 pairs the long-note objects of the lane anew, which takes a long note of the default
    // out of play. The STOP of the next block moves its place, and the last block decides about it. The first press takes
    // the two notes there with its BAD, so the second one has no note ahead.
    const lines = [
      '#BPM 60',
      '#BPM09 480',
      '#STOP01 48',
      '#00151:00000000000100000000000000000000',
      '#CONDITIONAL 1.25',
      '#WHEN COMBO>=0',
      '#00151:00000000000000000000000100000000',
      '#DEFAULT',
      '#00108:0900',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 1.375',
      '#WHEN COMBO>=0',
      '#00109:0000000001000000',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 1.625',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00151:00000000000000000000000100000000',
      '#00151:01000001',
      '#ENDCONDITIONAL',
    ];
    const { counts, replay } = await play(lines, [...tap(4307, '11', 5), ...tap(4362, '11', 5)], 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 2, poor: 1 });
    expect(recordedChanges(replay)[0]).toEqual({
      timeUs: 4_343_750,
      changes: [
        { block: 0, inPlay: false },
        { block: 1, timeUs: 4_468_750, endTimeUs: 4_500_000 },
      ],
    });
  });

  test('finds no note that the first block took out before the last one moved it', async () => {
    // The long note of the block at 0.875 covers the object at 1.625, which the block at 1.125 decides about and moves.
    // Its head draws a BAD for an early release, and the second press has nothing behind it.
    const lines = [
      '#BPM 180',
      '#BPM05 -120',
      '#BPM06 240',
      '#CONDITIONAL 0.875',
      '#WHEN COMBO>=0',
      '#00163:00010000000000000000000000010000',
      '#DEFAULT',
      '#00008:00000600',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 1.125',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00108:00000500',
      '#00123:00000000000000000000000001000000',
      '#ENDCONDITIONAL',
    ];
    const { counts, replay } = await play(lines, [...tap(1085, '23', 5), ...tap(1200, '23', 5)], 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1 });
    expect(recordedChanges(replay)).toContainEqual({ timeUs: 2_166_667, changes: [{ block: 0, inPlay: false }] });
  });

  test('waits for the last block to bring back a long note that moved', async () => {
    // The block at 0.875 keeps the tempo and moves the objects behind it. Its long note at 1.25 has the two objects outside
    // the blocks and one of each of the later two. Without that of the block at 1.1875, the lane has two taps and a mine
    // until the last block, which leaves the long note. The press is a GOOD on its head, whose release waits for the tail.
    const lines = [
      '#BPM01 480',
      '#00161:0000010000000001',
      '#CONDITIONAL 0.875',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00008:0000000000000001',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 1.1875',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00161:00010000',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 1.25',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#001E1:00000000000100000000000000000000',
      '#00161:00010000',
      '#ENDCONDITIONAL',
    ];
    const { counts, replay } = await play(lines, tap(1170, '21', 3), 'lr2');
    expect(counts).toEqual({ ...NONE, good: 1 });
    expect(recordedChanges(replay)[0]).toEqual({
      timeUs: 1_062_500,
      changes: [
        { block: 0, timeUs: 1_250_000, endTimeUs: 1_875_000 },
        { block: 1, inPlay: false },
        { block: 2, inPlay: true },
      ],
    });
  });

  test('leaves a tap where its first block moved it, beyond the reach of a press before the next one', async () => {
    // The first block, at 2.8 s, brings in the tap at 3.5 s and a stop, which moves the tap at 4.17 s to 4.83 s. The second
    // block, at 3.6 s, moves it to 4.5 s. The second press is within a second of the first of those places alone.
    const lines = [
      '#BPM 150',
      '#BPM07 90',
      '#STOP01 48',
      '#00212:00000000000000000001000000000000',
      '#CONDITIONAL 1.75',
      '#WHEN COMBO>=0',
      '#00209:00000100',
      '#00252:00000001000000000000000000000000',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2.25',
      '#WHEN COMBO>=0',
      '#DEFAULT',
      '#00208:0007',
      '#ENDCONDITIONAL',
    ];
    const { counts, replay } = await play(lines, [...tap(3315, '12', 5), ...tap(3440, '12', 5)], 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 1 });
    expect(recordedChanges(replay)).toEqual([
      {
        timeUs: 4_166_667,
        changes: [
          { block: 0, timeUs: 4_833_333 },
          { block: 1, timeUs: 4_500_000 },
        ],
      },
    ]);
  });

  test('ends the chain of its BAD at a charge note that only the last block takes away', async () => {
    // The charge note is on the lane until the block at 2.5, which brings a tap to its place.
    const lines = [
      '#BPM 180',
      '#RANK 0',
      '#LNMODE 2',
      '#BPM06 240',
      '#BPM09 480',
      '#STOP01 48',
      '#00109:0000000001000000',
      '#00216:0000000100000000',
      '#00256:00000100',
      '#CONDITIONAL 1.75',
      '#WHEN COMBO>=0',
      '#00109:0000000000000100',
      '#DEFAULT',
      '#00108:09',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2',
      '#WHEN COMBO>=3',
      '#DEFAULT',
      '#00256:0100000000000000',
      '#ENDCONDITIONAL',
      '#CONDITIONAL 2.5',
      '#WHEN COMBO>=0',
      '#00256:00010000',
      '#DEFAULT',
      '#00208:0600',
      '#00256:00000000000100000000000000000001',
      '#ENDCONDITIONAL',
    ];
    const { counts } = await play(lines, tap(2535, '16', 5), 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 3 });
  });
});

describe('an empty POOR ahead of a block, at another tempo than the chart was written for', () => {
  // The missed first note takes the branch without the note the press was ahead of.
  const lines = ['#00011:01', '#CONDITIONAL 5', '#WHEN MISS>=1', '#DEFAULT', '#00511:01', '#ENDCONDITIONAL'];

  test.each([0.5, 0.75, 1, 1.5])('is charged again when the replay is judged: %s×', async (speed) => {
    // A note is in reach of an empty POOR for a second of the chart, however long the chart takes to play it.
    for (const [ahead, emptyPoor] of [
      [0.7, 1],
      [0.95, 1],
      [1.05, 0],
    ] as const) {
      const script = tap(((5 - ahead) / speed) * 1000, '11', 20);
      const { counts } = await play(lines, script, 'lr2', { gauge: 'EASY', speed });
      expect(counts.emptyPoor).toBe(emptyPoor);
    }
  });
});

test('a press on several lanes near a block charges an empty POOR on none without a note ahead', async () => {
  // The turntable is bound to the FREE ZONE beside it too. The scratch lane holds a long note, so the second press is
  // left with the FREE ZONE, which has no note; the note ahead is on the scratch lane.
  const lines = ['#00117:01', '#00256:010000010100000100000000', '#CONDITIONAL 3', '#ENDCONDITIONAL', '#00411:01'];
  const script: ScriptStep[] = [
    { atMs: 2000, down: ['16'] },
    { atMs: 2150, down: ['17'] },
    { atMs: 2250, up: ['16', '17'] },
  ];
  for (const ruleset of RULESETS) {
    const { counts, replay } = await play(lines, script, ruleset);
    const presses = replay.inputs.filter(({ action }) => action === 'down');
    expect(presses[1]).toMatchObject({ channels: ['16', '17'] });
    expect(counts.emptyPoor).toBe(0);
  }
});

test.each([
  ['lr2', []],
  // Under beatoraja a 9 KEY chart alone, which the lanes 22 and 25 make it, leaves a judged note out.
  ['beatoraja', ['#00122:01', '#00125:01']],
] as const)('a press ahead of a note already hit draws its empty POOR from the next: %s', async (ruleset, nine) => {
  // The block at 3 s doubles the tempo and moves the last note to 3250 ms, and the one at 3031 ms takes it away: the replay
  // has it at 3500 ms alone. Both presses are ahead of the note at 3016 ms, which the first one hits.
  const moving = ['#CONDITIONAL 3', '#WHEN COMBO>=0', '#00308:01', '#DEFAULT', '#ENDCONDITIONAL'];
  const taking = ['#CONDITIONAL 3.0625', '#WHEN COMBO>=0', '#DEFAULT', '#00314:0001', '#ENDCONDITIONAL'];
  const lines = ['#RANK 3', '#BPM01 480', ...nine, `#00314:0001${'00'.repeat(30)}`, ...moving, ...taking, '#00511:01'];
  const { counts, replay } = await play(lines, [...tap(3010, '14', 2), ...tap(3013, '14', 2)], ruleset);

  expect(counts).toMatchObject({ pgreat: 1, emptyPoor: 1 });
  expect(recordedChanges(replay, '14')).toEqual([
    { timeUs: 3_031_250, changes: [{ block: 0, timeUs: 3_015_625 }] },
    { timeUs: 3_500_000, changes: [{ block: 0, timeUs: 3_250_000 }] },
  ]);
  expect(replay.chart.notes.filter(({ channel }) => channel === '14').map(({ timeUs }) => timeUs)).not.toContain(
    3_250_000,
  );
});

describe('a 9 KEY press before a block under beatoraja, which leaves a note on the lane after its BAD', () => {
  // The lanes 22 and 25 make the chart a 9 KEY one. The block is at 3 s.
  const nine = ['#RANK 3', '#BPM01 480', '#00122:01', '#00125:01', '#00511:01'];
  const block = (branch: string[], fallback: string[]) => [
    '#CONDITIONAL 3',
    '#WHEN COMBO>=0',
    ...branch,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
  ];

  test.each<[string, string[], string[]]>([
    ['brings in no note', [], ['#00314:01']],
    ['has a note in the same place', ['#00314:02'], ['#00314:01']],
    ['has a later note', ['#00314:0002'], ['#00314:01']],
    ['has a long note there', ['#LNTYPE 1', '#00354:02000200'], ['#00314:01']],
    ['moves the notes behind it', ['#00308:01'], ['#00314:01']],
  ])('the BAD keeps its default note when the branch taken %s', async (_name, branch, fallback) => {
    const lines = [...nine, ...block(branch, fallback)];
    const bad = await play(lines, tap(2860, '14', 20), 'beatoraja');
    expect(bad.replay.chart.laneMode).toContain('9 KEY');
    expect(bad.counts).toMatchObject({ bad: 1, emptyPoor: 0 });
    // It is still on the lane, for a press within GOOD.
    const hit = await play(lines, [...tap(2860, '14', 20), ...tap(3010, '14', 20)], 'beatoraja');
    expect(hit.counts).toMatchObject({ bad: 1, pgreat: 1, emptyPoor: 0 });
  });

  test('draws one empty POOR from a note that one block moves and the next takes away', async () => {
    // From 3 s on the note is at 3250 ms, for as long as the second block, at 3031 ms, has not taken it away. The replay
    // has it at 3500 ms alone, where the chart puts it.
    const second = ['#CONDITIONAL 3.0625', '#WHEN COMBO>=0', '#DEFAULT', '#00314:0001', '#ENDCONDITIONAL'];
    const lines = [...nine, ...block(['#00308:01'], []), ...second];
    const script = [...tap(3005, '14', 5), ...tap(3015, '14', 5)];
    const { counts, replay } = await play(lines, script, 'beatoraja');
    expect(counts).toEqual({ ...NONE, poor: 3, emptyPoor: 1 });
    expect(recordedChanges(replay, '14')).toEqual([{ timeUs: 3_500_000, changes: [{ block: 0, timeUs: 3_250_000 }] }]);
    expect(replay.chart.notes.filter(({ channel }) => channel === '14')).toMatchObject([{ timeUs: 3_500_000 }]);
  });

  describe('draws no second miss from a note that drew an empty POOR before', () => {
    test('a block moved it', async () => {
      // The block brings the note from 3250 ms to 3125 ms. The next one starts before it, so the note is moved in the play.
      const next = ['#CONDITIONAL 3.125', '#WHEN COMBO>=0', '#00315:0001', '#ENDCONDITIONAL'];
      const lines = [...nine, '#00314:00010000', ...block(['#00308:01'], []), ...next];
      const { counts, replay } = await play(lines, tap(2970, '14', 5), 'beatoraja');
      expect(counts).toEqual({ ...NONE, poor: 4, emptyPoor: 1 });
      expect(recordedChanges(replay, '14')).toEqual([
        { timeUs: 3_250_000, changes: [{ block: 0, timeUs: 3_125_000 }] },
      ]);
      expect(recordedChanges(replay, '15')).toEqual([
        { timeUs: 3_500_000, changes: [{ block: 0, timeUs: 3_250_000 }] },
      ]);
    });

    test('two blocks moved it, and the press was between them', async () => {
      // The note goes from 3500 ms to 3250 ms, and from 3031.25 ms on to 3906.25 ms.
      const second = ['#CONDITIONAL 3.0625', '#WHEN COMBO>=0', `#00308:0002${'00'.repeat(14)}`, '#ENDCONDITIONAL'];
      const lines = [...nine, '#BPM02 120', '#00314:0001', ...block(['#00308:01'], []), ...second];
      const { counts, replay } = await play(lines, [...tap(3005, '14', 5), ...tap(3015, '14', 5)], 'beatoraja');
      expect(counts).toEqual({ ...NONE, poor: 3, emptyPoor: 1 });
      expect(recordedChanges(replay, '14')).toEqual([
        {
          timeUs: 3_500_000,
          changes: [
            { block: 0, timeUs: 3_250_000 },
            { block: 1, timeUs: 3_906_250 },
          ],
        },
      ]);
    });
  });

  test('draws no empty POOR from a note that only the next block brings back', async () => {
    // The block at 2 s ends a long note at 3 s, so the lane has no note of its own there. The one at 3 s adds an object
    // before it, and the object at 3 s is a note again, 195 ms after the press.
    const first = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00254:0002', '#DEFAULT', '#ENDCONDITIONAL'];
    const second = ['#CONDITIONAL 3', '#WHEN COMBO>=0', '#00254:01010001', '#DEFAULT', '#ENDCONDITIONAL'];
    const lines = [...nine, '#LNTYPE 1', '#00354:02', ...first, ...second];
    const { counts, replay } = await play(lines, tap(2805, '14', 20), 'beatoraja');
    expect(replay.chart.notes.filter(({ timeUs }) => timeUs === 3_000_000)).toMatchObject([{ channel: '14' }]);
    expect(counts).toMatchObject({ emptyPoor: 0 });
  });

  test('an empty POOR does not keep the default note', async () => {
    const { counts } = await play([...nine, ...block([], ['#00314:01'])], tap(2805, '14', 20), 'beatoraja');
    expect(counts).toEqual({ ...NONE, poor: 3, emptyPoor: 1 });
  });
});

describe('a press before a block that hits the default version of a note', () => {
  // The default branch halves the tempo at 2 s. The note at 2160 ms then is at 2080 ms in the other branch.
  const lines = ['#BPM07 120', '#CONDITIONAL 2', '#WHEN COMBO>=0', '#DEFAULT', '#00208:07', '#ENDCONDITIONAL'];
  const chart = [...lines, at(2, '14', 80), '#00511:01'];

  test('leaves out the one of the branch taken', async () => {
    const { counts, replay } = await play(chart, tap(1970, '14', 10), 'lr2');
    expect(counts).toEqual({ ...NONE, bad: 1, poor: 1 });
    expect(replay.chart.arrangedNotes?.added).toContainEqual(
      expect.objectContaining({ channel: '14', timeUs: 2_080_000, defaultTimeUs: 2_160_000 }),
    );
  });

  test('leaves it out also under a ruleset that hits the default version where the play hit neither', async () => {
    // 215 ms ahead is a BAD in LR2 and none in beatoraja, where the note of the branch is missed.
    const script = tap(1945, '14', 10);
    const { counts, replay } = await play(chart, script, 'beatoraja');
    expect(counts).toEqual({ ...NONE, poor: 2, emptyPoor: 1 });
    expect(simulateReplay(replay, { ruleset: 'lr2' }).judge).toMatchObject((await play(chart, script, 'lr2')).counts);
  });
});
