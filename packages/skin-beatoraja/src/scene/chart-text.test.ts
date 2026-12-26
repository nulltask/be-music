import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_TEXT } from '../runtime-ids.ts';
import { resolveBeatorajaPlayText } from './play-text.ts';
import {
  joinBeatorajaText,
  resolveBeatorajaChartText,
  resolveBeatorajaHostText,
  resolveBeatorajaPlayerText,
  resolveBeatorajaSkinText,
} from './chart-text.ts';

const SONG = {
  title: 'Song',
  subtitle: '[ANOTHER]',
  genre: 'TECHNO',
  artist: 'Artist',
  subartist: 'obj: Charter',
};

describe('resolveBeatorajaChartText', () => {
  it('reads the song texts, joining the full title and the full artist', () => {
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.TITLE, SONG)).toBe('Song');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SUBTITLE, SONG)).toBe('[ANOTHER]');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLTITLE, SONG)).toBe('Song [ANOTHER]');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.GENRE, SONG)).toBe('TECHNO');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.ARTIST, SONG)).toBe('Artist');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SUBARTIST, SONG)).toBe('obj: Charter');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLARTIST, SONG)).toBe('Artist obj: Charter');
  });

  it('reads the difficulty table the play was picked from', () => {
    const picked = { ...SONG, table: { name: 'Insane', level: '★12' } };
    expect(
      [BEATORAJA_TEXT.TABLE_NAME, BEATORAJA_TEXT.TABLE_LEVEL, BEATORAJA_TEXT.TABLE_FULL].map((id) =>
        resolveBeatorajaChartText(id, picked),
      ),
    ).toEqual(['Insane', '★12', 'Insane ★12']);
  });

  it('reads the folder empty, which only the select screen knows, and the table of a play picked elsewhere', () => {
    for (const id of [
      BEATORAJA_TEXT.DIRECTORY,
      BEATORAJA_TEXT.TABLE_NAME,
      BEATORAJA_TEXT.TABLE_LEVEL,
      BEATORAJA_TEXT.TABLE_FULL,
    ]) {
      expect(resolveBeatorajaChartText(id, SONG)).toBe('');
    }
  });

  it("reads the hashes of the chart's file, empty until they are known", () => {
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SONG_HASH_MD5, { ...SONG, md5: 'abc' })).toBe('abc');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SONG_HASH_SHA256, { ...SONG, sha256: 'def' })).toBe('def');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SONG_HASH_SHA256, SONG)).toBe('');
  });

  it('reads empty without a chart or a field, and undefined for another id', () => {
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.TITLE, undefined)).toBe('');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLARTIST, { artist: 'A' })).toBe('A');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SKIN_NAME, SONG)).toBeUndefined();
    expect(joinBeatorajaText('a', '', undefined, 'b')).toBe('a b');
  });
});

describe('resolveBeatorajaPlayerText', () => {
  it("reads the player's and the target's names, the target as the rival too, empty without one", () => {
    const names = { playerName: 'P', targetName: 'AAA' };
    expect([1, 2, 3].map((id) => resolveBeatorajaPlayerText(id, names))).toEqual(['AAA', 'P', 'AAA']);
    expect([1, 2, 3].map((id) => resolveBeatorajaPlayerText(id, {}))).toEqual(['', '', '']);
    expect(resolveBeatorajaPlayerText(BEATORAJA_TEXT.TITLE, names)).toBeUndefined();
  });
});

describe('resolveBeatorajaSkinText', () => {
  it("reads the skin header's name and author", () => {
    expect(resolveBeatorajaSkinText(BEATORAJA_TEXT.SKIN_NAME, { name: 'Skin', author: 'Maker' })).toBe('Skin');
    expect(resolveBeatorajaSkinText(BEATORAJA_TEXT.SKIN_AUTHOR, { name: 'Skin', author: 'Maker' })).toBe('Maker');
    expect(resolveBeatorajaSkinText(BEATORAJA_TEXT.SKIN_NAME, undefined)).toBe('');
    expect(resolveBeatorajaSkinText(BEATORAJA_TEXT.TITLE, undefined)).toBeUndefined();
  });
});

describe('resolveBeatorajaHostText', () => {
  it("reads the player's version, the ranking and the name on it, empty without one", () => {
    const host = { version: 'Be-Music Play 1.2.3', rankingName: 'Be-Music Scoreboard', rankingPlayerName: 'DJ' };
    const read = (input: Parameters<typeof resolveBeatorajaHostText>[1]) =>
      [1010, 1020, 1021, 1022].map((id) => resolveBeatorajaHostText(id, input));
    expect(read(host)).toEqual(['Be-Music Play 1.2.3', 'Be-Music Scoreboard', 'DJ', undefined]);
    expect(read(undefined)).toEqual(['', '', '', undefined]);
  });
});

describe('resolveBeatorajaPlayText', () => {
  it("reads the running course's stage titles first, then the song and skin texts", () => {
    const course = {
      kind: 'grade' as const,
      title: 'Dan',
      stages: [{ title: 'One' }, { title: 'Two' }],
      stageIndex: 0,
    };
    const input = { chart: SONG, skin: { name: 'Skin' }, course };
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.COURSE1_TITLE + 1, input)).toBe('Two');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.COURSE1_TITLE + 2, input)).toBe('');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.TITLE, input)).toBe('Song');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.SKIN_NAME, input)).toBe('Skin');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.VERSION, { ...input, host: { version: 'V' } })).toBe('V');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.SONG_HASH_MD5, { chart: { md5: 'abc' } })).toBe('abc');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.SONG_HASH_SHA256, input)).toBe('');
    // Every screen's texts, here the judge ruleset's name (1011).
    expect(resolveBeatorajaPlayText(1011, { ...input, judgeRuleset: 'lr2' })).toBe('Lunatic Rave 2');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.PLAYER, { ...input, playerName: 'P' })).toBe('P');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.TARGET, { ...input, targetName: 'AAA' })).toBe('AAA');
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.COURSE1_TITLE, { chart: SONG })).toBeUndefined();
    expect(resolveBeatorajaPlayText(BEATORAJA_TEXT.SEARCHWORD, input)).toBeUndefined();
  });
});
