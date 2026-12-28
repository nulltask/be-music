import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { playConditional } from './characterization/conditional.ts';
import { command, observePlay, tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * Presses just before a `#CONDITIONAL` block picks its branch: at BPM 240 a measure lasts one second, and the block
 * is at measure 2. Judging the replay again gives what the play gave.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;

function play(
  lines: readonly string[],
  script: ScriptStep[],
  judgeRuleset: (typeof RULESETS)[number],
  options: Partial<PlayerOptions> = {},
) {
  return playConditional({ lines: ['#RANK 3', ...lines], script, judgeRuleset, options });
}

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
/** The condition holds: the branch puts its notes on lane 11 from the block on. */
const taken = (...notes: string[]) => ['#CONDITIONAL 2', '#WHEN COMBO>=0', ...notes, '#DEFAULT', '#ENDCONDITIONAL'];

describe.each(RULESETS)('a press just before a block under %s', (ruleset) => {
  test('hits the note of the branch taken, at the time it was made', async () => {
    const { counts, judges, audio } = await play(taken('#00211:02'), tap(1985, '11', 5), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
    expect(judges.at(-1)).toContain('PERFECT combo=1 ch=11 delta=-15');
    // The note sounds once, with the press.
    const sounds = audio.filter((line) => line.includes('11:02'));
    expect(sounds).toHaveLength(1);
    expect(Number.parseFloat(sounds[0]!)).toBeLessThan(2000);
  });

  test('is harmless when its branch is not taken', async () => {
    const lines = ['#CONDITIONAL 2', '#WHEN COMBO>=9', '#00211:02', '#DEFAULT', '#ENDCONDITIONAL', '#00412:01'];
    const { counts } = await play(lines, [...tap(1985, '11', 5), ...tap(4000, '12', 50)], ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });

  test('judges a note in play at once when that note is the one it resolves against', async () => {
    // 1.875 s on the lane, and the branch's note at 2 s.
    const lines = ['#00111:0000000000000001', ...taken('#00211:02')];
    const { counts, judges } = await play(lines, [...tap(1880, '11', 30), ...tap(1985, '11', 45)], ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    expect(judges[1]).toMatch(/^1880/);
  });

  test('keeps the order of the presses on its lane', async () => {
    // Notes at 2 s and 2.0625 s.
    const lines = taken('#00211:02020000000000000000000000000000');
    const { counts } = await play(lines, [...tap(1970, '11', 10), ...tap(1995, '11', 45)], ruleset);
    expect(counts.pgreat + counts.great + counts.good).toBe(2);
    expect(counts.poor + counts.emptyPoor).toBe(0);
  });

  test('starts a long note of the branch and holds it to its end', async () => {
    const lines = ['#LNTYPE 1', ...taken('#00251:02000200')];
    const { counts } = await play(lines, tap(1985, '11', 515), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });

  test('lets go of that long note when the key came up before the block', async () => {
    const lines = ['#LNTYPE 1', ...taken('#00251:02000200')];
    const { counts } = await play(lines, tap(1985, '11', 7), ruleset);
    expect(counts.pgreat).toBe(0);
    expect(counts.bad + counts.poor).toBe(1);
  });

  test('takes the lane of the note the branch brings under ANY KEY', async () => {
    const { counts } = await play(taken('#00211:02'), tap(1985, '15', 45), ruleset, { anyKey: true });
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });
});

describe.each(RULESETS)('an ANY KEY press just before a block under %s', (ruleset) => {
  const anyKey = { anyKey: true };

  test('takes the note of the branch taken before a later note in play', async () => {
    // The branch's note is at 2 s, and one on another lane is in reach at 2.125 s.
    const lines = [...taken('#00211:02'), '#00214:0001000000000000'];
    const { counts } = await play(lines, [...tap(1990, '15', 40), ...tap(2115, '16', 40)], ruleset, anyKey);
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
  });

  test('leaves the note of the default that the branch replaces on another lane', async () => {
    const lines = ['#CONDITIONAL 2', '#WHEN COMBO>=0', '#00211:02', '#DEFAULT', '#00212:01', '#ENDCONDITIONAL'];
    const { counts } = await play(lines, tap(1990, '15', 40), ruleset, anyKey);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });

  test('takes a chord of the branch with as many keys, each sounding its own note', async () => {
    const { counts, audio } = await play(
      taken('#00211:01', '#00213:02'),
      [
        { atMs: 1985, down: ['15'] },
        { atMs: 1990, down: ['16'] },
        { atMs: 2050, up: ['15', '16'] },
      ],
      ruleset,
      anyKey,
    );
    expect(counts).toEqual({ ...NONE, pgreat: 2 });
    for (const sound of ['11:01', '13:02']) {
      const sounds = audio.filter((line) => line.includes(sound));
      expect(sounds).toHaveLength(1);
      expect(Number.parseFloat(sounds[0]!)).toBeLessThan(2000);
    }
  });

  test('holds a long note of the branch until its key comes up', async () => {
    const lines = ['#LNTYPE 1', ...taken('#00251:02000200')];
    expect((await play(lines, tap(1985, '15', 515), ruleset, anyKey)).counts).toEqual({ ...NONE, pgreat: 1 });
    const { counts } = await play(lines, tap(1985, '15', 7), ruleset, anyKey);
    expect(counts.pgreat).toBe(0);
    expect(counts.bad + counts.poor).toBe(1);
  });
});

describe('a press just before a block with mines', () => {
  const block = (branch: readonly string[], fallback: readonly string[]) => [
    '#CONDITIONAL 2',
    '#WHEN COMBO>=0',
    ...branch,
    '#DEFAULT',
    ...fallback,
    '#ENDCONDITIONAL',
    '#00312:01',
  ];
  const last = tap(3000, '12');

  test.each([
    ['let go before the block', 7],
    ['held over it', 55],
  ] as const)('sets off the mine of the branch taken under LR2, %s', async (_name, hold) => {
    const script = [...tap(1985, '11', hold), ...last];
    const branch = await play(block(['#002D1:0A'], []), script, 'lr2');
    expect(branch.counts).toEqual({ ...NONE, pgreat: 1, poor: 1 });
    const fallback = await play(block([], ['#002D1:0A']), script, 'lr2');
    expect(fallback.counts).toEqual({ ...NONE, pgreat: 1 });
    // With an earlier block on the chart, the press still waits for the one that decides the mine.
    const late = ['#CONDITIONAL 1', '#WHEN COMBO>=0', '#00113:01', '#DEFAULT', '#ENDCONDITIONAL'];
    const second = await play([...late, ...block(['#002D1:0A'], [])], [...tap(1000, '13'), ...script], 'lr2');
    expect(second.counts).toEqual({ ...NONE, pgreat: 2, poor: 1 });
  });

  describe.each(RULESETS)('STRICTMINE under %s', (ruleset) => {
    const strict = ['#BMD', '#OPTION STRICTMINE'];
    /** A note 100 ms behind the block, which a press before the block reaches. */
    const note = '#00211:0000000000000000000001000000000000000000000000000000000000000000';

    test('takes the press with the mine of the branch taken', async () => {
      const lines = [...strict, ...block(['#002D1:0A'], []), note];
      const { counts } = await play(lines, [...tap(1985, '11', 7), ...last], ruleset);
      // The mine took the press, so the note goes by.
      expect(counts).toMatchObject({ pgreat: 1, great: 0, good: 0, bad: 0, emptyPoor: 0 });
    });

    test('leaves the press to the note when the branch taken has no mine', async () => {
      const lines = [...strict, ...block([], ['#002D1:0A']), '#00211:0001000000000000'];
      const { counts } = await play(lines, [...tap(1985, '11', 7), ...last], ruleset);
      expect(counts.pgreat).toBe(1);
      expect(counts.great + counts.good + counts.bad).toBe(1);
    });
  });
});

test('an LR2 BAD goes on to the note of the branch taken', async () => {
  // The press is 154 ms late for the note at 1.75 s and 96 ms early for the branch's at 2 s.
  const lines = ['#00111:00000001', ...taken('#00211:02')];
  const { counts } = await play(lines, tap(1904, '11', 36), 'lr2');
  expect(counts).toEqual({ ...NONE, bad: 1, good: 1 });
});

describe.each(RULESETS)('a press inside a judged FREE ZONE just before a block under %s', (ruleset) => {
  // The zone is on the scratch lane from 1.5 s, and ends at 1.96875 s, before the block at 2 s.
  const zone = ['#001SG:' + '00'.repeat(16) + '01' + '00'.repeat(14) + '01'];

  test('takes the scratch note of the branch taken, and still counts for the zone', async () => {
    const { counts } = await play([...zone, ...taken('#00216:02')], tap(1960, '16', 45), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1, great: 1 });
  });

  test('is silent when the branch taken has no note', async () => {
    const lines = [...zone, '#CONDITIONAL 2', '#WHEN COMBO>=9', '#00216:02', '#DEFAULT', '#ENDCONDITIONAL'];
    const { counts } = await play(lines, tap(1960, '16', 45), ruleset);
    expect(counts).toEqual({ ...NONE, pgreat: 1 });
  });
});

describe.each([
  // LR2 gives the press to the mine, which counts as a POOR, and the note behind it goes by.
  ['lr2', { poor: 2, minePoor: 1, gauge: 10, tooEarly: 14 }],
  // beatoraja only takes gauge, as the mine crosses the line.
  ['beatoraja', { poor: 0, minePoor: 0, gauge: 96, tooEarly: 100 }],
] as const)('an ANY KEY press that a mine crosses while it waits under %s', (ruleset, expected) => {
  // The mine is at 1.96875 s, and the branch's note on its lane at 2 s.
  const lines = ['#001D2:' + '00'.repeat(31) + '04', ...taken('#00212:02')];

  test('sets the mine off on the lane it goes to', async () => {
    const { counts, summary } = await play(lines, tap(1940, '15', 100), ruleset, { anyKey: true });
    expect(counts).toMatchObject({ poor: expected.poor });
    expect(summary.minePoor ?? 0).toBe(expected.minePoor);
    expect(summary.gauge!.current).toBe(expected.gauge);
  });

  test('leaves the mine alone when its key came up first', async () => {
    // The press is too early for the mine to go off ahead of the line. LR2 lets it reach nothing behind the mine.
    const { summary } = await play(lines, tap(1900, '15', 40), ruleset, { anyKey: true });
    expect(summary.minePoor ?? 0).toBe(0);
    expect(summary.gauge!.current).toBe(expected.tooEarly);
  });
});

describe.each(RULESETS)('a press waiting for a block when the play is aborted under %s', (ruleset) => {
  test('is judged on the notes in play', async () => {
    const lines = [
      '#CONDITIONAL 2',
      '#WHEN COMBO>=9',
      '#00211:01',
      '#DEFAULT',
      '#00211:0001000000000000',
      '#ENDCONDITIONAL',
    ];
    const escape = command(1990, { kind: 'interrupt', reason: 'escape' });
    const { counts, replay } = await play(lines, [{ atMs: 1975, down: ['11'] }, escape], ruleset);
    expect(replay.play.aborted).toBe(true);
    // 150 ms early.
    expect(counts).toEqual({ ...NONE, bad: 1 });
    // Watching the replay ends the same way.
    const { chart, conditionalChart } = resolvePlayChart(parseBMS(['#BPM 240', '#RANK 3', ...lines].join('\n')), {
      conditionalBranches: true,
    });
    const watched = await observePlay({
      driver: 'manual',
      chart,
      options: {
        conditionalChart,
        judgeRuleset: ruleset,
        replayInputs: replay.inputs,
        replayAbortedAtUs: replay.play.abortedAtUs,
      },
    });
    expect(watched.summary).toMatchObject({ bad: 1, poor: 0 });
  });
});

describe.each([
  // How early a press still charges an empty POOR: a second under LR2, half a second under beatoraja.
  ['lr2', 1200],
  ['beatoraja', 1600],
] as const)('a press near no note but those of a block under %s', (ruleset, atMs) => {
  const press = tap(atMs, '11', 40);
  const block = (condition: string, branch: string[], other: string[]) => [
    '#CONDITIONAL 2',
    '#WHEN ' + condition,
    ...branch,
    '#DEFAULT',
    ...other,
    '#ENDCONDITIONAL',
    '#00412:01',
  ];

  test('charges no empty POOR when the branch taken has no note there', async () => {
    const { counts } = await play(block('COMBO>=9', ['#00211:01'], []), press, ruleset);
    expect(counts).toEqual({ ...NONE, poor: 1 });
  });

  test('charges one at once for a note of the default, though the branch then replaces it', async () => {
    const { counts, judges } = await play(block('COMBO>=0', ['#00213:01'], ['#00211:01']), press, ruleset);
    expect(counts).toEqual({ ...NONE, poor: 2, emptyPoor: 1 });
    expect(Number.parseFloat(judges[1]!)).toBeLessThan(2000);
  });

  test('charges none for a note that only the branch taken has there', async () => {
    const { counts } = await play(block('COMBO>=0', ['#00211:01'], []), press, ruleset);
    expect(counts).toEqual({ ...NONE, poor: 2 });
  });

  test.each([
    ['charges one when the tempo of the branch taken keeps a note in reach', '01'],
    ['charges one when it then moves the note out of reach', '02'],
  ])('%s', async (_, bpm) => {
    // The note on the lane belongs to no branch: the press measures it where it was.
    const note = '#00211:0001000000000000';
    const lines = ['#BPM01 480', '#BPM02 15', '#CONDITIONAL 2', '#WHEN COMBO>=0', '#00208:' + bpm, '#DEFAULT'];
    const early = tap(ruleset === 'lr2' ? 1160 : 1650, '11', 40);
    // A second tempo choice puts the play on a live clock.
    const second = ['#CONDITIONAL 6', '#WHEN COMBO>=9', '#00608:01', '#DEFAULT', '#ENDCONDITIONAL'];
    for (const after of [[], second]) {
      const { counts, emptyPoorDeltasMs } = await play([...lines, '#ENDCONDITIONAL', ...after, note], early, ruleset);
      expect(counts).toEqual({ ...NONE, poor: 1, emptyPoor: 1 });
      // The note was at 2.125 s when the key went down.
      expect(emptyPoorDeltasMs).toEqual([ruleset === 'lr2' ? -965 : -475]);
    }
  });

  test('charges one at once when every branch has a note there', async () => {
    const { counts, judges } = await play(
      block('COMBO>=0', ['#00211:01'], ['#00211:00010000000000000000000000000000']),
      press,
      ruleset,
    );
    expect(counts).toEqual({ ...NONE, poor: 2, emptyPoor: 1 });
    expect(Number.parseFloat(judges[1]!)).toBeLessThan(2000);
  });

  test('does not hold up the later presses of the lane', async () => {
    // Its own note is out of reach of the first press, and would be missed before the block.
    const lines = [
      '#00111:' + '00'.repeat(ruleset === 'lr2' ? 21 : 27) + '01' + '00'.repeat(ruleset === 'lr2' ? 10 : 4),
    ];
    const noteMs = ruleset === 'lr2' ? 1656 : 1844;
    const early = tap(noteMs - 300, '11', 40);
    const { counts } = await play(
      [...lines, ...block('COMBO>=9', ['#00211:01'], [])],
      [...early, ...tap(noteMs, '11', 40)],
      ruleset,
    );
    expect(counts).toEqual({ ...NONE, pgreat: 1, poor: 1, emptyPoor: 1 });
  });
});
