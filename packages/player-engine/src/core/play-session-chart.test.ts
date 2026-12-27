import { describe, expect, it } from 'vite-plus/test';
import type { PreparedPlaybackChartData } from './bootstrap.ts';
import type { PlayerOptions } from './engine-types.ts';
import {
  assertPreparedChartModifiers,
  removeSessionMines,
  resolveSessionStart,
  resolveTextPlaybackEndSeconds,
  withPreparedChartCalibration,
} from './play-session-chart.ts';

function chart(parts: Partial<PreparedPlaybackChartData> = {}): PreparedPlaybackChartData {
  return { resolvedChart: {}, landmineNotes: [], ...parts } as unknown as PreparedPlaybackChartData;
}

describe('withPreparedChartCalibration', () => {
  it('copies the options and fills unset calibration from the prepared chart', () => {
    const preparedChart = chart({
      scrollModifierApplied: 'SOFTLANDING-1',
      scrollRate: 2,
      sevenToNinePattern: 3,
      sevenToNineThresholdBPM: 150,
    });
    const options = { preparedChart, scrollRate: 1 } as PlayerOptions;
    const run = withPreparedChartCalibration(options);
    expect(run).not.toBe(options);
    expect(run).toMatchObject({
      scrollModifier: 'SOFTLANDING-1',
      scrollRate: 1,
      sevenToNinePattern: 3,
      hRandomThresholdBPM: 150,
    });
    expect(options.scrollModifier).toBeUndefined();
  });
});

