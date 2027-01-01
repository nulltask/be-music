import type { CourseDefinition } from '@be-music/player-engine/course';
import type { BestRecord } from '@be-music/player-engine/records';
import {
  DEFAULT_PLAY_OPTIONS,
  SCOREBOARD_SORT_LIMIT,
  libraryEntryKey,
  type LibraryChart,
  type SystemSound,
  type SystemSoundSet,
  type SystemSoundSlot,
} from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../../runtime/audio-analysis.ts';
import type { SelectFrame, SelectIntent, SelectRecords } from '../../view/types.ts';
import type { GamepadMenuButton } from '../../runtime/gamepad-menu.ts';
import { gamepadSessionKeyEvent, type SessionKeyEvent } from '../session-scene.ts';
import { SELECT_POLICIES } from './select-policy.ts';
import {
  chartsAround,
  PANEL_HOLD_MS,
  RANKING_HOLD_MS,
  REPLAY_HOLD_MS,
  SelectSession,
  type ScoreboardSortRequest,
  type SelectSessionEvents,
  type SelectSessionOptions,
} from './select-session.ts';
import { makeChart, makeCollection, makeCourse, makeCourseFolder } from './test-support.ts';

const SLOTS: readonly SystemSoundSlot[] = [
  'selectBGM',
  'decideBGM',
  'cursor',
  'decide',
  'cancel',
  'folderOpen',
  'folderClose',
  'optionOpen',
  'optionClose',
  'optionChange',
];

/** A sound set with a sound of its own in every slot the select screen plays. */
const SOUNDS: SystemSoundSet = Object.fromEntries(
  SLOTS.map((slot, index) => [slot, { bytes: new Uint8Array([index]) }]),
) as SystemSoundSet;

/** The slot a sound of {@link SOUNDS} fills. */
function slotOf(sound: SystemSound | string | undefined): string {
  if (typeof sound === 'string') return sound;
  return SLOTS.find((slot) => SOUNDS[slot] === sound) ?? 'unknown';
}

/** An audio service that records what the session asks of it. */
function createAudio() {
  return {
    playBGM: vi.fn(async (..._args: unknown[]) => true),
    stopBGM: vi.fn(),
    playCue: vi.fn(async (..._args: unknown[]) => true),
    playJingle: vi.fn(async (..._args: unknown[]) => true),
    stopOwned: vi.fn(),
    resume: vi.fn(),
    preview: { focus: vi.fn(), playWindow: vi.fn(), prepareWindows: vi.fn(), stop: vi.fn(), playing: false },
    analyzer: { sample: () => SILENT_AUDIO },
  };
}

/** Two chart folders (`other`, `pack`) and a course folder, listed in that order at the root. */
function makeLibrary(files: Readonly<Record<string, Uint8Array>> = {}) {
  return makeCollection(
    [
      makeChart('a', 'pack', { playLevel: 3 }),
      makeChart('b', 'pack', { playLevel: 1 }),
      makeChart('c', 'pack', { playLevel: 2 }),
      makeChart('x', 'other'),
    ],
    [makeCourseFolder('courses', [makeCourse('one'), makeCourse('two'), makeCourse('missing', { playable: false })])],
    files,
  );
}

type Started = { entry: string; autoPlay: boolean };

/** A session over `makeLibrary()` (unless given another), entered at 0 on a clock the test moves. */
function createSession(
  options: Partial<Omit<SelectSessionOptions, 'on' | 'audio'>> & { on?: Partial<SelectSessionEvents> } = {},
) {
  const audio = createAudio();
  const started: Started[] = [];
  let clock = 0;
  const { on, ...rest } = options;
  const session = new SelectSession({
    library: makeLibrary(),
    sounds: SOUNDS,
    now: () => clock,
    ...rest,
    audio,
    on: {
      start: (entry, { autoPlay }) => {
        started.push({
          entry: entry.kind === 'chart' ? entry.chart.title : entry.course.definition.name,
          autoPlay,
        });
      },
      ...on,
    },
  });
  session.enter(0);
  let last: SelectFrame = session.frame(0);
  const advance = (ms: number): SelectFrame => {
    clock += ms;
    last = session.frame(clock);
    return last;
  };
  const key = (code: string, value = code): boolean => session.handleKey(keyEvent(code, value, clock));
  const intent = (value: SelectIntent): void => session.dispatch(value);
  const cues = (): string[] => audio.playCue.mock.calls.map(([sound]) => slotOf(sound as SystemSound));
  return { session, audio, started, advance, key, intent, cues, frame: () => last };
}

function keyEvent(code: string, key: string, timeStamp: number): SessionKeyEvent {
  return {
    type: 'down',
    code,
    key,
    repeat: false,
    timeStamp,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
  };
}

/** The bar under the cursor of `frame`: a chart's title, a folder's label or a course's name. */
function focusedTitle(frame: SelectFrame): string | undefined {
  const entry = frame.entries[frame.cursor];
  if (entry === undefined) return undefined;
  if (entry.kind === 'chart') return entry.chart.title;
  return entry.kind === 'folder' ? entry.folder.label : entry.course.definition.name;
}

function titles(frame: SelectFrame): string[] {
  return frame.entries.map((entry) =>
    entry.kind === 'chart' ? entry.chart.title : entry.kind === 'folder' ? entry.folder.label : entry.course.id,
  );
}

describe('SelectSession browsing', () => {
  it('opens a library of one chart folder, and a saved position otherwise', () => {
    const one = createSession({ library: makeCollection([makeChart('a', 'pack'), makeChart('b', 'pack')]) });
    expect(one.frame().browse.path.map((folder) => folder.label)).toEqual(['pack']);
    const saved = createSession({ browse: { folderPath: ['courses'], cursors: [2, 1] } });
    expect(focusedTitle(saved.frame())).toBe('two');
  });

  it('moves, opens and backs out with the keys, sliding the list and playing the cues', () => {
    const { key, advance, cues } = createSession();
    expect(key('ArrowDown')).toBe(true);
    let frame = advance(10);
    expect(focusedTitle(frame)).toBe('pack');
    expect(frame.events).toEqual([{ kind: 'browse', event: { kind: 'cursor', from: 0, to: 1, delta: 1 }, atMs: 0 }]);
    key('Enter');
    frame = advance(10);
    expect(frame.browse.path.map((folder) => folder.label)).toEqual(['pack']);
    expect(frame.events.map((event) => event.kind === 'browse' && event.event.kind)).toEqual(['folder-opened']);
    key('Escape');
    frame = advance(10);
    expect(focusedTitle(frame)).toBe('pack');
    // The cursor cue plays with every slide of the list, a folder opened or closed included.
    expect(cues()).toEqual(['cursor', 'cursor', 'folderOpen', 'cursor', 'folderClose']);
    // At the root there is nothing to back out of: the key stays the page's, and nothing plays.
    expect(key('Escape')).toBe(false);
    expect(advance(10).events).toEqual([]);
    expect(cues()).toHaveLength(5);
  });

  it('slides a list of one bar on a step, with the cursor staying on it', () => {
    const { key, intent, advance, cues } = createSession({ library: makeCollection([makeChart('a', 'pack')]) });
    key('ArrowUp');
    intent({ type: 'browse', command: { type: 'move', delta: 1 } });
    const frame = advance(10);
    expect(frame.events.map((event) => event.kind === 'browse' && event.event)).toEqual([
      { kind: 'cursor', from: 0, to: 0, delta: -1 },
      { kind: 'cursor', from: 0, to: 0, delta: 1 },
    ]);
    expect(cues()).toEqual(['cursor', 'cursor']);
  });

  it('jumps to a clicked bar and takes it, as a click on a bar does', () => {
    const { intent, advance } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    intent({ type: 'browse', command: { type: 'jump', index: 2 } });
    expect(focusedTitle(advance(10))).toBe('c');
    const { intent: intentAtRoot, advance: advanceAtRoot } = createSession();
    intentAtRoot({ type: 'browse', command: { type: 'jump', index: 1 } });
    intentAtRoot({ type: 'activate' });
    expect(advanceAtRoot(10).browse.path.map((folder) => folder.label)).toEqual(['pack']);
  });

  it('leaves the screen at the root, with the cancel cue, under a policy that leaves', () => {
    const exit = vi.fn();
    const { key, cues } = createSession({ policy: SELECT_POLICIES.beatoraja, on: { exit } });
    key('Escape');
    expect(exit).toHaveBeenCalledTimes(1);
    expect(cues()).toEqual(['cancel']);
  });
});

describe('SelectSession scroll-to', () => {
  const opened = () =>
    createSession({ library: makeCollection(['a', 'b', 'c', 'd'].map((id) => makeChart(id, 'pack'))) });

  it('puts the cursor on the bar at a ratio of the list, without a cue', () => {
    const { advance, intent, cues } = opened();
    for (const [ratio, cursor] of [
      [0.5, 2],
      [0.99, 3],
      [0, 0],
      [0.3, 1],
    ] as const) {
      intent({ type: 'scroll-to', ratio });
      expect(advance(10).cursor).toBe(cursor);
    }
    expect(cues()).toEqual([]);
  });

  it('leaves the cursor where it is beyond the ends of the list', () => {
    const { advance, intent } = opened();
    intent({ type: 'scroll-to', ratio: 0.5 });
    for (const ratio of [1, -0.1, Number.NaN]) {
      intent({ type: 'scroll-to', ratio });
      expect(advance(10).cursor).toBe(2);
    }
  });
});

describe('SelectSession settings', () => {
  it('hands the player’s settings to the frame, and plays the option cue only for a replay slot’s rule', () => {
    const volumes = { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() };
    const replayAutoSave = { read: () => ['never', 'never', 'never', 'never'] as const, set: vi.fn() };
    const keyConfig = vi.fn();
    const { frame, intent, cues } = createSession({
      volumes,
      replayAutoSave,
      savesScore: () => false,
      on: { keyConfig },
    });
    expect(frame()).toMatchObject({
      volumes: volumes.read(),
      replayAutoSave: replayAutoSave.read(),
      savesScore: false,
    });
    intent({ type: 'set-volume', channel: 'key', value: 0.5 });
    intent({ type: 'key-config' });
    expect(cues()).toEqual([]);
    expect(volumes.set).toHaveBeenCalledWith('key', 0.5);
    expect(keyConfig).toHaveBeenCalledOnce();
    intent({ type: 'replay-auto-save', slot: 2, rule: 'score-update' });
    expect(cues()).toEqual(['optionChange']);
    expect(replayAutoSave.set).toHaveBeenCalledWith(2, 'score-update');
  });
});

