import { createReplayRules } from '@be-music/player-engine/replay';
import { createEmptyJSON } from '@be-music/chart-source';
import { createPlayerInputSignalBus, type PlayerInputCommand } from '@be-music/player-engine/signals';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayResult } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import * as ghostTimeline from './ghost/ghost-timeline.ts';
import {
  PlaySceneSession,
  resolveFixedScoreTargets,
  resolveFrameScoreTargets,
  resolvePlayStage,
} from './play-scene-session.ts';
import { PlaySession } from './play-session.ts';

const CHART: LibraryChart = {
  id: 'chart',
  sourceId: 'source',
  sourceLabel: 'Source',
  sourceKind: 'directory',
  chartPath: 'song/chart.bms',
  directoryLabel: 'song',
  fileLabel: 'chart.bms',
  title: 'Chart',
  totalNotes: 0,
  chart: createEmptyJSON('bms'),
};

const play0 = () => ({ perfect: 0, great: 0, good: 0, bad: 0, poor: 0 });

function createSceneSession(options: ConstructorParameters<typeof PlaySession>[0] = {}) {
  const play = new PlaySession(options);
  const session = new PlaySceneSession(play, { chart: CHART, playOptions: DEFAULT_PLAY_OPTIONS });
  return { play, session };
}

describe('PlaySceneSession', () => {
  test("a frame carries the play's state and the play itself for the shared playfield", () => {
    const { play, session } = createSceneSession({ initialHiSpeed: 3 });
    const frame = session.frame(100);
    expect(frame.playfield).toBe(play);
    expect(frame.state).toBe(play.playState);
    expect(frame.state.view.hiSpeed.player).toBe(3);
    expect(frame.chart).toBe(CHART);
    expect(frame.playOptions).toBe(DEFAULT_PLAY_OPTIONS);
    // Nothing shows before the play is shown (`start`, or a load while on stage).
    expect(frame.shown).toBe(false);
    expect(frame.autoPlay).toBe(false);
    expect(frame.replay).toBe(false);
  });

  test('shows the player’s volumes, sets one a view asks for, and says whether the play may better the record', () => {
    const volumes = { read: () => ({ master: 1, key: 0.5, bgm: 0.5 }), set: vi.fn() };
    const facts = { chart: CHART, playOptions: DEFAULT_PLAY_OPTIONS };
    const session = new PlaySceneSession(new PlaySession(), { ...facts, volumes });
    expect(session.frame(0)).toMatchObject({ volumes: volumes.read(), savesScore: true });
    session.dispatch({ type: 'set-volume', channel: 'key', value: 0.75 });
    expect(volumes.set.mock.calls).toEqual([['key', 0.75]]);
    expect(new PlaySceneSession(new PlaySession(), { ...facts, savesScore: false }).frame(0).savesScore).toBe(false);
  });

  test('hands each moment the play raised to one frame, in the view’s words', () => {
    const { session } = createSceneSession();
    session.queueEvent({ kind: 'scene-start', at: 5 });
    session.queueEvent({ kind: 'gauge', previous: 20, next: 22, at: 8 });
    session.queueEvent({ kind: 'lane-command', command: { kind: 'press-lane', channel: '11' }, at: 9 });
    expect(session.frame(10).events).toEqual([
      { kind: 'scene-start', atMs: 5 },
      { kind: 'gauge', previous: 20, next: 22, atMs: 8 },
      { kind: 'lane', channel: '11', action: 'press', atMs: 9 },
    ]);
    expect(session.frame(20).events).toEqual([]);
  });

  test('hands immutable score targets from the host to the frame', () => {
    const targets = { bestEXScore: 120, targetEXScore: 144 };
    const play = new PlaySession();
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      scoreTargets: targets,
    });
    expect(session.frame(10).scoreTargets).toBe(targets);
  });

  test('paces by the replay of the best score once it is read, and only when it is the best score’s', async () => {
    const replay = {} as never;
    const timeline = { judgments: [{ exScore: 2, counts: { ...play0(), perfect: 1, emptyPoor: 0 } }], noteCount: 0 };
    const built = vi.spyOn(ghostTimeline, 'buildGhostTimeline').mockReturnValue(timeline as never);
    const sessionOf = (bestEXScore: number) =>
      new PlaySceneSession(new PlaySession(), {
        chart: CHART,
        playOptions: DEFAULT_PLAY_OPTIONS,
        scoreTargets: { bestEXScore, targetEXScore: 144 },
        bestScoreReplay: { kind: 'own-best', load: async () => replay },
      });
    const session = sessionOf(2);
    expect(session.frame(10).scoreTargets).toEqual({ bestEXScore: 2, targetEXScore: 144 });
    await vi.waitFor(() =>
      expect(session.frame(20).scoreTargets).toEqual({ bestEXScore: 2, targetEXScore: 144, bestPaceEXScore: 0 }),
    );
    const other = sessionOf(120);
    await vi.waitFor(() => expect(built).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(other.frame(20).scoreTargets).toEqual({ bestEXScore: 120, targetEXScore: 144 });
    built.mockRestore();
  });

  test('a result carries the options as the play left them and the target it paced against', () => {
    const { session } = createSceneSession();
    const result = { maxCombo: 3 } as unknown as PlayResult;
    // A play that never drew a frame has the options it started with, and no target.
    expect(session.completeResult(result)).toEqual({ maxCombo: 3, playOptions: DEFAULT_PLAY_OPTIONS });

    const paced = new PlaySceneSession(new PlaySession(), {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      scoreTargets: { targetEXScore: 144, targetLabel: 'RIVAL' },
    });
    paced.dispatch({ type: 'display-options', values: { laneBrightness: 30 } });
    const { playOptions } = paced.frame(10);
    expect(playOptions.laneBrightness).toBe(30);
    expect(paced.completeResult(result)).toEqual({
      maxCombo: 3,
      playOptions,
      target: { exScore: 144, name: 'RIVAL' },
    });
  });

  test('a view that shows the ghost draws the playfield it presents, brought to the frame’s second', () => {
    const play = new PlaySession();
    const second = { state: { gauge: 80 }, name: 'Rival One' } as never;
    const presented = { presented: true } as never;
    const ghost = { drawsOnPlayfield: true, second, update: vi.fn(), present: vi.fn(() => presented) };
    play.ghost = ghost;
    let shows = false;
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      showsGhost: () => shows,
    });
    // Another family's view has no field for it: the play draws as it is, and the ghost stands still.
    const alone = session.frame(0);
    expect(alone.playfield).toBe(play);
    expect(alone.second).toBeUndefined();
    expect(ghost.update).not.toHaveBeenCalled();
    shows = true;
    const frame = session.frame(10);
    expect(frame.playfield).toBe(presented);
    expect(frame.second).toBe(second);
    expect(play.secondPlayer).toBeUndefined();
    expect(ghost.present).toHaveBeenCalledWith(play);
    expect(ghost.update).toHaveBeenCalledWith(expect.any(Number), expect.any(Number));
  });

  test('a pacemaker ghost runs on any view and stands as the frame’s target, the field drawn only where it shows', () => {
    const play = new PlaySession();
    const pacemaker = { targetEXScore: 300, targetPaceEXScore: 12, targetLabel: 'GHOST' };
    const ghost = {
      drawsOnPlayfield: false,
      update: vi.fn(),
      present: vi.fn(() => ({ presented: true }) as never),
      scoreTarget: vi.fn(() => pacemaker),
    };
    play.ghost = ghost;
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      scoreTargets: { bestEXScore: 120, targetEXScore: 144 },
      showsGhost: () => false,
    });
    const frame = session.frame(0);
    expect(ghost.update).toHaveBeenCalled();
    expect(frame.playfield).toBe(play);
    expect(frame.scoreTargets).toEqual({ bestEXScore: 120, ...pacemaker });
    expect(ghost.scoreTarget).toHaveBeenCalledWith(play.score);
  });

  test('resolveFrameScoreTargets keeps the host’s targets without a pacemaker', () => {
    const host = { bestEXScore: 1 };
    expect(resolveFrameScoreTargets(host, undefined, play0())).toBe(host);
    expect(resolveFrameScoreTargets(host, {}, play0())).toBe(host);
    expect(
      resolveFrameScoreTargets(
        undefined,
        { scoreTarget: () => ({ targetEXScore: 4, targetPaceEXScore: 2, targetLabel: 'X' }) },
        play0(),
      ),
    ).toEqual({ targetEXScore: 4, targetPaceEXScore: 2, targetLabel: 'X' });
  });

  test('resolveFixedScoreTargets names the picked target unless the host names one', () => {
    // 1000 notes: AAA is 1778, and the next rank above a best of 1800 is AAA+ at 1852.
    expect(resolveFixedScoreTargets({ bestEXScore: 1800 }, 'RATE_AAA', 1000)).toEqual({
      bestEXScore: 1800,
      targetEXScore: 1778,
      targetLabel: 'RANK AAA',
    });
    expect(resolveFixedScoreTargets({ bestEXScore: 1800 }, 'RANK_NEXT', 1000)).toMatchObject({
      targetEXScore: 1852,
      targetLabel: 'NEXT RANK',
    });
    expect(resolveFixedScoreTargets(undefined, 'MAX', 1000)).toEqual({ targetEXScore: 2000, targetLabel: 'MAX' });
    // A host's own target stays, and a chart without notes has none.
    const host = { targetEXScore: 5, targetLabel: 'HOST' };
    expect(resolveFixedScoreTargets(host, 'MAX', 1000)).toBe(host);
    const empty = { bestEXScore: 0 };
    expect(resolveFixedScoreTargets(empty, 'MAX', 0)).toBe(empty);
    // A score rate takes its rate; a ranking target shows once its score is known.
    expect(resolveFixedScoreTargets(undefined, 'SCORE_RATE', 1000, { rate: 85.5 })).toEqual({
      targetEXScore: 1710,
      targetLabel: 'SCORE RATE 85.5%',
    });
    expect(resolveFixedScoreTargets(empty, 'IR_RANK_1', 1000)).toBe(empty);
    expect(resolveFixedScoreTargets(empty, 'IR_RANK_1', 1000, { rankingEXScore: 1987 })).toEqual({
      bestEXScore: 0,
      targetEXScore: 1987,
      targetLabel: 'IR RANK 1',
    });
  });

  test('a ranking target asks the host once and shows from when its score arrives', async () => {
    const play = new PlaySession();
    play.score.total = 1000;
    const rankingTarget = vi.fn(async () => 1987);
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: { ...DEFAULT_PLAY_OPTIONS, scoreTarget: 'IR_RANK_5' },
      rankingTarget,
    });
    expect(session.frame(10).scoreTargets).toBeUndefined();
    expect(rankingTarget).toHaveBeenCalledWith({ board: 'ranking', kind: 'RANK', value: 5, label: 'IR RANK 5' });
    await Promise.resolve();
    expect(session.frame(20).scoreTargets).toEqual({ targetEXScore: 1987, targetLabel: 'IR RANK 5' });
    session.frame(30);
    expect(rankingTarget).toHaveBeenCalledTimes(1);
    // A ranking with no score for it, or no host to ask, leaves the target out.
    const none = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: { ...DEFAULT_PLAY_OPTIONS, scoreTarget: 'IR_NEXT_1' },
      rankingTarget: async () => undefined,
    });
    none.frame(10);
    await Promise.resolve();
    expect(none.frame(20).scoreTargets).toBeUndefined();
  });

  test('a running play follows its display options at once, and no other option', () => {
    const { session } = createSceneSession();
    expect(session.frame(0).playOptions.judgeDisplay).toBe('SKIN');
    session.dispatch({ type: 'display-options', values: { judgeDisplay: 'OFF', laneBrightness: 30, lr2Tornado: 50 } });
    expect(session.frame(1).playOptions).toMatchObject({ judgeDisplay: 'OFF', laneBrightness: 30, lr2Tornado: 50 });
    // What shapes the chart or the judgment stays as the play started, even when it is handed over.
    session.dispatch({ type: 'display-options', values: { random1P: 'MIRROR', lr2Gambol: 2, showJudgeArea: true } });
    const options = session.frame(2).playOptions;
    expect(options.showJudgeArea).toBe(true);
    expect(options.random1P).toBe(DEFAULT_PLAY_OPTIONS.random1P);
    expect(options.lr2Gambol).toBe(0);
    // The options the play started with are not written to.
    expect(DEFAULT_PLAY_OPTIONS.judgeDisplay).toBe('SKIN');
  });

  test('reports the load progress while the play loads', () => {
    const { play, session } = createSceneSession();
    play.assetsLoading = true;
    play.loadProgress = 0.5;
    const frame = session.frame(0);
    expect(frame.stage).toBe('loading');
    expect(frame.progress).toBe(0.5);
  });

  test('takes the hi-speed and cover intents through the play state', () => {
    const onHiSpeedChange = vi.fn();
    const { play, session } = createSceneSession({ initialHiSpeed: 2, onHiSpeedChange });
    session.dispatch({ type: 'hi-speed', command: { type: 'hi-speed-step', delta: 0.5 } });
    expect(play.getHiSpeed()).toBe(2.5);
    expect(onHiSpeedChange).toHaveBeenCalledWith(2.5);
    session.dispatch({ type: 'hi-speed', command: { type: 'hi-speed-step', delta: 0 } });
    expect(onHiSpeedChange).toHaveBeenCalledTimes(1);
  });

  test('a quit intent leaves the play as Escape does', () => {
    const onExit = vi.fn();
    const { session } = createSceneSession({ onExit });
    session.dispatch({ type: 'quit' });
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  test('a quit on an LR2 view fades out on timer 2 alone and leaves after #FADEOUT, without timer 3', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    try {
      const onExit = vi.fn();
      const moments: string[] = [];
      // A fake view with the stock LR2 play skin's ending: `#FADEOUT,550`, `#CLOSE,2050`.
      const play = new PlaySession(
        { onExit },
        {
          timing: () => ({ loadEndOffsetMs: 0, playStartOffsetMs: 0, fadeOutMs: 550, closeMs: 2050 }),
          moment: (moment) => moments.push(moment.kind),
          keyOnFadeMs: () => 100,
        },
      );
      const session = new PlaySceneSession(play, { chart: CHART, playOptions: DEFAULT_PLAY_OPTIONS });
      session.dispatch({ type: 'quit' });
      expect(moments).toEqual(['exit-fade-out']);
      vi.advanceTimersByTime(550);
      expect(onExit).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3000);
      expect(moments).toEqual(['exit-fade-out']);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  test('keys are the play’s own: the scene does not take them', () => {
    const { session } = createSceneSession();
    expect(
      session.handleKey({
        type: 'down',
        code: 'Escape',
        key: 'Escape',
        repeat: false,
        timeStamp: 0,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      }),
    ).toBe(false);
  });
});

describe("the view's touch lanes, as lane intents", () => {
  /** A play whose engine input records the commands pushed, with the 7-key lanes bound to their keys. */
  function createTouchPlay() {
    const { play, session } = createSceneSession();
    const commands: PlayerInputCommand[] = [];
    play.sharedEngineInputSignals = { pushCommand: (command: PlayerInputCommand) => commands.push(command) } as never;
    play.preparedChart = {
      laneBindings: [
        { channel: '16', inputTokens: ['Shift-Left', 'q'] },
        { channel: '11', inputTokens: ['Z'] },
        { channel: '12', inputTokens: ['S'] },
      ],
    } as never;
    return { play, session, commands };
  }
  const at = (atMs: number) => performance.timeOrigin + atMs;

  test('a press goes to the engine as the lane key does: one lane input, then the key held', () => {
    const { play, session, commands } = createTouchPlay();
    session.dispatch({ type: 'lane', channel: '11', pressed: true, atMs: 120 });
    // A lane's touch zone is an input source of its own, named by the lane's key token.
    const source = { kind: 'button', device: 'touch', label: 'z' };
    expect(commands).toEqual([
      { kind: 'lane-input', tokens: ['z'], code: 'touch', source, pressedAt: at(120), spin: null },
      {
        kind: 'kitty-state',
        pressTokens: ['z'],
        repeatTokens: [],
        releaseTokens: [],
        code: 'touch',
        source,
        pressedAt: at(120),
      },
    ]);
    expect([...play.touchLanesHeld]).toEqual(['11']);
  });

  test('a scratch tap reports no spin, so the engine does not read one off the Shift token', () => {
    const { session, commands } = createTouchPlay();
    session.dispatch({ type: 'lane', channel: '16', pressed: true, atMs: 10 });
    expect(commands[0]).toEqual({
      kind: 'lane-input',
      tokens: ['shift-left'],
      code: 'touch',
      source: { kind: 'button', device: 'touch', label: 'shift-left' },
      pressedAt: at(10),
      spin: null,
    });
  });

  test("a release lets the lane's key go, with the binding's first key", () => {
    const { play, session, commands } = createTouchPlay();
    session.dispatch({ type: 'lane', channel: '16', pressed: true, atMs: 10 });
    commands.length = 0;
    session.dispatch({ type: 'lane', channel: '16', pressed: false, atMs: 30 });
    expect(commands).toEqual([
      {
        kind: 'kitty-state',
        pressTokens: [],
        repeatTokens: [],
        releaseTokens: ['shift-left'],
        code: 'touch',
        source: { kind: 'button', device: 'touch', label: 'shift-left' },
        pressedAt: at(30),
      },
    ]);
    expect(play.touchLanesHeld.size).toBe(0);
  });

  test('a lane already held, a release of one not held, and a lane with no key change nothing', () => {
    const { session, commands } = createTouchPlay();
    session.dispatch({ type: 'lane', channel: '11', pressed: true, atMs: 10 });
    commands.length = 0;
    session.dispatch({ type: 'lane', channel: '11', pressed: true, atMs: 20 });
    session.dispatch({ type: 'lane', channel: '12', pressed: false, atMs: 20 });
    session.dispatch({ type: 'lane', channel: '19', pressed: true, atMs: 20 });
    expect(commands).toEqual([]);
  });

  test('pausing lets every held lane go before the engine pauses, and counts the lift for the view', () => {
    const { play, session, commands } = createTouchPlay();
    session.dispatch({ type: 'lane', channel: '12', pressed: true, atMs: 10 });
    session.dispatch({ type: 'lane', channel: '11', pressed: true, atMs: 11 });
    commands.length = 0;
    const before = play.touchLiftCount;
    session.dispatch({ type: 'pause' });
    // One release per lane: each touch zone is its own source.
    expect(commands.map((command) => command.kind)).toEqual(['kitty-state', 'kitty-state', 'toggle-pause']);
    expect(commands[0]).toMatchObject({ pressTokens: [], releaseTokens: ['s'], source: { label: 's' } });
    expect(commands[1]).toMatchObject({ pressTokens: [], releaseTokens: ['z'], source: { label: 'z' } });
    expect(play.touchLanesHeld.size).toBe(0);
    expect(play.touchLiftCount).toBe(before + 1);
    // Resuming lifts nothing more.
    session.dispatch({ type: 'pause' });
    expect(play.touchLiftCount).toBe(before + 1);
  });
});

describe('resolvePlayStage', () => {
  const play = { paused: false, exiting: false, chartEnded: false, assetsLoading: false, isIntroPlaying: () => false };

  test('is the pause first, then the ending, the loading, the intro and the play', () => {
    expect(resolvePlayStage({ ...play, paused: true, exiting: true })).toBe('paused');
    expect(resolvePlayStage({ ...play, exiting: true, assetsLoading: true })).toBe('ending');
    expect(resolvePlayStage({ ...play, chartEnded: true })).toBe('ending');
    expect(resolvePlayStage({ ...play, assetsLoading: true, isIntroPlaying: () => true })).toBe('loading');
    expect(resolvePlayStage({ ...play, isIntroPlaying: () => true })).toBe('intro');
    expect(resolvePlayStage(play)).toBe('playing');
  });
});

describe('stage-failure sound', () => {
  test('plays the configured stop cue once, only on failure, owned by the scene', () => {
    const play = new PlaySession();
    const playCue = vi.fn(async () => true);
    const stopOwned = vi.fn();
    const sound = { path: 'sound/playstop.wav' };
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      audio: { playCue, stopOwned },
      sounds: { playStop: sound },
    });
    session.queueEvent({ kind: 'scene-start', at: 0 });
    session.queueEvent({ kind: 'exit-fade-out', at: 100 });
    expect(playCue).not.toHaveBeenCalled();
    session.queueEvent({ kind: 'exit-close', at: 200 });
    session.queueEvent({ kind: 'exit-close', at: 201 });
    expect(playCue).toHaveBeenCalledTimes(1);
    expect(playCue).toHaveBeenCalledWith(sound, { owner: session });
    session.exit();
    expect(stopOwned).toHaveBeenCalledWith(session);
    session.dispose();
  });

  test('a theme without a stop cue stays silent', () => {
    const play = new PlaySession();
    const playCue = vi.fn(async () => true);
    const session = new PlaySceneSession(play, {
      chart: CHART,
      playOptions: DEFAULT_PLAY_OPTIONS,
      audio: { playCue, stopOwned: vi.fn() },
    });
    session.queueEvent({ kind: 'exit-close', at: 0 });
    expect(playCue).not.toHaveBeenCalled();
    expect(session.frame(0).events).toContainEqual({ kind: 'exit-close', atMs: 0 });
    session.dispose();
  });
});

