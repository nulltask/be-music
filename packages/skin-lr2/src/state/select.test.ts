import { DEFAULT_LR2_RANDOM_MIX_SETTINGS } from '@be-music/player-engine/course';
import { DEFAULT_PLAY_OPTIONS, type LibraryEntry } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import type { LR2BarBodyKind, LR2BarBodySource } from '../skin.ts';
import {
  pickLR2BarBody,
  resolveLR2BarLevel,
  resolveLR2ButtonStep,
  resolveLR2SelectButton,
  resolveLR2SelectState,
  resolveLR2SelectTimers,
} from './select.ts';
import {
  LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE,
  resolveLR2OptionText,
  stepLR2JudgeTiming,
  stepLR2LaneOption,
} from './options.ts';
import { makeChart, makeChartWith, makeCourse } from './test-support.ts';

const CLOCK = { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 30 };

function chartEntry(...args: Parameters<typeof makeChartWith>): LibraryEntry {
  return { kind: 'chart', chart: makeChartWith(...args) };
}

describe('resolveLR2SelectState ops', () => {
  it('lights the base, option and no-chart ops without a focused bar', () => {
    const { ops } = resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS });
    for (const op of [
      LR2_OP.AUTOPLAY_OFF,
      LR2_OP.OFFLINE,
      LR2_OP.EXTRA_MODE_OFF,
      // LR2 lights LOADED (81) off the play's READY timer only.
      LR2_OP.LOADING,
      LR2_OP.BGA_ON,
      LR2_OP.BGA_EXTEND,
      LR2_OP.SCORE_GRAPH_ON,
      LR2_OP.GAUGE_1P_NORMAL,
      // The filter can be used whatever it is set to (OpenLR2 `GetOptionFlag_dst` 46 / 47).
      LR2_OP.DIFFICULTY_FILTER_ON,
      LR2_OP.SCORE_SAVE_ON,
      LR2_OP.CLEAR_SAVE_NORMAL,
      LR2_OP.NO_BGA,
      LR2_OP.NO_LN,
      LR2_OP.NO_TEXT,
      LR2_OP.NO_REPLAY,
      LR2_OP.DIFFICULTY_UNDEFINED,
      LR2_OP.COURSE_STAGE_DIFFICULTY,
    ]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    // A bar that is not a chart has no key mode, judge rank, lamp or level.
    for (const op of [
      LR2_OP.SONG_BAR,
      LR2_OP.LOADED,
      LR2_OP.DIFFICULTY_FILTER_OFF,
      LR2_OP.KEYS_7,
      LR2_OP.JUDGE_NORMAL,
      LR2_OP.LAMP_NO_PLAY,
      LR2_OP.LEVEL_WITHIN,
    ]) {
      expect(ops.has(op), `op ${op}`).toBe(false);
    }
  });

  it('lights the focused chart’s ops: its bar, key mode, features, judge rank, difficulty and lamp', () => {
    const { ops } = resolveLR2SelectState({
      focused: chartEntry({ channels: ['11', '16', '51', '03'], difficulty: 3, rank: 1 }),
      options: DEFAULT_PLAY_OPTIONS,
      record: { lamp: 'HARD' },
      readme: true,
    });
    for (const op of [
      LR2_OP.SONG_BAR,
      LR2_OP.PLAYABLE_BAR,
      LR2_OP.KEYS_5,
      LR2_OP.HAS_LN,
      LR2_OP.HAS_BPM_CHANGE,
      LR2_OP.NO_BGA,
      LR2_OP.HAS_TEXT,
      LR2_OP.JUDGE_HARD,
      LR2_OP.DIFFICULTY_HYPER,
      LR2_OP.NO_STAGEFILE,
      LR2_OP.LAMP_HARD,
    ]) {
      expect(ops.has(op)).toBe(true);
    }
    expect(ops.has(LR2_OP.LAMP_NO_PLAY)).toBe(false);
  });

  it('lights the judge rank a #CONDITIONAL block’s #DEFAULT branch gives', () => {
    const chart = makeChart();
    chart.chart.metadata.rank = { value: 3, unit: 'index' };
    chart.chart.bms.controlFlow = [
      { kind: 'directive', command: 'CONDITIONAL', value: '1' },
      { kind: 'directive', command: 'WHEN', value: 'MISS>=1' },
      { kind: 'header', command: 'RANK', value: '1' },
      { kind: 'directive', command: 'DEFAULT' },
      { kind: 'header', command: 'RANK', value: '0' },
      { kind: 'directive', command: 'ENDCONDITIONAL' },
    ];
    const { ops } = resolveLR2SelectState({ focused: { kind: 'chart', chart }, options: DEFAULT_PLAY_OPTIONS });
    expect(ops.has(LR2_OP.JUDGE_VERY_HARD)).toBe(true);
    expect(ops.has(LR2_OP.JUDGE_EASY)).toBe(false);
  });

  it('lights a course bar’s ops: the course and its kind, its lamp and its stages’ difficulties', () => {
    const course = makeCourse({ stages: [{ title: 'a', chart: makeChartWith({ difficulty: 4 }) }] });
    const { ops } = resolveLR2SelectState({
      focused: { kind: 'course', course },
      options: DEFAULT_PLAY_OPTIONS,
      record: { lamp: 'NORMAL' },
    });
    for (const op of [
      LR2_OP.COURSE_BAR,
      LR2_OP.PLAYABLE_BAR,
      LR2_OP.COURSE,
      LR2_OP.COURSE_GRADE,
      LR2_OP.LAMP_NORMAL,
      LR2_OP.COURSE_STAGE_DIFFICULTY + 4,
      LR2_OP.COURSE_STAGE_DIFFICULTY + 10,
    ]) {
      expect(ops.has(op)).toBe(true);
    }
    expect(ops.has(LR2_OP.LAMP_NO_PLAY)).toBe(false);
    expect(
      resolveLR2SelectState({
        focused: { kind: 'course', course: { ...course, playable: false } },
        options: DEFAULT_PLAY_OPTIONS,
      }).ops.has(LR2_OP.PLAYABLE_BAR),
    ).toBe(false);
    // A course whose missing stages the Be-Music Registry delivers can start.
    expect(
      resolveLR2SelectState({
        focused: { kind: 'course', course: { ...course, playable: false, registryReleases: ['https://r.test/m'] } },
        options: DEFAULT_PLAY_OPTIONS,
      }).ops.has(LR2_OP.PLAYABLE_BAR),
    ).toBe(true);
  });

  it('lights the play options’ ops and the skin’s custom options', () => {
    const { ops } = resolveLR2SelectState({
      options: {
        ...DEFAULT_PLAY_OPTIONS,
        bga: 'AUTOPLAY_ONLY',
        bgaSize: 'NORMAL',
        scoreGraph: false,
        autoScratch1P: true,
        gauge1P: 'HARD',
        gauge2P: 'DEATH',
        difficultyFilter: 'HYPER',
      },
      customOps: [901, 915],
    });
    // AUTOPLAY ONLY lights neither BGA op outside AUTOPLAY and replays.
    expect(ops.has(LR2_OP.BGA_OFF) || ops.has(LR2_OP.BGA_ON)).toBe(false);
    for (const op of [
      LR2_OP.BGA_NORMAL,
      LR2_OP.SCORE_GRAPH_OFF,
      LR2_OP.AUTO_SCRATCH_1P_ON,
      LR2_OP.AUTO_SCRATCH_2P_OFF,
      LR2_OP.GAUGE_1P_RED,
      LR2_OP.GAUGE_2P_RED,
      LR2_OP.DIFFICULTY_FILTER_ON,
      901,
      915,
    ]) {
      expect(ops.has(op)).toBe(true);
    }
  });

  it('lights LR2’s panel ops: 20 while no panel is open, 21-29 while panel 1-9 is, never the bar ops', () => {
    const closed = resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS, openPanels: [] }).ops;
    expect(closed.has(LR2_OP.NO_PANEL)).toBe(true);
    expect(closed.has(LR2_OP.PANEL1)).toBe(false);
    const open = resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS, openPanels: [1, 3] }).ops;
    expect(open.has(LR2_OP.PANEL1)).toBe(true);
    expect(open.has(LR2_OP.PANEL3)).toBe(true);
    expect(open.has(LR2_OP.NO_PANEL)).toBe(false);
    // Opening panel 1 or 3 lights neither the folder-bar op (1) nor the course-bar op (3).
    expect(open.has(LR2_OP.FOLDER_BAR)).toBe(false);
    expect(open.has(LR2_OP.COURSE_BAR)).toBe(false);
  });

  it('lights op 1 on a folder bar, and only there', () => {
    const folder: LibraryEntry = { kind: 'folder', folder: { label: 'Folder', charts: [] } };
    const onFolder = resolveLR2SelectState({ focused: folder, options: DEFAULT_PLAY_OPTIONS }).ops;
    expect(onFolder.has(LR2_OP.FOLDER_BAR)).toBe(true);
    expect(onFolder.has(LR2_OP.SONG_BAR)).toBe(false);
    expect(onFolder.has(LR2_OP.PLAYABLE_BAR)).toBe(false);
    const onSong = resolveLR2SelectState({ focused: chartEntry({}), options: DEFAULT_PLAY_OPTIONS }).ops;
    expect(onSong.has(LR2_OP.FOLDER_BAR)).toBe(false);
    expect(onSong.has(LR2_OP.SONG_BAR)).toBe(true);
    expect(resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS }).ops.has(LR2_OP.FOLDER_BAR)).toBe(false);
  });

  it('lights the course maker’s ops', () => {
    const making = resolveLR2SelectState({
      options: DEFAULT_PLAY_OPTIONS,
      courseMaker: { draft: { kind: 'grade', name: '', stages: [] }, defaultConnection: 'fade' },
    });
    expect(making.ops.has(LR2_OP.COURSE_MAKING)).toBe(true);
    expect(making.ops.has(LR2_OP.COURSE_SONGS_ADDED)).toBe(true);
    const idle = resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS, courseMaker: { defaultConnection: 'fade' } });
    expect(idle.ops.has(LR2_OP.COURSE_NOT_MAKING)).toBe(true);
  });
});