describe('resolveSessionStart', () => {
  it('starts at the asked second, or at 0 for an unusable one', () => {
    expect(resolveSessionStart({ startAtSeconds: 12 }, chart())).toEqual({
      chartStartSeconds: 0,
      startAtSeconds: 12,
      practiceLoopStartSeconds: 12,
    });
    expect(resolveSessionStart({ startAtSeconds: -3 }, chart()).startAtSeconds).toBe(0);
    expect(resolveSessionStart({ startAtSeconds: Number.NaN }, chart()).startAtSeconds).toBe(0);
    expect(resolveSessionStart({}, chart()).startAtSeconds).toBe(0);
  });

  it('starts before the chart by the opening measure, and goes back no further than there', () => {
    expect(resolveSessionStart({ openingMeasureSeconds: 2 }, chart())).toEqual({
      chartStartSeconds: -2,
      startAtSeconds: -2,
      practiceLoopStartSeconds: -2,
    });
    // An asked start is where the play begins; the lead-in stays there to seek back to.
    expect(resolveSessionStart({ openingMeasureSeconds: 2, startAtSeconds: 12 }, chart())).toMatchObject({
      chartStartSeconds: -2,
      startAtSeconds: 12,
    });
    for (const openingMeasureSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(resolveSessionStart({ openingMeasureSeconds }, chart()).chartStartSeconds).toBe(0);
    const practice = { startMs: 0 } as NonNullable<PlayerOptions['practice']>;
    expect(
      resolveSessionStart(
        { practice, openingMeasureSeconds: 2 },
        chart({ practicePlayStartSeconds: -2, practiceLoopStartSeconds: -2 }),
      ),
    ).toEqual({ chartStartSeconds: -2, startAtSeconds: -2, practiceLoopStartSeconds: -2 });
  });

  it('starts PRACTICE where the prepared chart says and loops back to its own loop start', () => {
    const practice = { startMs: 5000 } as NonNullable<PlayerOptions['practice']>;
    expect(
      resolveSessionStart({ practice }, chart({ practicePlayStartSeconds: 4, practiceLoopStartSeconds: -1 })),
    ).toEqual({ chartStartSeconds: 0, startAtSeconds: 4, practiceLoopStartSeconds: 0 });
    // An asked start wins over the loop start too.
    expect(resolveSessionStart({ practice, startAtSeconds: 7 }, chart({ practiceLoopStartSeconds: 3 }))).toEqual({
      chartStartSeconds: 0,
      startAtSeconds: 7,
      practiceLoopStartSeconds: 7,
    });
  });
});

describe('assertPreparedChartModifiers', () => {
  it('accepts a chart that carries the picked modifiers', () => {
    const prepared = chart({
      scrollModifierApplied: 'ADD',
      longNoteModifierApplied: 'ADD_CN',
      mineModifierApplied: 'ADD_RANDOM',
      extraNoteDepth: 2,
    });
    expect(() =>
      assertPreparedChartModifiers(prepared, {
        scrollModifier: 'ADD',
        longNoteModifier: 'ADD_CN',
        mineModifier: 'ADD_RANDOM',
        extraNoteDepth: 2,
      } as PlayerOptions),
    ).not.toThrow();
  });

  it('names the modifier a chart is missing', () => {
    expect(() => assertPreparedChartModifiers(chart(), { extraNoteDepth: 1 })).toThrow('EXTRA note');
    expect(() => assertPreparedChartModifiers(chart(), { scrollModifier: 'ADD' } as PlayerOptions)).toThrow(
      'scroll modifier',
    );
    expect(() => assertPreparedChartModifiers(chart(), { longNoteModifier: 'ADD_CN' } as PlayerOptions)).toThrow(
      'long-note modifier',
    );
    expect(() => assertPreparedChartModifiers(chart(), { mineModifier: 'ADD_RANDOM' } as PlayerOptions)).toThrow(
      'mine modifier',
    );
  });
});

describe('removeSessionMines', () => {
  it('empties the shared mine arrays and counts the mines as changes under REMOVE only', () => {
    const landmineNotes = [{}, {}] as PreparedPlaybackChartData['landmineNotes'];
    const renderLandmineNotes = [...landmineNotes];
    const prepared = chart({ landmineNotes, renderLandmineNotes, mineModifierChangeCount: 1 });
    removeSessionMines(prepared, {});
    expect(landmineNotes).toHaveLength(2);
    removeSessionMines(prepared, { mineModifier: 'REMOVE' });
    expect(prepared.landmineNotes).toBe(landmineNotes);
    expect(landmineNotes).toHaveLength(0);
    expect(prepared.renderLandmineNotes).toBe(renderLandmineNotes);
    expect(renderLandmineNotes).toHaveLength(0);
    expect(prepared.mineModifierChangeCount).toBe(3);
  });
});

describe('resolveTextPlaybackEndSeconds', () => {
  const cues = [{ timeUs: 4_000_000 }, { timeUs: 9_000_000 }] as Parameters<
    typeof resolveTextPlaybackEndSeconds
  >[0]['cues'];

  it('runs a second past the last option cue before the reversal', () => {
    expect(resolveTextPlaybackEndSeconds({ cues }, chart(), {})).toBe(10);
    const reversing = chart({
      resolvedChart: { reversal: { seconds: 5 } } as PreparedPlaybackChartData['resolvedChart'],
    });
    expect(resolveTextPlaybackEndSeconds({ cues }, reversing, {})).toBe(5);
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, chart(), {})).toBe(0);
  });

  it('runs to a NONSTOP stage’s last text cue, within the stage', () => {
    const stage = {
      timeline: { cues: [{ seconds: 2 }, { seconds: 30 }] },
      freezeSeconds: 10,
      offsetSeconds: 100,
      rate: 1.5,
      endSeconds: 200,
    };
    const chartTextStages = [stage] as unknown as PlayerOptions['chartTextStages'];
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, chart(), { chartTextStages })).toBe(102);
    const short = [{ ...stage, endSeconds: 101 }] as unknown as PlayerOptions['chartTextStages'];
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, chart(), { chartTextStages: short })).toBe(101);
  });

  it('adds nothing to PRACTICE or a chart with a fixed end', () => {
    const practice = { startMs: 0 } as NonNullable<PlayerOptions['practice']>;
    expect(resolveTextPlaybackEndSeconds({ cues }, chart(), { practice })).toBe(0);
    expect(resolveTextPlaybackEndSeconds({ cues }, chart({ fixedEnd: true }), {})).toBe(0);
  });
});
