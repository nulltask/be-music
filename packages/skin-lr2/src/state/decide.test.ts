import { DEFAULT_PLAY_OPTIONS } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT, LR2_TIMER } from '../ids/index.ts';
import { resolveLR2DecideState, resolveLR2DecideTimers } from './decide.ts';
import { makeChartWith } from './test-support.ts';

describe('resolveLR2DecideState', () => {
  it('lights the ops LR2 reads off the bar still chosen on select, with nothing loaded yet', () => {
    const { ops } = resolveLR2DecideState({
      chart: makeChartWith({ channels: ['11', '18'], difficulty: 4 }, { playLevel: 12, totalNotes: 100 }),
      options: { ...DEFAULT_PLAY_OPTIONS, autoPlay: true, gauge1P: 'HARD', scoreGraph: false },
      record: { lamp: 'HARD', exScore: 180 },
      readme: true,
    });
    for (const op of [
      LR2_OP.SONG_BAR,
      LR2_OP.PLAYABLE_BAR,
      LR2_OP.NO_PANEL,
      LR2_OP.AUTOPLAY_ON,
      LR2_OP.GHOST_OFF,
      LR2_OP.SCORE_GRAPH_OFF,
      LR2_OP.GAUGE_1P_RED,
      LR2_OP.EXTRA_MODE_OFF,
      LR2_OP.OFFLINE,
      LR2_OP.LOADING,
      LR2_OP.REPLAY_OFF,
      LR2_OP.LAMP_HARD,
      LR2_OP.BEST_RANK_AAA,
      LR2_OP.DIFFICULTY_ANOTHER,
      LR2_OP.KEYS_7,
      LR2_OP.HAS_TEXT,
      LR2_OP.LEVEL_WITHIN,
      LR2_OP.RANKING_HIDDEN,
      LR2_OP.GHOST_BATTLE_OFF,
      LR2_OP.RIVAL_SCORE_NONE,
    ]) {
      expect(ops.has(op), `op ${op}`).toBe(true);
    }
    for (const op of [LR2_OP.LOADED, LR2_OP.AUTOPLAY_OFF, LR2_OP.DIFFICULTY_UNDEFINED, LR2_OP.COURSE]) {
      expect(ops.has(op), `op ${op}`).toBe(false);
    }
    expect(resolveLR2DecideState({ chart: makeChartWith({}) }).ops.has(LR2_OP.DIFFICULTY_UNDEFINED)).toBe(true);
  });

  it('lights REPLAY PLAYING for the replay about to be played', () => {
    const { ops } = resolveLR2DecideState({ chart: makeChartWith({}), replay: true });
    expect(ops.has(LR2_OP.REPLAY_PLAYING)).toBe(true);
    expect(ops.has(LR2_OP.REPLAY_OFF)).toBe(false);
  });

  it('draws the chart’s, the record’s and the options’ numbers, graphs, sliders and buttons', () => {
    const state = resolveLR2DecideState({
      chart: makeChartWith({ difficulty: 4 }, { totalNotes: 500, playLevel: 6 }),
      options: { ...DEFAULT_PLAY_OPTIONS, hiSpeed: 2.5, random1P: 'MIRROR' },
      record: { exScore: 750, playCount: 3 },
      bpmRange: { min: 120, max: 180 },
      clock: { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 30 },
      fps: 59.7,
    });
    expect(state.number(LR2_NUM.TOTAL_NOTES)).toBe(500);
    expect(state.number(LR2_NUM.BEST_EXSCORE)).toBe(750);
    expect(state.number(LR2_NUM.BEST_RATE)).toBe(75);
    expect(state.number(LR2_NUM.PLAY_COUNT)).toBe(3);
    expect(state.number(LR2_NUM.PLAY_LEVEL_ALT)).toBe(6);
    expect(state.number(LR2_NUM.MAX_BPM)).toBe(180);
    expect(state.number(LR2_NUM.MIN_BPM)).toBe(120);
    expect(state.number(LR2_NUM.HISPEED_1P)).toBe(250);
    expect(state.number(LR2_NUM.HOUR)).toBe(9);
    expect(state.number(LR2_NUM.FPS)).toBe(60);
    // Nothing is played yet.
    expect(state.number(LR2_NUM.EXSCORE)).toBe(0);
    expect(state.number(9999)).toBeUndefined();
    expect(state.bargraph(LR2_BARGRAPH.BEST_EXSCORE)).toBe(0.75);
    expect(state.bargraph(LR2_BARGRAPH.FOLDER_LEVEL_ANOTHER)).toBeCloseTo(6 / 9);
    expect(state.slider(LR2_SLIDER.HISPEED_1P)).toBeCloseTo(240 / 980);
    expect(state.button(LR2_BUTTON.RANDOM_1P)).toBe(1);
  });

  it('draws the chart’s texts, the INSANE level among them', () => {
    const state = resolveLR2DecideState({
      chart: makeChartWith({ difficulty: 5 }, { title: 'T', artist: 'A', playLevel: 12 }),
    });
    expect(state.text(LR2_TEXT.TITLE)).toBe('T');
    expect(state.text(LR2_TEXT.ARTIST_ALT)).toBe('A');
    expect(state.text(LR2_TEXT.DIFFICULTY)).toBe('5');
    // LR2 sets texts 10-29 on the select screen and keeps them through decide, play and result.
    expect(state.text(LR2_TEXT.INSANE_LEVEL)).toBe('12');
    expect(state.text(LR2_TEXT.TAG_ALT)).toBe('');
    // The chart's own note count: LR2 answers the select screen's numbers here too.
    expect(state.number(LR2_NUM.TOTAL_NOTES)).toBe(0);
    expect(state.slider(1)).toBeUndefined();
  });

  it('lights a course stage’s course ops and draws its course texts and numbers', () => {
    const state = resolveLR2DecideState({
      chart: makeChartWith({}),
      course: {
        kind: 'expert',
        title: 'Course',
        stages: [{ title: 'one', level: 9 }, { title: 'two' }],
        stageIndex: 0,
      },
      customOps: [920],
    });
    for (const op of [LR2_OP.COURSE, LR2_OP.COURSE_EXPERT, LR2_OP.COURSE_STAGE1, 920]) {
      expect(state.ops.has(op)).toBe(true);
    }
    expect(state.text(LR2_TEXT.COURSE_TITLE)).toBe('Course');
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL)).toBe(9);
    // A stage without a level, and one the course does not have, read LR2's -1.
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL + 1)).toBe(-1);
    expect(state.number(LR2_NUM.COURSE_STAGE1_LEVEL + 5)).toBe(-1);
    // The bar chosen is the course (3), not a song (2); its gauge reads as the red one.
    expect(state.ops.has(LR2_OP.COURSE_BAR)).toBe(true);
    expect(state.ops.has(LR2_OP.SONG_BAR)).toBe(false);
    expect(state.ops.has(LR2_OP.GAUGE_1P_RED)).toBe(true);
  });
});

describe('resolveLR2DecideTimers', () => {
  it('runs timer 0 from the entry, and timer 1 once input has opened', () => {
    const frame = (nowMs: number) => ({ clock: { nowMs, enteredAtMs: 1000 }, inputOpenAtMs: 1300 });
    expect([...resolveLR2DecideTimers(frame(1200))]).toEqual([[LR2_TIMER.SCENE_START, 1000]]);
    expect([...resolveLR2DecideTimers(frame(1300))]).toEqual([
      [LR2_TIMER.SCENE_START, 1000],
      [LR2_TIMER.START_INPUT, 1300],
    ]);
  });

  it('runs timer 2 from when the screen started leaving', () => {
    const leaving = { to: 'play' as const, atMs: 1400 };
    expect(
      resolveLR2DecideTimers({ clock: { nowMs: 1450, enteredAtMs: 1000 }, inputOpenAtMs: 1300, leaving }).get(
        LR2_TIMER.FADE_OUT,
      ),
    ).toBe(1400);
  });
});
