import type { BeMusicReplay, ReplayConditionalBlock } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import { resolveConditionalPlayback } from './play-engine-options.ts';

describe('resolveConditionalPlayback', () => {
  const replayWith = (conditionalBlocks?: ReplayConditionalBlock[]): BeMusicReplay =>
    ({
      chart: { conditionalLamp: 'EASY', ...(conditionalBlocks !== undefined ? { conditionalBlocks } : {}) },
    }) as BeMusicReplay;
  const block = { timeUs: 2_000_000, defaultBranch: 1 };

  test("reads a new play's LAMP from the host and leaves the branches to the play", () => {
    expect(resolveConditionalPlayback({})).toEqual({});
    expect(resolveConditionalPlayback({ conditionalLamp: 'HARD' })).toEqual({ conditionalLamp: 'HARD' });
  });

  test("plays a replay's LAMP and branches, not the host's LAMP", () => {
    const replay = replayWith([{ ...block, branch: 0 }, block]);
    expect(resolveConditionalPlayback({ conditionalLamp: 'HARD', replay })).toEqual({
      conditionalLamp: 'EASY',
      conditionalSelections: [0, undefined],
    });
  });

  test('gives each player of a two-player replay their own branches', () => {
    const replay = replayWith([
      { ...block, branch: 0, secondPlayer: { branch: 1 } },
      { ...block, branch: 1, secondPlayer: {} },
    ]);
    expect(resolveConditionalPlayback({ replay })).toEqual({
      conditionalLamp: 'EASY',
      conditionalSelections: [0, 1],
      conditionalSelections2P: [1, undefined],
    });
  });
});
