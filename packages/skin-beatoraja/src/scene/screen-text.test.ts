import type { PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_TEXT } from '../runtime-ids.ts';
import { resolveBeatorajaScreenText } from './screen-text.ts';

const read = (id: number, options: Partial<PlayOptions> = {}): string | undefined =>
  resolveBeatorajaScreenText(id, { options });

describe('resolveBeatorajaScreenText', () => {
  it("names the list's filters and sort", () => {
    expect(read(BEATORAJA_TEXT.MODE)).toBe('ALL');
    expect(read(BEATORAJA_TEXT.MODE, { keysFilter: 'KEYS_14' })).toBe('14KEY');
    expect(read(BEATORAJA_TEXT.SORT)).toBe('TITLE');
    expect(read(BEATORAJA_TEXT.SORT, { sort: 'NOTES' })).toBe('LENGTH');
    expect(read(BEATORAJA_TEXT.SORT, { sort: 'LASTPLAY' })).toBe('LASTUPDATE');
    expect(read(BEATORAJA_TEXT.DIFFICULTY)).toBe('ALL');
    expect(read(BEATORAJA_TEXT.DIFFICULTY, { difficultyFilter: 'HYPER' })).toBe('HYPER');
  });

  it("names each side's HIDDEN / SUDDEN mode, and no replication", () => {
    const options: Partial<PlayOptions> = { hiddenSudden1P: 'HID+SUD', hiddenSudden2P: 'SUDDEN' };
    expect(read(BEATORAJA_TEXT.NOTE_VISIBILITY_1P, options)).toBe('HIDDEN+SUDDEN');
    expect(read(BEATORAJA_TEXT.NOTE_VISIBILITY_2P, options)).toBe('SUDDEN');
    expect(read(BEATORAJA_TEXT.CHART_REPLICATION)).toBe('NONE');
  });

  it('names the ten targets on each side of the one set, going round the list', () => {
    const options: Partial<PlayOptions> = { scoreTarget: 'RATE_A', scoreTargetRate: 92.5 };
    // 200 is ten before and 209 one before; 210 is one after.
    expect(read(209, options)).toBe('RANK A-');
    expect(read(210, options)).toBe('RANK A+');
    expect(read(219, options)).toBe('NEXT RANK');
    // Before the first comes the last: the player's own rate.
    expect(read(208, options)).toBe('SCORE RATE 92.5%');
    expect(read(209)).toBe('');
    expect(read(220, options)).toBeUndefined();
  });

  it('names the player’s version and the internet ranking, empty without them', () => {
    const ids = [BEATORAJA_TEXT.VERSION, BEATORAJA_TEXT.IR_NAME, BEATORAJA_TEXT.IR_USER_NAME];
    expect(ids.map((id) => read(id))).toEqual(['', '', '']);
    const host = { version: 'Be-Music Play 1.2.3', rankingName: 'Be-Music Scoreboard', rankingPlayerName: 'ME' };
    expect(ids.map((id) => resolveBeatorajaScreenText(id, { host }))).toEqual([
      'Be-Music Play 1.2.3',
      'Be-Music Scoreboard',
      'ME',
    ]);
  });

  it('names the judge ruleset and what a result was scored under', () => {
    for (const id of [1011, 1012, 1013]) {
      expect(read(id)).toBe('');
      expect(resolveBeatorajaScreenText(id, { judgeRuleset: '____' })).toBe('That-Which-Must-Not-Be-Named');
    }
    // 1014 and 1015 are a result's.
    expect(resolveBeatorajaScreenText(1014, { judgeRuleset: 'lr2' })).toBe('');
    expect(resolveBeatorajaScreenText(1015, { judgeRuleset: 'lr2' })).toBe('');
    const result = { gaugeType: 'P-ATTACK', exScore: 1234, notes: 800 };
    expect(resolveBeatorajaScreenText(1014, { judgeRuleset: 'lr2', result })).toBe(
      'Primary: Lunatic Rave 2 / P.ATTACK / SCORE 1234 / 1600',
    );
    expect(resolveBeatorajaScreenText(1015, { judgeRuleset: 'beatoraja', result })).toBe('beatoraja → beatoraja');
  });

  it("reads the skin's own name, and nothing of another id", () => {
    expect(resolveBeatorajaScreenText(BEATORAJA_TEXT.SKIN_NAME, { skin: { name: 'Skin' } })).toBe('Skin');
    expect(read(BEATORAJA_TEXT.TITLE)).toBeUndefined();
  });
});
