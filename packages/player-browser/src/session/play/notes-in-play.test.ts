import type { ResolvedChart } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicConditionalTag, type BeMusicJSON } from '@be-music/chart-source';
import type { TimedPlayableNote } from '@be-music/player-engine/display';
import { expect, test } from 'vite-plus/test';
import { selectNotesInPlay } from './notes-in-play.ts';

const note = (channel: string, conditional?: BeMusicConditionalTag, conditionalHidden?: true): TimedPlayableNote => ({
  channel,
  beat: 0,
  seconds: 0,
  judged: false,
  event: { measure: 0, position: [0, 1], channel, value: '01', ...(conditional ? { prepared: { conditional } } : {}) },
  ...(conditionalHidden ? { conditionalHidden } : {}),
});

const empty = createEmptyJSON('bms');
const conditionalChart: BeMusicJSON = {
  ...empty,
  prepared: { conditionalBlocks: [{ measure: 1, branches: [{ when: 'COMBO>9' }, { default: true }] }] },
};
const channels = (notes: readonly TimedPlayableNote[]): string[] => notes.map((entry) => entry.channel);

test('a chart without #CONDITIONAL blocks plays all its notes', () => {
  const notes = [note('11'), note('12')];
  expect(selectNotesInPlay({}, notes)).toBe(notes);
});

test('before the engine starts, the default branches are in play', () => {
  const notes = [note('11'), note('12', { block: 0, branch: 0 }), note('13', { block: 0, branch: 1 })];
  expect(channels(selectNotesInPlay({ conditionalChart }, notes))).toEqual(['11', '13']);
});

test('then the notes the engine does not hide are', () => {
  const activePlayChart = {} as ResolvedChart;
  const notes = [note('11'), note('12', { block: 0, branch: 0 }), note('13', { block: 0, branch: 1 }, true)];
  expect(channels(selectNotesInPlay({ conditionalChart, activePlayChart }, notes))).toEqual(['11', '12']);
});
