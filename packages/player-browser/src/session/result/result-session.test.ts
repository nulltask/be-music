import { createEmptyJSON } from '@be-music/chart-source';
import type {
  ChartRanking,
  LibraryChart,
  PlayResult,
  PlayRunKind,
  ReplaySlotState,
  SystemSoundSet,
} from '@be-music/player-scene-model';
import type { BeMusicChartBestRecord } from '@be-music/player-skin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ResultViewTiming } from '../../view/types.ts';
import type { SessionKeyEvent } from '../session-scene.ts';
import {
  QUICK_RETRY_HOLD_MS,
  RESULT_GRAPH_DRAW_MS,
  ResultSession,
  stepResultGaugeGraph,
  type ResultAudio,
  type ResultGaugeGraph,
} from './result-session.ts';
import { resolveControlActions, type ControlActionMap } from '../controls/control-actions.ts';
import type { ChartSystemSoundLoads } from '../../chart/chart-system-sounds.ts';

const CHART: LibraryChart = {
  id: 'chart',
  sourceId: 'source',
  sourceLabel: 'Source',
  sourceKind: 'directory',
  chartPath: 'song/chart.bms',
  directoryLabel: 'song',
  fileLabel: 'chart.bms',
  title: 'Chart',
  totalNotes: 10,
  chart: createEmptyJSON('bms'),
};

function playResult(overrides: Partial<PlayResult> = {}): PlayResult {
  return {
    score: { total: 10, perfect: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 18, score: 18 },
    maxCombo: 10,
    gauge: 90,
    missCount: 0,
    finalGauge: { current: 90, max: 100, border: 80 },
    lamp: 'PERFECT',
    assisted: false,
    savesScore: true,
    battleMode: 'OFF',
    cleared: true,
    playSeconds: 30,
    chart: CHART,
    gaugeHistory: [],
    scoreHistory: [],
    ...overrides,
  };
}

const sound = (id: number) => ({ bytes: new Uint8Array([id]) });
const CLEAR = sound(1);
const FAIL = sound(2);
const RESULT = sound(3);
const COURSE_CLEAR = sound(4);
const COURSE_FAIL = sound(5);
const ALL_JINGLES: SystemSoundSet = {
  clear: CLEAR,
  fail: FAIL,
  result: RESULT,
  courseClear: COURSE_CLEAR,
  courseFail: COURSE_FAIL,
};

function createAudio() {
  return {
    playJingle: vi.fn<ResultAudio['playJingle']>(async () => true),
    stopOwned: vi.fn<ResultAudio['stopOwned']>(),
  } satisfies ResultAudio;
}

/** The physical key a typed key is on a US layout (`' '` is Space, `r` KeyR, `1` Digit1). */
function codeOf(key: string): string {
  if (key === ' ') return 'Space';
  if (/^[a-z]$/iu.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/u.test(key)) return `Digit${key}`;
  return key;
}

function key(key: string, timeStamp: number, overrides: Partial<SessionKeyEvent> = {}): SessionKeyEvent {
  return {
    type: 'down',
    code: codeOf(key),
    key,
    repeat: false,
    timeStamp,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...overrides,
  };
}