describe('SelectSession list options', () => {
  it('keeps the cursor on its bar when the player or the host changes the sort or a filter', () => {
    const playOptions = vi.fn();
    const { session, intent, advance, cues } = createSession({
      browse: { folderPath: ['pack'], cursors: [1, 2] },
      on: { playOptions },
    });
    intent({ type: 'play-option', key: 'sort', step: 1 });
    let frame = advance(10);
    expect(frame.playOptions.sort).toBe('LEVEL');
    expect(titles(frame)).toEqual(['b', 'c', 'a']);
    expect(focusedTitle(frame)).toBe('c');
    expect(playOptions).toHaveBeenCalledWith(expect.objectContaining({ sort: 'LEVEL' }));
    expect(cues()).toEqual(['optionChange']);
    session.setPlayOptions({ sort: 'TITLE', keysFilter: 'KEYS_7' });
    frame = advance(10);
    expect(focusedTitle(frame)).toBe('c');
    // The host's change is not reported back, and plays no cue.
    expect(playOptions).toHaveBeenCalledTimes(1);
    expect(cues()).toEqual(['optionChange']);
  });

  it('lists a 24-key chart under no key filter of LR2’s', () => {
    const { session, advance } = createSession({
      library: makeCollection([
        makeChart('seven', 'pack'),
        makeChart('keyboard', 'pack', { modeHint: 'keyboard-24k' }),
      ]),
    });
    session.setPlayOptions({ keysFilter: 'KEYS_7' });
    expect(titles(advance(10))).toEqual(['seven']);
  });

  it('steps a built-in skin’s option twice for two clicks before the next frame, among the offered choices', () => {
    const playOptions = vi.fn();
    const { session, intent } = createSession({
      on: { playOptions },
      playOptionChoices: () => ({ random1P: ['OFF', 'MIRROR', 'S-RANDOM'] }),
    });
    const random = () => session.getPlayOptions().random1P;
    intent({ type: 'play-option', key: 'random1P', step: 1, offered: true });
    intent({ type: 'play-option', key: 'random1P', step: 1, offered: true });
    expect(random()).toBe('S-RANDOM');
    expect(playOptions).toHaveBeenCalledTimes(2);
    intent({ type: 'play-option', key: 'random1P', step: 1, offered: true });
    expect(random()).toBe('OFF');
    // An LR2 or beatoraja skin's button and the keys step through every choice.
    intent({ type: 'play-option', key: 'random1P', step: 1 });
    intent({ type: 'play-option', key: 'random1P', step: 1 });
    expect(random()).toBe('RANDOM');
  });

  it('works out a skin’s update from the options in force at each click, and ignores a value out of range', () => {
    const { session, intent, cues } = createSession();
    session.setPlayOptions({ hiSpeed: 2 });
    const faster: SelectIntent = {
      type: 'update-play-options',
      update: ({ hiSpeed }) => ({ hiSpeed: hiSpeed + 1 }),
    };
    intent(faster);
    intent(faster);
    expect(session.getPlayOptions().hiSpeed).toBe(4);
    intent({ type: 'update-play-options', update: () => ({ gauge1P: 'NOPE' as never, shutter: 0.5 }) });
    expect(session.getPlayOptions()).toMatchObject({ gauge1P: 'GROOVE', shutter: 0.5 });
    expect(cues()).toEqual(['optionChange', 'optionChange', 'optionChange']);
  });

  it('ignores a skin’s value outside an option’s choices', () => {
    const { intent, advance, cues } = createSession();
    intent({ type: 'set-play-option', key: 'gauge1P', value: 'NOPE' });
    intent({ type: 'set-play-option', key: 'gauge1P', value: 'HARD' });
    expect(advance(10).playOptions.gauge1P).toBe('HARD');
    expect(cues()).toEqual(['optionChange']);
  });
});

describe('SelectSession browse position', () => {
  it('gives back a snapshot that restores the bar by its key, the search, and the parent cursor', () => {
    const { session, advance } = createSession({ browse: { folderPath: ['courses'], cursors: [2, 1] } });
    const snapshot = session.snapshot();
    expect(snapshot).toMatchObject({ folderPath: ['courses'], focusKey: 'course:two' });
    const library = makeLibrary();
    const [folder] = library.courseFolders!;
    session.setLibrary({
      ...library,
      courseFolders: [makeCourseFolder('courses', [makeCourse('zero'), ...folder!.courses!])],
    });
    session.restore(snapshot);
    expect(focusedTitle(advance(10))).toBe('two');
    session.restore({ folderPath: ['gone'], cursors: [1, 0] });
    expect(focusedTitle(advance(10))).toBe('pack');
  });

  it('takes the filters a link’s chart was hidden by off the play options, and tells the host', () => {
    const chart = makeLibrary().charts[1]!;
    const link = {
      folderPath: ['pack'],
      cursors: [0, 0],
      focusKey: libraryEntryKey({ kind: 'chart', chart }),
      locate: true as const,
    };
    const playOptions = { keysFilter: 'KEYS_14', sort: 'TITLE' } as const;
    const told = vi.fn();
    const { session, advance } = createSession({ playOptions, on: { playOptions: told } });
    session.restore(link);
    expect(focusedTitle(advance(10))).toBe('b');
    expect(session.getPlayOptions()).toMatchObject({ keysFilter: 'ALL', sort: 'TITLE' });
    expect(told).toHaveBeenCalledExactlyOnceWith(session.getPlayOptions());
    // A screen made for the link does the same.
    const opened = createSession({ playOptions, browse: link, on: { playOptions: told } });
    expect(focusedTitle(opened.advance(10))).toBe('b');
    expect(told).toHaveBeenCalledTimes(2);
    session.restore(link);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('keeps the place over a new library, and redraws for the same one', () => {
    const { session, advance } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 2] } });
    const before = advance(10).revision;
    session.setLibrary(session.frame(0).library);
    expect(advance(10).revision).toBeGreaterThan(before);
    session.setLibrary(makeLibrary());
    expect(focusedTitle(advance(10))).toBe('c');
  });

  it('searches, putting the cursor on the top of the new list', () => {
    const { session, advance } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 2] } });
    session.setSearch('C');
    const frame = advance(10);
    expect(titles(frame)).toEqual(['c']);
    expect(frame.browse.searchText).toBe('C');
  });
});

describe('SelectSession chart filter search', () => {
  it('lists the charts of every folder an expression selects, reading the chart and its song information', () => {
    const { session, advance } = createSession();
    session.setSearch('?level >= 2 AND information.n = 2 ORDER BY level DESC');
    const frame = advance(10);
    expect(titles(frame)).toEqual(['a', 'c']);
    expect(frame.searchError).toBeUndefined();
  });

  it('reads the best records in force, and lists again when they change', () => {
    let lamps: Record<string, BestRecord['lamp']> = { a: 'HARD' };
    const records = {
      chart: (chart: LibraryChart) => (lamps[chart.id] === undefined ? undefined : { lamp: lamps[chart.id]! }),
      course: () => undefined,
    };
    const { session, advance } = createSession({ records });
    session.setSearch('?score.clear IS NULL');
    expect(titles(advance(10))).toEqual(['b', 'c', 'x']);
    lamps = { b: 'FAILED', x: 'MAX' };
    session.refreshRecords();
    expect(titles(advance(10))).toEqual(['a', 'c']);
  });

  it('reads a chart again once its entry takes another parsed chart', () => {
    const library = makeLibrary();
    const { session, advance } = createSession({ library });
    session.setSearch('?song.level = 42');
    expect(titles(advance(10))).toEqual([]);
    const chart = library.charts.find(({ id }) => id === 'a')!;
    chart.chart = { ...chart.chart, metadata: { ...chart.chart.metadata, playLevel: 42 } };
    chart.playLevel = 42;
    session.refreshRecords();
    expect(titles(advance(10))).toEqual(['a']);
  });

  it('reports an invalid expression and lists as if nothing were searched until it parses', () => {
    const { session, advance } = createSession();
    session.setSearch('?mode = 7');
    const invalid = advance(10);
    expect(invalid.searchError).toBe('ambiguous column name: mode');
    expect(session.searchError()).toBe('ambiguous column name: mode');
    expect(titles(invalid)).toEqual(['other', 'pack', 'courses']);
    session.setSearch('?song.mode = 7');
    const valid = advance(10);
    expect(valid.searchError).toBeUndefined();
    expect(titles(valid)).toEqual(['a', 'b', 'c', 'x']);
    session.setSearch('');
    expect(titles(advance(10))).toEqual(['other', 'pack', 'courses']);
  });
});

describe('SelectSession starting', () => {
  it('hands the chart on and plays the decide cue and jingle, with no owner so they play out', () => {
    const { key, audio, started, cues } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    key('Enter');
    expect(started).toEqual([{ entry: 'a', autoPlay: false }]);
    expect(cues()).toEqual(['decide']);
    expect(audio.playJingle).toHaveBeenCalledWith(SOUNDS.decideBGM);
    expect(audio.playCue.mock.calls.every((call) => call.length === 1)).toBe(true);
  });

  it('plays no decide sound when the host starts no play, and the cancel cue for a course that cannot start', () => {
    const { key, intent, audio, started, cues } = createSession({
      browse: { folderPath: ['courses'], cursors: [2, 0] },
      on: { start: () => false },
    });
    key('Enter');
    expect(audio.playJingle).not.toHaveBeenCalled();
    expect(cues()).toEqual([]);
    key('ArrowUp');
    intent({ type: 'start', autoPlay: true });
    expect(cues()).toEqual(['cursor', 'cancel']);
    expect(started).toEqual([]);
  });

  it('starts a course with AUTO from the skin’s button, and does nothing on a folder bar', () => {
    const { intent, started } = createSession({ browse: { folderPath: ['courses'], cursors: [2, 1] } });
    intent({ type: 'start', autoPlay: true });
    expect(started).toEqual([{ entry: 'two', autoPlay: true }]);
    const atRoot = createSession();
    atRoot.intent({ type: 'start' });
    expect(atRoot.started).toEqual([]);
  });

  it('tells the host a chart was picked as its launch outro begins, before handing it on', () => {
    const launched: { entry: string; autoPlay: boolean }[] = [];
    const { key, advance, started } = createSession({
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      launchOutroMs: () => 500,
      on: {
        launch: (entry, { autoPlay }) => {
          launched.push({ entry: entry.kind === 'chart' ? entry.chart.title : entry.course.definition.name, autoPlay });
        },
      },
    });
    key('Enter');
    expect(launched).toEqual([{ entry: 'a', autoPlay: false }]);
    expect(started).toEqual([]);
    advance(500);
    expect(started).toEqual([{ entry: 'a', autoPlay: false }]);
    expect(launched).toHaveLength(1);
  });

  it('hands a chart on at once without a launch outro, telling no launch', () => {
    const launch = vi.fn();
    const { key, started } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] }, on: { launch } });
    key('Enter');
    expect(started).toEqual([{ entry: 'a', autoPlay: false }]);
    expect(launch).not.toHaveBeenCalled();
  });

  it('waits for the skin’s launch outro before handing a chart on, ignoring input meanwhile', () => {
    const { session, key, advance, started } = createSession({
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      launchOutroMs: () => 500,
    });
    advance(100);
    expect(session.launching()).toBe(false);
    key('Enter');
    expect(advance(10).startedAtMs).toBe(100);
    expect(session.launching()).toBe(true);
    expect(key('ArrowDown')).toBe(false);
    advance(480);
    expect(started).toEqual([]);
    const frame = advance(20);
    expect(started).toEqual([{ entry: 'a', autoPlay: false }]);
    expect(frame.startedAtMs).toBeUndefined();
    expect(session.launching()).toBe(false);
  });
});

