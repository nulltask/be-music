import { describe, expect, test } from 'vite-plus/test';
import { DEFAULT_PLAY_OPTIONS } from '@be-music/player-scene-model';
import {
  describeRecordConsequence,
  describeResultRecord,
  plannedPlayOf,
  type RecordConsequenceState,
} from './record-consequence.ts';

const state = (changes: Partial<RecordConsequenceState> = {}): RecordConsequenceState => ({
  ...DEFAULT_PLAY_OPTIONS,
  judgeRuleset: 'lr2',
  anyKey: false,
  ...changes,
});

describe('plannedPlayOf', () => {
  test('takes each option as a play takes it', () => {
    expect(plannedPlayOf(state({ anyKey: true })).anyKey).toBe(false);
    expect(plannedPlayOf(state({ anyKey: true, judgeRuleset: 'dx' })).anyKey).toBe(true);
    expect(plannedPlayOf(state({ customJudge: true })).customJudge).toBeUndefined();
    expect(plannedPlayOf(state({ customJudge: true, judgeRuleset: 'beatoraja' })).customJudge).toBeDefined();
    // HS-FIX is off while a hi-speed mode of its own scrolls the notes.
    expect(plannedPlayOf(state({ hsFix: 'CONSTANT' })).options?.hsFix).toBe('CONSTANT');
    expect(plannedPlayOf(state({ hsFix: 'CONSTANT', floatingHiSpeed: true })).options?.hsFix).toBe('OFF');
    expect(plannedPlayOf(state({ extraNoteDepth: 2, sevenToNinePattern: 3 }))).toMatchObject({
      extraNotes: true,
      sevenToNine: true,
    });
    // nanasigroove's ADDMINE plays in place of the Mines choice.
    expect(plannedPlayOf(state({ mineModifier: 'REMOVE', crazyAddMine: true })).mineModifier).toBe('NANASI_ADD');
    // The player's NOTES joins the plan, whose COPY keeps no record on a chart it copies (#1243).
    expect(plannedPlayOf(state({})).playerChartPlayOptions).toBeUndefined();
    expect(plannedPlayOf(state({ crazyNotes: 'COPY' })).playerChartPlayOptions).toEqual({ notes: 'COPY' });
    expect(plannedPlayOf(state({ mineModifier: 'REMOVE' })).mineModifier).toBe('REMOVE');
  });
});

describe('describeRecordConsequence', () => {
  test('the default options keep the whole record under every ruleset', () => {
    for (const judgeRuleset of ['lr2', 'beatoraja', 'dx', 'plugout'] as const)
      expect(describeRecordConsequence(state({ judgeRuleset }))).toBe(
        'Record: score, lamp and play count are saved · Scoreboard: main board',
      );
  });

  test('an assisted option names its class, its lamp under the ruleset and its board', () => {
    expect(describeRecordConsequence(state({ autoScratch1P: true }))).toBe(
      'LIGHT ASSIST (AUTO SCRATCH): lamp up to EASY and play count only, no score · Scoreboard: assisted board',
    );
    expect(describeRecordConsequence(state({ autoScratch1P: true, judgeRuleset: 'beatoraja' }))).toBe(
      'LIGHT ASSIST (AUTO SCRATCH): LIGHT ASSIST EASY lamp and play count only, no score · Scoreboard: assisted board',
    );
    expect(describeRecordConsequence(state({ random1P: 'H-RANDOM', judgeRuleset: 'dx' }))).toContain(
      'LIGHT ASSIST (H-RANDOM): ASSIST EASY lamp',
    );
    // SP TO DP corrected plays as SP TO DP and is recorded as it, so the line is the same.
    const spToDP = describeRecordConsequence(state({ battleMode: 'SP-TO-DP' }));
    expect(spToDP).toContain('LIGHT ASSIST (SP-TO-DP)');
    expect(describeRecordConsequence(state({ battleMode: 'SP-TO-DP-CORRECTED' }))).toBe(spToDP);
    // LR2's separate lamps keep the lamp apart, uncapped without another assist.
    expect(describeRecordConsequence(state({ lr2ExtraMode: true }))).toBe(
      'LIGHT ASSIST (EXTRA MODE): lamp (kept apart as EXTRA MODE) and play count only, no score · Scoreboard: assisted board',
    );
  });

  test('an option that saves nothing says so', () => {
    expect(describeRecordConsequence(state({ practice: true }))).toBe(
      'Not saved (PRACTICE): no record · Scoreboard: stored, not ranked',
    );
    expect(describeRecordConsequence(state({ lr2AddNotes: 10 }))).toContain('Not saved (ADD NOTES)');
    expect(describeRecordConsequence(state({ autoPlay: true }))).toBe(
      'AUTO PLAY: no record, and nothing is sent to the Scoreboard',
    );
  });

  test("the player's NOTES COPY keeps no record on a chart it copies (#1243)", () => {
    expect(describeRecordConsequence(state({ crazyNotes: 'COPY' }))).toBe(
      'Record: score, lamp and play count are saved · Scoreboard: main board — on a chart NOTES COPY changes: ' +
        'Not saved (NOTES COPY): no record · Scoreboard: stored, not ranked',
    );
    expect(describeRecordConsequence(state({ crazyNotes: 'DOUBLE' }))).toBe(describeRecordConsequence(state()));
  });

  test('a chart-dependent option is worded as conditional after what holds on any chart', () => {
    expect(describeRecordConsequence(state({ bpmGuide: true, judgeRuleset: 'beatoraja' }))).toBe(
      'Record: score, lamp and play count are saved · Scoreboard: main board — on a chart Guide: BPM changes: ' +
        'LIGHT ASSIST (Guide: BPM): LIGHT ASSIST EASY lamp and play count only, no score · Scoreboard: assisted board',
    );
    expect(describeRecordConsequence(state({ autoScratch1P: true, longNoteModifier: 'REMOVE' }))).toContain(
      '— on a chart LN REMOVE changes: ASSIST (AUTO SCRATCH, LN REMOVE): lamp up to EASY',
    );
  });
});

describe('describeResultRecord', () => {
  test('a play that is no record says why, and a replay’s result says nothing', () => {
    expect(describeResultRecord({ fromReplay: true }, false)).toBeUndefined();
    expect(describeResultRecord({ autoPlay: true }, false)).toContain('AUTO PLAY');
    expect(describeResultRecord({ practice: true }, false)).toContain('Not saved (PRACTICE)');
    expect(describeResultRecord({ secondPlayer: {} as never }, false)).toContain('Two-player BATTLE');
    expect(describeResultRecord({}, true)).toBeUndefined();
  });
});