function createSession(
  options: {
    result?: PlayResult;
    run?: PlayRunKind;
    sounds?: SystemSoundSet;
    retry?: boolean;
    timing?: Partial<ResultViewTiming>;
    playChart?: ReturnType<typeof createEmptyJSON>;
    previousBest?: BeMusicChartBestRecord;
    ranking?: () => ChartRanking | undefined;
    replaySlots?: () => readonly ReplaySlotState[];
    actions?: ControlActionMap;
    gaugeGraphs?: () => readonly ResultGaugeGraph[];
    chartSounds?: ChartSystemSoundLoads;
    firstPlay?: boolean;
  } = {},
) {
  const audio = createAudio();
  const on = {
    continue: vi.fn<() => void>(),
    retry: vi.fn<(options?: { readonly sameArrangement?: boolean }) => void>(),
    saveReplay: vi.fn<(slot: number) => void>(),
  };
  const session = new ResultSession({
    result: options.result ?? playResult(),
    ...(options.run !== undefined ? { run: options.run } : {}),
    ...(options.playChart !== undefined ? { playChart: options.playChart } : {}),
    ...(options.previousBest !== undefined ? { previousBest: options.previousBest } : {}),
    ...(options.ranking !== undefined ? { ranking: options.ranking } : {}),
    sounds: options.sounds ?? ALL_JINGLES,
    audio,
    timing: { inputDelayMs: 1500, fadeOutMs: 0, ...options.timing },
    ...(options.replaySlots !== undefined ? { replaySlots: options.replaySlots } : {}),
    ...(options.actions !== undefined ? { actions: options.actions } : {}),
    ...(options.gaugeGraphs !== undefined ? { gaugeGraphs: options.gaugeGraphs } : {}),
    ...(options.chartSounds !== undefined ? { chartSounds: options.chartSounds } : {}),
    ...(options.firstPlay !== undefined ? { firstPlay: options.firstPlay } : {}),
    on: options.retry === false ? { continue: on.continue } : on,
  });
  return { session, audio, on };
}

