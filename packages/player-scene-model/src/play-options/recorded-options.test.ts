import { createReplayRules, type ReplayPlay } from '@be-music/player-engine/replay';
import { describe, expect, test } from 'vite-plus/test';
import { DEFAULT_PLAY_OPTIONS, resolvePlayOptions } from './choices.ts';
import type { PlayOptions } from './options.ts';
import { readRecordedPlayOptions } from './recorded-options.ts';

const PLAY: ReplayPlay = {
  inputSources: [],
  mode: 'manual',
  rules: createReplayRules('beatoraja'),
  autoScratch: { p1: false, p2: false },
  gauge: { p1: 'GROOVE' },
  end: { reason: 'complete' },
};

/** The options of a play recorded with `play`, for a player whose own are `own`. */
function optionsOf(play: Partial<ReplayPlay>, own: Partial<PlayOptions> = {}): PlayOptions {
  const resolved = resolvePlayOptions(own);
  return resolvePlayOptions({ ...resolved, ...readRecordedPlayOptions({ ...PLAY, ...play }) });
}

describe('readRecordedPlayOptions', () => {
  test('turns off every option the play did not run with, whatever the player has on', () => {
    const own: Partial<PlayOptions> = {
      autoPlay: true,
      autoScratch1P: true,
      gauge1P: 'HARD',
      random1P: 'MIRROR',
      random2P: 'RANDOM',
      dpFlip: true,
      battleMode: 'D-BATTLE',
      dBattleScratch: true,
      longNoteModifier: 'REMOVE',
      longNoteOverride: 'FORCE_CN',
      mineModifier: 'REMOVE',
      scrollModifier: 'REMOVE',
      sevenToNinePattern: 3,
      extraNoteDepth: 10,
      customJudge: true,
      lr2ExtraMode: true,
      lr2AddNotes: 50,
    };
    const recorded = optionsOf({}, own);
    expect(resolvePlayOptions(own)).toMatchObject(own);
    for (const option of Object.keys(own) as (keyof PlayOptions)[])
      expect([option, recorded[option]]).toEqual([option, DEFAULT_PLAY_OPTIONS[option]]);
  });

  test('leaves the player the settings of an option that was off, and the hi-speed', () => {
    const own: Partial<PlayOptions> = { longNoteRate: 0.5, scrollRate: 0.75, scrollSection: 8, hiSpeed: 3.5 };
    expect(optionsOf({}, own)).toMatchObject(own);
    expect(readRecordedPlayOptions({ ...PLAY, view: { hiSpeed: 2 } })).not.toHaveProperty('hiSpeed');
  });

  test.each<[string, Partial<ReplayPlay>, Partial<PlayOptions>]>([
    ['AUTO', { mode: 'auto' }, { autoPlay: true }],
    [
      'AUTO SCRATCH of one side',
      { autoScratch: { p1: false, p2: true } },
      { autoScratch1P: false, autoScratch2P: true },
    ],
    ['one gauge for both players', { gauge: { p1: 'HARD' } }, { gauge1P: 'HARD', gauge2P: 'HARD' }],
    ['a gauge for each player', { gauge: { p1: 'HARD', p2: 'EASY' } }, { gauge1P: 'HARD', gauge2P: 'EASY' }],
    [
      'the lane options',
      { randomLane: { p1: 'MIRROR', p2: 'RANDOM' }, dpFlip: true },
      { random1P: 'MIRROR', random2P: 'RANDOM', dpFlip: true },
    ],
    [
      'the fixed hi-speed and BPM GUIDE of the view',
      { view: { hsFix: 'CONSTANT', bpmGuide: true } },
      { hsFix: 'CONSTANT', bpmGuide: true },
    ],
    [
      'the long-note modifier',
      { longNotes: { modifier: 'ADD_LN', rate: 0.25 } },
      { longNoteModifier: 'ADD_LN', longNoteRate: 0.25 },
    ],
    ['the Long Note Override', { longNoteOverride: 'FORCE_HCN' }, { longNoteOverride: 'FORCE_HCN' }],
    [
      'the mine modifier',
      { mines: { modifier: 'REMOVE', removed: 3 } },
      { mineModifier: 'REMOVE', crazyAddMine: false },
    ],
    [
      'nanasigroove’s ADDMINE, an option of its own',
      { mines: { modifier: 'NANASI_ADD' } },
      { mineModifier: 'OFF', crazyAddMine: true },
    ],
    [
      'the scroll modifier',
      { scroll: { modifier: 'ADD', section: 2, rate: 0.5, timeline: [{ timeUs: 0, speed: 1 }] } },
      { scrollModifier: 'ADD', scrollSection: 2, scrollRate: 0.5 },
    ],
    [
      'a D-BATTLE with its scratches',
      { battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: true, p2: true }, scratch: true } },
      { battleMode: 'D-BATTLE', dBattleScratch: true },
    ],
    [
      '7 TO 9',
      { sevenToNine: { pattern: 2, type: 1, thresholdBPM: 150, applied: true } },
      { sevenToNinePattern: 2, sevenToNineType: 1, hRandomThresholdBPM: 150 },
    ],
    [
      'EXTRA NOTE',
      { extraNotes: { depth: 4, scratch: true, changed: true } },
      { extraNoteDepth: 4, extraNoteScratch: true },
    ],
    ['LR2’s EXTRA mode', { lr2Extra: { level: 2, tempo: 1 } }, { lr2ExtraMode: true, lr2ExtraLevel: 2 }],
    [
      'LR2’s mania generators',
      { lr2Mania: { addNotes: 10, loudness: 20, addLongNotes: 30, addMines: 40, seed: '1' } },
      { lr2AddNotes: 10, lr2Loudness: 20, lr2AddLongNotes: 30, lr2AddMines: 40 },
    ],
    ['an option without a field of its own', { options: { displayAreaInfo: 'ON' } }, { displayAreaInfo: 'ON' }],
  ])('reads %s', (_name, play, expected) => {
    expect(optionsOf(play)).toMatchObject(expected);
  });

  test('reads a custom judge with its rates', () => {
    const customJudge = {
      keyPerfectGreat: 50,
      keyGreat: 60,
      keyGood: 70,
      scratchPerfectGreat: 80,
      scratchGreat: 90,
      scratchGood: 100,
      longNoteMargin: 0,
    };
    expect(readRecordedPlayOptions({ ...PLAY, customJudge })).toMatchObject({
      customJudge: true,
      customJudgeKeyPerfectGreat: 50,
      customJudgeKeyGreat: 60,
      customJudgeKeyGood: 70,
      customJudgeScratchPerfectGreat: 80,
      customJudgeScratchGreat: 90,
      customJudgeScratchGood: 100,
      customJudgeLongNoteMargin: 0,
    });
  });
});
