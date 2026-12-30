import { describe, expect, it } from 'vite-plus/test';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import { resolveChartModifiers, type PickedChartModifiers } from './chart-modifiers.ts';
import type { PlayerOptions } from './engine-types.ts';
import { replayPlaySettings, type ReplayPlayFacts } from './play-session-replay.ts';

const TIMING = { beatToSeconds: (beat: number) => beat / 2 };

function facts(parts: Partial<ReplayPlayFacts> = {}, options: Partial<PlayerOptions> = {}): ReplayPlayFacts {
  return {
    options: options as PlayerOptions,
    mode: 'manual',
    playbackChart: chart(),
    playerChartPlayOptions: undefined,
    ruleset: { rulesetId: 'lr2' },
    autoScratch: { p1: false, p2: false },
    anyKey: false,
    endOnFailure: false,
    selectedGauge: undefined,
    playerSpeed: 1,
    replay: false,
    ...parts,
  };
}

/** A chart prepared with `picked`, with what the options did to it. */
function chart(
  prepared: Partial<PreparedPlaybackChartData> = {},
  picked: PickedChartModifiers = {},
): PreparedPlaybackChartData {
  return {
    modifiers: resolveChartModifiers(picked),
    resolvedChart: { playVariant: '7', timing: TIMING },
    ...prepared,
  } as unknown as PreparedPlaybackChartData;
}