describe('resolveLR2SelectState numbers', () => {
  it('reads the clock, the frame rate, the options and the player totals', () => {
    const state = resolveLR2SelectState({
      options: { ...DEFAULT_PLAY_OPTIONS, hiSpeed: 2.3 },
      clock: CLOCK,
      fps: 60,
    });
    expect(state.number(LR2_NUM.YEAR)).toBe(2026);
    expect(state.number(LR2_NUM.MONTH)).toBe(10);
    expect(state.number(LR2_NUM.SECOND)).toBe(30);
    expect(state.number(LR2_NUM.FPS)).toBe(60);
    expect(state.number(LR2_NUM.HISPEED_1P)).toBe(230);
    expect(state.number(LR2_NUM.HISPEED_2P)).toBe(230);
    expect(state.number(LR2_NUM.TOTAL_PLAY_COUNT)).toBe(0);
    // LR2 reads 0 for the notes of a bar that is not a chart, and -1 for its BPM and folder levels.
    expect(state.number(LR2_NUM.TOTAL_NOTES)).toBe(0);
    expect(state.number(LR2_NUM.MAX_BPM)).toBe(-1);
    expect(state.number(LR2_NUM.FOLDER_LEVEL_BEGINNER)).toBe(-1);
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL)).toBe(-1);
    expect(state.number(9999)).toBeUndefined();
    expect(resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS }).number(LR2_NUM.YEAR)).toBeUndefined();
  });

  it('shows the declared BPM without changing the catalog tempo', () => {
    const chart = makeChartWith({}, { bpm: 120 });
    chart.chart.bms.displayBPM = '150';
    const state = resolveLR2SelectState({
      focused: { kind: 'chart', chart },
      options: DEFAULT_PLAY_OPTIONS,
      bpmRange: { min: 90, max: 180 },
    });
    for (const id of [LR2_NUM.BPM, LR2_NUM.MIN_BPM, LR2_NUM.MAX_BPM]) expect(state.number(id)).toBe(150);
    expect(chart.bpm).toBe(120);
  });

  it('reads the focused chart: its notes, BPM range, level under its difficulty and start BPM', () => {
    const state = resolveLR2SelectState({
      focused: {
        kind: 'chart',
        chart: makeChartWith({ difficulty: 2 }, { totalNotes: 500, playLevel: '7', bpm: 150 }),
      },
      options: DEFAULT_PLAY_OPTIONS,
      bpmRange: { min: 74.6, max: 300.4 },
    });
    expect(state.number(LR2_NUM.TOTAL_NOTES)).toBe(500);
    expect(state.number(LR2_NUM.EXSCORE_MAX)).toBe(1000);
    expect(state.number(LR2_NUM.BEST_EXSCORE)).toBe(0);
    expect(state.number(LR2_NUM.MIN_BPM)).toBe(75);
    expect(state.number(LR2_NUM.MAX_BPM)).toBe(300);
    expect(state.number(LR2_NUM.FOLDER_LEVEL_NORMAL)).toBe(7);
    // A difficulty the folder does not have.
    expect(state.number(LR2_NUM.FOLDER_LEVEL_HYPER)).toBe(-1);
    expect(state.number(LR2_NUM.BPM)).toBe(150);
    expect(state.number(LR2_NUM.IR_RANK)).toBe(0);
  });

  it('uses a catalog’s note count and BPM without exposing the placeholder numbers', () => {
    const read = (catalogStats: NonNullable<ReturnType<typeof makeChart>['catalogStats']>) =>
      resolveLR2SelectState({
        focused: { kind: 'chart', chart: makeChart({ totalNotes: 0, bpm: 130, catalogStats }) },
        options: DEFAULT_PLAY_OPTIONS,
        bpmRange: { min: 130, max: 130 },
      }).number;
    const numbers = [LR2_NUM.TOTAL_NOTES, LR2_NUM.EXSCORE_MAX, LR2_NUM.BPM, LR2_NUM.MIN_BPM, LR2_NUM.MAX_BPM];
    expect(numbers.map(read({ noteCount: 444, bpm: { initial: 138, min: 120, max: 160 } }))).toEqual([
      444, 888, 138, 120, 160,
    ]);
    expect(numbers.map(read({}))).toEqual(Array(5).fill(undefined));
  });

  it('reads a course bar’s stage levels', () => {
    const course = makeCourse({ stages: [{ title: 'a', chart: makeChart({ playLevel: 12 }) }] });
    const state = resolveLR2SelectState({ focused: { kind: 'course', course }, options: DEFAULT_PLAY_OPTIONS });
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL)).toBe(12);
  });
});

