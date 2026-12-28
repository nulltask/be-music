import type { LibraryChart, LibraryCourse, LibraryEntry } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_BUTTON, BEATORAJA_NUM, BEATORAJA_OP, BEATORAJA_TEXT } from '../runtime-ids.ts';
import {
  BEATORAJA_KEYS_FILTERS,
  BEATORAJA_SORTS,
  beatorajaKeysFilterIndex,
  beatorajaSortIndex,
} from './list-buttons.ts';
import {
  beatorajaKeyModeIndex,
  beatorajaLNModeIndex,
  resolveBeatorajaSelectBarOps,
  resolveBeatorajaSelectRefValue,
  resolveBeatorajaSelectScreenOps,
  resolveBeatorajaSelectText,
  type BeatorajaSelectInput,
} from './select.ts';
import { resolveBeatorajaSelectNumber, resolveBeatorajaSelectSliderValue } from './select-numbers.ts';
import type { BeatorajaChartFacts } from './inputs.ts';

const SONG: LibraryChart = {
  id: 'song-1',
  sourceId: 'src',
  sourceLabel: 'Source',
  sourceKind: 'directory',
  chartPath: 'Pack/song/a.bms',
  directoryLabel: 'Pack',
  fileLabel: 'a.bms',
  title: 'Song',
  subtitle: '[HYPER]',
  artist: 'Artist',
  genre: 'TECHNO',
  playLevel: '9',
  bpm: 149.6,
  totalNotes: 777,
  chart: { metadata: {}, bmson: { info: {} } } as unknown as LibraryChart['chart'],
};

const FACTS: BeatorajaChartFacts = {
  playVariant: '14',
  traits: { longNote: true, bga: false, bpmChange: true, random: false, stop: true, stageFile: true },
  difficulty: 3,
  judgeRank: 1,
  total: 312.9,
  lnMode: 2,
  subartist: 'obj: X',
  noteBreakdown: { normal: 600, ln: 100, scratch: 70, bss: 7 },
  density: { peak: { whole: 21, afterDot: 4 }, end: { whole: 9, afterDot: 0 }, average: { whole: 6, afterDot: 5 } },
  lengthSeconds: 125.8,
  bpmRange: { min: 75, max: 300 },
};

const COURSE: LibraryCourse = {
  id: 'Dan#0',
  definition: {
    name: 'Dan',
    kind: 'grade',
    stages: [],
    constraints: ['grade_mirror'],
    trophies: [],
    release: true,
    source: { format: 'beatoraja-json' },
  },
  stages: [{ title: 'One', chart: SONG }, { title: 'Two' }],
  playable: false,
};

function input(focused: LibraryEntry | undefined, overrides: Partial<BeatorajaSelectInput> = {}): BeatorajaSelectInput {
  return {
    focused,
    ...(focused?.kind === 'chart' ? { chart: FACTS } : {}),
    folderLabel: 'Pack',
    searchText: 'son',
    list: { keysFilter: 'KEYS_14', sort: 'BPM' },
    skin: { name: 'Select', author: 'Maker' },
    judgeTiming: -12,
    ...overrides,
  };
}

const SONG_BAR: LibraryEntry = { kind: 'chart', chart: SONG };
const FOLDER_BAR: LibraryEntry = { kind: 'folder', folder: { label: 'Folder', charts: [SONG, SONG] } };
const COURSE_BAR: LibraryEntry = { kind: 'course', course: COURSE };