describe('SelectSession sound', () => {
  it('plays the select BGM as its own, under the cues, and stops it and the preview as the screen leaves', () => {
    const { session, audio } = createSession();
    expect(audio.playBGM).toHaveBeenCalledWith(SOUNDS.selectBGM, { owner: session, volume: 0.5 });
    session.exit();
    expect(audio.stopOwned).toHaveBeenCalledWith(session);
  });

  it('points the preview at the chart under the cursor, and not again at the same chart when the screen comes back', () => {
    const { session, key, advance, audio } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    const focus = audio.preview.focus;
    expect(focus).toHaveBeenLastCalledWith(
      expect.objectContaining({ chart: expect.objectContaining({ id: 'a' }) }),
      session,
    );
    session.exit();
    session.enter(1000);
    session.frame(1000);
    // The preview stays silent on the chart played until the cursor moves, as the select scene always did.
    expect(focus).toHaveBeenCalledTimes(1);
    key('ArrowDown');
    advance(10);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus).toHaveBeenLastCalledWith(
      expect.objectContaining({ chart: expect.objectContaining({ id: 'b' }) }),
      session,
    );
  });

  it('points the preview at the chart a search brings under the cursor', () => {
    const { session, advance, audio } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    session.setSearch('c');
    advance(10);
    expect(audio.preview.focus).toHaveBeenCalledTimes(2);
    expect(audio.preview.focus).toHaveBeenLastCalledWith(
      expect.objectContaining({ chart: expect.objectContaining({ id: 'c' }) }),
      session,
    );
  });

  it('points the preview at nothing on a folder bar', () => {
    const { key, advance, audio } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    key('Escape');
    advance(10);
    expect(audio.preview.focus).toHaveBeenLastCalledWith(undefined);
  });
});

describe('SelectSession panels', () => {
  it('opens and closes the play-options panel on Space and Escape, and steps its options on the lane keys', () => {
    const playOptions = vi.fn();
    const { key, advance, cues } = createSession({ on: { playOptions } });
    key('Space', ' ');
    let frame = advance(10);
    expect(frame.panel).toBe(1);
    expect(frame.events).toEqual([{ kind: 'panel', panel: 1, open: true, atMs: 0 }]);
    key('KeyV', 'v');
    key('KeyD', 'd');
    frame = advance(10);
    expect(frame.playOptions.hiSpeed).toBeCloseTo(DEFAULT_PLAY_OPTIONS.hiSpeed + 0.1);
    expect(frame.playOptions.gauge1P).toBe('HARD');
    expect(playOptions).toHaveBeenCalledTimes(2);
    key('Escape');
    frame = advance(10);
    expect(frame.panel).toBeUndefined();
    expect(cues()).toEqual(['optionOpen', 'optionChange', 'optionChange', 'optionClose']);
  });

  it('keeps a tapped START panel open, and closes one held open as START comes up', () => {
    const { session, key, advance } = createSession();
    const up = (code: string, timeStamp: number) =>
      session.handleKey({ ...keyEvent(code, code, timeStamp), type: 'up' });
    // A tap: open until the next press.
    key('KeyQ', 'q');
    advance(100);
    up('KeyQ', 100);
    expect(advance(10).panel).toBe(1);
    key('KeyQ', 'q');
    up('KeyQ', 150);
    expect(advance(10).panel).toBeUndefined();
    // Held past PANEL_HOLD_MS: shown while held.
    key('KeyQ', 'q');
    expect(advance(PANEL_HOLD_MS).panel).toBe(1);
    up('KeyQ', 120 + PANEL_HOLD_MS + 10);
    expect(advance(10).panel).toBeUndefined();
  });

  it('swaps one panel for another', () => {
    const { intent, advance } = createSession();
    intent({ type: 'panel', panel: 1 });
    intent({ type: 'panel', panel: 2 });
    const frame = advance(10);
    expect(frame.panel).toBe(2);
    expect(frame.events.map((event) => event.kind === 'panel' && [event.panel, event.open])).toEqual([
      [1, true],
      [1, false],
      [2, true],
    ]);
  });
});

describe('SelectSession README dialog', () => {
  it('shows the text file next to the chart, scrolls it on the keys and closes it on Enter', async () => {
    const library = makeLibrary({ 'pack/readme.txt': new TextEncoder().encode('notes') });
    const { intent, key, advance, cues } = createSession({
      library,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
    });
    intent({ type: 'readtext' });
    await vi.waitFor(() => expect(advance(10).readText?.files).toEqual([{ name: 'readme.txt', text: 'notes' }]));
    key('ArrowDown');
    expect(advance(10).events).toEqual([{ kind: 'readtext-scroll', delta: 36 }]);
    key('Enter');
    expect(advance(10).readText).toBeUndefined();
    expect(cues()).toEqual(['optionOpen', 'optionClose']);
  });

  it('shows a help text of the skin, without a chart', () => {
    const { intent, key, advance, cues } = createSession({});
    const file = { name: 'GENERAL.txt', text: 'help' };
    intent({ type: 'skin-text', file });
    expect(advance(10).readText).toEqual({ files: [file], selected: 0 });
    key('Escape');
    expect(advance(10).readText).toBeUndefined();
    expect(cues()).toEqual(['optionChange', 'optionClose']);
  });

  it('opens on the likeliest README of several text files and switches between them on ← and → and the tabs', async () => {
    const library = makeLibrary({
      'pack/readme_bga.txt': new TextEncoder().encode('BGA notes'),
      'pack/readme.txt': new TextEncoder().encode('chart notes'),
      'pack/score.txt': new TextEncoder().encode('[Start of Score]'),
    });
    const { intent, key, advance, cues } = createSession({
      library,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
    });
    intent({ type: 'readtext' });
    await vi.waitFor(() => expect(advance(10).readText?.selected).toBe(0));
    expect(advance(10).readText?.files.map((file) => file.name)).toEqual(['readme.txt', 'readme_bga.txt', 'score.txt']);
    key('ArrowRight');
    expect(advance(10).readText?.selected).toBe(1);
    key('ArrowLeft');
    key('ArrowLeft');
    // Wraps around from the first tab to the last.
    expect(advance(10).readText?.selected).toBe(2);
    intent({ type: 'readtext-tab', index: 0 });
    expect(advance(10).readText?.selected).toBe(0);
    // A tab out of range, or the one shown, changes nothing.
    intent({ type: 'readtext-tab', index: 0 });
    intent({ type: 'readtext-tab', index: 1.5 });
    expect(advance(10).readText?.selected).toBe(0);
    expect(cues()).toEqual(['optionOpen', 'optionChange', 'optionChange', 'optionChange', 'optionChange']);
  });

  it('plays the option-change cue for a chart with no text file, and leaves a host’s readtext to the host', async () => {
    const { intent, cues } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    intent({ type: 'readtext' });
    await vi.waitFor(() => expect(cues()).toEqual(['optionChange']));
    const readtext = vi.fn();
    const hosted = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] }, on: { readtext } });
    hosted.intent({ type: 'readtext' });
    expect(readtext).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });
});