describe('resolveLR2SelectState bars and records', () => {
  const chart = makeChartWith({ channels: ['11', '18'], difficulty: 3 }, { totalNotes: 200, playLevel: 11 });

  it('reads the record, the folder and the rival of the chart under the cursor', () => {
    const state = resolveLR2SelectState({
      focused: { kind: 'chart', chart },
      options: DEFAULT_PLAY_OPTIONS,
      record: { lamp: 'HARD', exScore: 320, maxCombo: 150, missCount: 9, playCount: 8 },
      siblings: [
        { chart, lamp: 'HARD' },
        { chart: makeChartWith({ channels: ['11', '18'], difficulty: 4 }, { playLevel: 13 }) },
      ],
      rival: { name: 'R', exScore: 300, lamp: 'NORMAL' },
      replayExists: true,
    });
    for (const op of [
      LR2_OP.BEST_RANK_AAA + 1,
      LR2_OP.HAS_REPLAY,
      LR2_OP.LEVEL_WITHIN,
      LR2_OP.LEVEL_WITHIN_BEGINNER + 2,
      LR2_OP.LEVEL_OVER_BEGINNER + 3,
      LR2_OP.FOLDER_NO_BEGINNER,
      LR2_OP.FOLDER_HAS_BEGINNER + 2,
      LR2_OP.FOLDER_HAS_BEGINNER + 3,
      LR2_OP.FOLDER_ONE_BEGINNER + 3,
      // HARD on the HYPER, NO PLAY on the ANOTHER.
      LR2_OP.FOLDER_DIFFICULTY_LAMP + 24,
      LR2_OP.FOLDER_DIFFICULTY_LAMP + 30,
      LR2_OP.RIVAL_SCORE_SHOWN,
    ]) {
      expect(state.ops.has(op), `op ${op}`).toBe(true);
    }
    expect(state.number(LR2_NUM.BEST_EXSCORE)).toBe(320);
    expect(state.number(LR2_NUM.BEST_RATE)).toBe(80);
    expect(state.number(LR2_NUM.BEST_MIN_BP)).toBe(9);
    expect(state.number(LR2_NUM.PLAY_COUNT)).toBe(8);
    expect(state.number(LR2_NUM.FOLDER_LEVEL_ANOTHER)).toBe(13);
    expect(state.number(LR2_NUM.RIVAL_EXSCORE_DIFF)).toBe(20);
    expect(state.bargraph(LR2_BARGRAPH.BEST_EXSCORE)).toBe(0.8);
    expect(state.bargraph(LR2_BARGRAPH.FOLDER_LEVEL_HYPER)).toBeCloseTo(11 / 12);
    expect(state.bargraph(LR2_BARGRAPH.FOLDER_LEVEL_ANOTHER)).toBe(1);
    expect(state.bargraph(LR2_BARGRAPH.FOLDER_LEVEL_BEGINNER)).toBe(0);
    expect(state.bargraph(99)).toBeUndefined();
  });

  it('adds the double key mode of D-BATTLE and SP TO DP to a single chart’s', () => {
    const keyModes = (battleMode: 'OFF' | 'D-BATTLE' | 'TWO-PLAYER') =>
      [
        ...resolveLR2SelectState({
          focused: { kind: 'chart', chart },
          options: { ...DEFAULT_PLAY_OPTIONS, battleMode },
        }).ops,
      ].filter((op) => op >= 160 && op <= 164);
    expect(keyModes('OFF')).toEqual([LR2_OP.KEYS_7]);
    expect(keyModes('TWO-PLAYER')).toEqual([LR2_OP.KEYS_7]);
    expect(keyModes('D-BATTLE')).toEqual([LR2_OP.KEYS_7, LR2_OP.KEYS_14]);
  });

  it('reads a course bar’s record over its stages’ notes', () => {
    const course = makeCourse({
      stages: [
        { title: 'a', chart },
        { title: 'b', chart: makeChart({ totalNotes: 300 }) },
      ],
    });
    const state = resolveLR2SelectState({
      focused: { kind: 'course', course },
      options: DEFAULT_PLAY_OPTIONS,
      record: { lamp: 'NORMAL', exScore: 750 },
    });
    expect(state.number(LR2_NUM.TOTAL_NOTES)).toBe(500);
    expect(state.number(LR2_NUM.BEST_RATE)).toBe(75);
    expect(state.bargraph(LR2_BARGRAPH.BEST_EXSCORE)).toBe(0.75);
    expect(state.ops.has(LR2_OP.LAMP_NORMAL)).toBe(true);
    expect(state.ops.has(LR2_OP.COURSE_BAR)).toBe(true);
    expect(state.ops.has(LR2_OP.SONG_BAR)).toBe(false);
    // The option panel's gauge, not the course's.
    expect(state.ops.has(LR2_OP.GAUGE_1P_NORMAL)).toBe(true);
  });

  it('reads nothing of a record on a folder bar', () => {
    const state = resolveLR2SelectState({
      focused: { kind: 'folder', folder: { label: 'Folder', charts: [] } },
      options: DEFAULT_PLAY_OPTIONS,
      record: { lamp: 'HARD', exScore: 320 },
    });
    expect(state.number(LR2_NUM.BEST_EXSCORE)).toBe(0);
    expect([...state.ops].filter((op) => op >= 100 && op <= 117)).toEqual([]);
  });
});