describe('button orders', () => {
  it("follows beatoraja's MODE and SORT buttons", () => {
    expect(BEATORAJA_KEYS_FILTERS.map(beatorajaKeysFilterIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // `BarSorter`: TITLE, ARTIST, BPM, LENGTH, LEVEL, CLEAR, SCORE, MISS COUNT.
    expect(BEATORAJA_SORTS.map((sort) => [sort, beatorajaSortIndex(sort)])).toEqual([
      ['OFF', 0],
      ['TITLE', 0],
      ['ARTIST', 1],
      ['GENRE', 1],
      ['BPM', 2],
      ['NOTES', 3],
      ['LEVEL', 4],
      ['CLEAR', 5],
      ['LASTPLAY', 0],
    ]);
    // The Scoreboard's sorts, which another screen may have left on, show what they compare.
    expect((['CLEAR_RATE', 'RANK', 'RIVAL_DIFF'] as const).map(beatorajaSortIndex)).toEqual([5, 6, 6]);
    expect(['5', '7', '10', '14', '9', '24', '48', 'x', undefined].map(beatorajaKeyModeIndex)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 0, 0,
    ]);
    // `#LNMODE` counts from 1; a missing or out-of-range one reads as LN.
    expect([1, 2, 3, 0, 4, undefined].map(beatorajaLNModeIndex)).toEqual([0, 1, 2, 0, 0, 0]);
  });
});

describe('resolveBeatorajaSelectScreenOps', () => {
  it('lights the screen itself on any bar and on none', () => {
    // The play's own ops, `LOADED` and `REPLAY_OFF`, are not the select screen's.
    for (const bar of [SONG_BAR, FOLDER_BAR, undefined]) {
      expect(resolveBeatorajaSelectScreenOps(input(bar))).toEqual([
        BEATORAJA_OP.OFFLINE,
        BEATORAJA_OP.ENABLE_SAVE_SCORE,
        BEATORAJA_OP.NO_SAVE_CLEAR,
        BEATORAJA_OP.DISABLE_RESULT_FLIP,
        // Offline there is no ranking to read and no rival to compare with.
        BEATORAJA_OP.NOT_COMPARE_RIVAL,
        BEATORAJA_OP.IR_WAITING,
      ]);
    }
  });

  it('lights the assists that keep the score out and the play style', () => {
    const ops = resolveBeatorajaSelectScreenOps(input(SONG_BAR, { savesScore: false, playStyle: 'BATTLE' }));
    expect(ops).toEqual([50, 60, 350, 11, 12, 13, BEATORAJA_OP.NOT_COMPARE_RIVAL, BEATORAJA_OP.IR_WAITING]);
  });

  it("lights the internet ranking's state and the rival on any bar", () => {
    const rival = { name: 'RIVAL', exScore: 1, lamp: 'EASY' } as const;
    const ranking = { state: 'loaded', players: 3, rival } as const;
    expect(resolveBeatorajaSelectScreenOps(input(SONG_BAR, { ranking }))).toEqual([
      BEATORAJA_OP.ONLINE,
      BEATORAJA_OP.ENABLE_SAVE_SCORE,
      BEATORAJA_OP.NO_SAVE_CLEAR,
      BEATORAJA_OP.DISABLE_RESULT_FLIP,
      BEATORAJA_OP.COMPARE_RIVAL,
    ]);
    expect(resolveBeatorajaSelectScreenOps(input(FOLDER_BAR, { ranking: { state: 'none' } })).slice(-2)).toEqual([
      BEATORAJA_OP.NOT_COMPARE_RIVAL,
      BEATORAJA_OP.IR_WAITING,
    ]);
  });
});

describe('resolveBeatorajaSelectBarOps', () => {
  /** A bar never played: beatoraja rates its missing record F and its missing score above it. */
  const NEVER_PLAYED = [BEATORAJA_OP.BEST_F_1P, BEATORAJA_OP.UPDATE_SCORERANK];
  /** Every replay slot empty (196, 1196, 1199, 1202). */
  const NO_REPLAYS = [196, 1196, 1199, 1202];

  it('lights a chart bar with its key mode, traits, difficulty, judge rank and lamp', () => {
    expect(resolveBeatorajaSelectBarOps(input(SONG_BAR, { lampOp: BEATORAJA_OP.CLEAR_LAMP_HARD }))).toEqual([
      BEATORAJA_OP.SONGBAR,
      BEATORAJA_OP.PLAYABLEBAR,
      BEATORAJA_OP.KEYSONG_14K,
      BEATORAJA_OP.HAS_LN,
      BEATORAJA_OP.HAS_BPMCHANGE,
      BEATORAJA_OP.HAS_BPMSTOP,
      BEATORAJA_OP.NO_BGA,
      BEATORAJA_OP.NO_RANDOMSEQUENCE,
      BEATORAJA_OP.HAS_STAGEFILE,
      BEATORAJA_OP.LEVEL_HYPER,
      BEATORAJA_OP.DIFFICULTY_HYPER,
      BEATORAJA_OP.JUDGE_HARD,
      BEATORAJA_OP.CLEAR_LAMP_HARD,
      ...NEVER_PLAYED,
      ...NO_REPLAYS,
    ]);
    expect(resolveBeatorajaSelectBarOps(input(SONG_BAR)).at(-7)).toBe(BEATORAJA_OP.CLEAR_LAMP_NOPLAY);
  });

  it('lights the BGA setting when the host says it', () => {
    expect(resolveBeatorajaSelectBarOps(input(SONG_BAR, { bga: true }))).toContain(BEATORAJA_OP.BGA_ON);
    expect(resolveBeatorajaSelectBarOps(input(FOLDER_BAR, { bga: false }))).toContain(BEATORAJA_OP.BGA_OFF);
  });

  it('lights the replay slots of a chart or course bar, and the slot REPLAY plays', () => {
    const slots = { replaySlots: [false, true, false, true], selectedReplaySlot: 1 };
    expect(resolveBeatorajaSelectBarOps(input(SONG_BAR, slots)).slice(-5)).toEqual([196, 1197, 1199, 1203, 1206]);
    expect(resolveBeatorajaSelectBarOps(input(COURSE_BAR, slots)).slice(-5)).toEqual([196, 1197, 1199, 1203, 1206]);
    expect(resolveBeatorajaSelectBarOps(input(FOLDER_BAR, slots))).not.toContain(196);
  });

  it('lights a folder bar and a course bar', () => {
    expect(resolveBeatorajaSelectBarOps(input(FOLDER_BAR))).toEqual([BEATORAJA_OP.FOLDERBAR]);
    expect(resolveBeatorajaSelectBarOps(input(COURSE_BAR))).toEqual([
      BEATORAJA_OP.GRADEBAR,
      BEATORAJA_OP.GRADEBAR_MIRROR,
      BEATORAJA_OP.CLEAR_LAMP_NOPLAY,
      ...NEVER_PLAYED,
      ...NO_REPLAYS,
    ]);
    expect(resolveBeatorajaSelectBarOps(input(undefined))).toEqual([]);
  });
});

describe('resolveBeatorajaSelectText', () => {
  it("reads a chart bar's song texts, the folder it sits in and the search text", () => {
    const bar = input(SONG_BAR);
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.TITLE, bar)).toBe('Song');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.FULLTITLE, bar)).toBe('Song [HYPER]');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.FULLARTIST, bar)).toBe('Artist obj: X');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.GENRE, bar)).toBe('TECHNO');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.DIRECTORY, bar)).toBe('Pack');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SEARCHWORD, bar)).toBe('son');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.TABLE_FULL, bar)).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SKIN_NAME, bar)).toBe('Select');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.RIVAL, bar)).toBe('');
    const ranking = { state: 'loaded', rival: { name: 'RIVAL', exScore: 1, lamp: 'EASY' } } as const;
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.RIVAL, input(SONG_BAR, { ranking }))).toBe('RIVAL');
    // No target is set.
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.TARGET, bar)).toBe('');
    expect(
      resolveBeatorajaSelectText(BEATORAJA_TEXT.TARGET, input(SONG_BAR, { options: { scoreTarget: 'RATE_AAA' } })),
    ).toBe('RANK AAA');
    // The filters and the sort are the list's own, not the player's saved ones.
    const saved = input(SONG_BAR, { options: { keysFilter: 'KEYS_9', sort: 'TITLE' } });
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.MODE, saved)).toBe('14KEY');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SORT, saved)).toBe('BPM');
    // The hashes are the chart's: none on another bar.
    const hashes = { md5: 'm', sha256: 's' };
    expect(resolveBeatorajaSelectText(1030, input(SONG_BAR, { hashes }))).toBe('m');
    expect(resolveBeatorajaSelectText(1031, input(SONG_BAR, { hashes }))).toBe('s');
    expect(resolveBeatorajaSelectText(1030, input(FOLDER_BAR, { hashes }))).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.PLAYER, input(SONG_BAR, { playerName: 'DJ' }))).toBe('DJ');
  });

  it("reads a folder bar's label as its title and empty song texts", () => {
    const bar = input(FOLDER_BAR, { folderLabel: '' });
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.TITLE, bar)).toBe('Folder');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.FULLTITLE, bar)).toBe('Folder');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SUBTITLE, bar)).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SUBARTIST, bar)).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.DIRECTORY, bar)).toBe('');
  });

  it("names a course bar's stages, marking the ones the library lacks", () => {
    const bar = input(COURSE_BAR);
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.COURSE1_TITLE, bar)).toBe('Song');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.COURSE1_TITLE + 1, bar)).toBe('(no song) Two');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.COURSE1_TITLE + 2, bar)).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.TITLE, bar)).toBe(COURSE.definition.name);
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.FULLTITLE, bar)).toBe(COURSE.definition.name);
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.SUBTITLE, bar)).toBe('');
    expect(resolveBeatorajaSelectText(BEATORAJA_TEXT.DIRECTORY, bar)).toBe('Pack');
  });
});