test('records a hi-speed edit as no option change: the view holds it', () => {
  const { play, session } = createSceneSession({ initialHiSpeed: 2 });
  const commands: PlayerInputCommand[] = [];
  const bus = createPlayerInputSignalBus();
  play.sharedEngineInputSignals = bus;
  const push = bus.pushCommand;
  bus.pushCommand = (command) => {
    commands.push(command);
    push(command);
  };
  session.frame(0);
  session.dispatch({ type: 'hi-speed', command: { type: 'hi-speed-set', value: 3 } });
  session.frame(1);
  session.frame(2);
  expect(commands.filter((command) => command.kind === 'options')).toEqual([]);
});

test('records accepted live CONSTANT duration and fade changes', () => {
  const { play, session } = createSceneSession({ visualConstant: true, noteDurationMs: 500, constantFadeMs: 100 });
  const bus = createPlayerInputSignalBus();
  play.sharedEngineInputSignals = bus;
  const push = vi.spyOn(bus, 'pushCommand');
  session.frame(0);
  session.dispatch({ type: 'constant-visibility', durationMs: 250, fadeMs: -200 });
  expect(session.frame(1).playOptions).toMatchObject({ noteDurationMs: 250, constantFadeMs: -200 });
  expect(push).toHaveBeenCalledWith({ kind: 'options', values: { noteDurationMs: 250, constantFadeMs: -200 } });
  session.dispatch({ type: 'constant-visibility', durationMs: -1, fadeMs: 2000 });
  expect(play.options).toMatchObject({ noteDurationMs: 1, constantFadeMs: 1000 });
});