describe('replayPlaySettings', () => {
  it('records the mode and the AUTO SCRATCH sides, and leaves out every option a play did not pick', () => {
    expect(replayPlaySettings(facts(), {})).toEqual({ mode: 'manual', autoScratch: { p1: false, p2: false } });
    const off = {
      longNoteModifier: 'OFF',
      longNoteOverride: 'AUTO',
      mineModifier: 'OFF',
      scrollModifier: 'OFF',
    } as const;
    const prepared = { battleMode: 'OFF', lr2ExtraMode: false } as const;
    const picked = { ...off, ...prepared, extraNoteDepth: 0, sevenToNinePattern: 0 } as const;
    expect(replayPlaySettings(facts({ playbackChart: chart(prepared, picked) }, picked), {})).toEqual({
      mode: 'manual',
      autoScratch: { p1: false, p2: false },
    });
  });

  it('names beatoraja’s judgment algorithm, combo by default', () => {
    expect(replayPlaySettings(facts({ ruleset: { rulesetId: 'beatoraja' } }), {}).judgeAlgorithm).toBe('combo');
  });

  it('records the tempo of a live play only', () => {
    expect(replayPlaySettings(facts({ playerSpeed: 1.5 }), {}).tempo).toBe(1.5);
    expect(replayPlaySettings(facts({ playerSpeed: 1.5, replay: true }), {})).not.toHaveProperty('tempo');
  });

  it('merges the judge timing into the host’s options and takes the gauge the engine resolved', () => {
    const settings = replayPlaySettings(facts({ selectedGauge: 'HARD', endOnFailure: true }, { judgeTimingMs: 12 }), {
      options: { displayAreaInfo: 'ON' },
    } as Parameters<typeof replayPlaySettings>[1]);
    expect(settings).toMatchObject({
      gauge: 'HARD',
      endOnFailure: true,
      options: { displayAreaInfo: 'ON', judgeTimingAutoAdjust: 'OFF', judgeTimingMs: 12 },
    });
  });

  it('records the sides AUTO SCRATCH plays, whatever the options name', () => {
    // An AUTO play has none, though the option is on.
    expect(replayPlaySettings(facts({ mode: 'auto' }, { autoScratch1P: true }), {}).autoScratch).toEqual({
      p1: false,
      p2: false,
    });
    expect(replayPlaySettings(facts({ autoScratch: { p1: true, p2: false } }), {}).autoScratch).toEqual({
      p1: true,
      p2: false,
    });
  });

  it('records an option of the chart with what it did to the chart', () => {
    const recorded = (picked: PickedChartModifiers, prepared: Partial<PreparedPlaybackChartData> = {}) =>
      replayPlaySettings(facts({ playbackChart: chart(prepared, picked) }), {});
    // What the option changed, which the recorder counts at the end of the play.
    const objects = ['12', '13', '14'].map((channel) => ({
      channel,
      event: { measure: 1, position: [0, 1] as [number, number], channel, value: '01' },
    }));
    expect(recorded({ mineModifier: 'REMOVE' }).mines).toEqual({ modifier: 'REMOVE', removed: [] });
    expect(recorded({ mineModifier: 'REMOVE' }, { removedMines: objects }).mines).toEqual({
      modifier: 'REMOVE',
      removed: objects,
    });
    expect(recorded({ mineModifier: 'ADD_NEAR' }, { removedMines: objects }).mines).toEqual({
      modifier: 'ADD_NEAR',
    });
    expect(recorded({ longNoteModifier: 'REMOVE' }).longNotes).toEqual({ modifier: 'REMOVE' });
    expect(recorded({ longNoteModifier: 'ADD_CN', longNoteRate: 0.5 }).longNotes).toEqual({
      modifier: 'ADD_CN',
      rate: 0.5,
    });
    expect(recorded({ longNoteOverride: 'FORCE_CN' }).longNoteOverride).toBe('FORCE_CN');
    expect(recorded({ extraNoteDepth: 2 }, { extraNoteSounds: [] }).extraNotes).toEqual({
      depth: 2,
      scratch: false,
      sounds: [],
    });
    expect(recorded({ extraNoteDepth: 2, extraNoteScratch: true }, { extraNoteSounds: objects }).extraNotes).toEqual({
      depth: 2,
      scratch: true,
      sounds: objects,
    });
    expect(recorded({ sevenToNinePattern: 3, sevenToNineType: 1 }, { sevenToNineApplied: true }).sevenToNine).toEqual({
      pattern: 3,
      type: 1,
      thresholdBPM: 120,
      applied: true,
    });
    expect(
      recorded({ lr2ExtraMode: true, lr2ExtraLevel: 2 }, { lr2ExtraMode: true, lr2ExtraTempo: 1.5 }).lr2Extra,
    ).toEqual({
      level: 2,
      tempo: 1.5,
    });
  });

  it('records the scroll speeds in chart time', () => {
    const scrollModifierTimeline = [
      { beat: 0, speed: 1 },
      { beat: 3, speed: 0.75 },
    ];
    const timeline = [
      { timeUs: 0, speed: 1 },
      { timeUs: 1_500_000, speed: 0.75 },
    ];
    const recorded = (
      scrollModifier: PlayerOptions['scrollModifier'],
      prepared: Partial<PreparedPlaybackChartData>,
      picked: PickedChartModifiers = {},
    ) => replayPlaySettings(facts({ playbackChart: chart(prepared, { scrollModifier, ...picked }) }), {}).scroll;
    expect(recorded('ADD', { scrollModifierTimeline }, { scrollSection: 2, scrollRate: 0.25 })).toEqual({
      modifier: 'ADD',
      section: 2,
      rate: 0.25,
      timeline,
    });
    expect(recorded('SOFTLANDING-1', { scrollModifierTimeline })).toEqual({ modifier: 'SOFTLANDING-1', timeline });
    expect(recorded('REMOVE', { scrollModifierChanged: true })).toEqual({ modifier: 'REMOVE', changed: true });
    expect(recorded('REMOVE', {})).toEqual({ modifier: 'REMOVE', changed: false });
  });

  it('records the battle conversion from the prepared chart', () => {
    expect(replayPlaySettings(facts({ playbackChart: chart({ battleMode: 'BATTLE' }) }), {}).battle).toEqual({
      mode: 'BATTLE',
      sourceVariant: '7',
      tempo: 1,
      assist: { p1: false, p2: false },
    });
    const prepared = {
      battleMode: 'D-BATTLE',
      battleSourceVariant: '5',
      battleTempo: 0.75,
      battleAssist2P: true,
      dBattleScratch: true,
    } as const;
    expect(replayPlaySettings(facts({ playbackChart: chart(prepared) }), {}).battle).toEqual({
      mode: 'D-BATTLE',
      sourceVariant: '5',
      tempo: 0.75,
      assist: { p1: false, p2: true },
      scratch: true,
    });
  });
});