describe('resolveBeatorajaSelectNumber', () => {
  it("reads a chart bar's facts", () => {
    const bar = input(SONG_BAR);
    const read = (id: number): number | undefined => resolveBeatorajaSelectNumber(id, bar);
    expect(read(BEATORAJA_NUM.BMS_TOTAL)).toBe(312);
    expect(
      [
        BEATORAJA_NUM.TOTALNOTE_NORMAL,
        BEATORAJA_NUM.TOTALNOTE_LN,
        BEATORAJA_NUM.TOTALNOTE_SCRATCH,
        BEATORAJA_NUM.TOTALNOTE_BSS,
      ].map(read),
    ).toEqual([600, 100, 70, 7]);
    expect(
      [
        BEATORAJA_NUM.DENSITY_PEAK,
        BEATORAJA_NUM.DENSITY_PEAK_AFTERDOT,
        BEATORAJA_NUM.DENSITY_END,
        BEATORAJA_NUM.DENSITY_END_AFTERDOT,
        BEATORAJA_NUM.DENSITY_AVERAGE,
        BEATORAJA_NUM.DENSITY_AVERAGE_AFTERDOT,
      ].map(read),
    ).toEqual([21, 4, 9, 0, 6, 5]);
    expect(read(BEATORAJA_NUM.TOTALNOTES)).toBe(777);
    expect(read(BEATORAJA_NUM.TOTALNOTES_LIVE)).toBe(777);
    expect(read(BEATORAJA_NUM.MAINBPM)).toBe(149);
    expect(read(BEATORAJA_NUM.NOWBPM)).toBe(149);
    expect(read(BEATORAJA_NUM.MAXBPM)).toBe(300);
    expect(read(BEATORAJA_NUM.MINBPM)).toBe(75);
    expect(read(BEATORAJA_NUM.PLAYLEVEL)).toBe(9);
    expect(read(BEATORAJA_NUM.JUDGETIMING)).toBe(-12);
    expect(read(BEATORAJA_NUM.SONGLENGTH_MINUTE)).toBe(2);
    expect(read(BEATORAJA_NUM.SONGLENGTH_SECOND)).toBe(5);
    // A bar never played: beatoraja counts 0 points and hides the gauge.
    expect(read(BEATORAJA_NUM.POINT)).toBe(0);
    expect(read(BEATORAJA_NUM.GROOVEGAUGE)).toBeUndefined();
    expect(read(BEATORAJA_NUM.FOLDER_TOTALSONGS)).toBeUndefined();
    expect(read(BEATORAJA_NUM.HISPEED)).toBeUndefined();
  });

  it('uses catalog numbers and leaves missing values unset', () => {
    const numbers = [
      BEATORAJA_NUM.TOTALNOTES,
      BEATORAJA_NUM.MAINBPM,
      BEATORAJA_NUM.NOWBPM,
      BEATORAJA_NUM.MINBPM,
      BEATORAJA_NUM.MAXBPM,
      BEATORAJA_NUM.SONGLENGTH_MINUTE,
      BEATORAJA_NUM.SONGLENGTH_SECOND,
    ];
    const read = (catalogStats: NonNullable<typeof SONG.catalogStats>) =>
      numbers.map((id) =>
        resolveBeatorajaSelectNumber(id, input({ kind: 'chart', chart: { ...SONG, catalogStats } }, { chart: FACTS })),
      );
    expect(read({ noteCount: 0, durationMs: 98_913, bpm: { initial: 138, min: 120, max: 160 } })).toEqual([
      0, 138, 138, 120, 160, 1, 38,
    ]);
    expect(read({})).toEqual(Array(7).fill(undefined));
  });

  it('reads the main BPM a play shows on 92, the header BPM without one', () => {
    const read = (facts: BeatorajaChartFacts, id: number): number | undefined =>
      resolveBeatorajaSelectNumber(id, input(SONG_BAR, { chart: facts }));
    expect(read({ ...FACTS, mainBPM: 180.4 }, BEATORAJA_NUM.MAINBPM)).toBe(180);
    // The header BPM stays on the current-BPM number.
    expect(read({ ...FACTS, mainBPM: 180.4 }, BEATORAJA_NUM.NOWBPM)).toBe(149);
    expect(read(FACTS, BEATORAJA_NUM.MAINBPM)).toBe(149);
    expect(read({ ...FACTS, mainBPM: 0 }, BEATORAJA_NUM.MAINBPM)).toBe(149);
  });

  it('reads the folder bar count and the clock on any bar, the chart numbers on a chart bar only', () => {
    const wallClock = { year: 2026, month: 1, day: 2, hour: 3, minute: 4, second: 5 };
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.FOLDER_TOTALSONGS, input(FOLDER_BAR))).toBe(2);
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.TIME_SECOND, input(FOLDER_BAR, { wallClock }))).toBe(5);
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.TIME_YEAR, input(undefined, { wallClock }))).toBe(2026);
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.TOTALNOTES, input(FOLDER_BAR))).toBeUndefined();
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.PLAYLEVEL, input(COURSE_BAR))).toBeUndefined();
    // A chart without a readable level is level 0, and one without facts hides the numbers it cannot say.
    const bare = input({ kind: 'chart', chart: { ...SONG, playLevel: 'x', bpm: undefined } }, { chart: undefined });
    for (const id of [BEATORAJA_NUM.PLAYLEVEL, 45, 46, 47, 48, 49]) {
      expect(resolveBeatorajaSelectNumber(id, bare)).toBe(0);
      expect(resolveBeatorajaSelectNumber(id, input(FOLDER_BAR))).toBeUndefined();
      expect(resolveBeatorajaSelectNumber(id, input(COURSE_BAR))).toBeUndefined();
    }
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.MAINBPM, bare)).toBeUndefined();
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.BMS_TOTAL, bare)).toBeUndefined();
    expect(resolveBeatorajaSelectNumber(BEATORAJA_NUM.SONGLENGTH_MINUTE, bare)).toBeUndefined();
  });
});