test('records LIFT heights and enabled flags even when the effective cover is zero', () => {
  const { play, session } = createSceneSession();
  play.playState = {
    ...play.playState,
    view: {
      ...play.playState.view,
      covers: [
        { side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0.1, liftOn: false },
        { side: '2P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0.1, liftOn: false },
      ],
    },
  };
  const bus = createPlayerInputSignalBus();
  play.sharedEngineInputSignals = bus;
  const push = vi.spyOn(bus, 'pushCommand');
  session.frame(0);
  session.dispatch({ type: 'cover', command: { type: 'cover-set', covers: [{ side: '1P', lift: 0, liftOn: true }] } });
  expect(session.frame(1).playOptions).toMatchObject({ lift1P: 0, liftOn1P: true, lift2P: 0.1, liftOn2P: false });
  expect(push).toHaveBeenCalledWith({ kind: 'options', values: { lift1P: 0, liftOn1P: true } });
  session.dispatch({
    type: 'cover',
    command: { type: 'cover-set', covers: [{ side: '2P', lift: 0.3, liftOn: false }] },
  });
  expect(session.frame(2).playOptions).toMatchObject({ lift2P: 0.3, liftOn2P: false });
  expect(push).toHaveBeenCalledWith({ kind: 'options', values: { lift2P: 0.3 } });
});

test('replay frames restore selected options at the playhead and after a backward seek', () => {
  const replay = {
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      options: { displayAreaInfo: 'ON', visualConstant: true, noteDurationMs: 500, constantFadeMs: 100 },
      optionChanges: [
        { timeUs: 2_000_000, values: { displayAreaInfo: 'SUDDEN_ONLY', noteDurationMs: 250, constantFadeMs: -200 } },
      ],
    },
  } as unknown as import('@be-music/player-engine/replay').BeMusicReplay;
  const { play, session } = createSceneSession({ replay });
  let seconds = 0;
  play.currentSeconds = () => seconds;
  expect(session.frame(0).playOptions.displayAreaInfo).toBe('ON');
  expect(session.frame(0).playOptions).toMatchObject({
    visualConstant: true,
    noteDurationMs: 500,
    constantFadeMs: 100,
  });
  seconds = 3;
  expect(session.frame(3).playOptions.displayAreaInfo).toBe('SUDDEN_ONLY');
  expect(session.frame(3).playOptions).toMatchObject({ noteDurationMs: 250, constantFadeMs: -200 });
  seconds = 1;
  expect(session.frame(4).playOptions.displayAreaInfo).toBe('ON');
  expect(session.frame(4).playOptions).toMatchObject({ noteDurationMs: 500, constantFadeMs: 100 });
});

