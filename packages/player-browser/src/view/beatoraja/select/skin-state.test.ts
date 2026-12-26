import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import { describe, expect, test, vi } from 'vite-plus/test';
import { BEATORAJA_BUTTON } from '@be-music/skin-beatoraja';
import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';
import { makeChart } from '../../../session/select/test-support.ts';
import { BeatorajaSelectSkinState, type BeatorajaSelectSkinStateContext } from './skin-state.ts';

describe('select image-ref option indices', () => {
  test('reads the selected HS reference, the LN MODE and the option buttons without changing MODE and SORT', () => {
    const ctx: BeatorajaSelectSkinStateContext = {
      options: { skin: {} },
      entries: [],
      currentIndex: 0,
      searchQuery: '',
      list: { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' },
      playOptions: { hsFix: 'MINBPM', longNoteMode: 'HCN', gaugeAutoShift: 'BEST_CLEAR', battleMode: 'BATTLE' },
      currentFolderLabel: () => '',
      lampOpOf: () => undefined,
    };
    const state = new BeatorajaSelectSkinState(ctx);
    expect(state.resolveSelectionRefValue(BEATORAJA_BUTTON.LNMODE)).toBe(2);
    expect(state.resolveSelectionRefValue(BEATORAJA_BUTTON.HSFIX)).toBe(4);
    expect(state.resolveSelectionRefValue(BEATORAJA_BUTTON.MODE)).toBe(0);
    expect(state.resolveSelectionRefValue(BEATORAJA_BUTTON.SORT)).toBe(0);
    // gaugeautoshift (78) and optiondp (54).
    expect(state.resolveSelectionRefValue(78)).toBe(3);
    expect(state.resolveSelectionRefValue(54)).toBe(2);
  });
});

describe('select CONSTANT op', () => {
  const context = (visualConstant: boolean): BeatorajaSelectSkinStateContext => ({
    options: { skin: {} },
    entries: [],
    currentIndex: 0,
    searchQuery: '',
    list: { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' },
    playOptions: { visualConstant },
    currentFolderLabel: () => '',
    lampOpOf: () => undefined,
  });

  test('lights OPTION_CONSTANT (400) while the player has Visual CONSTANT on', () => {
    expect(new BeatorajaSelectSkinState(context(true)).computeActiveOps().has(400)).toBe(true);
    expect(new BeatorajaSelectSkinState(context(false)).computeActiveOps().has(400)).toBe(false);
  });
});

describe('select list facts', () => {
  const FOLDER = { kind: 'folder', folder: { label: 'Pack', charts: [] } } as unknown as LibraryEntry;
  const chart: LibraryChart = { ...makeChart('a', 'pack'), totalNotes: 100 };
  const stateOf = (overrides: Partial<BeatorajaSelectSkinStateContext> = {}) =>
    new BeatorajaSelectSkinState({
      options: { skin: {} },
      entries: [FOLDER, { kind: 'chart', chart }],
      currentIndex: 0,
      searchQuery: '',
      list: { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' },
      currentFolderLabel: () => '',
      lampOpOf: () => undefined,
      ...overrides,
    });

  test('shows which option panel is open on images 1-7', () => {
    const refs = [1, 2, 3, 7];
    expect(refs.map((ref) => stateOf({ panel: 2 }).resolveSelectionRefValue(ref))).toEqual([0, 1, 0, 0]);
    expect(refs.map((ref) => stateOf().resolveSelectionRefValue(ref))).toEqual([0, 0, 0, 0]);
  });

  test('reads the ranking, the rival, the totals, the hashes and the app from what the host tells of the bar', () => {
    const hostFacts = {
      app: { version: 'APP 1.0', rankingName: 'RANKING' },
      hashes: { md5: 'aa', sha256: 'bb' },
      playerTotals: { ...EMPTY_PLAYER_TOTALS, plays: 12, clears: 7 },
      ranking: {
        state: 'loaded',
        sinceMs: 0,
        players: 20,
        clearedPlayers: 5,
        myRank: 3,
        rival: { name: 'RIVAL', exScore: 90, lamp: 'HARD' },
      },
    } as const;
    const state = stateOf({ currentIndex: 1, hostFacts, playerName: 'ME' });
    // The place, the players (180 and 200) and the clears; the plays, the clears and the plays not cleared.
    expect([179, 180, 200, 226, 30, 31, 32].map((id) => state.resolveSelectionNumber(id))).toEqual([
      3, 20, 20, 5, 12, 7, 5,
    ]);
    expect([1010, 1020, 1021, 1030, 1031].map((id) => state.resolveSelectionText(id))).toEqual([
      'APP 1.0',
      'RANKING',
      'ME',
      'aa',
      'bb',
    ]);
    const ops = state.computeActiveOps();
    expect([50, 51, 606, 624, 625].filter((op) => ops.has(op))).toEqual([51, 625]);
    const offline = stateOf({ currentIndex: 1 });
    const offlineOps = offline.computeActiveOps();
    expect([50, 51, 606, 624, 625].filter((op) => offlineOps.has(op))).toEqual([50, 606, 624]);
    expect(offline.resolveSelectionNumber(179)).toBeUndefined();
    expect(offline.resolveSelectionText(1020)).toBe('');
  });

  test("shows the player's name on text 2, none without one", () => {
    expect(stateOf({ playerName: 'NAME' }).resolveSelectionText(2)).toBe('NAME');
    expect(stateOf().resolveSelectionText(2)).toBe('');
  });

  test("reads the bar's record, its favourites and the cursor's place", () => {
    const state = stateOf({
      currentIndex: 1,
      recordOf: () => ({ exScore: 150, maxCombo: 80 }),
      favoritesOf: () => ({ music: false, chart: true }),
    });
    const input = state.selectInput();
    expect(input.position).toEqual({ index: 1, count: 2 });
    expect(input.favorites).toEqual({ music: false, chart: true });
    expect(state.resolveSelectionNumber(71)).toBe(150);
    expect(state.resolveSelectionNumber(75)).toBe(80);
    // A folder has no record.
    expect(stateOf({ recordOf: () => ({ exScore: 150 }) }).selectInput()).not.toHaveProperty('record');
  });

  test('counts a folder only when the skin asks', () => {
    const lamps = { total: 3, playable: 3, lamps: {} } as never;
    const folderStatusOf = vi.fn(() => ({ lamps, ranks: [1, 2] }));
    const input = stateOf({ folderStatusOf }).selectInput();
    expect(folderStatusOf).not.toHaveBeenCalled();
    expect(input.folderRanks).toEqual([1, 2]);
    expect(input.folderLamps).toBe(lamps);
    expect(stateOf({ folderStatusOf, currentIndex: 1 }).selectInput().folderRanks).toBeUndefined();
  });
});
