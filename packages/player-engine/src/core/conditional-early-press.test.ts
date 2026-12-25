import { describe, expect, test } from 'vite-plus/test';
import { playConditional } from './characterization/conditional.ts';
import { tap, type ScriptStep } from './characterization/harness.ts';
import type { PlayerOptions } from './engine-types.ts';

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
