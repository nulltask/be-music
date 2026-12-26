import { DEFAULT_PLAY_OPTIONS, type LibraryEntry } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { makeChart } from '../../../session/select/test-support.ts';
import { resolveBeatorajaSelectButton, steppedBeatorajaListOptions, type BeatorajaListOptions } from './buttons.ts';

const LIST: BeatorajaListOptions = { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' };

function press(act: number, step: 1 | -1 = 1, entries: readonly LibraryEntry[] = []) {
  return resolveBeatorajaSelectButton(act, step, {
    entries,
    cursor: 0,
    playOptions: DEFAULT_PLAY_OPTIONS,
    browse: { list: LIST },
    replayAutoSave: ['never', 'always', 'never'],
  });
}

describe('steppedBeatorajaListOptions', () => {
  it('steps the filters and the sort through the order of their images', () => {
    expect([11, 12, 312, 10].map((act) => steppedBeatorajaListOptions(act, 1, LIST))).toEqual([
      { keysFilter: 'KEYS_7' },
      { sort: 'TITLE' },
      { sort: 'TITLE' },
      { difficultyFilter: 'BEGINNER' },
    ]);
    expect(steppedBeatorajaListOptions(10, -1, LIST)).toEqual({ difficultyFilter: 'INSANE' });
    expect(steppedBeatorajaListOptions(13, 1, LIST)).toBeUndefined();
  });
});

describe('resolveBeatorajaSelectButton', () => {
  it('opens the panels and the settings', () => {
    expect([1, 7].map((act) => press(act))).toEqual([[{ type: 'panel', panel: 1 }], [{ type: 'panel', panel: 7 }]]);
    expect(press(13)).toEqual([{ type: 'key-config' }]);
    expect(press(14)).toEqual([{ type: 'skin-config' }]);
  });

  it('plays the replays and steps the rules they are saved by', () => {
    expect([19, 316, 318].map((act) => press(act))).toEqual([0, 1, 3].map((slot) => [{ type: 'replay', slot }]));
    expect(press(321)).toEqual([{ type: 'replay-auto-save', slot: 0, rule: 'score-update' }]);
    expect(press(322, -1)).toEqual([{ type: 'replay-auto-save', slot: 1, rule: 'any-update' }]);
    expect(press(324)).toEqual([]);
  });

  it('steps the options a button of its own has', () => {
    expect([57, 58, 59, 77].map((act) => press(act, -1))).toEqual(
      ['hiSpeed', 'hiSpeed', 'noteDurationMs', 'scoreTarget'].map((key) => [{ type: 'play-option', key, step: -1 }]),
    );
    expect(press(308)).toEqual([{ type: 'set-play-option', key: 'longNoteMode', value: 'CN' }]);
    expect(press(11)).toEqual([
      { type: 'browse', command: { type: 'list', options: steppedBeatorajaListOptions(11, 1, LIST) } },
    ]);
  });

  it('does nothing for what the player has not: the equalizer, the effects and the ranking', () => {
    const inert = [20, 23, 26, 29, 73, 79, 80, 82, 211, 289, 342, 344, 345];
    expect(inert.map((act) => press(act, 1, [{ kind: 'chart', chart: makeChart('a', 'pack') }]))).toEqual(
      inert.map(() => undefined),
    );
  });
});