describe('ResultSession', () => {
  it('shows the player’s volumes, and sets one a view asks for', () => {
    const volumes = { read: () => ({ master: 1, key: 0.5, bgm: 0.5 }), set: vi.fn() };
    const session = new ResultSession({
      result: playResult(),
      sounds: {},
      audio: createAudio(),
      timing: { inputDelayMs: 0, fadeOutMs: 0 },
      volumes,
      on: { continue: vi.fn() },
    });
    session.enter(0);
    expect(session.frame(0).volumes).toEqual(volumes.read());
    session.dispatch({ type: 'set-volume', channel: 'master', value: 0.25 });
    expect(volumes.set.mock.calls).toEqual([['master', 0.25]]);
  });

  it('defers leaving until recording finishes, then starts the normal result fade', () => {
    const { session, on } = createSession({ timing: { inputDelayMs: 0, fadeOutMs: 500, skipsResultSteps: true } });
    session.setRecordingHeld(true);
    session.enter(0);
    session.dispatch({ type: 'continue' });
    expect(session.frame(3_000).leaving).toBeUndefined();
    expect(on.continue).not.toHaveBeenCalled();
    session.setRecordingHeld(false);
    expect(session.frame(3_499).leaving).toEqual({ to: 'continue', atMs: 3_000 });
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(3_500);
    expect(on.continue).toHaveBeenCalledOnce();
  });

  it('does not skip the graph animation when continuing before capture ends', () => {
    const { session } = createSession({ timing: { inputDelayMs: 0 } });
    session.setRecordingHeld(true);
    session.enter(0);
    session.frame(300);
    session.dispatch({ type: 'continue' });
    expect(session.frame(500).graphShownAtMs).toBeUndefined();
    session.setRecordingHeld(false);
    expect(session.frame(510).graphShownAtMs).toBe(500);
  });

  it('draws the result with its presentation, and the graphs once their time is up', () => {
    const result = playResult();
    const { session } = createSession({ result });
    session.enter(1000);
    expect(session.frame(1000)).toEqual({
      clock: { nowMs: 1000, enteredAtMs: 1000 },
      result,
      presentation: { courseResultSkin: false, courseJingles: false, quickRetry: true },
      inputOpenAtMs: 2500,
      heldButtons: { start: false, select: false },
    });
    expect(session.frame(2500 + RESULT_GRAPH_DRAW_MS - 1)).not.toHaveProperty('graphShownAtMs');
    expect(session.frame(2500 + RESULT_GRAPH_DRAW_MS + 16).graphShownAtMs).toBe(2500 + RESULT_GRAPH_DRAW_MS);
  });

  it("draws the graphs when the skin says, and waits for each step as long as it says (LR2's #STARTINPUT)", () => {
    const { session, on } = createSession({
      timing: { inputDelayMs: 300, graphs: { startMs: 500, endMs: 2000 }, updateDelayMs: 600, leaveDelayMs: 400 },
    });
    session.enter(1000);
    expect(session.frame(1000)).toMatchObject({ inputOpenAtMs: 1300, graphStartAtMs: 1500 });
    expect(session.frame(2999)).not.toHaveProperty('graphShownAtMs');
    expect(session.frame(3010).graphShownAtMs).toBe(3000);
    session.handleKey(key('Enter', 3599));
    expect(session.frame(3599)).not.toHaveProperty('updateShownAtMs');
    session.handleKey(key('Enter', 3600));
    expect(session.frame(3600).updateShownAtMs).toBe(3600);
    session.handleKey(key('Enter', 3999));
    expect(on.continue).not.toHaveBeenCalled();
    session.handleKey(key('Enter', 4000));
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('shows the record update with the graphs where the skin has no step for it', () => {
    const { session, on } = createSession({
      timing: { inputDelayMs: 300, graphs: { startMs: 0, endMs: 0 }, showsUpdateWithGraphs: true },
    });
    session.enter(1000);
    expect(session.frame(1016)).toMatchObject({ graphShownAtMs: 1000, updateShownAtMs: 1000 });
    session.handleKey(key('Enter', 1300));
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('skips graphs the skin times with a press once input is open', () => {
    const { session } = createSession({ timing: { inputDelayMs: 300, graphs: { startMs: 500, endMs: 2000 } } });
    session.enter(0);
    session.handleKey(key('Enter', 299));
    expect(session.frame(299)).not.toHaveProperty('graphShownAtMs');
    session.handleKey(key('Enter', 700));
    expect(session.frame(700).graphShownAtMs).toBe(700);
  });

  it('steps on with Enter, Space or a click once input is open: graphs, record update, then continue', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.frame(0);
    expect(session.handleKey(key('Enter', 1000))).toBe(true);
    expect(session.frame(1000)).not.toHaveProperty('graphShownAtMs');
    expect(session.handleKey(key('Enter', 1600))).toBe(true);
    expect(session.frame(1600).graphShownAtMs).toBe(1600);
    session.frame(1700);
    session.dispatch({ type: 'continue' });
    expect(session.frame(1700).updateShownAtMs).toBe(1700);
    expect(on.continue).not.toHaveBeenCalled();
    expect(session.handleKey(key(' ', 1800))).toBe(true);
    expect(on.continue).toHaveBeenCalledTimes(1);
    expect(session.frame(1800).leaving).toEqual({ to: 'continue', atMs: 1800 });
    session.handleKey(key('Enter', 1900));
    session.handleKey(key('Escape', 1950));
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('shows the record update on the first press once the graphs have drawn by themselves', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.handleKey(key('Enter', 1500 + RESULT_GRAPH_DRAW_MS + 10));
    expect(session.frame(1500 + RESULT_GRAPH_DRAW_MS + 10).updateShownAtMs).toBe(1500 + RESULT_GRAPH_DRAW_MS + 10);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('continues on Escape at any time', () => {
    const { session, on } = createSession();
    session.enter(0);
    expect(session.handleKey(key('Escape', 10))).toBe(true);
    expect(on.continue).toHaveBeenCalledTimes(1);
    expect(on.retry).not.toHaveBeenCalled();
  });

  it('holds Escape back until input opens when the skin holds every key back', () => {
    const { session, on } = createSession({ timing: { escapeWaitsForInput: true } });
    session.enter(0);
    expect(session.handleKey(key('Escape', 1499))).toBe(true);
    session.frame(1499);
    expect(on.continue).not.toHaveBeenCalled();
    session.handleKey(key('Escape', 1500));
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('continues on the first press once input is open when the skin has no result steps', () => {
    const { session, on } = createSession({ timing: { skipsResultSteps: true, fadeOutMs: 200 } });
    session.enter(0);
    session.handleKey(key('Enter', 1000));
    session.frame(1000);
    expect(session.frame(1000)).not.toHaveProperty('leaving');
    session.handleKey(key(' ', 1600));
    expect(session.frame(1700)).toMatchObject({ leaving: { to: 'continue', atMs: 1600 } });
    expect(session.frame(1700)).not.toHaveProperty('graphShownAtMs');
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(1800);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it("takes a beatoraja skin's tap as Enter: held back until input opens, then it leaves after the fade", () => {
    const { session, on } = createSession({
      timing: { inputDelayMs: 500, fadeOutMs: 500, escapeWaitsForInput: true, skipsResultSteps: true },
    });
    session.enter(0);
    session.frame(499);
    session.dispatch({ type: 'continue' });
    expect(session.frame(499)).not.toHaveProperty('leaving');
    session.frame(520);
    session.dispatch({ type: 'continue' });
    expect(session.frame(520)).toMatchObject({ leaving: { to: 'continue', atMs: 520 } });
    session.dispatch({ type: 'continue' });
    session.frame(1019);
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(1020);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('carries the chart as the play played it, for the chart graphs', () => {
    const playChart = createEmptyJSON('bms');
    const { session } = createSession({ playChart });
    session.enter(0);
    expect(session.frame(0).playChart).toBe(playChart);
    expect(createSession().session.frame(0)).not.toHaveProperty('playChart');
  });

  it('carries the best record from before the play, when there was one', () => {
    const previousBest = { lamp: 'EASY' as const, exScore: 10 };
    const { session } = createSession({ previousBest });
    session.enter(0);
    expect(session.frame(0).previousBest).toBe(previousBest);
    expect(createSession().session.frame(0)).not.toHaveProperty('previousBest');
  });

  it('carries the ranking the play was sent to as it stands each frame, and none before it is sent', () => {
    let sent: ChartRanking | undefined;
    const { session } = createSession({ ranking: () => sent });
    session.enter(0);
    expect(session.frame(0)).not.toHaveProperty('ranking');
    sent = { state: 'loading', sinceMs: 5 };
    expect(session.frame(10).ranking).toBe(sent);
    sent = { state: 'loaded', sinceMs: 20, players: 4 };
    expect(session.frame(30).ranking).toBe(sent);
  });

  it('retries on a bare R once input is open, on a run that offers it', () => {
    const { session, on } = createSession();
    session.enter(0);
    expect(session.retryOffered).toBe(true);
    expect(session.handleKey(key('r', 1000))).toBe(true);
    expect(on.retry).not.toHaveBeenCalled();
    expect(session.handleKey(key('r', 1600, { ctrlKey: true }))).toBe(false);
    expect(session.handleKey(key('R', 1600, { shiftKey: true }))).toBe(false);
    expect(session.handleKey(key('r', 1600, { repeat: true }))).toBe(false);
    expect(session.handleKey(key('R', 1600))).toBe(true);
    expect(on.retry).toHaveBeenCalledTimes(1);
    expect(session.frame(1600).leaving).toEqual({ to: 'retry', atMs: 1600 });
    session.handleKey(key('r', 1700));
    session.handleKey(key('Escape', 1700));
    expect(on.retry).toHaveBeenCalledTimes(1);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('retries from a skin button too', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.frame(1500);
    session.dispatch({ type: 'retry' });
    expect(on.retry).toHaveBeenCalledTimes(1);
  });

  it('offers no retry without a retry handler, on a course stage or on a course run', () => {
    const noHandler = createSession({ retry: false });
    noHandler.session.enter(0);
    expect(noHandler.session.retryOffered).toBe(false);
    expect(noHandler.session.handleKey(key('r', 2000))).toBe(false);
    for (const run of ['stage', 'course'] as const) {
      const { session, on } = createSession({ run });
      session.enter(0);
      expect(session.retryOffered).toBe(false);
      session.frame(2000);
      session.dispatch({ type: 'retry' });
      expect(on.retry).not.toHaveBeenCalled();
    }
    const nonstop = createSession({ run: 'nonstop' });
    expect(nonstop.session.retryOffered).toBe(true);
  });

  it('plays the jingle of its verdict as its own, and stops it on exit and dispose', () => {
    const cleared = createSession();
    cleared.session.enter(0);
    expect(cleared.audio.playJingle).toHaveBeenCalledWith(CLEAR, { owner: cleared.session });
    cleared.session.exit();
    expect(cleared.audio.stopOwned).toHaveBeenCalledWith(cleared.session);
    cleared.session.enter(100);
    expect(cleared.audio.playJingle).toHaveBeenCalledTimes(2);
    cleared.session.dispose();
    expect(cleared.audio.stopOwned).toHaveBeenCalledTimes(2);

    const failed = createSession({ result: playResult({ cleared: false }) });
    failed.session.enter(0);
    expect(failed.audio.playJingle).toHaveBeenCalledWith(FAIL, { owner: failed.session });
  });

  it("plays the chart's result sound in place of the jingle: the first-play one, else the verdict's", async () => {
    const first = { path: 'first.wav' };
    const clear = { path: 'clear.wav' };
    const chartSounds = { first: Promise.resolve(first), clear: Promise.resolve(clear), mix: false };
    const firstPlay = createSession({ chartSounds, firstPlay: true });
    firstPlay.session.enter(0);
    await Promise.resolve();
    expect(firstPlay.audio.playJingle.mock.calls).toEqual([[first, { owner: firstPlay.session }]]);

    const again = createSession({ chartSounds });
    again.session.enter(0);
    await Promise.resolve();
    expect(again.audio.playJingle.mock.calls.map(([sound]) => sound)).toEqual([clear]);

    // A fail with no chart sound for it keeps the theme's jingle.
    const failed = createSession({ result: playResult({ cleared: false }), chartSounds });
    failed.session.enter(0);
    await Promise.resolve();
    expect(failed.audio.playJingle.mock.calls.map(([sound]) => sound)).toEqual([FAIL]);

    // A course run plays its course jingles, not the chart's sounds.
    const course = createSession({ run: 'course', chartSounds, firstPlay: true });
    course.session.enter(0);
    await Promise.resolve();
    expect(course.audio.playJingle.mock.calls.map(([sound]) => sound)).toEqual([COURSE_CLEAR]);
  });

  it('plays the course jingles for a course run, from the run it is given or its own', () => {
    const given = createSession({ run: 'course' });
    given.session.enter(0);
    expect(given.audio.playJingle).toHaveBeenCalledWith(COURSE_CLEAR, expect.anything());
    const own = createSession({ result: playResult({ run: 'course', cleared: false }) });
    own.session.enter(0);
    expect(own.audio.playJingle).toHaveBeenCalledWith(COURSE_FAIL, expect.anything());
    expect(own.session.presentation.courseResultSkin).toBe(true);
    // A NONSTOP run and a course stage play the clear / fail ones.
    const nonstop = createSession({ run: 'nonstop' });
    nonstop.session.enter(0);
    expect(nonstop.audio.playJingle).toHaveBeenCalledWith(CLEAR, expect.anything());
    // A course run falls back to the clear / fail jingles without course ones.
    const fallback = createSession({ run: 'course', sounds: { clear: CLEAR, fail: FAIL } });
    fallback.session.enter(0);
    expect(fallback.audio.playJingle).toHaveBeenCalledWith(CLEAR, expect.anything());
  });

  it("plays the verdict's jingle, else the generic one, and never the other verdict's", () => {
    const generic = createSession({ sounds: { fail: FAIL, result: RESULT } });
    generic.session.enter(0);
    expect(generic.audio.playJingle).toHaveBeenCalledWith(RESULT, expect.anything());
    const clearOnly = createSession({ result: playResult({ cleared: false }), sounds: { clear: CLEAR } });
    clearOnly.session.enter(0);
    expect(clearOnly.audio.playJingle).not.toHaveBeenCalled();
    const failOnly = createSession({ sounds: { fail: FAIL } });
    failOnly.session.enter(0);
    expect(failOnly.audio.playJingle).not.toHaveBeenCalled();
  });

  it('plays nothing for a theme without result jingles', () => {
    const { session, audio } = createSession({ sounds: { decideBGM: sound(9) } });
    session.enter(0);
    expect(audio.playJingle).not.toHaveBeenCalled();
  });

  it('leaves keys it does not use and key releases to the page', () => {
    const { session } = createSession({ retry: false });
    session.enter(0);
    expect(session.handleKey(key('a', 2000))).toBe(false);
    expect(session.handleKey(key('Enter', 2000, { type: 'up' }))).toBe(false);
  });

  it('fades out before it says where it goes', () => {
    const { session, on } = createSession({ timing: { fadeOutMs: 400 } });
    session.enter(0);
    session.handleKey(key('Escape', 100));
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(499);
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(500);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('starts over on a new entry', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.frame(5000);
    session.handleKey(key('Escape', 5000));
    session.exit();
    session.enter(10_000);
    const frame = session.frame(10_000);
    expect(frame).not.toHaveProperty('graphShownAtMs');
    expect(frame).not.toHaveProperty('leaving');
    expect(frame.inputOpenAtMs).toBe(11_500);
    session.handleKey(key('Escape', 10_100));
    expect(on.continue).toHaveBeenCalledTimes(2);
  });

  it('saves into replay slots 1-4 by number key or intent, once input is open and until it leaves', () => {
    let slots: ReplaySlotState[] = ['none', 'exists', 'none', 'none'];
    const { session, on } = createSession({ replaySlots: () => slots, timing: { fadeOutMs: 500 } });
    session.enter(0);
    expect(session.frame(0).replaySlots).toEqual(['none', 'exists', 'none', 'none']);
    expect(session.handleKey(key('1', 100))).toBe(true);
    expect(on.saveReplay).not.toHaveBeenCalled();
    session.handleKey(key('3', 1600));
    session.dispatch({ type: 'saveReplay', slot: 0 });
    expect(on.saveReplay.mock.calls).toEqual([[2], [0]]);
    slots = ['saved', 'exists', 'saved', 'none'];
    expect(session.frame(1700).replaySlots).toEqual(slots);
    session.handleKey(key('Escape', 1800));
    session.handleKey(key('2', 1900));
    expect(on.saveReplay).toHaveBeenCalledTimes(2);
  });

  it('leaves number keys alone when the host keeps no replay slots', () => {
    const { session } = createSession({ retry: false });
    session.enter(0);
    expect(session.handleKey(key('1', 1600))).toBe(false);
    expect(session.frame(1600)).not.toHaveProperty('replaySlots');
  });

  it('stops the jingle and plays the close sound as it starts to leave, the course one for a course run', () => {
    const RESULT_CLOSE = sound(6);
    const COURSE_CLOSE = sound(7);
    const single = createSession({ sounds: { ...ALL_JINGLES, resultClose: RESULT_CLOSE, courseClose: COURSE_CLOSE } });
    single.session.enter(0);
    single.audio.stopOwned.mockClear();
    single.session.handleKey(key('Escape', 10));
    expect(single.audio.stopOwned).toHaveBeenCalledWith(single.session);
    expect(single.audio.playJingle).toHaveBeenLastCalledWith(RESULT_CLOSE, { owner: single.session });
    const course = createSession({
      run: 'course',
      sounds: { ...ALL_JINGLES, resultClose: RESULT_CLOSE, courseClose: COURSE_CLOSE },
    });
    course.session.enter(0);
    course.session.handleKey(key('Escape', 10));
    expect(course.audio.playJingle).toHaveBeenLastCalledWith(COURSE_CLOSE, { owner: course.session });
  });

  it('keeps the jingle playing as it leaves when the theme has no close sound', () => {
    const { session, audio } = createSession();
    session.enter(0);
    audio.stopOwned.mockClear();
    session.handleKey(key('Escape', 10));
    expect(audio.stopOwned).not.toHaveBeenCalled();
    expect(audio.playJingle).toHaveBeenCalledTimes(1);
  });
});

describe('ResultSession: START and SELECT', () => {
  it('shows on the frame which are held, until they are let go or the window loses focus', () => {
    const { session } = createSession({ run: 'single' });
    session.enter(0);
    expect(session.frame(10).heldButtons).toEqual({ start: false, select: false });
    session.handleKey(key('q', 20));
    expect(session.frame(30).heldButtons).toEqual({ start: true, select: false });
    session.handleKey(key('w', 40));
    session.handleKey({ ...key('q', 50), type: 'up' });
    expect(session.frame(60).heldButtons).toEqual({ start: false, select: true });
    session.releaseKeys();
    expect(session.frame(70).heldButtons).toEqual({ start: false, select: false });
  });
});

describe('ResultSession: keys held as it leaves', () => {
  const up = (code: string, timeStamp: number) => ({ ...key(code, timeStamp), type: 'up' as const });

  it('moves on with LR2’s lane keys, and retries with a white and a black key held as it leaves', () => {
    const { session, on } = createSession({ run: 'single', timing: { fadeOutMs: 300, skipsResultSteps: true } });
    session.enter(0);
    session.handleKey(key('s', 1500));
    session.handleKey(key('z', 1510));
    session.frame(1900);
    expect(on.retry).toHaveBeenCalledTimes(1);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('moves on without a retry once the keys are let go before it has left', () => {
    const { session, on } = createSession({ run: 'single', timing: { fadeOutMs: 300, skipsResultSteps: true } });
    session.enter(0);
    session.handleKey(key('s', 1500));
    session.handleKey(key('z', 1510));
    session.handleKey(up('z', 1520));
    session.frame(1900);
    expect(on.continue).toHaveBeenCalledTimes(1);
    expect(on.retry).not.toHaveBeenCalled();
  });

  it('retries on beatoraja’s key 5 or 7 held as it leaves', () => {
    const { session, on } = createSession({
      run: 'single',
      actions: resolveControlActions('beatoraja'),
      timing: { fadeOutMs: 300, skipsResultSteps: true },
    });
    session.enter(0);
    session.handleKey(key('v', 1500));
    session.handleKey(key('Enter', 1510));
    session.frame(1900);
    expect(on.retry).toHaveBeenCalledTimes(1);
  });

  it('beatoraja’s key 7 asks for the same arrangement, key 5 for a new one, and key 5 wins when both are held', () => {
    const leaveHolding = (...held: string[]) => {
      const { session, on } = createSession({
        run: 'single',
        actions: resolveControlActions('beatoraja'),
        timing: { fadeOutMs: 300, skipsResultSteps: true },
      });
      session.enter(0);
      held.forEach((code, index) => session.handleKey(key(code, 1500 + index)));
      session.handleKey(key('Enter', 1510));
      session.frame(1900);
      return on.retry;
    };
    // Key 7 is V and key 5 is C on the default lane keys.
    expect(leaveHolding('v')).toHaveBeenCalledWith({ sameArrangement: true });
    expect(leaveHolding('c')).toHaveBeenCalledWith(undefined);
    expect(leaveHolding('v', 'c')).toHaveBeenCalledWith(undefined);
  });

  it('retries on Escape held through the fade-out for QUICK_RETRY_HOLD_MS', () => {
    const { session, on } = createSession({
      run: 'single',
      timing: { fadeOutMs: QUICK_RETRY_HOLD_MS + 100, skipsResultSteps: true },
    });
    session.enter(0);
    session.handleKey(key('Escape', 1500));
    session.frame(1500 + QUICK_RETRY_HOLD_MS + 100);
    expect(on.retry).toHaveBeenCalledTimes(1);
  });

  it.each([['s', 'z'], ['Escape']])('moves on without a retry when the window loses focus with %s held', (...held) => {
    const fadeOutMs = QUICK_RETRY_HOLD_MS + 100;
    const { session, on } = createSession({ run: 'single', timing: { fadeOutMs, skipsResultSteps: true } });
    session.enter(0);
    held.forEach((code, index) => session.handleKey(key(code, 1500 + index)));
    session.releaseKeys();
    session.frame(1600 + fadeOutMs);
    expect(on.retry).not.toHaveBeenCalled();
  });
});

describe('ResultSession: retry on the same arrangement and the gauge graph', () => {
  const graphs: ResultGaugeGraph[] = [
    { type: 'EASY', history: [{ progress: 0, value: 20 }] },
    { type: 'NORMAL', history: [{ progress: 0, value: 21 }] },
    { type: 'HARD', history: [{ progress: 0, value: 100 }] },
  ];

  it('T asks the host for the same arrangement, R for a new one', () => {
    const same = createSession({ run: 'single' });
    same.session.enter(0);
    expect(same.session.handleKey(key('t', 1600))).toBe(true);
    same.session.frame(1700);
    expect(same.on.retry).toHaveBeenCalledWith({ sameArrangement: true });
    const fresh = createSession({ run: 'single' });
    fresh.session.enter(0);
    fresh.session.handleKey(key('r', 1600));
    fresh.session.frame(1700);
    expect(fresh.on.retry).toHaveBeenCalledWith(undefined);
    // A run that offers no quick retry leaves T alone.
    const course = createSession({ run: 'course' });
    course.session.enter(0);
    expect(course.session.handleKey(key('t', 1600))).toBe(false);
  });

  it('G steps the gauge graph through the ruleset’s gauges and back to the play’s own', () => {
    const played = playResult({ gaugeType: 'NORMAL', gaugeHistory: [{ progress: 0, value: 55 }] });
    const gaugeGraphs = vi.fn(() => graphs);
    const { session } = createSession({ result: played, run: 'single', gaugeGraphs });
    session.enter(0);
    expect(session.frame(10).result).toBe(played);
    expect(gaugeGraphs).not.toHaveBeenCalled();
    expect(session.handleKey(key('g', 20))).toBe(true);
    let shown = session.frame(30).result;
    expect(shown.gaugeGraphType).toBe('HARD');
    expect(shown.gaugeHistory).toEqual([{ progress: 0, value: 100 }]);
    // The play's own gauge, value and lamp stay.
    expect(shown.gaugeType).toBe('NORMAL');
    expect(shown.gauge).toBe(played.gauge);
    session.handleKey(key('g', 40));
    shown = session.frame(50).result;
    expect(shown.gaugeGraphType).toBe('EASY');
    session.handleKey(key('g', 60));
    // Back on the played gauge: the play's own history, not the re-simulated one.
    expect(session.frame(70).result).toBe(played);
    expect(gaugeGraphs).toHaveBeenCalledTimes(1);
  });

  it('beatoraja’s key 6 steps the graph, and a result without graphs leaves the key alone', () => {
    const played = playResult({ gaugeType: 'NORMAL' });
    const { session } = createSession({
      result: played,
      run: 'single',
      actions: resolveControlActions('beatoraja'),
      gaugeGraphs: () => graphs,
    });
    session.enter(0);
    // Key 6 is F on the default lane keys.
    expect(session.handleKey(key('f', 1600))).toBe(true);
    expect(session.frame(1610).result.gaugeGraphType).toBe('HARD');
    const none = createSession({ run: 'single' });
    none.session.enter(0);
    expect(none.session.handleKey(key('g', 20))).toBe(false);
    expect(none.session.frame(30).result.gaugeGraphType).toBeUndefined();
  });
});

describe('stepResultGaugeGraph', () => {
  const graphs: ResultGaugeGraph[] = ['A', 'B', 'C'].map((type) => ({ type, history: [] }));

  it('steps to the next gauge after the one shown, wrapping', () => {
    expect(stepResultGaugeGraph(graphs, 'A', undefined)?.type).toBe('B');
    expect(stepResultGaugeGraph(graphs, 'A', 'B')?.type).toBe('C');
    expect(stepResultGaugeGraph(graphs, 'A', 'C')?.type).toBe('A');
    // A played gauge that is not on the list (LR2's P-ATTACK) starts from the first.
    expect(stepResultGaugeGraph(graphs, 'P-ATTACK', undefined)?.type).toBe('A');
    expect(stepResultGaugeGraph([], 'A', undefined)).toBeUndefined();
  });
});
