import { createEmptyJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import { resolvePlayChart } from '@be-music/player-engine';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type SystemSoundSet } from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { SceneViewTiming } from '../../view/types.ts';
import type { SessionKeyEvent } from '../session-scene.ts';
import { DecideSession, resolveDecideKeyAction, type DecideAudio } from './decide-session.ts';
import { resolveControlActions } from '../controls/control-actions.ts';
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
  totalNotes: 0,
  chart: createEmptyJSON('bms'),
};

const JINGLE = { bytes: new Uint8Array([1, 2, 3]) };

function createAudio() {
  return {
    playJingle: vi.fn<DecideAudio['playJingle']>(async () => true),
    stopOwned: vi.fn<DecideAudio['stopOwned']>(),
  } satisfies DecideAudio;
}

function key(key: string, overrides: Partial<SessionKeyEvent> = {}): SessionKeyEvent {
  return {
    type: 'down',
    code: key,
    key,
    repeat: false,
    timeStamp: 0,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...overrides,
  };
}

function createSession(
  options: {
    timing?: Partial<SceneViewTiming>;
    sounds?: SystemSoundSet;
    progress?: () => number | undefined;
    chartSounds?: ChartSystemSoundLoads;
  } = {},
) {
  const audio = createAudio();
  const on = { continue: vi.fn<() => void>(), cancel: vi.fn<() => void>() };
  const session = new DecideSession({
    chart: CHART,
    sounds: options.sounds ?? {},
    audio,
    timing: { inputDelayMs: 0, fadeOutMs: 0, ...options.timing },
    ...(options.progress !== undefined ? { progress: options.progress } : {}),
    ...(options.chartSounds !== undefined ? { chartSounds: options.chartSounds } : {}),
    on,
  });
  return { session, audio, on };
}

describe('the settings of a skin’s own controls', () => {
  it('shows the player’s volumes and whether the play may better the record, and sets a volume a view asks for', () => {
    const volumes = { read: () => ({ master: 1, key: 0.5, bgm: 0.5 }), set: vi.fn() };
    const session = new DecideSession({
      chart: CHART,
      sounds: {},
      audio: createAudio(),
      timing: { inputDelayMs: 0, fadeOutMs: 0 },
      volumes,
      savesScore: false,
      on: { continue: vi.fn(), cancel: vi.fn() },
    });
    session.enter(0);
    expect(session.frame(0)).toMatchObject({ volumes: volumes.read(), savesScore: false });
    session.dispatch({ type: 'set-volume', channel: 'bgm', value: 0.75 });
    expect(volumes.set.mock.calls).toEqual([['bgm', 0.75]]);
  });
});

describe('resolveDecideKeyAction', () => {
  it('continues on Enter and Space', () => {
    expect(resolveDecideKeyAction({ code: 'Enter', repeat: false })).toBe('continue');
    expect(resolveDecideKeyAction({ code: 'Space', repeat: false })).toBe('continue');
  });

  it('cancels on Escape', () => {
    expect(resolveDecideKeyAction({ code: 'Escape', repeat: false })).toBe('cancel');
  });

  it('reads the player’s keys for them', () => {
    const actions = resolveControlActions('lr2', { 'decide.continue': ['KeyQ'] });
    expect(resolveDecideKeyAction({ code: 'KeyQ', repeat: false }, actions)).toBe('continue');
    expect(resolveDecideKeyAction({ code: 'Enter', repeat: false }, actions)).toBeUndefined();
  });

  it('ignores other keys and auto-repeats', () => {
    expect(resolveDecideKeyAction({ code: 'KeyA', repeat: false })).toBeUndefined();
    expect(resolveDecideKeyAction({ code: 'Enter', repeat: true })).toBeUndefined();
    expect(resolveDecideKeyAction({ code: 'Escape', repeat: true })).toBeUndefined();
  });
});