describe('SelectSession course maker', () => {
  /** A course maker that owns the courses marked editable, recording what it is asked. */
  function createMaker(draft: boolean) {
    return {
      draft: draft ? ({ kind: 'nonstop', stages: [] } as never) : undefined,
      defaultConnection: 'FADE' as never,
      owns: vi.fn(() => true),
      finish: vi.fn(),
      cancel: vi.fn(),
      stepDefaultConnection: vi.fn(),
      stepConnection: vi.fn(),
      releaseCourse: vi.fn((course: CourseDefinition) => (course.release ? undefined : { ...course, release: true })),
    };
  }

  /** The player's own course and another one, in a course folder. */
  function makeCourseLibrary() {
    return makeCollection(
      [makeChart('a', 'pack')],
      [makeCourseFolder('mine', [makeCourse('own', { editable: true }), makeCourse('other')])],
    );
  }

  it('shows the course being made in the frame, and runs its finish, cancel and default connection', () => {
    const courseMaker = createMaker(true);
    const { intent, advance } = createSession({ courseMaker });
    expect(advance(10).courseMaker).toEqual({ draft: courseMaker.draft, defaultConnection: 'FADE' });
    intent({ type: 'course-maker', action: { kind: 'finish' } });
    intent({ type: 'course-maker', action: { kind: 'cancel' } });
    intent({ type: 'course-maker', action: { kind: 'default-connection', step: -1 } });
    expect(courseMaker.finish).toHaveBeenCalledTimes(1);
    expect(courseMaker.cancel).toHaveBeenCalledTimes(1);
    expect(courseMaker.stepDefaultConnection).toHaveBeenCalledWith(-1);
  });

  it('steps a RANDOM MIX setting with the option-change cue, when the host has the settings', () => {
    const randomMixSettings = { stageCount: 5 } as never;
    const courseMaker = { ...createMaker(false), randomMixSettings, stepRandomMixSetting: vi.fn() };
    const { intent, advance, cues } = createSession({ courseMaker });
    expect(advance(10).courseMaker).toEqual({ defaultConnection: 'FADE', randomMixSettings });
    intent({ type: 'course-maker', action: { kind: 'random-mix', setting: 'stageCount', step: 1 } });
    expect(courseMaker.stepRandomMixSetting).toHaveBeenCalledWith('stageCount', 1);
    expect(cues()).toEqual(['optionChange']);
    // A host without the settings ignores the buttons.
    const plain = createSession({ courseMaker: createMaker(false) });
    plain.intent({ type: 'course-maker', action: { kind: 'random-mix', setting: 'stageCount', step: 1 } });
    expect(plain.cues()).toEqual([]);
  });

  it('steps a connection of, or asks to delete, only the player’s own course under the cursor', () => {
    const courseMaker = createMaker(false);
    const courseMakerEvent = vi.fn();
    const { intent, key } = createSession({
      library: makeCourseLibrary(),
      browse: { folderPath: ['mine'], cursors: [1, 0] },
      courseMaker,
      on: { courseMaker: courseMakerEvent },
    });
    intent({ type: 'course-maker', action: { kind: 'connection', slot: 2, step: 1 } });
    intent({ type: 'course-maker', action: { kind: 'delete' } });
    intent({ type: 'course-maker', action: { kind: 'name' } });
    expect(courseMaker.stepConnection).toHaveBeenCalledWith(expect.objectContaining({ name: 'own' }), 2, 1);
    expect(courseMakerEvent.mock.calls.map(([action, course]) => [action, course?.id])).toEqual([
      ['delete', 'own'],
      ['name', 'own'],
    ]);
    key('ArrowDown');
    intent({ type: 'course-maker', action: { kind: 'connection', slot: 0, step: 1 } });
    intent({ type: 'course-maker', action: { kind: 'delete' } });
    intent({ type: 'course-maker', action: { kind: 'name' } });
    expect(courseMaker.stepConnection).toHaveBeenCalledTimes(1);
    expect(courseMakerEvent).toHaveBeenCalledTimes(2);
  });

  it('flags the player’s own course under the cursor for IR with the option-change cue, and only once', () => {
    const courseMaker = createMaker(false);
    const flagged = makeCourse('flagged', { editable: true });
    const library = makeCollection(
      [makeChart('a', 'pack')],
      [
        makeCourseFolder('mine', [
          makeCourse('own', { editable: true }),
          { ...flagged, definition: { ...flagged.definition, release: true } },
          makeCourse('other'),
        ]),
      ],
    );
    const { intent, key, cues } = createSession({
      library,
      browse: { folderPath: ['mine'], cursors: [1, 0] },
      courseMaker,
    });
    intent({ type: 'course-maker', action: { kind: 'ir' } });
    expect(courseMaker.releaseCourse).toHaveBeenCalledWith(expect.objectContaining({ name: 'own' }));
    expect(cues()).toEqual(['optionChange']);
    // A flagged course: the maker refuses, and no cue plays (LR2 draws cell 1 and does nothing).
    key('ArrowDown');
    intent({ type: 'course-maker', action: { kind: 'ir' } });
    expect(courseMaker.releaseCourse).toHaveBeenCalledTimes(2);
    expect(cues().filter((cue) => cue === 'optionChange')).toHaveLength(1);
    // Not the player's own course: the maker is not asked.
    key('ArrowDown');
    intent({ type: 'course-maker', action: { kind: 'ir' } });
    expect(courseMaker.releaseCourse).toHaveBeenCalledTimes(2);
  });
});

