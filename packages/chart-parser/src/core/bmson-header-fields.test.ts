import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { parseBmson, parseChart } from '../index.ts';
import { applyBmsonHeaderFields, parseBmsonDifficulty, parseBmsonOptionWords } from './bmson-header-fields.ts';

function parse(info: Record<string, unknown>, bga?: Record<string, unknown>) {
  return parseBmson(
    JSON.stringify({
      version: '1.0.0',
      info: { title: 'T', init_bpm: 150, ...info },
      ...(bga ? { bga } : {}),
      sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 0 }] }],
    }),
  );
}

describe('KaleidBeat bmson header fields', () => {
  test('the info fields fill what their BMS headers fill', () => {
    const json = parse({
      difficulty: 4,
      comment: 'A comment',
      midi_file: 'bgm.mid',
      chara_file: 'chara/pomu.chp',
      loading_image: 'loading.gif',
      ready_image: 'ready.gif',
      decide_music: 'se/decide.ogg',
      playstop_music: 'se/dead.wav',
      result_music: 'se/result.ogg',
      result_clear_music: 'se/clear.ogg',
      result_fail_music: 'se/fail.ogg',
      result_first_music: 'se/first.ogg',
      song_sound_mode: 'mix',
      target_hash: 'ab'.repeat(32),
    });
    expect(json.metadata.difficulty).toBe(4);
    expect(json.metadata.comment).toBe('A comment');
    expect(json.bms).toMatchObject({
      midiFile: 'bgm.mid',
      charFile: 'chara/pomu.chp',
      loadingFile: 'loading.gif',
      readyFile: 'ready.gif',
      decideFile: 'se/decide.ogg',
      playStopFile: 'se/dead.wav',
      resultFile: 'se/result.ogg',
      resultClearFile: 'se/clear.ogg',
      resultFailFile: 'se/fail.ogg',
      resultFirstFile: 'se/first.ogg',
      songSoundMode: 'MIX',
      targetHash: 'ab'.repeat(32),
    });
  });

  test('the fields stay in the document, so the bmson writer puts them back', () => {
    const json = parse({ difficulty: 'ANOTHER', midi_file: 'bgm.mid', options: ['constant'] }, { poor_mode: 1 });
    expect(json.bmson.info.extraFields).toEqual({ difficulty: 'ANOTHER', midi_file: 'bgm.mid', options: ['constant'] });
    expect(json.bmson.bga.extraFields).toEqual({ poor_mode: 1 });
    expect(parseChart(JSON.stringify(json), 'json')).toEqual(json);
  });

  test('malformed values are left out', () => {
    const json = parse({ difficulty: 0, comment: '', midi_file: 3, song_sound_mode: 'loud' }, { poor_mode: 3 });
    expect(json.metadata.difficulty).toBeUndefined();
    expect(json.metadata.comment).toBeUndefined();
    expect(json.bms.midiFile).toBeUndefined();
    expect(json.bms.songSoundMode).toBeUndefined();
    expect(json.bms.poorBGA).toBeUndefined();
  });

  test('bga.poor_mode is #POORBGA', () => {
    for (const mode of [0, 1, 2]) expect(parse({}, { poor_mode: mode }).bms.poorBGA).toBe(String(mode));
  });

  test('the option words become one #OPTION declaration', () => {
    const json = parse({ options: ['constant', 'Strict_Mine'], enable_forecast: true, display_invisible: false });
    expect(json.bms.options).toEqual(['CONSTANT STRICTMINE FORECAST']);
    expect(json.bms.option).toBe('CONSTANT STRICTMINE FORECAST');
    expect(parse({}).bms.options).toBeUndefined();
  });

  test('a chart without the fields keeps the document as it was', () => {
    const json = createEmptyJSON('bmson');
    const before = structuredClone(json);
    applyBmsonHeaderFields(json, undefined, undefined);
    applyBmsonHeaderFields(json, [], 'bga');
    expect(json).toEqual(before);
  });
});

describe('parseBmsonDifficulty', () => {
  test('reads 1–5 and the five names', () => {
    expect([1, 2, 3, 4, 5].map(parseBmsonDifficulty)).toEqual([1, 2, 3, 4, 5]);
    expect(['beginner', 'NORMAL', ' Hyper ', 'another', 'INSANE', '3'].map(parseBmsonDifficulty)).toEqual([
      1, 2, 3, 4, 5, 3,
    ]);
  });

  test('anything else is no difficulty', () => {
    for (const value of [0, 6, 2.5, -1, '0', 'EXTRA', '', null, true]) {
      expect(parseBmsonDifficulty(value)).toBeUndefined();
    }
  });
});

describe('parseBmsonOptionWords', () => {
  test('keeps the strings that name one word, each once', () => {
    expect(parseBmsonOptionWords({ options: ['forecast', 'FORECAST', 'display-invisible', 'unknown', 7] })).toEqual([
      'FORECAST',
      'DISPLAYINVISIBLE',
    ]);
  });

  test('leaves out a declaration with a source prefix or several words', () => {
    expect(parseBmsonOptionWords({ options: ['774:RANDOM_MIRROR', 'constant forecast', 'constant x'] })).toEqual([]);
  });

  test('the boolean fields turn their word on', () => {
    expect(parseBmsonOptionWords({ enable_constant: true, enable_forecast: true, display_invisible: true })).toEqual([
      'CONSTANT',
      'FORECAST',
      'DISPLAYINVISIBLE',
    ]);
    expect(parseBmsonOptionWords({ enable_constant: 'yes', options: 'constant' })).toEqual([]);
  });
});
