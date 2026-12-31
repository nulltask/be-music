import { describe, expect, test } from 'vite-plus/test';
import {
  createRandomPlay,
  expectRandomCourseAgrees,
  expectRandomPlayAgrees,
  type RandomChartPart,
  type RandomPlayer,
} from '../core/characterization/random-plays.ts';

/**
 * Plays charts made at random and holds each replay to its play (`expectReplayAgrees`). The seeds are fixed: a failure
 * names the seed that makes the same play again. `live-order-equivalence.test.ts` covers long notes let go early, FREE
 * ZONEs and key events delivered late.
 */

const RULESETS = ['lr2', 'beatoraja', 'dx', 'plugout'] as const;

const KINDS: ReadonlyArray<[name: string, plays: number, player: RandomPlayer, parts: readonly RandomChartPart[]]> = [
  ['mines and potions', 4, 'manual', ['mines', 'potions', 'long-notes']],
  ['STOP', 4, 'manual', ['stops', 'long-notes', 'mines']],
  ['a negative BPM', 4, 'manual', ['negative-bpm', 'long-notes', 'mines']],
  ['a FREE ZONE among mines', 4, 'manual', ['zones', 'mines', 'long-notes']],
  ['#CONDITIONAL blocks', 4, 'manual', ['blocks', 'long-notes', 'mines']],
  ['blocks no key is pressed ahead of', 4, 'manual-off-blocks', ['blocks', 'long-notes', 'mines']],
  ['FREE ZONEs of blocks', 4, 'manual', ['blocks', 'zones-of-blocks']],
  ['FREE ZONEs of blocks no key is pressed ahead of', 6, 'manual-off-blocks', ['blocks', 'zones-of-blocks']],
  ['FREE ZONEs of blocks played by AUTO', 3, 'auto', ['blocks', 'zones-of-blocks', 'long-notes']],
  ['a FREE ZONE across blocks', 4, 'manual', ['blocks', 'zone-across-blocks']],
  ['a FREE ZONE across blocks no key is pressed ahead of', 6, 'manual-off-blocks', ['blocks', 'zone-across-blocks']],
  ['a FREE ZONE across blocks played by AUTO', 3, 'auto', ['blocks', 'zone-across-blocks', 'long-notes']],
  ['a FREE ZONE over before a block', 4, 'manual', ['blocks', 'zone-before-block']],
  [
    'a FREE ZONE over before a block no key is pressed ahead of',
    6,
    'manual-off-blocks',
    ['blocks', 'zone-before-block'],
  ],
  ['a FREE ZONE over before a block played by AUTO', 6, 'auto', ['blocks', 'zone-before-block', 'long-notes']],
  ['blocks with a tempo of their own', 4, 'manual', ['blocks', 'tempo-of-blocks', 'long-notes', 'mines']],
  [
    'blocks with a tempo no key is pressed ahead of',
    6,
    'manual-off-blocks',
    ['blocks', 'tempo-of-blocks', 'long-notes'],
  ],
  ['FREE ZONEs of blocks with a tempo played by AUTO', 3, 'auto', ['blocks', 'tempo-of-blocks', 'zone-across-blocks']],
  ['FREE ZONEs of blocks nobody judges', 3, 'auto', ['blocks', 'plain-zones', 'zones-of-blocks']],
  ['FREE ZONEs nobody judges beside one across blocks', 3, 'auto', ['blocks', 'plain-zones', 'zone-across-blocks']],
];

/** The seeds of a ruleset's plays. Each ruleset has its own, for more charts in the same time. */
const seedsOf = (ruleset: (typeof RULESETS)[number], plays: number) =>
  Array.from({ length: plays }, (_, play) => 1 + RULESETS.indexOf(ruleset) + play * RULESETS.length);

describe.each(RULESETS)('random plays agree with their replays under %s', (ruleset) => {
  // Each test takes well under a second: the timeout is for a loaded machine.
  test.each(KINDS)('%s', { timeout: 30_000 }, async (_name, plays, player, parts) => {
    for (const seed of seedsOf(ruleset, plays))
      await naming(seed, () => expectRandomPlayAgrees(createRandomPlay(seed, parts, player), ruleset));
  });

  test('a NONSTOP course with mines and potions', { timeout: 30_000 }, async () => {
    for (const seed of seedsOf(ruleset, 4))
      await naming(seed, () => expectRandomCourseAgrees(seed, ['mines', 'potions', 'long-notes'], ruleset));
  });
});

test('a seed makes the same play every time', () => {
  const parts = ['blocks', 'zones-of-blocks', 'stops', 'mines'] as const;
  expect(createRandomPlay(3, parts)).toEqual(createRandomPlay(3, parts));
  expect(createRandomPlay(3, parts)).not.toEqual(createRandomPlay(4, parts));
});

/** Puts the seed in front of the message of whatever fails. */
async function naming(seed: number, check: () => Promise<unknown>): Promise<void> {
  try {
    await check();
  } catch (error) {
    if (error instanceof Error) error.message = `seed ${seed}: ${error.message}`;
    throw error;
  }
}
