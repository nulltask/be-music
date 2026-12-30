import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import type { ReplayPlay } from '../replay/format.ts';
import { preparePlaybackChart } from './bootstrap.ts';
import {
  findChartModifierMismatch,
  readRecordedChartModifiers,
  resolveChartModifiers,
  resolvePracticeChartModifiers,
  withoutIdleChartSettings,
  type ChartModifierOption,
  type PickedChartModifiers,
} from './chart-modifiers.ts';
import { replayPlaySettings, type ReplayPlayFacts } from './play-session-replay.ts';
import { applySevenToNine } from './seven-to-nine.ts';

/** A play for each option in which it is not as it is by default. */
const PLAYS: { readonly [Option in ChartModifierOption]: PickedChartModifiers & Record<Option, unknown> } = {
  battleMode: { battleMode: 'BATTLE-AS' },
  dBattleScratch: { battleMode: 'D-BATTLE', dBattleScratch: true },
  lr2ExtraMode: { lr2ExtraMode: true },
  lr2ExtraLevel: { lr2ExtraMode: true, lr2ExtraLevel: 2 },
  lr2Mania: { lr2Mania: { addNotes: 50, addMines: 20 } },
  extraNoteDepth: { extraNoteDepth: 2 },
  extraNoteScratch: { extraNoteDepth: 2, extraNoteScratch: true },
  longNoteModifier: { longNoteModifier: 'LEGACY' },
  longNoteRate: { longNoteModifier: 'ADD_CN', longNoteRate: 0.25 },
  longNoteOverride: { longNoteOverride: 'FORCE_CN' },
  mineModifier: { mineModifier: 'NANASI_ADD' },
  scrollModifier: { scrollModifier: 'SOFTLANDING-1' },
  scrollSection: { scrollModifier: 'ADD', scrollSection: 2 },
  scrollRate: { scrollModifier: 'ADD', scrollRate: 0.25 },
  sevenToNinePattern: { sevenToNinePattern: 3 },
  sevenToNineType: { sevenToNinePattern: 3, sevenToNineType: 1 },
  hRandomThresholdBPM: { sevenToNinePattern: 3, hRandomThresholdBPM: 150 },
};
const EVERY_PLAY = Object.entries(PLAYS) as [ChartModifierOption, PickedChartModifiers][];
const NONE = resolveChartModifiers();

const CHART = `#BPM 120
#WAV01 a.wav
#00111:01010101
#00116:0100
#00212:01000100
#00213:00010001`;

/** The options a replay of a play with `picked` holds: the chart prepared as a host does, recorded, and read back. */
function recordAndRead(picked: PickedChartModifiers) {
  const source = resolveChart(parseChart(CHART, 'bms'), { playVariant: '7' });
  const playbackChart = preparePlaybackChart(source, picked, 0, () => 0.5);
  applySevenToNine(playbackChart);
  const settings = replayPlaySettings(
    {
      options: {},
      mode: 'manual',
      playbackChart,
      playerChartPlayOptions: undefined,
      ruleset: { rulesetId: 'lr2' },
      autoScratch: { p1: false, p2: false },
      anyKey: false,
      endOnFailure: false,
      selectedGauge: undefined,
      playerSpeed: 1,
      replay: false,
    } satisfies ReplayPlayFacts,
    {},
  );
  return readRecordedChartModifiers(settings as unknown as ReplayPlay);
}

describe('the options that change the chart', () => {
  it.each(EVERY_PLAY)('%s comes back from the replay of a play that ran with it', (option, picked) => {
    const recorded = recordAndRead(picked);
    expect(findChartModifierMismatch(recorded, resolveChartModifiers(picked))).toBeUndefined();
    // The play above says something about the option: without it the chart is another one.
    expect(findChartModifierMismatch({ ...recorded, [option]: NONE[option] }, resolveChartModifiers(picked))).toBe(
      option,
    );
  });

  it('are all off in the replay of a play without any', () => {
    expect(recordAndRead({})).toEqual(NONE);
  });
});

describe('resolveChartModifiers', () => {
  it('brings each setting onto the scale it runs on', () => {
    expect(
      resolveChartModifiers({
        lr2Mania: { addNotes: 250, loudness: -1, addMines: 12.7, seed: '7' },
        extraNoteDepth: 2.9,
        longNoteRate: 4,
        scrollSection: 0,
        scrollRate: Number.NaN,
      }),
    ).toEqual({
      ...NONE,
      lr2Mania: { addNotes: 100, loudness: 0, addLongNotes: 0, addMines: 12, seed: '7' },
      extraNoteDepth: 2,
      longNoteRate: 1,
      scrollSection: 1,
      scrollRate: 0.5,
    });
  });
});

describe('findChartModifierMismatch', () => {
  it.each(EVERY_PLAY)('names %s when the chart was prepared with another', (option, picked) => {
    expect(findChartModifierMismatch({ ...resolveChartModifiers(picked), [option]: NONE[option] }, picked)).toBe(
      option,
    );
  });

  it('takes an option nobody picked as the chart has it', () => {
    for (const [, picked] of EVERY_PLAY)
      expect(findChartModifierMismatch(resolveChartModifiers(picked), {})).toBeUndefined();
  });

  it('passes over the settings of an option that is off, and the seed the play drew', () => {
    const idle: PickedChartModifiers = {
      dBattleScratch: true,
      lr2ExtraLevel: 2,
      extraNoteScratch: true,
      longNoteRate: 0.25,
      scrollSection: 2,
      scrollRate: 0.25,
      sevenToNineType: 1,
      hRandomThresholdBPM: 150,
    };
    expect(findChartModifierMismatch(NONE, idle)).toBeUndefined();
    const drawn = resolveChartModifiers({ lr2Mania: { addNotes: 50, seed: '7' } });
    expect(findChartModifierMismatch(drawn, { lr2Mania: { addNotes: 50 } })).toBeUndefined();
  });
});

describe('withoutIdleChartSettings', () => {
  it('leaves out the settings of an option that is off', () => {
    expect(withoutIdleChartSettings(NONE)).toEqual({
      battleMode: 'OFF',
      lr2ExtraMode: false,
      lr2Mania: { addNotes: 0, loudness: 0, addLongNotes: 0, addMines: 0 },
      extraNoteDepth: 0,
      longNoteModifier: 'OFF',
      longNoteOverride: 'AUTO',
      mineModifier: 'OFF',
      scrollModifier: 'OFF',
      sevenToNinePattern: 0,
    });
    // REMOVE has no rate, and only ADD walks the sections.
    const removed = withoutIdleChartSettings(
      resolveChartModifiers({ longNoteModifier: 'REMOVE', scrollModifier: 'REMOVE' }),
    );
    for (const setting of ['longNoteRate', 'scrollSection', 'scrollRate']) expect(removed).not.toHaveProperty(setting);
  });
});

describe('resolvePracticeChartModifiers', () => {
  it('turns every option off but 7 TO 9, which is a key mode', () => {
    const kept = EVERY_PLAY.filter(
      ([, picked]) =>
        findChartModifierMismatch(resolvePracticeChartModifiers(resolveChartModifiers(picked)), picked) === undefined,
    ).map(([option]) => option);
    expect(kept).toEqual(['sevenToNinePattern', 'sevenToNineType', 'hRandomThresholdBPM']);
  });
});