describe('resolveLR2SelectState texts', () => {
  it('reads the search word, the player and the option panel', () => {
    const state = resolveLR2SelectState({
      focused: chartEntry({ channels: ['11', '18'] }),
      options: { ...DEFAULT_PLAY_OPTIONS, bga: 'AUTOPLAY_ONLY', autoScratch1P: true, laneCover: false },
      searchText: 'abc',
    });
    expect(state.text(LR2_TEXT.SEARCH_WORD)).toBe('abc');
    // LR2 names the target of the options here.
    expect(state.text(LR2_TEXT.RIVAL)).toBe('RANK AAA');
    const rival = { name: 'Rival', lamp: 'HARD', exScore: 60 } as const;
    expect(
      resolveLR2SelectState({
        focused: chartEntry({ channels: ['11'] }),
        options: DEFAULT_PLAY_OPTIONS,
        rival,
      }).text(LR2_TEXT.RIVAL),
    ).toBe('Rival');
    expect(state.text(LR2_TEXT.OPTION_PLAY_STYLE)).toBe('7KEYS');
    expect(state.text(LR2_TEXT.OPTION_BGA)).toBe('AUTOPLAY');
    expect(state.text(LR2_TEXT.OPTION_ASSIST_1P)).toBe('AUTOSCRATCH');
    expect(state.text(LR2_TEXT.OPTION_LANE_COVER)).toBe('OFF');
    expect(state.text(LR2_TEXT.OPTION_COLOR_DEPTH)).toBe('32 BIT');
    expect(resolveLR2SelectState({ options: DEFAULT_PLAY_OPTIONS }).text(LR2_TEXT.OPTION_PLAY_STYLE)).toBe('SINGLE');
  });

  it('reads the focused chart’s texts', () => {
    const state = resolveLR2SelectState({
      focused: chartEntry({ difficulty: 5 }, { title: 'T', subtitle: 'S', artist: 'A', genre: 'G', playLevel: 12 }),
      options: DEFAULT_PLAY_OPTIONS,
    });
    expect(state.text(LR2_TEXT.TITLE)).toBe('T');
    expect(state.text(LR2_TEXT.FULL_TITLE_ALT)).toBe('T S');
    expect(state.text(LR2_TEXT.GENRE)).toBe('G');
    expect(state.text(LR2_TEXT.ARTIST)).toBe('A');
    expect(state.text(LR2_TEXT.DIFFICULTY)).toBe('5');
    expect(state.text(LR2_TEXT.INSANE_LEVEL)).toBe('12');
    expect(state.text(LR2_TEXT.TAG)).toBe('');
    expect(state.text(LR2_TEXT.COURSE_CONNECTION1)).toBe('DISABLE');
  });

  it('reads the course bar, the course being made and the default connection', () => {
    const course = makeCourse({}, ['first', 'second']);
    const onCourse = resolveLR2SelectState({ focused: { kind: 'course', course }, options: DEFAULT_PLAY_OPTIONS });
    expect(onCourse.text(LR2_TEXT.COURSE_TITLE)).toBe('Dan');
    expect(onCourse.text(LR2_TEXT.COURSE_STAGE2_TITLE)).toBe('second');
    expect(onCourse.text(LR2_TEXT.TITLE)).toBeUndefined();
    const making = resolveLR2SelectState({
      focused: { kind: 'course', course },
      options: DEFAULT_PLAY_OPTIONS,
      courseMaker: {
        draft: { kind: 'nonstop', name: '', stages: [{ md5: 'x', keyMode: 7, title: 'picked' }] },
        defaultConnection: 'cut',
        namePrompt: 'Type a name',
      },
    });
    expect(making.text(LR2_TEXT.COURSE_TITLE)).toBe('Type a name');
    expect(making.text(LR2_TEXT.COURSE_STAGE1_TITLE)).toBe('picked');
    expect(making.text(LR2_TEXT.COURSE_DEFAULT_CONNECTION)).toBe('CUT');
    // Texts 190-196 read the RANDOM MIX settings when the host has them.
    expect(making.text(LR2_TEXT.RANDOM_MIX_STAGE_COUNT)).toBeUndefined();
    const mixing = resolveLR2SelectState({
      options: DEFAULT_PLAY_OPTIONS,
      courseMaker: { defaultConnection: 'cut', randomMixSettings: { ...DEFAULT_LR2_RANDOM_MIX_SETTINGS, maxBPM: 180 } },
    });
    expect(mixing.text(LR2_TEXT.RANDOM_MIX_STAGE_COUNT)).toBe('5 STAGE');
    expect(mixing.text(LR2_TEXT.RANDOM_MIX_MAX_BPM)).toBe('180 BPM');
    expect(mixing.button(LR2_BUTTON.RANDOM_MIX_MAX_BPM)).toBe(18);
  });
});

