import { describe, expect, it } from 'vite-plus/test';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import type { PlayerOptions } from './engine-types.ts';
import { replayPlaySettings, type ReplayPlayFacts } from './play-session-replay.ts';

function facts(parts: Partial<ReplayPlayFacts> = {}, options: Partial<PlayerOptions> = {}): ReplayPlayFacts {
  return {
    options: options as PlayerOptions,
    mode: 'manual',
    playbackChart: { resolvedChart: { playVariant: '7' } } as unknown as PreparedPlaybackChartData,
    playerChartPlayOptions: undefined,
    ruleset: { rulesetId: 'lr2' },
    autoScratch: false,
    scratchSides: { autoScratch1P: false, autoScratch2P: false },
    anyKey: false,
    endOnFailure: false,
    selectedGauge: undefined,
    playerSpeed: 1,
    replay: false,
    ...parts,
  };
}

describe('replayPlaySettings', () => {
  it('records the mode and leaves out the modifiers a play did not pick', () => {
    expect(replayPlaySettings(facts(), {})).toEqual({
      mode: 'manual',
      autoScratch: false,
      judgeAlgorithm: undefined,
      longNoteModifier: undefined,
      judgeWindowOverrideMs: undefined,
      judgeRuleset: undefined,
      gaugeAutoShift: undefined,
      endOnFailure: undefined,
      gauge: undefined,
    });
  });

  it('names beatoraja’s judgment algorithm, combo by default', () => {
    expect(replayPlaySettings(facts({ ruleset: { rulesetId: 'beatoraja' } }), {}).judgeAlgorithm).toBe('combo');
  });

  it('records the tempo of a live play only', () => {
    expect(replayPlaySettings(facts({ playerSpeed: 1.5 }), {}).tempo).toBe(1.5);
    expect(replayPlaySettings(facts({ playerSpeed: 1.5, replay: true }), {})).not.toHaveProperty('tempo');
  });

  it('lets the engine’s facts win over the host’s settings and merges the judge timing into its options', () => {
    const settings = replayPlaySettings(
      facts(
        { selectedGauge: 'HARD', endOnFailure: true },
        {
          judgeTimingMs: 12,
          mineModifier: 'REMOVE',
        },
      ),
      { gauge: 'EASY', options: { hiSpeed: 2 } } as Parameters<typeof replayPlaySettings>[1],
    );
    expect(settings).toMatchObject({
      gauge: 'HARD',
      endOnFailure: true,
      mineModifier: 'REMOVE',
      mineModifierChangeCount: 0,
      options: { hiSpeed: 2, judgeTimingAutoAdjust: 'OFF', judgeTimingMs: 12 },
    });
  });

  it('records the AUTO SCRATCH sides only when the player picked one, and none for AUTO play', () => {
    const scratchSides = { autoScratch1P: true, autoScratch2P: false };
    expect(replayPlaySettings(facts({ scratchSides }, { autoScratch1P: true }), {})).toMatchObject({
      autoScratch1P: true,
      autoScratch2P: false,
    });
    expect(replayPlaySettings(facts({ scratchSides, mode: 'auto' }, { autoScratch1P: true }), {})).toMatchObject({
      autoScratch1P: false,
    });
    expect(replayPlaySettings(facts({ scratchSides }), {})).not.toHaveProperty('autoScratch1P');
  });

  it('records the battle conversion from the prepared chart', () => {
    const playbackChart = {
      resolvedChart: { playVariant: '7' },
      battleMode: 'BATTLE',
      battleChangedObjectCount: 4,
    } as unknown as PreparedPlaybackChartData;
    expect(replayPlaySettings(facts({ playbackChart }), {})).toMatchObject({
      battleMode: 'BATTLE',
      battleSourceVariant: '7',
      battleTempo: 1,
      battleChangedObjectCount: 4,
      battleDroppedObjectCount: 0,
    });
  });
});