describe('SelectSession on the beatoraja family', () => {
  const BEATORAJA = SELECT_POLICIES.beatoraja;

  /** A grade course named `id`, of `keyMode` keys when given. */
  function courseOf(id: string, keyMode?: number) {
    const course = makeCourse(id);
    return keyMode === undefined ? course : { ...course, definition: { ...course.definition, keyMode } };
  }

  it('moves a page, jumps to either end and picks a random bar on its keys', () => {
    const library = makeCollection(Array.from({ length: 12 }, (_, index) => makeChart(`c${index}`, 'pack')));
    const { key, advance } = createSession({
      library,
      policy: BEATORAJA,
      browse: { folderPath: ['pack'], cursors: [0, 0] },
      random: () => 0.5,
    });
    key('PageDown');
    expect(focusedTitle(advance(10))).toBe('c10');
    key('PageDown');
    expect(focusedTitle(advance(10))).toBe('c8');
    key('Home');
    expect(focusedTitle(advance(10))).toBe('c0');
    key('End');
    expect(focusedTitle(advance(10))).toBe('c11');
    key('KeyR', 'r');
    expect(focusedTitle(advance(10))).toBe('c6');
    // Not with a modifier: Ctrl / Cmd + R reloads the page.
    const { session } = createSession({ library, policy: BEATORAJA });
    expect(session.handleKey({ ...keyEvent('KeyR', 'r', 0), metaKey: true })).toBe(false);
  });

  it('backs out of a folder on Backspace and Escape, and leaves the screen at the root on Escape only', () => {
    const exit = vi.fn();
    const { key, advance } = createSession({
      policy: BEATORAJA,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: { exit },
    });
    expect(key('Backspace')).toBe(true);
    expect(advance(10).browse.path).toEqual([]);
    expect(key('Backspace')).toBe(false);
    expect(exit).not.toHaveBeenCalled();
    expect(key('Escape')).toBe(true);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('plays the folder cues alone as a folder opens or closes', () => {
    const { key, cues } = createSession({ policy: BEATORAJA });
    key('ArrowDown');
    key('Enter');
    key('Escape');
    expect(cues()).toEqual(['cursor', 'folderOpen', 'folderClose']);
  });

  it('keeps its sort and key filter in the browse position, whatever the play options say', () => {
    const { session, intent, advance, cues } = createSession({
      policy: BEATORAJA,
      playOptions: { sort: 'LEVEL' },
      browse: { folderPath: ['pack'], cursors: [1, 0], list: { sort: 'TITLE' } },
    });
    let frame = advance(10);
    expect(frame.browse.list.sort).toBe('TITLE');
    expect(titles(frame)).toEqual(['a', 'b', 'c']);
    session.setPlayOptions({ sort: 'LEVEL', keysFilter: 'KEYS_5' });
    frame = advance(10);
    expect(frame.browse.list).toMatchObject({ sort: 'TITLE', keysFilter: 'ALL' });
    intent({ type: 'browse', command: { type: 'list', options: { sort: 'LEVEL' } } });
    frame = advance(10);
    expect(titles(frame)).toEqual(['b', 'c', 'a']);
    expect(cues()).toEqual(['optionChange']);
    expect(session.snapshot().list?.sort).toBe('LEVEL');
    // Without a position to restore the list starts in the library's order: the play options' sort is LR2's.
    const fresh = createSession({ policy: BEATORAJA, playOptions: { sort: 'LEVEL' } });
    expect(fresh.frame().browse.list.sort).toBe('OFF');
  });

  it('lists every folder bar under the key filter, and the courses of its key mode', () => {
    const library = makeCollection(
      [makeChart('five', 'Five', { channels: ['11', '16'] }), makeChart('seven', 'Seven')],
      [makeCourseFolder('Dan', [courseOf('seven-dan', 7), courseOf('five-dan', 5), courseOf('any')])],
    );
    const { intent, advance } = createSession({ library, policy: BEATORAJA });
    intent({ type: 'browse', command: { type: 'list', options: { keysFilter: 'KEYS_5' } } });
    expect(titles(advance(10))).toEqual(['Five', 'Seven', 'Dan']);
    intent({ type: 'browse', command: { type: 'jump', index: 2 } });
    intent({ type: 'activate' });
    expect(titles(advance(10))).toEqual(['five-dan', 'any']);
  });

  it("searches a chart's file label and a course folder's courses by name, by the trimmed text", () => {
    const library = makeCollection(
      [
        { ...makeChart('lapis', 'Pack'), fileLabel: 'lapis [ANOTHER].bms' },
        { ...makeChart('hikari', 'Pack'), fileLabel: 'hikari.bms' },
      ],
      [makeCourseFolder('Dan', [courseOf('First Dan'), courseOf('Tenth Dan')])],
    );
    const { session, intent, advance } = createSession({ library, policy: BEATORAJA });
    session.setSearch('  another ');
    expect(titles(advance(10))).toEqual(['lapis']);
    session.setSearch('   ');
    expect(titles(advance(10))).toEqual(['Pack', 'Dan']);
    intent({ type: 'browse', command: { type: 'jump', index: 1 } });
    intent({ type: 'activate' });
    session.setSearch('tenth');
    expect(titles(advance(10))).toEqual(['Tenth Dan']);
  });

  it('orders the root folders by label under a sort, the course folders among them', () => {
    const library = makeCollection(
      [makeChart('z', 'Zeta'), makeChart('b', 'Beta')],
      [makeCourseFolder('Dan', [courseOf('First Dan')])],
    );
    const { intent, advance } = createSession({ library, policy: BEATORAJA });
    expect(titles(advance(10))).toEqual(['Beta', 'Zeta', 'Dan']);
    intent({ type: 'browse', command: { type: 'move', delta: 1 } });
    intent({ type: 'browse', command: { type: 'list', options: { sort: 'TITLE' } } });
    const frame = advance(10);
    expect(titles(frame)).toEqual(['Beta', 'Dan', 'Zeta']);
    expect(focusedTitle(frame)).toBe('Zeta');
  });

  it('orders titles case-insensitively in the runtime locale, and levels by value with equal levels by title', () => {
    const library = makeCollection([
      { ...makeChart('Charlie', 'Pack'), playLevel: '12.5' },
      { ...makeChart('beta', 'Pack'), playLevel: 12 },
      { ...makeChart('Beta', 'Pack'), playLevel: '12' },
      makeChart('alpha', 'Pack'),
    ]);
    const { intent, advance } = createSession({
      library,
      policy: BEATORAJA,
      browse: { folderPath: ['Pack'], cursors: [0, 0] },
    });
    intent({ type: 'browse', command: { type: 'list', options: { sort: 'TITLE' } } });
    // `beta` and `Beta` differ only in case: they keep the library's order.
    expect(titles(advance(10))).toEqual(['alpha', 'beta', 'Beta', 'Charlie']);
    intent({ type: 'browse', command: { type: 'list', options: { sort: 'LEVEL' } } });
    expect(titles(advance(10))).toEqual(['beta', 'Beta', 'Charlie', 'alpha']);
  });
});

describe('SelectSession replay slots', () => {
  /** A session in the `pack` folder (on chart a) whose charts' replay slots `slots` gives, by title. */
  function createSlotSession(slots: Record<string, boolean[]>, policy = SELECT_POLICIES.beatoraja) {
    const starts: Array<{ entry: string; replaySlot: number | undefined }> = [];
    const focus: Array<string | undefined> = [];
    const records: SelectRecords = {
      chart: () => undefined,
      course: () => undefined,
      replaySlots: (entry) => slots[entry.kind === 'chart' ? entry.chart.title : 'course'] ?? [],
    };
    const created = createSession({
      policy,
      records,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: {
        start: (entry, { replaySlot }) => {
          starts.push({ entry: entry.kind === 'chart' ? entry.chart.title : entry.course.definition.name, replaySlot });
        },
        focus: (entry) => focus.push(entry?.kind === 'chart' ? entry.chart.title : entry?.kind),
      },
    });
    return { ...created, starts, focus };
  }

  it('picks the first slot holding a replay, steps round the others on 4 or F, and resets on another bar', () => {
    const { key, advance, frame } = createSlotSession({
      a: [false, true, false, true],
      b: [true, false, false, false],
    });
    expect(frame().replaySlots).toEqual({ exists: [false, true, false, true], selected: 1 });
    key('Digit4', '4');
    expect(advance(10).replaySlots?.selected).toBe(3);
    key('KeyF', 'f');
    expect(advance(10).replaySlots?.selected).toBe(1);
    key('ArrowDown');
    expect(advance(10).replaySlots).toEqual({ exists: [true, false, false, false], selected: 0 });
    key('ArrowUp');
    expect(advance(10).replaySlots?.selected).toBe(1);
  });

  it('replays the slot picked on V, or plays the bar when no slot holds a replay', () => {
    const { key, advance, starts } = createSlotSession({ a: [false, false, true, false] });
    key('KeyV', 'v');
    advance(10);
    expect(starts).toEqual([{ entry: 'a', replaySlot: 2 }]);
    const empty = createSlotSession({});
    empty.key('KeyV', 'v');
    expect(empty.starts).toEqual([{ entry: 'a', replaySlot: undefined }]);
  });

  it("replays the slot a skin's button names, and starts nothing from an empty one", () => {
    const { intent, starts, cues } = createSlotSession({ a: [true, false, false, true] });
    intent({ type: 'replay', slot: 1 });
    expect(starts).toEqual([]);
    intent({ type: 'replay', slot: 3 });
    expect(starts).toEqual([{ entry: 'a', replaySlot: 3 }]);
    expect(cues()).toContain('decide');
  });

  it('keeps the LR2 keys free of the replay keys, and frames no slots without the host keeping them', () => {
    const lr2 = createSlotSession({ a: [true, false, false, false] }, SELECT_POLICIES.lr2);
    expect(lr2.key('Digit4', '4')).toBe(false);
    expect(lr2.frame().replaySlots?.selected).toBe(0);
    const none = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    expect(none.frame()).not.toHaveProperty('replaySlots');
  });

  it('reports the bar under the cursor to the host as it changes, and again when the screen comes back', () => {
    const { session, key, advance, focus } = createSlotSession({});
    expect(focus).toEqual(['a']);
    advance(10);
    key('ArrowDown');
    advance(10);
    expect(focus).toEqual(['a', 'b']);
    session.exit();
    session.enter(100);
    session.frame(100);
    expect(focus).toEqual(['a', 'b', 'b']);
  });
});

describe('SelectSession lane and number keys', () => {
  it('opens a folder on →, and starts nothing from a chart with it', () => {
    const { key, advance, started } = createSession();
    expect(key('ArrowRight')).toBe(true);
    expect(advance(10).browse.path).toHaveLength(1);
    expect(key('ArrowRight')).toBe(false);
    expect(started).toEqual([]);
  });

  it('starts a chart in AUTO as LR2’s key 6 comes up, and opens a folder with it', () => {
    const { session, key, advance, started } = createSession();
    key('KeyF', 'f');
    expect(advance(10).browse.path).toHaveLength(1);
    key('KeyF', 'f');
    expect(started).toEqual([]);
    session.handleKey({ ...keyEvent('KeyF', 'f', 100), type: 'up' });
    advance(5000);
    expect(started).toEqual([{ entry: expect.any(String), autoPlay: true }]);
  });

  it('cycles through keyboard filters on the built-in screen and preserves the LR2 wraparound', () => {
    const playOptions = { keysFilter: 'KEYS_9' as const };
    const builtin = createSession({ policy: SELECT_POLICIES['built-in'], playOptions });
    const lr2 = createSession({ playOptions });
    lr2.key('Digit3', '3');
    expect(lr2.advance(1).playOptions.keysFilter).toBe('ALL');
    for (const [i, filter] of ['KEYS_24', 'KEYS_48', 'ALL'].entries()) {
      builtin.key('Digit3', '3');
      expect(builtin.advance(i + 1).browse.list.keysFilter).toBe(filter);
    }
  });

  it('steps the sort and the key mode filter where the family keeps them', () => {
    const lr2 = createSession();
    lr2.key('Digit2', '2');
    expect(lr2.advance(10).playOptions.sort).toBe('LEVEL');
    lr2.key('Digit3', '3');
    expect(lr2.advance(10).playOptions.keysFilter).toBe('KEYS_5');
    const beatoraja = createSession({
      policy: { ...SELECT_POLICIES.beatoraja, listCycles: { sort: ['OFF', 'TITLE'], keysFilter: ['ALL', 'KEYS_7'] } },
    });
    beatoraja.key('Digit2', '2');
    expect(beatoraja.advance(10).browse.list.sort).toBe('TITLE');
    beatoraja.key('Digit1', '1');
    expect(beatoraja.advance(10).browse.list.keysFilter).toBe('KEYS_7');
  });

  it('reads the player’s name each frame, as the player may sign in on the screen', () => {
    let name: string | undefined;
    const session = createSession({ playerName: () => name });
    expect(session.advance(10).playerName).toBeUndefined();
    name = 'NAME';
    expect(session.advance(10).playerName).toBe('NAME');
  });

  describe('the Scoreboard’s sorts', () => {
    const BUILT_IN = SELECT_POLICIES['built-in'];
    it('asks for the folder once, keeps its order meanwhile, then puts it in the order read', () => {
      const wanted = vi.fn();
      const scoreboardSorts = { available: () => ['RANK' as const], wanted };
      const opened = createSession({ policy: BUILT_IN, scoreboardSorts });
      // The Library, the first of the categories.
      opened.intent({ type: 'activate' });
      opened.intent({ type: 'activate' });
      const before = titles(opened.advance(10));
      expect(before).toHaveLength(4);
      expect(opened.frame().sortChoices).toEqual(['OFF', 'LEVEL', 'TITLE', 'CLEAR', 'RANK']);
      opened.intent({ type: 'browse', command: { type: 'jump', index: 1 } });
      for (let step = 0; step < 4; step += 1) opened.key('Digit2', '2');
      expect(opened.advance(10).playOptions.sort).toBe('RANK');
      opened.advance(10);
      expect(wanted).toHaveBeenCalledOnce();
      expect(titles(opened.frame())).toEqual(before);

      const { folder, charts, sort } = wanted.mock.calls[0]![0] as ScoreboardSortRequest;
      const last = charts.at(-1)!;
      opened.session.setFolderOrder({ sort, folder, keys: new Map([[last.id, 1]]) });
      const sorted = opened.advance(10);
      expect(titles(sorted)[0]).toBe(last.title);
      // The cursor is on the bar it was on.
      expect(focusedTitle(sorted)).toBe(before[1]);
      expect(wanted).toHaveBeenCalledOnce();

      // Opened again, the folder is asked about again; forgotten, at once.
      opened.session.setFolderOrder(undefined);
      expect(titles(opened.advance(10))).toEqual(before);
      expect(wanted).toHaveBeenCalledTimes(2);
      opened.intent({ type: 'browse', command: { type: 'close' } });
      opened.advance(10);
      opened.intent({ type: 'activate' });
      opened.advance(10);
      expect(wanted).toHaveBeenCalledTimes(3);
    });

    it('does not offer them in a folder of too many charts, nor takes one from a skin there', () => {
      const many = Array.from({ length: SCOREBOARD_SORT_LIMIT + 1 }, (_, index) => makeChart(`m${index}`, 'pack'));
      const wanted = vi.fn();
      const large = createSession({
        library: makeCollection(many),
        policy: BUILT_IN,
        scoreboardSorts: { available: () => ['RANK' as const], wanted },
      });
      expect(large.frame().sortChoices).toContain('RANK');
      large.intent({ type: 'activate' });
      large.intent({ type: 'activate' });
      expect(large.advance(10).sortChoices).not.toContain('RANK');
      large.intent({ type: 'set-play-option', key: 'sort', value: 'RANK' });
      expect(large.advance(10).playOptions.sort).toBe('OFF');
      expect(wanted).not.toHaveBeenCalled();
    });

    it('leaves the LR2 and beatoraja screens without them', () => {
      for (const policy of [SELECT_POLICIES.lr2, SELECT_POLICIES.beatoraja]) {
        const scoreboardSorts = { available: () => ['RANK' as const], wanted: vi.fn() };
        const other = createSession({ policy, playOptions: { sort: 'RANK' }, scoreboardSorts });
        expect(other.frame().playOptions.sort).toBe('OFF');
        expect(other.frame().sortChoices).toEqual(['OFF', 'LEVEL', 'TITLE', 'CLEAR']);
        other.session.setPlayOptions({ sort: 'RANK' });
        expect(other.advance(10).playOptions.sort).toBe('OFF');
        expect(scoreboardSorts.wanted).not.toHaveBeenCalled();
      }
    });
  });

  it('opens the search on 0', () => {
    const search = vi.fn();
    const { key } = createSession({ on: { search } });
    expect(key('Digit0', '0')).toBe(true);
    expect(search).toHaveBeenCalledOnce();
  });
});

describe('SelectSession exit menu', () => {
  it('asks the host at the root instead of leaving or staying, on every policy', () => {
    for (const policy of [SELECT_POLICIES.lr2, SELECT_POLICIES.beatoraja]) {
      const exit = vi.fn();
      const exitMenu = vi.fn();
      const { key } = createSession({ policy, on: { exit, exitMenu } });
      expect(key('Escape')).toBe(true);
      expect(exitMenu).toHaveBeenCalledOnce();
      expect(exit).not.toHaveBeenCalled();
    }
  });
});

describe('SelectSession difficulty change', () => {
  it('moves to the next chart of the track on LR2’s 1, SELECT and → on a chart', () => {
    // In `pack`, where a, b and c are charts of one track (one directory).
    const { key, advance, session } = createSession({ browse: { folderPath: ['pack'], cursors: [1, 0] } });
    const first = session.focused();
    expect(key('Digit1', '1')).toBe(true);
    advance(10);
    const second = session.focused();
    expect(second).not.toEqual(first);
    expect(key('KeyW', 'w')).toBe(true);
    advance(10);
    expect(key('ArrowRight')).toBe(true);
    advance(10);
    // Three charts round: back where it started.
    expect(session.focused()).toEqual(first);
  });
});

describe('SelectSession beatoraja option panels', () => {
  it('opens panel 3 on START and SELECT together, and steps the judge timing there by 1 ms', () => {
    const { key, advance } = createSession({ policy: SELECT_POLICIES.beatoraja });
    key('KeyQ', 'q');
    expect(advance(10).panel).toBe(1);
    key('KeyW', 'w');
    expect(advance(10).panel).toBe(3);
    const before = advance(0).playOptions.judgeTimingMs;
    key('KeyV', 'v');
    expect(advance(10).playOptions.judgeTimingMs).toBe(before + 1);
  });
});

describe('SelectSession folder reload', () => {
  it('asks the host to reload on LR2’s F8 and beatoraja’s F2, and leaves the key alone without a host that can', () => {
    const reload = vi.fn();
    expect(createSession({ on: { reload } }).key('F8')).toBe(true);
    expect(createSession({ policy: SELECT_POLICIES.beatoraja, on: { reload } }).key('F2')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(createSession().key('F8')).toBe(false);
  });
});

describe('SelectSession LR2 mania options', () => {
  it('asks the host for the mania options on LR2’s F2 and leaves the key alone without a host that shows them', () => {
    const maniaOptions = vi.fn();
    const reload = vi.fn();
    expect(createSession({ on: { maniaOptions } }).key('F2')).toBe(true);
    expect(maniaOptions).toHaveBeenCalledTimes(1);
    expect(createSession().key('F2')).toBe(false);
    // beatoraja's F2 stays the folder reload.
    expect(createSession({ policy: SELECT_POLICIES.beatoraja, on: { maniaOptions, reload } }).key('F2')).toBe(true);
    expect(maniaOptions).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('SelectSession LR2 held keys', () => {
  const up = (session: SelectSession, code: string, timeStamp: number) =>
    session.handleKey({ ...keyEvent(code, code, timeStamp), type: 'up' });

  it('backs out on a tap of key 4, and opens the chart’s ranking when it is held', () => {
    const ranking = vi.fn();
    const inPack = { browse: { folderPath: ['pack'], cursors: [1, 0] }, on: { ranking } };
    const tapped = createSession(inPack);
    tapped.key('KeyD', 'd');
    up(tapped.session, 'KeyD', 50);
    expect(tapped.advance(10).browse.path).toHaveLength(0);
    const held = createSession(inPack);
    held.key('KeyD', 'd');
    held.advance(RANKING_HOLD_MS);
    expect(ranking).toHaveBeenCalledOnce();
    up(held.session, 'KeyD', RANKING_HOLD_MS + 10);
    expect(held.advance(10).browse.path).toHaveLength(1);
  });

  describe('whose release the screen misses', () => {
    /** A chart with a saved replay in slot 1, and what key 6 starts. */
    function withReplay() {
      const starts: Array<{ autoPlay: boolean; replaySlot: number | undefined }> = [];
      const ranking = vi.fn();
      const made = createSession({
        browse: { folderPath: ['pack'], cursors: [1, 0] },
        records: { chart: () => undefined, course: () => undefined, replaySlots: () => [true, false, false, false] },
        on: {
          ranking,
          start: (_entry, { autoPlay, replaySlot }) => void starts.push({ autoPlay, replaySlot }),
        },
      });
      return { ...made, starts, ranking };
    }

    it('starts the hold of key 6 afresh on the next press, so a tap starts AUTO and not the replay', () => {
      const { session, key, advance, starts } = withReplay();
      key('KeyF', 'f');
      advance(REPLAY_HOLD_MS + 1000);
      key('KeyF', 'f');
      up(session, 'KeyF', REPLAY_HOLD_MS + 1060);
      expect(starts).toEqual([{ autoPlay: true, replaySlot: undefined }]);
    });

    it('keeps the time of the press through its auto-repeats', () => {
      const { session, advance, starts } = withReplay();
      session.handleKey(keyEvent('KeyF', 'f', 0));
      session.handleKey({ ...keyEvent('KeyF', 'f', REPLAY_HOLD_MS - 10), repeat: true });
      advance(REPLAY_HOLD_MS);
      up(session, 'KeyF', REPLAY_HOLD_MS);
      expect(starts).toEqual([{ autoPlay: false, replaySlot: 0 }]);
    });

    it('lets the keys go as the window loses focus: no ranking, no start, and the arrows move the cursor', () => {
      const { session, key, advance, starts, ranking } = withReplay();
      key('KeyD', 'd');
      session.releaseKeys();
      advance(RANKING_HOLD_MS + 10);
      expect(ranking).not.toHaveBeenCalled();
      key('KeyF', 'f');
      session.releaseKeys();
      // Still down as the focus comes back: its repeats and its release do nothing.
      session.handleKey({ ...keyEvent('KeyF', 'f', 1000), repeat: true });
      up(session, 'KeyF', 1010);
      expect(starts).toEqual([]);
      const focused = session.focused();
      key('F3');
      session.releaseKeys();
      key('ArrowDown');
      advance(10);
      expect(session.focused()).not.toEqual(focused);
    });
  });

  it('steps the chart’s difficulty and level with F3 held and the arrows, and the arrows move the cursor again after', () => {
    const levelEdit = vi.fn();
    const { session, key, advance } = createSession({
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: { levelEdit },
    });
    const focused = session.focused();
    key('F3');
    key('ArrowUp');
    key('ArrowLeft');
    expect(levelEdit.mock.calls.map(([, part, step]) => `${part} ${step}`)).toEqual(['difficulty 1', 'level -1']);
    expect(session.focused()).toEqual(focused);
    up(session, 'F3', 10);
    key('ArrowDown');
    advance(10);
    expect(session.focused()).not.toEqual(focused);
  });
});

describe('SelectSession beatoraja extra keys', () => {
  const BEATORAJA = SELECT_POLICIES.beatoraja;
  const withModifiers = (code: string, ctrlKey: boolean, shiftKey: boolean): SessionKeyEvent => ({
    ...keyEvent(code, code, 0),
    ctrlKey,
    shiftKey,
  });

  it('asks the host to copy the focused chart’s MD5 on Ctrl+F3 and its SHA-256 on Ctrl+Shift+F3', () => {
    const copyChartHash = vi.fn();
    const { session } = createSession({
      policy: BEATORAJA,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: { copyChartHash },
    });
    expect(session.handleKey(withModifiers('F3', true, false))).toBe(true);
    expect(session.handleKey(withModifiers('F3', true, true))).toBe(true);
    expect(copyChartHash.mock.calls).toEqual([
      [expect.objectContaining({ id: 'a' }), 'md5'],
      [expect.objectContaining({ id: 'a' }), 'sha256'],
    ]);
    // Not on F3 alone, nor on a folder bar.
    expect(session.handleKey(withModifiers('F3', false, false))).toBe(false);
    const root = createSession({ policy: BEATORAJA, on: { copyChartHash } });
    expect(root.session.handleKey(withModifiers('F3', true, false))).toBe(false);
  });

  it('hands the host the charts of the focused folder, or of the list shown, on F10', () => {
    const autoplayFolder = vi.fn();
    const atRoot = createSession({
      policy: BEATORAJA,
      browse: { folderPath: [], cursors: [1] },
      on: { autoplayFolder },
    });
    expect(atRoot.key('F10')).toBe(true);
    const inFolder = createSession({
      policy: BEATORAJA,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: { autoplayFolder },
    });
    inFolder.key('F10');
    const ids = autoplayFolder.mock.calls.map(([charts]) => (charts as LibraryChart[]).map((chart) => chart.id).sort());
    expect(ids).toEqual([
      ['a', 'b', 'c'],
      ['a', 'b', 'c'],
    ]);
    // Without a host that plays them, the key is left alone.
    expect(createSession({ policy: BEATORAJA }).key('F10')).toBe(false);
  });

  it('opens the folder the focused chart is in out of a search on 8', () => {
    const { session, key, advance, cues } = createSession({ policy: BEATORAJA });
    session.setSearch('?level >= 2');
    expect(titles(advance(10))).toEqual(['a', 'c']);
    key('ArrowDown', 'ArrowDown');
    expect(focusedTitle(advance(10))).toBe('c');
    key('Digit8', '8');
    const frame = advance(10);
    expect(titles(frame)).toEqual(['a', 'b', 'c']);
    expect(focusedTitle(frame)).toBe('c');
    expect(cues()).toContain('folderOpen');
  });

  it('opens the focused chart’s text file on 9', () => {
    const readtext = vi.fn();
    const { key } = createSession({
      policy: BEATORAJA,
      browse: { folderPath: ['pack'], cursors: [1, 0] },
      on: { readtext },
    });
    expect(key('Digit9', '9')).toBe(true);
    expect(readtext).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });
});

describe('SelectSession with a gamepad', () => {
  /** A press and release of a 1P pad button, as `SessionScene` hands it to the session. */
  const padPress = (session: SelectSession, button: GamepadMenuButton, timeStamp = 0): boolean => {
    const handled = session.handleKey(
      gamepadSessionKeyEvent({ type: 'down', side: '1P', button, repeat: false, timeStamp }),
    );
    session.handleKey(gamepadSessionKeyEvent({ type: 'up', side: '1P', button, repeat: false, timeStamp }));
    return handled;
  };

  it("scrolls with LR2's turntable down, opens with a white key and backs out with key 2", () => {
    const { session, advance, started } = createSession();
    expect(padPress(session, 'scratch-ccw')).toBe(true);
    expect(focusedTitle(advance(10))).toBe('pack');
    padPress(session, 'key5');
    expect(advance(10).browse.path.map((folder) => folder.label)).toEqual(['pack']);
    padPress(session, 'key2');
    expect(focusedTitle(advance(10))).toBe('pack');
    padPress(session, 'key5');
    advance(10);
    padPress(session, 'key7');
    advance(10);
    expect(started).toHaveLength(1);
    expect(started[0]?.autoPlay).toBe(false);
  });

  it("scrolls with beatoraja's turntable up and plays with the D-pad's →", () => {
    const { session, advance, started } = createSession({ policy: SELECT_POLICIES.beatoraja });
    padPress(session, 'scratch-cw');
    expect(focusedTitle(advance(10))).toBe('pack');
    padPress(session, 'right');
    expect(advance(10).browse.path.map((folder) => folder.label)).toEqual(['pack']);
    padPress(session, 'down');
    advance(10);
    padPress(session, 'up');
    advance(10);
    padPress(session, 'right');
    advance(10);
    expect(started).toHaveLength(1);
  });

  it("opens LR2's PLAY OPTION panel with START", () => {
    const { session, advance } = createSession();
    padPress(session, 'start');
    expect(advance(10).panel).toBe(1);
  });
});

describe('the built-in screen’s categories', () => {
  const policy = SELECT_POLICIES['built-in'];

  it('keeps a built-in folder sort independent of the root and restores it on the next visit', () => {
    const { session, intent, advance } = createSession({ policy });
    intent({ type: 'activate' });
    intent({ type: 'activate' });
    expect(session.snapshot().folderPath).toEqual(['Library', 'All tracks']);
    session.setPlayOptions({ sort: 'TITLE' });
    intent({ type: 'browse', command: { type: 'close' } });
    expect(advance(1).playOptions.sort).toBe('OFF');
    intent({ type: 'activate' });
    expect(advance(2).playOptions.sort).toBe('TITLE');
    const saved = session.snapshot();
    const returned = createSession({ policy, browse: saved });
    expect(returned.advance(1).playOptions.sort).toBe('TITLE');
    returned.session.restore({ folderPath: [], cursors: [0] });
    expect(returned.advance(2).playOptions.sort).toBe('OFF');
  });

  it('restores each key filter’s cursor and sort across a return from play', () => {
    const { session, intent } = createSession({ policy });
    intent({ type: 'activate' });
    intent({ type: 'activate' });
    session.setPlayOptions({ sort: 'TITLE' });
    intent({ type: 'browse', command: { type: 'jump', index: 2 } });
    const all = session.snapshot();
    session.setPlayOptions({ keysFilter: 'KEYS_7' });
    session.setPlayOptions({ sort: 'LEVEL' });
    session.restore({ folderPath: [], cursors: [0] });
    // The root has its own choice, independent of the Library folder.
    session.setPlayOptions({ sort: 'LEVEL' });
    const returned = createSession({
      policy,
      browse: session.snapshot(),
      playOptions: { keysFilter: 'KEYS_7', sort: 'LEVEL' },
    });
    returned.session.setPlayOptions({ keysFilter: 'ALL' });
    expect(returned.session.snapshot()).toMatchObject({
      ...all,
      folderSorts: expect.arrayContaining([...all.folderSorts!, ['["KEYS_7","Library","All tracks"]', 'LEVEL']]),
    });
    expect(returned.advance(1).playOptions.sort).toBe('TITLE');
    returned.session.setPlayOptions({ keysFilter: 'KEYS_7' });
    expect(returned.session.snapshot()).toMatchObject({ folderPath: [], list: { sort: 'LEVEL' } });
  });

  it('operates quick filters and returns to the selected chart from another category', () => {
    const { session, advance, started } = createSession({
      policy,
      browse: { folderPath: ['Library'], cursors: [0, 1], focusKey: 'chart:b' },
    });
    const press = (
      button:
        | '1P-start'
        | '1P-select'
        | '1P-key1'
        | '1P-key2'
        | '1P-key3'
        | '1P-key4'
        | '1P-key5'
        | '1P-key6'
        | '1P-key7',
    ) => {
      const event = { ...keyEvent('Gamepad' + button, '', 0), buttons: [button] };
      session.handleKey(event);
      session.handleKey({ ...event, type: 'up' });
    };
    press('1P-start');
    press('1P-select');
    expect(advance(1).panel).toBe(9);
    press('1P-key7');
    expect(session.snapshot().folderPath[0]).not.toBe('Library');
    press('1P-key1');
    expect(session.snapshot().focusKey).toBe('chart:b');
    press('1P-key3');
    expect(session.snapshot().folderFilter?.playableOnly).toBe(true);
    press('1P-key4');
    expect(session.snapshot().folderFilter?.lamp).toBe('NO_PLAY');
    press('1P-key5');
    expect(session.snapshot().folderFilter?.djLevel).toBeDefined();
    press('1P-key2');
    expect(session.snapshot().folderFilter).toBeUndefined();
    press('1P-key6');
    expect(advance(1).playOptions.sort).not.toBe('OFF');
    press('1P-select');
    expect(advance(1).panel).toBeUndefined();
    expect(started).toEqual([]);
  });

  it('lists the library by category, and its records by lamp', () => {
    const records: SelectRecords = {
      chart: (chart) => (chart.id === 'a' ? ({ lamp: 'HARD' } as BestRecord) : undefined),
      course: () => undefined,
    };
    const { session } = createSession({ policy, records });
    const labels = (state: ReturnType<typeof session.snapshot>) => state.folderPath;
    expect(labels(session.snapshot())).toEqual([]);
    session.restore({ folderPath: ['Records', 'HARD CLEAR'], cursors: [0, 0, 0] });
    expect(session.focused()).toMatchObject({ kind: 'chart', chart: { id: 'a' } });
  });

  it("reports the search text for the Registry's search, and lists what it found after the library", () => {
    const searched = vi.fn();
    const { session, advance } = createSession({
      policy,
      library: {
        ...makeLibrary(),
        categories: { registrySearch: { query: 'zz', state: 'done', charts: [makeChart('found', 'reg')] } },
      },
      on: { searched },
    });
    session.setSearch('zz');
    expect(searched).toHaveBeenLastCalledWith('zz');
    expect(titles(advance(10))).toEqual(['Be-Music Registry', 'found']);
    session.setSearch('zz');
    expect(searched).toHaveBeenCalledTimes(1);
    // Results that arrive after the search take the cursor off the heading the search left it on.
    const withSearch = (state: 'searching' | 'done') => ({
      ...makeLibrary(),
      categories: {
        registrySearch: { query: 'yy', state, charts: state === 'done' ? [makeChart('later', 'reg')] : [] },
      },
    });
    const { session: arriving } = createSession({ policy, library: withSearch('searching') });
    arriving.setSearch('yy');
    const place = arriving.snapshot();
    arriving.setLibrary(withSearch('done'));
    expect(arriving.focused()).toMatchObject({ kind: 'chart', chart: { id: 'later' } });
    // As the web player relists: the place taken before the results came is put back, past the heading.
    arriving.restore(place);
    expect(arriving.focused()).toMatchObject({ kind: 'chart', chart: { id: 'later' } });
    // The LR2 and beatoraja screens search the library alone.
    const lr2 = vi.fn();
    createSession({ on: { searched: lr2 } }).session.setSearch('zz');
    expect(lr2).not.toHaveBeenCalled();
  });

  it('reports offline rows in the active folder and drops the count when the filter clears', () => {
    const remote = makeChart('Remote', 'Pack');
    remote.availability = 'unavailable';
    remote.unavailableReason = 'offline';
    const local = makeChart('Local', 'Pack');
    const { session, advance, intent } = createSession({ policy, library: makeCollection([remote, local]) });
    session.restore({
      folderPath: ['Library', 'All tracks'],
      cursors: [0, 0, 0],
      folderFilter: { text: '', source: 'Pack', playableOnly: true },
    });
    expect(advance(1).hiddenOfflineCount).toBe(1);
    intent({ type: 'browse', command: { type: 'folder-filter', filter: undefined } });
    expect(advance(2).hiddenOfflineCount).toBe(0);
  });

  it.each(['package', 'artist', 'team'] as const)(
    'links a %s to the focused chart’s course and restores the filtered position',
    (kind) => {
      const a = makeChart('A', 'Pack');
      const b = makeChart('B', 'Pack');
      const other = makeChart('Other', 'Pack');
      const origin = { kind, label: 'Pack', charts: [a, b] };
      const grades = makeCourseFolder(
        'Grades',
        [other, a, b].map((chart) => makeCourse(chart.id, { stages: [{ title: 'same', chart }] })),
      );
      const library = {
        ...makeCollection([a, b]),
        categories: {
          packages: kind === 'package' ? [origin] : [],
          creators: kind !== 'package' ? [origin] : [],
          courses: [grades],
        },
      };
      const { session, key } = createSession({ policy, library });
      const path = ['Added from', kind === 'package' ? 'Packages' : 'Creators', 'Pack'];
      session.restore({
        folderPath: path,
        cursors: [0, 0, 0, 1],
        focusKey: 'chart:B',
        folderFilter: { text: '', source: 'Pack', playableOnly: true },
      });
      expect(session.snapshot().focusKey).toBe('chart:B');
      expect(key('F10')).toBe(true);
      expect(session.snapshot()).toMatchObject({ folderPath: ['Courses', 'Grades'], focusKey: 'course:B' });
      const returned = createSession({ policy, library, browse: session.snapshot() });
      returned.key('F10');
      expect(returned.session.snapshot()).toMatchObject({
        folderPath: path,
        focusKey: 'chart:B',
        folderFilter: { source: 'Pack' },
      });
    },
  );

  it.each(['', 'Beta'])('only uses visible siblings for related courses with filter "%s"', (text) => {
    const a = makeChart('A', 'Pack');
    const b = makeChart('Beta', 'Pack');
    const library = {
      ...makeCollection([a, b]),
      categories: {
        packages: [{ kind: 'package' as const, label: 'Pack', charts: [a, b] }],
        courses: [
          makeCourseFolder('Grades', [
            makeCourse('Unknown', { stages: [{ title: 'Beta' }] }),
            makeCourse('Related', { stages: [{ title: 'A', chart: a }] }),
          ]),
        ],
      },
    };
    const { session, key } = createSession({ policy, library });
    session.restore({
      folderPath: ['Added from', 'Packages', 'Pack'],
      cursors: [0, 0, 0, 1],
      focusKey: 'chart:Beta',
      folderFilter: { text, source: 'Pack', playableOnly: true },
    });
    expect(session.snapshot().focusKey).toBe('chart:Beta');
    key('F10');
    if (text) expect(session.snapshot().folderPath).toEqual(['Courses']);
    else expect(session.snapshot().focusKey).toBe('course:Related');
  });

  it('switches between music and courses across a play', () => {
    const library = {
      ...makeCollection([]),
      categories: { courses: [makeCourseFolder('Grades', [makeCourse('Dan')])] },
    };
    const { session, key } = createSession({ policy, library });
    session.restore({ folderPath: ['Library'], cursors: [0, 0] });
    session.setPlayOptions({ sort: 'TITLE' });
    expect(key('F10')).toBe(true);
    expect(session.snapshot().folderPath).toEqual(['Courses']);
    session.restore({ folderPath: ['Courses', 'Grades'], cursors: [0, 0, 0] });
    session.setPlayOptions({ sort: 'LEVEL' });
    const returned = createSession({ policy, library, browse: session.snapshot(), playOptions: { sort: 'LEVEL' } });
    returned.key('F10');
    expect(returned.session.snapshot()).toMatchObject({ folderPath: ['Library'], list: { sort: 'TITLE' } });
    returned.key('F10');
    expect(returned.session.snapshot()).toMatchObject({ folderPath: ['Courses', 'Grades'], list: { sort: 'LEVEL' } });
  });

  it('marks a fixed course independently of its stages', () => {
    const library = {
      ...makeCollection([]),
      categories: { courses: [makeCourseFolder('Grades', [makeCourse('Dan')])] },
    };
    const { session, key } = createSession({ policy, library });
    session.restore({ folderPath: ['Courses', 'Grades'], cursors: [0, 0, 0] });
    expect(key('F9')).toBe(true);
    expect(session.snapshot().favorites?.courses).toHaveLength(1);
    expect(session.snapshot().favorites?.charts).toEqual([]);
    session.restore({ folderPath: ['Favorites', 'Courses'], cursors: [0, 0, 0] });
    expect(session.focused()).toMatchObject({ kind: 'course', course: { id: 'Dan' } });
    key('F9');
    expect(session.snapshot().favorites?.courses).toEqual([]);
  });

  it('keeps the favourites for the host and lists them at once', () => {
    const favorites = vi.fn();
    const { session, intent } = createSession({
      policy,
      favorites: { music: [], charts: ['x'] },
      browse: { folderPath: ['Library'], cursors: [0, 1], focusKey: 'chart:b' },
      on: { favorites },
    });
    intent({ type: 'browse', command: { type: 'favorite', list: 'charts' } });
    expect(favorites).toHaveBeenLastCalledWith({ music: [], charts: ['x', 'b'] });
    // The cursor stays on its bar, and the Favorites category lists the chart now.
    expect(session.focused()).toMatchObject({ kind: 'chart', chart: { id: 'b' } });
    session.restore({ folderPath: ['Favorites', 'Charts'], cursors: [0, 0, 1] });
    expect(session.focused()).toMatchObject({ kind: 'chart', chart: { id: 'b' } });
  });

  /** An empty library with the Registry's offer: `packages` Packages and `newest` charts, the newest read further. */
  const offered = (packages: number, newest: number, reading: { packages?: boolean; newest?: boolean } = {}) => ({
    ...makeCollection([]),
    categories: {
      explore: {
        packages: {
          packages: Array.from({ length: packages }, (_, i) => ({ label: `Pack ${i}`, charts: [], moreId: `p${i}` })),
          loading: reading.packages,
        },
        newest: {
          charts: Array.from({ length: newest }, (_, i) => makeChart(`n${i}`, 'reg')),
          loading: reading.newest,
          moreId: 'newest',
        },
      },
    },
  });

  it('opens an empty library on the Packages, listed while it is read, and keeps the place as it arrives', () => {
    const { session, advance } = createSession({ policy, library: offered(0, 0, { packages: true, newest: true }) });
    expect(session.snapshot()).toMatchObject({ folderPath: ['Discover the Registry'], focusKey: 'folder:Packages' });
    expect(focusedTitle(advance(16))).toBe('Packages');
    session.setLibrary(offered(3, 0, { newest: true }));
    expect(session.snapshot()).toMatchObject({ folderPath: ['Discover the Registry'], focusKey: 'folder:Packages' });
    // A library with charts in it opens on the root, as before.
    const { session: filled } = createSession({ policy });
    expect(filled.snapshot().folderPath).toEqual([]);
  });

  it('opens the first library on the root, unless the player has moved meanwhile', () => {
    const empty = offered(3, 5);
    const filled = { ...makeLibrary(), categories: empty.categories };
    const favorites = { music: [], charts: ['b'] };
    const { session: unmoved } = createSession({ policy, library: empty, favorites });
    unmoved.setLibrary(filled);
    expect(unmoved.snapshot()).toMatchObject({ folderPath: [], favorites });

    const { session: moved } = createSession({ policy, library: empty });
    const place = { folderPath: ['Discover the Registry', 'New'], focusKey: 'chart:n2' };
    moved.restore({ ...place, cursors: [0, 1, 2] });
    expect(moved.snapshot()).toMatchObject(place);
    moved.setLibrary(filled);
    expect(moved.snapshot()).toMatchObject(place);
  });

  it('asks the host for the next part as the cursor nears the end, once per place', () => {
    const more = vi.fn();
    const library = offered(0, 30);
    const { session, advance, intent } = createSession({
      policy,
      library,
      browse: { folderPath: ['Discover the Registry', 'New'], cursors: [0, 0, 0] },
      on: { more },
    });
    advance(16);
    expect(more).not.toHaveBeenCalled();
    // Up from the first bar wraps to the last: the next part is asked for at once, and once.
    intent({ type: 'browse', command: { type: 'move', delta: -1 } });
    advance(16);
    advance(16);
    expect(more).toHaveBeenCalledExactlyOnceWith('newest');
    // Moving on asks again (a part that could not be read is tried again); while it is read, nothing is asked.
    intent({ type: 'browse', command: { type: 'move', delta: -1 } });
    advance(16);
    expect(more).toHaveBeenCalledTimes(2);
    session.setLibrary(offered(0, 30, { newest: true }));
    intent({ type: 'browse', command: { type: 'move', delta: -1 } });
    advance(16);
    expect(more).toHaveBeenCalledTimes(2);
    expect(session.frame(48).entries.at(-1)).toMatchObject({ folder: { kind: 'loading' } });
  });

  it('asks for the charts of a Package once its folder is opened, and again when it is opened again', () => {
    const more = vi.fn();
    const { session, advance } = createSession({ policy, library: offered(2, 0), on: { more } });
    advance(16);
    expect(more).not.toHaveBeenCalled();
    const open = () => {
      session.restore({ folderPath: ['Discover the Registry', 'Packages', 'Pack 1'], cursors: [0, 0, 1, 0] });
      advance(16);
    };
    open();
    advance(16);
    expect(more).toHaveBeenCalledExactlyOnceWith('p1');
    // Its charts could not be read: opening it again asks again.
    session.restore({ folderPath: ['Discover the Registry', 'Packages'], cursors: [0, 0, 1] });
    advance(16);
    open();
    expect(more).toHaveBeenCalledTimes(2);
  });

  it('carries a chart over from another family’s tree', () => {
    const { session } = createSession({
      policy,
      browse: { folderPath: ['pack'], cursors: [1, 2], focusKey: 'chart:c' },
    });
    expect(session.snapshot()).toMatchObject({ folderPath: ['Library', 'All tracks'], focusKey: 'chart:c' });
  });
});

describe('the charts around the cursor', () => {
  it('lists the nearest rows first and skips what is no chart', () => {
    const entries = [
      { kind: 'folder' as const, folder: { label: 'f', charts: [] } },
      ...['a', 'b', 'c', 'd'].map((id) => ({ kind: 'chart' as const, chart: makeChart(id, 'pack') })),
    ];
    const around = (cursor: number, rows: number) => chartsAround(entries, cursor, rows).map(({ id }) => id);
    expect(around(2, 1)).toEqual(['b', 'c', 'a']);
    expect(around(0, 2)).toEqual(['a', 'b']);
    expect(around(4, 9)).toEqual(['d', 'c', 'b', 'a']);
    expect(chartsAround([], 0, 9)).toEqual([]);
  });

  it.each(['built-in', 'lr2', 'beatoraja'] as const)('reports them on a %s screen, and not for a redraw', (family) => {
    const around = vi.fn<NonNullable<SelectSessionEvents['around']>>();
    const library = makeCollection(['a', 'b', 'c'].map((id) => makeChart(id, 'pack')));
    const browse = { folderPath: ['pack'], cursors: [0, 0], focusKey: 'chart:a' };
    const { session, advance } = createSession({ library, policy: SELECT_POLICIES[family], browse, on: { around } });
    around.mockClear();
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    advance(16);
    expect(around).toHaveBeenCalledTimes(1);
    advance(16);
    session.setLibrary(library);
    advance(16);
    expect(around).toHaveBeenCalledTimes(1);
    session.refreshRecords();
    advance(16);
    expect(around).toHaveBeenCalledTimes(2);
  });
});

it('restores the last chart on re-entering Library', () => {
  const { session, intent } = createSession({
    policy: SELECT_POLICIES['built-in'],
    browse: { folderPath: ['Library'], cursors: [0, 1], focusKey: 'chart:b' },
  });
  expect(session.snapshot().focusKey).toBe('chart:b');
  intent({ type: 'browse', command: { type: 'close' } });
  intent({ type: 'activate' });
  expect(session.snapshot().folderPath).toEqual(['Library', 'All tracks']);
  expect(session.snapshot().focusKey).toBe('chart:b');
});

it('remembers a closed folder across sessions and follows its chart after reordering', () => {
  const policy = SELECT_POLICIES['built-in'];
  const first = createSession({ policy, browse: { folderPath: ['Library'], cursors: [0, 1], focusKey: 'chart:b' } });
  first.intent({ type: 'browse', command: { type: 'close' } });
  const browse = JSON.parse(JSON.stringify(first.session.snapshot()));
  const library = makeCollection([makeChart('x', 'pack'), makeChart('a', 'pack'), makeChart('b', 'pack')], [], {});
  const next = createSession({ policy, browse, library });
  next.intent({ type: 'activate' });
  expect(next.session.snapshot().focusKey).toBe('chart:b');
  expect(next.session.snapshot().cursors.at(-1)).toBe(2);
});