describe('resolveLR2SelectState sliders and buttons', () => {
  it('places the list position, hi-speed and lane cover sliders', () => {
    const state = resolveLR2SelectState({
      options: { ...DEFAULT_PLAY_OPTIONS, hiSpeed: 0.1, shutter: 0.4 },
      listPosition: 0.25,
    });
    expect(state.slider(LR2_SLIDER.SELECT_POSITION)).toBe(0.25);
    expect(state.slider(LR2_SLIDER.HISPEED_1P)).toBe(0);
    // The lane cover is off: LR2's slider rests at 0 until it is on.
    expect(state.slider(LR2_SLIDER.LANE_COVER_2P)).toBe(0);
    const covered = resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, shutter: 0.4, laneCover: true } });
    expect(covered.slider(LR2_SLIDER.LANE_COVER_2P)).toBe(0.4);
    expect(state.slider(LR2_SLIDER.PLAY_PROGRESS)).toBeUndefined();
  });

  it('draws each option button’s cell in its LR2 cycle order', () => {
    const state = resolveLR2SelectState({
      options: {
        ...DEFAULT_PLAY_OPTIONS,
        bga: 'AUTOPLAY_ONLY',
        gauge1P: 'HARD',
        difficultyFilter: 'HYPER',
        dpFlip: true,
      },
    });
    expect(state.button(LR2_BUTTON.BGA)).toBe(2);
    expect(state.button(LR2_BUTTON.GAUGE_1P)).toBe(1);
    expect(state.button(LR2_BUTTON.DIFFICULTY_FILTER)).toBe(3);
    expect(state.button(LR2_BUTTON.DIFFICULTY_FILTER_HYPER)).toBe(1);
    expect(state.button(LR2_BUTTON.DIFFICULTY_FILTER_ALL)).toBe(0);
    expect(state.button(LR2_BUTTON.FLIP)).toBe(1);
    expect(state.button(LR2_BUTTON.PLAY)).toBeUndefined();
  });

  it('steps the judge timing (74) by 1 ms within ±99, as LR2 does', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.JUDGE_TIMING)).toEqual({ kind: 'judge-timing' });
    expect(stepLR2JudgeTiming(0, 1)).toBe(1);
    expect(stepLR2JudgeTiming(0, -1)).toBe(-1);
    expect(stepLR2JudgeTiming(98, 1)).toBe(99);
    expect(stepLR2JudgeTiming(99, 1)).toBe(99);
    expect(stepLR2JudgeTiming(-99, -1)).toBe(-99);
    // A timing the automatic adjustment carried past the range only moves back toward it.
    expect(stepLR2JudgeTiming(120, 1)).toBe(120);
    expect(stepLR2JudgeTiming(120, -1)).toBe(119);
    expect(stepLR2JudgeTiming(-130, 1)).toBe(-129);
  });

  it('steps a value button by its plusOnly column, or by the half clicked', () => {
    expect([0, 1, 2, -1].map((plusOnly) => resolveLR2ButtonStep(plusOnly, 1))).toEqual([1, 1, -1, -1]);
    expect([0, 1, 2, -1].map((plusOnly) => resolveLR2ButtonStep(plusOnly, -1))).toEqual([-1, 1, -1, -1]);
  });

  it('answers the target rate, LIFT, favourite and help buttons', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.TARGET_RATE)).toEqual({ kind: 'target-rate' });
    expect(resolveLR2SelectButton(LR2_BUTTON.LIFT)).toEqual({ kind: 'lift' });
    expect(resolveLR2SelectButton(LR2_BUTTON.FAVORITE)).toEqual({ kind: 'favorite' });
    expect(resolveLR2SelectButton(200)).toEqual({ kind: 'help', file: 0 });
    expect(resolveLR2SelectButton(209)).toEqual({ kind: 'help', file: 9 });
    expect(resolveLR2SelectButton(210)).toBeUndefined();
  });

  it('draws whether LIFT is on and whether the chart is a favourite', () => {
    const options = { ...DEFAULT_PLAY_OPTIONS, liftOn1P: true };
    expect(resolveLR2SelectState({ options }).button(LR2_BUTTON.LIFT)).toBe(1);
    expect(resolveLR2SelectState({ options: { ...options, liftOn1P: false } }).button(LR2_BUTTON.LIFT)).toBe(0);
    expect(resolveLR2SelectState({ options, favorite: true }).button(LR2_BUTTON.FAVORITE)).toBe(1);
    expect(resolveLR2SelectState({ options }).button(LR2_BUTTON.FAVORITE)).toBe(0);
  });

  it('cycles, names and shows the automatic judge timing as LR2 does', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.JUDGE_AUTO_ADJUST)).toEqual({
      kind: 'cycle-option',
      option: 'judgeTimingAutoAdjust',
    });
    expect(LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE).toEqual(['OFF', 'LR2-ON', 'LR2-SILENT']);
    const state = (judgeTimingAutoAdjust: (typeof DEFAULT_PLAY_OPTIONS)['judgeTimingAutoAdjust']) =>
      resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, judgeTimingAutoAdjust, judgeTimingMs: -12 } });
    for (const [mode, label, cell] of [
      ['OFF', 'OFF', 0],
      ['LR2-ON', 'ON', 1],
      ['LR2-SILENT', 'SILENT', 2],
      // beatoraja's calibration is not one of LR2's settings.
      ['BEATORAJA', 'OFF', 0],
    ] as const) {
      expect(state(mode).text(LR2_TEXT.OPTION_JUDGE_AUTO_ADJUST)).toBe(label);
      expect(state(mode).button(LR2_BUTTON.JUDGE_AUTO_ADJUST)).toBe(cell);
    }
    expect(state('LR2-ON').number(LR2_NUM.JUDGE_TIMING)).toBe(-12);
  });

  it('cycles and names BATTLE as LR2 does for the selected chart’s key mode', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.BATTLE)).toEqual({ kind: 'cycle-option', option: 'battleMode' });
    const battle = (battleMode: (typeof DEFAULT_PLAY_OPTIONS)['battleMode'], keyModeOp?: number) =>
      resolveLR2OptionText(LR2_TEXT.OPTION_BATTLE, { ...DEFAULT_PLAY_OPTIONS, battleMode }, keyModeOp);
    expect(battle('OFF')).toBe('OFF');
    expect(battle('AUTO')).toBe('CHART');
    expect(battle('COUPLE', LR2_OP.KEYS_7)).toBe('COUPLE');
    expect(battle('COUPLE', LR2_OP.KEYS_9)).toBe('DISABLE');
    const couple = resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, battleMode: 'COUPLE' } });
    expect(couple.ops.has(LR2_OP.BATTLE)).toBe(true);
    expect(battle('TWO-PLAYER', LR2_OP.KEYS_7)).toBe('BATTLE');
    expect(battle('TWO-PLAYER', LR2_OP.KEYS_14)).toBe('COUPLE');
    expect(battle('D-BATTLE', LR2_OP.KEYS_9)).toBe('DISABLE');
    expect(battle('SP-TO-DP', LR2_OP.KEYS_10)).toBe('DP-TO-SP');
    expect(battle('SP-TO-DP', LR2_OP.KEYS_9)).toBe('9-TO-7');
    expect(resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, battleMode: 'SP-TO-DP' } }).button(56)).toBe(3);
    // Another source's one-player BATTLE reads as LR2's nearest label (ADR 0019).
    expect(battle('beatoraja:BATTLE', LR2_OP.KEYS_7)).toBe('BATTLE');
    expect(battle('dx:BATTLE', LR2_OP.KEYS_14)).toBe('DISABLE');
  });

  it('reads any source lane option by its bare name on the RANDOM buttons and labels', () => {
    const state = (random1P: (typeof DEFAULT_PLAY_OPTIONS)['random1P']) =>
      resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, random1P, random2P: random1P } });
    for (const [mode, label, cell] of [
      ['RANDOM', 'RANDOM', 2],
      ['lr2:S-RANDOM', 'S-RANDOM', 3],
      ['beatoraja:S-RANDOM', 'S-RANDOM', 3],
      ['S-RANDOM', 'S-RANDOM', 3],
      ['beatoraja:CONVERGE', 'CONVERGE', 5],
      ['SCATTER', 'SCATTER', 4],
      ['SPIRAL', 'SPIRAL', 0],
    ] as const) {
      expect(state(mode).text(LR2_TEXT.OPTION_RANDOM_1P)).toBe(label);
      expect(state(mode).text(LR2_TEXT.OPTION_RANDOM_2P)).toBe(label);
      expect(state(mode).button(LR2_BUTTON.RANDOM_1P)).toBe(cell);
      expect(state(mode).button(LR2_BUTTON.RANDOM_2P)).toBe(cell);
    }
  });

  it('steps LR2’s RANDOM buttons through LR2’s own lane options (ADR 0019)', () => {
    const cycle = ['OFF', 'MIRROR', 'RANDOM', 'lr2:S-RANDOM', 'SCATTER', 'lr2:CONVERGE'] as const;
    for (const [index, mode] of cycle.entries()) {
      expect(stepLR2LaneOption(mode, 1)).toBe(cycle[(index + 1) % cycle.length]);
      expect(stepLR2LaneOption(mode, -1)).toBe(cycle[(index + cycle.length - 1) % cycle.length]);
    }
    expect(stepLR2LaneOption('S-RANDOM', -1)).toBe('RANDOM');
    expect(stepLR2LaneOption('beatoraja:S-RANDOM', 1)).toBe('SCATTER');
    expect(stepLR2LaneOption('beatoraja:CONVERGE', 1)).toBe('OFF');
    expect(stepLR2LaneOption('H-RANDOM', -1)).toBe('OFF');
    expect(stepLR2LaneOption(undefined, 1)).toBe('MIRROR');
  });

  it('draws the course maker’s connection buttons', () => {
    const course = makeCourse();
    const nonstop = {
      ...course,
      definition: { ...course.definition, kind: 'nonstop' as const, connections: ['cut' as const] },
    };
    const state = resolveLR2SelectState({
      focused: { kind: 'course', course: nonstop },
      options: DEFAULT_PLAY_OPTIONS,
      courseMaker: { defaultConnection: 'blank1' },
    });
    expect(state.button(LR2_BUTTON.COURSE_CONNECTION1)).toBe(2);
    expect(state.button(LR2_BUTTON.COURSE_DEFAULT_CONNECTION)).toBe(4);
  });

  it('shows the selected course’s IR flag on text 183 and button 253, OFF on any other bar', () => {
    const course = makeCourse();
    const flagged = { ...course, definition: { ...course.definition, release: true } };
    const onFlagged = resolveLR2SelectState({
      focused: { kind: 'course', course: flagged },
      options: DEFAULT_PLAY_OPTIONS,
    });
    expect(onFlagged.text(LR2_TEXT.COURSE_IR)).toBe('ON');
    expect(onFlagged.button(LR2_BUTTON.COURSE_IR)).toBe(1);
    const onUnflagged = resolveLR2SelectState({ focused: { kind: 'course', course }, options: DEFAULT_PLAY_OPTIONS });
    expect(onUnflagged.text(LR2_TEXT.COURSE_IR)).toBe('OFF');
    expect(onUnflagged.button(LR2_BUTTON.COURSE_IR)).toBe(0);
    const onChart = resolveLR2SelectState({
      focused: { kind: 'chart', chart: makeChart() },
      options: DEFAULT_PLAY_OPTIONS,
    });
    expect(onChart.text(LR2_TEXT.COURSE_IR)).toBe('OFF');
  });
});

