import { describe, expect, test } from 'vite-plus/test';
import { playAsWritten } from './characterization/conditional.ts';
import { tap } from './characterization/harness.ts';

/*
 * BPM changes and STOPs of the chart and of `#CONDITIONAL` branches at one position: the later line of the file counts,
 * as in the chart written without the blocks. At BPM 240 a measure lasts one second, and the block is at measure 2.
 */

const RULESETS = ['lr2', 'beatoraja'] as const;
/** Holds under the first condition, and not under the second. */
const TAKEN = 'COMBO>=0';
const NOT_TAKEN = 'COMBO>=99';
const HEADER = ['#LNTYPE 1', '#BPM01 120', '#BPM02 480', '#STOP01 192', '#STOP02 384'];

const block = (condition: string, when: readonly string[], fallback: readonly string[], measure = 2) => [
  `#CONDITIONAL ${measure}`,
  `#WHEN ${condition}`,
  ...when,
  '#DEFAULT',
  ...fallback,
  '#ENDCONDITIONAL',
];

/** The line of the branch, the line outside it, and when measure 4 comes by the first and by the second, in ms. */
const PAIRS = [
  ['BPM (03)', '#00203:78', '#00203:F0', 6000, 4000],
  ['BPM (08)', '#00208:01', '#00208:02', 6000, 3000],
  ['STOP', '#00209:01', '#00209:02', 5000, 6000],
] as const;

describe.each(RULESETS)('one position under %s', (judgeRuleset) => {
  describe.each(PAIRS)('%s', (_name, own, shared, ownMs, sharedMs) => {
    test.each([
      ['the line outside comes last', TAKEN, 0, [own], [], 'after', sharedMs],
      ['the line of the branch comes last', TAKEN, 0, [own], [], 'before', ownMs],
      ['#DEFAULT is taken, before the line outside', NOT_TAKEN, 1, [], [own], 'after', sharedMs],
      ['#DEFAULT is taken, after the line outside', NOT_TAKEN, 1, [], [own], 'before', ownMs],
      ['the branch taken leaves the line outside alone', NOT_TAKEN, 1, [own], [], 'after', sharedMs],
    ] as const)('%s', async (_case, condition, pick, when, fallback, side, noteMs) => {
      const blocks = block(condition, when, fallback);
      const lines = [...HEADER, ...(side === 'after' ? [...blocks, shared] : [shared, ...blocks]), '#00411:01'];
      const manual = await playAsWritten({ lines, picks: [pick], judgeRuleset, script: tap(noteMs, '11') });
      expect(manual.counts).toMatchObject({ pgreat: 1, poor: 0 });
      const auto = await playAsWritten({ lines, picks: [pick], judgeRuleset, script: [], driver: 'auto' });
      expect(auto.summary.poor).toBe(0);
    });
  });

  test('of two blocks, the one written later counts', async () => {
    const [slow, fast] = [block(TAKEN, ['#00208:01'], []), block(TAKEN, ['#00208:02'], [])];
    const play = (blocks: readonly string[], noteMs: number) =>
      playAsWritten({
        lines: [...HEADER, ...blocks, '#00411:01'],
        picks: [0, 0],
        judgeRuleset,
        script: tap(noteMs, '11'),
      });
    expect((await play([...slow, ...fast], 3000)).counts.pgreat).toBe(1);
    expect((await play([...fast, ...slow], 6000)).counts.pgreat).toBe(1);
  });

  test('a long note held across the position ends on the clock of the later line', async () => {
    const lines = [...HEADER, '#00151:01', ...block(TAKEN, ['#00208:01'], []), '#00208:02', '#00351:01', '#00512:01'];
    const script = [...tap(1000, '11', 1500), ...tap(3500, '12')];
    const { counts } = await playAsWritten({ lines, picks: [0], judgeRuleset, script });
    expect(counts).toMatchObject({ pgreat: 2, bad: 0, poor: 0 });
  });

  test('the players of a two-player play share the later line', async () => {
    const lines = [...HEADER, ...block(TAKEN, ['#00208:01'], []), '#00208:02', '#00411:01'];
    const { summary } = await playAsWritten({
      lines,
      picks: [0],
      judgeRuleset,
      script: [...tap(3000, '11'), ...tap(3000, '21')],
      options: { battleMode: 'TWO-PLAYER' },
    });
    expect(summary.secondPlayer).toMatchObject({ perfect: 1, poor: 0 });
    expect(summary).toMatchObject({ perfect: 1, poor: 0 });
  });
});