test('automatic calibration restores unclamped offsets and rewinds without recalculating samples', () => {
  const replay = {
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      options: { judgeTimingAutoAdjust: 'BEATORAJA', judgeTimingMs: 500 },
      optionChanges: [{ timeUs: 2000000, values: { judgeTimingMs: 505 } }],
    },
  } as unknown as import('@be-music/player-engine/replay').BeMusicReplay;
  const { play, session } = createSceneSession({ replay });
  let seconds = 3;
  play.currentSeconds = () => seconds;
  expect(session.frame(0).playOptions).toMatchObject({ judgeTimingAutoAdjust: 'BEATORAJA', judgeTimingMs: 505 });
  seconds = 1;
  expect(session.frame(1).playOptions.judgeTimingMs).toBe(500);
});

test("an LR2 adjustment's recorded steps replay as recorded", () => {
  const replay = {
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      options: { judgeTimingAutoAdjust: 'LR2-SILENT', judgeTimingMs: 120 },
      optionChanges: [
        { timeUs: 2000000, values: { judgeTimingMs: 121 } },
        { timeUs: 4000000, values: { judgeTimingMs: 122 } },
      ],
    },
  } as unknown as import('@be-music/player-engine/replay').BeMusicReplay;
  const { play, session } = createSceneSession({ replay });
  let seconds = 3;
  play.currentSeconds = () => seconds;
  expect(session.frame(0).playOptions).toMatchObject({ judgeTimingAutoAdjust: 'LR2-SILENT', judgeTimingMs: 121 });
  seconds = 5;
  expect(session.frame(1).playOptions.judgeTimingMs).toBe(122);
  seconds = 0;
  expect(session.frame(2).playOptions.judgeTimingMs).toBe(120);
});