describe('resolveLR2SelectButton', () => {
  it('maps the panel, hi-speed, option and play buttons to their actions', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.PANEL3)).toEqual({ kind: 'panel', panel: 3 });
    expect(resolveLR2SelectButton(LR2_BUTTON.HISPEED_2P)).toEqual({ kind: 'hi-speed', side: '2P' });
    expect(resolveLR2SelectButton(LR2_BUTTON.SORT)).toEqual({ kind: 'cycle-option', option: 'sort' });
    expect(resolveLR2SelectButton(LR2_BUTTON.EFFECT_2P)).toEqual({ kind: 'cycle-option', option: 'hiddenSudden2P' });
    expect(resolveLR2SelectButton(LR2_BUTTON.DIFFICULTY_FILTER_INSANE)).toEqual({
      kind: 'set-difficulty-filter',
      value: 'INSANE',
    });
    expect(resolveLR2SelectButton(LR2_BUTTON.TARGET)).toEqual({ kind: 'cycle-option', option: 'scoreTarget' });
    expect(resolveLR2SelectButton(LR2_BUTTON.AUTOPLAY)).toEqual({ kind: 'autoplay' });
    expect(resolveLR2SelectButton(LR2_BUTTON.READ_TEXT)).toEqual({ kind: 'read-text' });
  });

  it('leaves the course maker’s and unknown buttons to others', () => {
    expect(resolveLR2SelectButton(LR2_BUTTON.COURSE_FINISH)).toBeUndefined();
    expect(resolveLR2SelectButton(999)).toBeUndefined();
  });
});