describe('DecideSession', () => {
  it('draws the chart and the options from the entry, and reads the load progress every frame', () => {
    let loaded: number | undefined;
    const { session } = createSession({ timing: { inputDelayMs: 500 }, progress: () => loaded });
    session.enter(1000);
    expect(session.frame(1000)).toEqual({
      clock: { nowMs: 1000, enteredAtMs: 1000 },
      chart: CHART,
      playChart: session.resolved.chart,
      playOptions: DEFAULT_PLAY_OPTIONS,
      inputOpenAtMs: 1500,
    });
    loaded = 0.25;
    expect(session.frame(1100).progress).toBe(0.25);
    loaded = 3;
    expect(session.frame(1200).progress).toBe(1);
  });

  it('moves on to the play by itself once the auto advance is up', () => {
    const { session, on } = createSession({ timing: { autoAdvanceMs: 2000 } });
    session.enter(1000);
    session.frame(2999);
    expect(on.continue).not.toHaveBeenCalled();
    expect(session.frame(3000).leaving).toEqual({ to: 'play', atMs: 3000 });
    session.frame(3016);
    expect(on.continue).toHaveBeenCalledTimes(1);
    expect(on.cancel).not.toHaveBeenCalled();
  });

  it('continues at the first frame when the skin has no time to show', () => {
    const { session, on } = createSession({ timing: { autoAdvanceMs: 0 } });
    session.enter(0);
    session.frame(0);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('waits for the player without an auto advance', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.frame(60_000);
    expect(on.continue).not.toHaveBeenCalled();
    expect(session.handleKey(key('Enter', { timeStamp: 60_001 }))).toBe(true);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('continues on Enter, Space or a click only once input is open', () => {
    const { session, on } = createSession({ timing: { inputDelayMs: 500 } });
    session.enter(1000);
    session.frame(1000);
    expect(session.handleKey(key('Enter', { timeStamp: 1499 }))).toBe(true);
    session.dispatch({ type: 'continue' });
    expect(on.continue).not.toHaveBeenCalled();
    session.frame(1500);
    session.dispatch({ type: 'continue' });
    expect(on.continue).toHaveBeenCalledTimes(1);
    expect(session.handleKey(key('Space', { timeStamp: 1600 }))).toBe(true);
    expect(on.continue).toHaveBeenCalledTimes(1);
  });

  it('backs out on Escape before input opens, and only once', () => {
    const { session, on } = createSession({ timing: { inputDelayMs: 500, autoAdvanceMs: 800 } });
    session.enter(0);
    session.frame(0);
    expect(session.handleKey(key('Escape', { timeStamp: 10 }))).toBe(true);
    expect(on.cancel).toHaveBeenCalledTimes(1);
    session.handleKey(key('Enter', { timeStamp: 600 }));
    session.frame(1000);
    expect(on.cancel).toHaveBeenCalledTimes(1);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('holds Escape back until input opens when the skin holds every key back', () => {
    const { session, on } = createSession({ timing: { inputDelayMs: 500, escapeWaitsForInput: true } });
    session.enter(0);
    session.frame(0);
    session.handleKey(key('Escape', { timeStamp: 499 }));
    session.dispatch({ type: 'cancel' });
    session.frame(499);
    expect(on.cancel).not.toHaveBeenCalled();
    session.handleKey(key('Escape', { timeStamp: 500 }));
    expect(on.cancel).toHaveBeenCalledTimes(1);
  });

  it("shows how much of the auto advance has gone by while the host reports no progress, the host's once it does", () => {
    let loaded: number | undefined;
    const { session } = createSession({ timing: { autoAdvanceMs: 2000 }, progress: () => loaded });
    session.enter(1000);
    expect(session.frame(1000).progress).toBe(0);
    expect(session.frame(1500).progress).toBe(0.25);
    loaded = 0.9;
    expect(session.frame(1600).progress).toBe(0.9);
    loaded = undefined;
    expect(session.frame(2999).progress).toBeCloseTo(0.9995);
    expect(session.frame(3000).progress).toBe(1);
  });

  it('shows no progress without the host reporting one or an auto advance', () => {
    const { session } = createSession({ timing: { autoAdvanceMs: 0 } });
    session.enter(0);
    expect(session.frame(0)).not.toHaveProperty('progress');
    const { session: waiting } = createSession();
    waiting.enter(0);
    expect(waiting.frame(5000)).not.toHaveProperty('progress');
  });

  it('leaves keys it does not use, key releases and auto-repeats to the page', () => {
    const { session, on } = createSession();
    session.enter(0);
    expect(session.handleKey(key('a'))).toBe(false);
    expect(session.handleKey(key('Enter', { type: 'up' }))).toBe(false);
    expect(session.handleKey(key('Enter', { repeat: true }))).toBe(false);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('fades out before it says where it goes', () => {
    const { session, on } = createSession({ timing: { fadeOutMs: 500 } });
    session.enter(0);
    session.frame(0);
    session.handleKey(key('Escape', { timeStamp: 100 }));
    expect(on.cancel).not.toHaveBeenCalled();
    expect(session.frame(599).leaving).toEqual({ to: 'select', atMs: 100 });
    // A later Enter does not turn the screen around.
    session.handleKey(key('Enter', { timeStamp: 300 }));
    session.frame(600);
    expect(on.cancel).toHaveBeenCalledTimes(1);
    expect(on.continue).not.toHaveBeenCalled();
  });

  it('plays the decide jingle as its own and stops it on exit and dispose', () => {
    const { session, audio } = createSession({ sounds: { decideBGM: JINGLE, decide: { path: 'decide.wav' } } });
    session.enter(0);
    expect(audio.playJingle).toHaveBeenCalledTimes(1);
    expect(audio.playJingle).toHaveBeenCalledWith(JINGLE, { owner: session });
    session.exit();
    expect(audio.stopOwned).toHaveBeenCalledWith(session);
    session.enter(100);
    expect(audio.playJingle).toHaveBeenCalledTimes(2);
    session.dispose();
    expect(audio.stopOwned).toHaveBeenCalledTimes(2);
  });

  it("plays the chart's decide sound in place of the jingle, or with it under MIX", async () => {
    const chart = { bytes: new Uint8Array([9]), path: 'kb.wav' };
    const exclusive = createSession({
      sounds: { decideBGM: JINGLE },
      chartSounds: { decide: Promise.resolve(chart), mix: false },
    });
    exclusive.session.enter(0);
    await Promise.resolve();
    expect(exclusive.audio.playJingle.mock.calls).toEqual([[chart, { owner: exclusive.session }]]);

    const mixed = createSession({
      sounds: { decideBGM: JINGLE },
      chartSounds: { decide: Promise.resolve(chart), mix: true },
    });
    mixed.session.enter(0);
    await Promise.resolve();
    expect(mixed.audio.playJingle.mock.calls.map(([sound]) => sound)).toEqual([JINGLE, chart]);

    // A sound read after the screen left does not play.
    const left = createSession({ chartSounds: { decide: Promise.resolve(chart), mix: false } });
    left.session.enter(0);
    left.session.exit();
    await Promise.resolve();
    expect(left.audio.playJingle).not.toHaveBeenCalled();
  });

  it('plays no jingle without one', () => {
    const { session, audio } = createSession({ sounds: { decide: { path: 'decide.wav' } } });
    session.enter(0);
    expect(audio.playJingle).not.toHaveBeenCalled();
  });

  it('starts over on a new entry', () => {
    const { session, on } = createSession({ timing: { autoAdvanceMs: 1000 } });
    session.enter(0);
    session.frame(1000);
    expect(on.continue).toHaveBeenCalledTimes(1);
    session.exit();
    session.handleKey(key('Escape'));
    expect(on.cancel).not.toHaveBeenCalled();
    session.enter(5000);
    expect(session.frame(5000)).not.toHaveProperty('leaving');
    session.frame(6000);
    expect(on.continue).toHaveBeenCalledTimes(2);
  });

  it('carries the course and the play options it was given', () => {
    const playOptions = { ...DEFAULT_PLAY_OPTIONS, autoPlay: true };
    const course = { title: 'Course', kind: 'grade' } as never;
    const session = new DecideSession({
      chart: CHART,
      course,
      playOptions,
      sounds: {},
      audio: createAudio(),
      timing: { inputDelayMs: 0, fadeOutMs: 0 },
      on: { continue: () => undefined, cancel: () => undefined },
    });
    session.enter(0);
    const frame = session.frame(0);
    expect(frame.course).toBe(course);
    expect(frame.playOptions).toBe(playOptions);
  });

  it('shows the draws the host made before the screen, drawing none of its own', () => {
    const chart = parseChart(['#RANDOM 2', '#IF 2', '#00112:01', '#ENDIF', '#ENDRANDOM'].join('\n'), 'bms');
    const resolved = resolvePlayChart(chart, { random: () => 0.9 });
    const random = vi.fn(() => 0);
    const session = new DecideSession({
      chart: { ...CHART, chart },
      sounds: {},
      audio: createAudio(),
      timing: { inputDelayMs: 0, fadeOutMs: 0 },
      random,
      resolved,
      on: { continue: () => undefined, cancel: () => undefined },
    });
    expect(session.resolved).toBe(resolved);
    session.enter(0);
    expect(session.frame(0).playChart).toBe(resolved.chart);
    expect(random).not.toHaveBeenCalled();
  });

  it('shows the #DEFAULT content of a #CONDITIONAL chart and keeps every branch for the play', () => {
    const chart = parseChart(
      [
        '#RANDOM 2',
        '#IF 1',
        '#00111:01',
        '#ENDIF',
        '#IF 2',
        '#00112:01',
        '#ENDIF',
        '#ENDRANDOM',
        '#CONDITIONAL 2',
        '#WHEN COMBO>=1',
        '#00213:01',
        '#DEFAULT',
        '#00214:01',
        '#ENDCONDITIONAL',
      ].join('\n'),
      'bms',
    );
    const random = vi.fn(() => 0.9);
    const session = new DecideSession({
      chart: { ...CHART, chart },
      sounds: {},
      audio: createAudio(),
      timing: { inputDelayMs: 0, fadeOutMs: 0 },
      random,
      on: { continue: () => undefined, cancel: () => undefined },
    });
    const channels = (json: typeof chart | undefined) => json?.events.map((event) => event.channel);
    expect(channels(session.resolved.chart)).toEqual(['12', '14']);
    // Every branch, on the `#RANDOM` branch the screen drew.
    expect(session.resolved.conditionalChart?.prepared?.conditionalBlocks).toHaveLength(1);
    expect(channels(session.resolved.conditionalChart)).toEqual(['12', '13', '14']);
    expect(random).toHaveBeenCalledTimes(1);
    session.enter(0);
    expect(session.frame(0).playChart).toBe(session.resolved.chart);
  });

  it("draws the chart's #RANDOM branches once, for the screen and the play alike", () => {
    const chart = parseChart(
      ['#RANDOM 2', '#IF 1', '#00111:01', '#ENDIF', '#IF 2', '#00112:01', '#ENDIF', '#ENDRANDOM'].join('\n'),
      'bms',
    );
    for (const [roll, value, channel] of [
      [0, 1, '11'],
      [0.9, 2, '12'],
    ] as const) {
      const random = vi.fn(() => roll);
      const session = new DecideSession({
        chart: { ...CHART, chart },
        sounds: {},
        audio: createAudio(),
        timing: { inputDelayMs: 0, fadeOutMs: 0 },
        random,
        on: { continue: () => undefined, cancel: () => undefined },
      });
      expect(session.resolved.randomDraws).toEqual([{ command: 'RANDOM', range: 2, value }]);
      expect(session.resolved.chart.events.map((event) => event.channel)).toEqual([channel]);
      session.enter(0);
      expect(session.frame(0).playChart).toBe(session.resolved.chart);
      session.exit();
      session.enter(100);
      expect(session.frame(100).playChart).toBe(session.resolved.chart);
      expect(random).toHaveBeenCalledTimes(1);
    }
  });
});

describe('the decide screen’s lane keys and START + SELECT', () => {
  it('continues on LR2’s any key and beatoraja’s keys 1 / 3 / 5 / 7', () => {
    expect(resolveDecideKeyAction({ code: 'KeyS', buttons: ['1P-key2'], repeat: false })).toBe('continue');
    const beatoraja = resolveControlActions('beatoraja');
    expect(resolveDecideKeyAction({ code: 'KeyX', buttons: ['1P-key3'], repeat: false }, beatoraja)).toBe('continue');
    expect(resolveDecideKeyAction({ code: 'KeyS', buttons: ['1P-key2'], repeat: false }, beatoraja)).toBeUndefined();
  });

  it('backs out on START and SELECT held together', () => {
    const { session, on } = createSession();
    session.enter(0);
    expect(session.handleKey(key('KeyQ', { timeStamp: 10 }))).toBe(false);
    expect(session.handleKey(key('KeyW', { timeStamp: 20 }))).toBe(true);
    expect(on.cancel).toHaveBeenCalledTimes(1);
  });

  it('does not back out on SELECT alone once START was let go as the window lost focus', () => {
    const { session, on } = createSession();
    session.enter(0);
    session.handleKey(key('KeyQ', { timeStamp: 10 }));
    session.releaseKeys();
    expect(session.handleKey(key('KeyW', { timeStamp: 20 }))).toBe(false);
    expect(on.cancel).not.toHaveBeenCalled();
  });
});