describe('resolveBeatorajaSelectRefValue / resolveBeatorajaSelectSliderValue', () => {
  it('picks the MODE, SORT and LNMODE images and NO PLAY for the lamp', () => {
    const bar = input(SONG_BAR);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.MODE, bar)).toBe(4);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.SORT, bar)).toBe(2);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.LNMODE, bar)).toBe(1);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.LNMODE, input(SONG_BAR, { lnMode: 2 }))).toBe(2);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.LNMODE, input(FOLDER_BAR))).toBe(0);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_NUM.CLEAR, bar)).toBe(0);
    expect(resolveBeatorajaSelectRefValue(999, bar)).toBe(0);
  });

  it("picks the difficulty filter's image and each replay slot's auto-save rule", () => {
    const list = { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'BEGINNER' } as const;
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.DIFFICULTY_FILTER, input(SONG_BAR))).toBe(0);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.DIFFICULTY_FILTER, input(SONG_BAR, { list }))).toBe(1);
    const saving = input(FOLDER_BAR, { replayAutoSave: ['always', 'score-update', 'never', 'clear-update'] });
    expect([321, 322, 323, 324].map((ref) => resolveBeatorajaSelectRefValue(ref, saving))).toEqual([10, 1, 0, 7]);
  });

  it('picks the favourite marks of the focused chart, hidden off a chart bar', () => {
    const marked = input(SONG_BAR, { favorites: { music: true, chart: false } });
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.FAVORITTE_SONG, marked)).toBe(1);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.FAVORITTE_CHART, marked)).toBe(0);
    expect(resolveBeatorajaSelectRefValue(BEATORAJA_BUTTON.FAVORITTE_SONG, input(FOLDER_BAR))).toBeLessThan(0);
  });

  it('puts the volume sliders at the volumes and the list slider at the cursor', () => {
    const bar = input(SONG_BAR, {
      volumes: { system: 1, key: 0.5, background: 0.25 },
      position: { index: 3, count: 12 },
    });
    expect([17, 18, 19, 1].map((type) => resolveBeatorajaSelectSliderValue(type, bar))).toEqual([1, 0.5, 0.25, 0.25]);
    expect(resolveBeatorajaSelectSliderValue(1, input(SONG_BAR))).toBe(0);
    expect(resolveBeatorajaSelectSliderValue(4, bar)).toBe(0);
  });
});