describe('resolveLR2SelectTimers', () => {
  it('starts the scene and bar-change timers as the screen appears', () => {
    expect(resolveLR2SelectTimers({ kind: 'scene-start', at: 5 })).toEqual({
      start: new Map([
        [LR2_TIMER.SCENE_START, 5],
        [LR2_TIMER.SONG_BAR_CHANGE, 5],
      ]),
      stop: [],
    });
  });

  it('starts the bar timers and the direction’s timer as the cursor moves', () => {
    expect([...resolveLR2SelectTimers({ kind: 'cursor', delta: -1, at: 9 }).start.keys()]).toEqual([10, 11, 12]);
    expect([...resolveLR2SelectTimers({ kind: 'cursor', delta: 2, at: 9 }).start.keys()]).toEqual([10, 11, 13]);
  });

  it('runs a panel’s open timer while it is open and its close timer from when it closes', () => {
    expect(resolveLR2SelectTimers({ kind: 'panel', panel: 2, open: true, at: 1 })).toEqual({
      start: new Map([[LR2_TIMER.PANEL2_OPEN, 1]]),
      stop: [LR2_TIMER.PANEL2_CLOSE],
    });
    expect(resolveLR2SelectTimers({ kind: 'panel', panel: 2, open: false, at: 1 })).toEqual({
      start: new Map([[LR2_TIMER.PANEL2_CLOSE, 1]]),
      stop: [LR2_TIMER.PANEL2_OPEN],
    });
  });

  it('starts timer 17 as making a course starts and 18 as it ends', () => {
    expect(resolveLR2SelectTimers({ kind: 'course-making', making: true, at: 3 }).start.get(17)).toBe(3);
    expect(resolveLR2SelectTimers({ kind: 'course-making', making: false, at: 3 }).stop).toEqual([17]);
  });

  it('stops timer 10 once the list rests, and runs 15 while the readme is open and 16 from when it closes', () => {
    expect(resolveLR2SelectTimers({ kind: 'list-stop', at: 4 })).toEqual({ start: new Map(), stop: [10] });
    expect(resolveLR2SelectTimers({ kind: 'read-text', open: true, at: 4 })).toEqual({
      start: new Map([[15, 4]]),
      stop: [16],
    });
    expect(resolveLR2SelectTimers({ kind: 'read-text', open: false, at: 6 })).toEqual({
      start: new Map([[16, 6]]),
      stop: [15],
    });
  });
});

