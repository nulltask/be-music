import { CHART_PLAY_OPTION_PROGRAM_VERSION, resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { preparePlaybackChart, type PreparedPlaybackChartData } from './bootstrap.ts';
import { resolveChartModifiers, type PickedChartModifiers } from './chart-modifiers.ts';
import type { PlayerOptions } from './engine-types.ts';
import {
  assertPreparedChartModifiers,
  playbackChartPreparationOptions,
  removeSessionMines,
  resolveSessionStart,
  resolveTextPlaybackEndSeconds,
} from './play-session-chart.ts';

function chart(parts: Partial<PreparedPlaybackChartData> = {}): PreparedPlaybackChartData {
  return {
    modifiers: resolveChartModifiers(),
    resolvedChart: {},
    landmineNotes: [],
    ...parts,
  } as unknown as PreparedPlaybackChartData;
}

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
  const prepare = (options: Parameters<typeof preparePlaybackChart>[1]) =>
    preparePlaybackChart(
      resolveChart(parseChart('#BPM 120\n#00111:01\n#001D2:01', 'bms'), { playVariant: '7' }),
      options,
      0,
      () => 0.5,
    );

  it('accepts a chart prepared with the picked options, or beside none', () => {
    const picked: PickedChartModifiers = {
      scrollModifier: 'ADD',
      longNoteModifier: 'ADD_CN',
      mineModifier: 'ADD_RANDOM',
      extraNoteDepth: 2,
    };
    const prepared = prepare(picked);
    expect(() => assertPreparedChartModifiers(prepared, picked)).not.toThrow();
    expect(() => assertPreparedChartModifiers(prepared, {})).not.toThrow();
  });

  it('names the option a chart was not prepared with', () => {
    for (const picked of [
      { extraNoteDepth: 1 },
      { scrollModifier: 'ADD' },
      { longNoteModifier: 'ADD_CN' },
      { longNoteModifier: 'REMOVE' },
      { longNoteOverride: 'FORCE_CN' },
      { mineModifier: 'ADD_RANDOM' },
      { mineModifier: 'NANASI_ADD' },
      { lr2Mania: { addNotes: 50 } },
      { sevenToNinePattern: 3 },
      { battleMode: 'BATTLE' },
      { lr2ExtraMode: true },
    ] satisfies PickedChartModifiers[])
      expect(() => assertPreparedChartModifiers(prepare({}), picked)).toThrow(Object.keys(picked)[0]);
  });

  it('rejects a chart prepared outside the course that turns its battle and EXTRA modes off', () => {
    const course = {} as NonNullable<PlayerOptions['course']>;
    expect(() => assertPreparedChartModifiers(prepare({ battleMode: 'TWO-PLAYER' }), { course })).toThrow(
      'battle mode',
    );
    expect(() => assertPreparedChartModifiers(prepare({ lr2ExtraMode: true }), { course })).toThrow('LR2 EXTRA mode');
    const staged = prepare({ battleMode: 'TWO-PLAYER', lr2ExtraMode: true, course });
    expect(staged).toMatchObject({ battleMode: 'OFF', lr2ExtraMode: false });
    expect(() => assertPreparedChartModifiers(staged, { course })).not.toThrow();
  });
});

describe('playbackChartPreparationOptions', () => {
  const mines = (options: PlayerOptions) =>
    preparePlaybackChart(
      resolveChart(parseChart('#BPM 120\n#00111:01\n#001D2:01', 'bms'), { playVariant: '7' }),
      playbackChartPreparationOptions(options, { version: CHART_PLAY_OPTION_PROGRAM_VERSION, options: {} }),
    ).landmineNotes.map(({ channel }) => channel);

  it('gives the 2P player the mines of the 1P, and a replay those it recorded', () => {
    expect(mines({ battleMode: 'TWO-PLAYER' })).toEqual(['12', '22']);
    const recordedObjects = { notes: [], longNotes: [], mines: [{ channel: '12', timeUs: 2_000_000, damage: 1 }] };
    expect(mines({ battleMode: 'TWO-PLAYER', recordedObjects })).toEqual(['12']);
  });
});

describe('removeSessionMines', () => {
  it('empties the shared mine arrays and lists the mines among those removed under REMOVE only', () => {
    const landmineNotes = [{}, {}] as PreparedPlaybackChartData['landmineNotes'];
    const renderLandmineNotes = [...landmineNotes];
    const [first, second] = landmineNotes;
    const before = {} as (typeof landmineNotes)[number];
    const prepared = chart({ landmineNotes, renderLandmineNotes, removedMines: [before] });
    removeSessionMines(prepared);
    expect(landmineNotes).toHaveLength(2);
    prepared.modifiers = resolveChartModifiers({ mineModifier: 'REMOVE' });
    removeSessionMines(prepared);
    expect(prepared.landmineNotes).toBe(landmineNotes);
    expect(landmineNotes).toHaveLength(0);
    expect(prepared.renderLandmineNotes).toBe(renderLandmineNotes);
    expect(renderLandmineNotes).toHaveLength(0);
    expect(prepared.removedMines).toEqual([before, first, second]);
    expect(prepared.removedMines).toHaveLength(3);
  });
});

describe('resolveTextPlaybackEndSeconds', () => {
  const cues = [{ timeUs: 4_000_000 }, { timeUs: 9_000_000 }] as Parameters<
    typeof resolveTextPlaybackEndSeconds
  >[0]['cues'];

  const chartInPlay = { freezeSeconds: Infinity };

  it('runs a second past the last option cue before the reversal', () => {
    expect(resolveTextPlaybackEndSeconds({ cues }, { chartInPlay }, {})).toBe(10);
    expect(resolveTextPlaybackEndSeconds({ cues }, { chartInPlay: { freezeSeconds: 5 } }, {})).toBe(5);
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, { chartInPlay }, {})).toBe(0);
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
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, { chartInPlay }, { chartTextStages })).toBe(102);
    const short = [{ ...stage, endSeconds: 101 }] as unknown as PlayerOptions['chartTextStages'];
    expect(resolveTextPlaybackEndSeconds({ cues: [] }, { chartInPlay }, { chartTextStages: short })).toBe(101);
  });

  it('adds nothing to PRACTICE or a chart with a fixed end', () => {
    const practice = { startMs: 0 } as NonNullable<PlayerOptions['practice']>;
    expect(resolveTextPlaybackEndSeconds({ cues }, { chartInPlay }, { practice })).toBe(0);
    expect(resolveTextPlaybackEndSeconds({ cues }, { chartInPlay, fixedEnd: true }, {})).toBe(0);
  });
});
