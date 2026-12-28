import type { BeMusicReplay, ReplayConditionalBlock } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import { resolveConditionalPlayback, resolveEnginePlaySettings } from './play-engine-options.ts';
import type { PlayEngineContext } from './play-engine.ts';

describe('resolveConditionalPlayback', () => {
  const replayWith = (conditionalBlocks?: ReplayConditionalBlock[]): BeMusicReplay =>
    ({
      chart: { conditionalLamp: 3, ...(conditionalBlocks !== undefined ? { conditionalBlocks } : {}) },
    }) as BeMusicReplay;
  const block = { timeUs: 2_000_000, defaultBranch: 1 };

  test("reads a new play's LAMP from the host and leaves the branches to the play", () => {
    expect(resolveConditionalPlayback({})).toEqual({});
    expect(resolveConditionalPlayback({ conditionalLamp: 5 })).toEqual({ conditionalLamp: 5 });
  });

  test("plays a replay's LAMP and branches, not the host's LAMP", () => {
    const replay = replayWith([{ ...block, branch: 0 }, block]);
    expect(resolveConditionalPlayback({ conditionalLamp: 5, replay })).toEqual({
      conditionalLamp: 3,
      conditionalSelections: [0, undefined],
    });
  });

  test('gives each player of a two-player replay their own branches', () => {
    const replay = replayWith([
      { ...block, branch: 0, secondPlayer: { branch: 1 } },
      { ...block, branch: 1, secondPlayer: {} },
    ]);
    expect(resolveConditionalPlayback({ replay })).toEqual({
      conditionalLamp: 3,
      conditionalSelections: [0, 1],
      conditionalSelections2P: [1, undefined],
    });
  });
});

describe('resolveEnginePlaySettings', () => {
  const rulesOf = (play?: Partial<BeMusicReplay['play']>) =>
    resolveEnginePlaySettings({
      options: play !== undefined ? { replay: { chart: { judgeRank: {} }, play } } : {},
      resolveSelectedGauge: () => 'GROOVE',
    } as unknown as PlayEngineContext).beatorajaRules;

  test('plays a replay by the beatoraja release it names, one that names none by 0.8.9, and a new play by the current', () => {
    expect(rulesOf({ beatorajaRules: '0.9.0' })).toBe('0.9.0');
    expect(rulesOf({})).toBe('0.8.9');
    expect(rulesOf()).toBeUndefined();
  });
});