function bodies(...kinds: LR2BarBodyKind[]): LR2BarBodySource[] {
  return kinds.map((kind) => ({ kind, source: { imagePath: `${kind}.png` } }) as unknown as LR2BarBodySource);
}

function courseEntry(extra: Partial<ReturnType<typeof makeCourse>> = {}): LibraryEntry {
  return { kind: 'course', course: makeCourse(extra) };
}

describe('pickLR2BarBody', () => {
  const all = bodies('song', 'folder', 'courseFolder', 'courseCreate', 'course', 'randomCourse');
  const random = {} as NonNullable<ReturnType<typeof makeCourse>['random']>;

  it('takes LR2’s NEW COURSE body (7) and random-course body (9)', () => {
    expect(pickLR2BarBody(all, courseEntry({ newCourse: true }))?.kind).toBe('courseCreate');
    expect(pickLR2BarBody(all, courseEntry({ random }))?.kind).toBe('randomCourse');
    expect(pickLR2BarBody(all, courseEntry({ randomMix: true }))?.kind).toBe('randomCourse');
    expect(pickLR2BarBody(all, courseEntry())?.kind).toBe('course');
  });

  it('falls back to the course body (8), then the song body', () => {
    const plain = bodies('song', 'course');
    expect(pickLR2BarBody(plain, courseEntry({ newCourse: true }))?.kind).toBe('course');
    expect(pickLR2BarBody(plain, courseEntry({ random }))?.kind).toBe('course');
    expect(pickLR2BarBody(plain, courseEntry({ randomMix: true }))?.kind).toBe('course');
    expect(pickLR2BarBody(bodies('song'), courseEntry({ newCourse: true }))?.kind).toBe('song');
  });

  it('keeps the folder bodies and draws a body for an empty slot', () => {
    const courseFolder: LibraryEntry = { kind: 'folder', folder: { label: 'f', charts: [], courses: [] } };
    expect(pickLR2BarBody(all, courseFolder)?.kind).toBe('courseFolder');
    expect(pickLR2BarBody(bodies('song', 'folder'), courseFolder)?.kind).toBe('folder');
    expect(pickLR2BarBody(all, undefined)?.kind).toBe('song');
    expect(pickLR2BarBody([], undefined)).toBeUndefined();
  });
});

describe('resolveLR2BarLevel', () => {
  it('draws the play level in the level kind of the chart’s difficulty', () => {
    expect(resolveLR2BarLevel(makeChartWith({ difficulty: 4 }, { playLevel: '11' }))).toEqual({
      kind: 'another',
      level: 11,
    });
    expect(resolveLR2BarLevel(makeChart({ playLevel: 3 }))).toEqual({ kind: 'undefined', level: 3 });
    expect(resolveLR2BarLevel(makeChart({ playLevel: '?' }))).toBeUndefined();
  });
});

it('keeps LR2 HS-FIX sprite cells in range when START is selected externally', () => {
  const state = resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, hsFix: 'STARTBPM' } });
  expect(state.button(LR2_BUTTON.HS_FIX)).toBe(0);
});

it('uses an existing survival cell for externally selected EX-HARD', () => {
  const state = resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, gauge1P: 'EX-HARD' } });
  expect(state.button(LR2_BUTTON.GAUGE_1P)).toBe(1);
  expect(state.text(LR2_TEXT.OPTION_GAUGE_1P)).toBe('EX-HARD');
  expect(state.ops).toContain(LR2_OP.GAUGE_1P_RED);
});

it('reads a source-qualified gauge by its gauge type (ADR 0019)', () => {
  const state = resolveLR2SelectState({
    options: { ...DEFAULT_PLAY_OPTIONS, gauge1P: 'beatoraja:EX-HARD', gauge2P: 'lr2:P-ATTACK' },
  });
  expect(state.button(LR2_BUTTON.GAUGE_1P)).toBe(1);
  expect(state.text(LR2_TEXT.OPTION_GAUGE_1P)).toBe('EX-HARD');
  expect(state.ops).toContain(LR2_OP.GAUGE_1P_RED);
  expect(state.button(LR2_BUTTON.GAUGE_2P)).toBe(4);
  expect(state.text(LR2_TEXT.OPTION_GAUGE_2P)).toBe('P-ATTACK');
  // Every gauge but GROOVE and EASY is a red one (OpenLR2 `GetOptionFlag_dst` 42-45).
  expect(state.ops).toContain(LR2_OP.GAUGE_2P_RED);
});

it('uses the original EASY cell for an externally selected ASSIST EASY gauge', () => {
  const state = resolveLR2SelectState({ options: { ...DEFAULT_PLAY_OPTIONS, gauge1P: 'ASSIST-EASY' } });
  expect(state.button(LR2_BUTTON.GAUGE_1P)).toBe(3);
  expect(state.text(LR2_TEXT.OPTION_GAUGE_1P)).toBe('ASSIST-EASY');
  expect(state.ops).toContain(LR2_OP.GAUGE_1P_NORMAL);
});
