import {
  BEATORAJA_TEXT,
  TIMER_FADEOUT,
  TIMER_PLAY,
  TIMER_READY,
  TIMER_SCENE_START,
  TIMER_STARTINPUT,
  type BeatorajaSkin,
} from '@be-music/skin-beatoraja';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart } from '@be-music/player-scene-model';
import type { HostChartFacts } from '../../collection/chart-facts.ts';
import 'pixi.js/events';
import { Container, EventBoundary, FederatedPointerEvent, Graphics } from 'pixi.js';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaPlaySkinView } from './skin-view.ts';
import {
  beatorajaSceneNowMs,
  BeatorajaSkinStage,
  DEFAULT_BEATORAJA_FADEOUT_MS,
  fitBeatorajaViewToStage,
  resolveBeatorajaFadeOutMs,
  resolveBeatorajaSceneTimers,
  resolveBeatorajaSkinTimingMs,
  resolveBeatorajaChartText,
  resolveSkinCustomOffsets,
} from './scene-frame.ts';

function makeSong(overrides: Partial<LibraryChart> = {}): LibraryChart {
  const chart = createEmptyJSON();
  chart.metadata.extras.SUBARTIST = 'movie:artist';
  return {
    id: 'song',
    sourceId: 'source',
    sourceLabel: 'Source',
    sourceKind: 'files',
    chartPath: 'song/main.bms',
    directoryLabel: 'Song Folder',
    fileLabel: 'main.bms',
    title: 'Title',
    subtitle: 'Sub',
    artist: 'Artist',
    genre: 'Genre',
    bpm: 130,
    totalNotes: 1,
    chart,
    ...overrides,
  };
}

const skin = { name: 'Skin Name', author: 'Skin Author' } as BeatorajaSkin;

describe('resolveSkinCustomOffsets', () => {
  const offset = [{ name: 'Grow', id: 50, w: true, h: true }];
  const customOffset = { Grow: { x: 9, w: 60, h: 40 }, 'Notes offset': { h: 3 }, Gone: { x: 1 } };

  it("reads the player's values by the ids of the skin, on the axes it offers", () => {
    const offsets = resolveSkinCustomOffsets({ skin: { type: 5, offset }, skinConfig: { customOffset } });
    expect([...offsets]).toEqual([[50, { x: 0, y: 0, w: 60, h: 40, r: 0, a: 0 }]]);
    expect(resolveSkinCustomOffsets({ skin: { type: 5, offset } }).size).toBe(0);
  });

  it('counts the offsets every play skin has on a play', () => {
    const offsets = resolveSkinCustomOffsets({ skin: { type: 0, offset }, skinConfig: { customOffset } });
    expect(new Set(offsets.keys())).toEqual(new Set([30, 50]));
    expect(offsets.get(30)).toMatchObject({ h: 3 });
  });
});

describe('resolveBeatorajaChartText', () => {
  it('resolves shared song, skin, and directory text refs', () => {
    const chartEntry = makeSong();

    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.TITLE, { chart: chartEntry, skin })).toBe('Title');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLTITLE, { chart: chartEntry, skin })).toBe('Title Sub');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.GENRE, { chart: chartEntry, skin })).toBe('Genre');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLARTIST, { chart: chartEntry, skin })).toBe(
      'Artist movie:artist',
    );
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SKIN_NAME, { chart: chartEntry, skin })).toBe('Skin Name');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SKIN_AUTHOR, { chart: chartEntry, skin })).toBe('Skin Author');
    // beatoraja names the folder on the select screen alone.
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.DIRECTORY, { chart: chartEntry, skin })).toBe('');
  });

  it('reads the difficulty table refs as empty: no table is known', () => {
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.TABLE_NAME, { skin })).toBe('');
  });

  it('leaves empty the texts listed here alone', () => {
    // The rest of the lists: `unanswered-ids.ts` of `@be-music/skin-beatoraja`.
    const unanswered: readonly number[] = [
      // The one a play is compared with; decide is not told of a target.
      BEATORAJA_TEXT.RIVAL,
      BEATORAJA_TEXT.TARGET,
      // The song list's.
      BEATORAJA_TEXT.SEARCHWORD,
      BEATORAJA_TEXT.DIRECTORY,
      // What a result was scored under.
      BEATORAJA_TEXT.SCORING_RULE,
      BEATORAJA_TEXT.PRIMARY_SCORING_DETAILS,
      // The judge ruleset, which the view does not pass on.
      BEATORAJA_TEXT.PRIMARY_SCORING_RULE,
      BEATORAJA_TEXT.DISPLAY_SCORING_RULE,
      BEATORAJA_TEXT.CONFIGURED_PRIMARY_SCORING_RULE,
    ];
    const titles = Array.from({ length: 10 }, (_, index) => `Stage ${index + 1}`);
    const options: Required<Parameters<typeof resolveBeatorajaChartText>[1]> = {
      chart: makeSong(),
      skin,
      playerName: 'Player',
      playOptions: { ...DEFAULT_PLAY_OPTIONS, scoreTarget: 'RATE_AAA' },
      course: { kind: 'nonstop', title: 'Course', stageIndex: 0, stages: titles.map((title) => ({ title })) },
      hostFacts: { hashes: { md5: 'aa', sha256: 'bb' }, table: { name: 'Table', level: '12' } },
      host: { version: 'Version', rankingName: 'Ranking', rankingPlayerName: 'Me' },
    };
    const empty = Object.values(BEATORAJA_TEXT).filter((id) => (resolveBeatorajaChartText(id, options) ?? '') === '');
    expect(new Set(empty)).toEqual(new Set(unanswered));
  });

  it("names the chart's file by the hashes the host knows, and the options", () => {
    const chartEntry = makeSong();
    const read = (ref: number, hostFacts?: HostChartFacts) =>
      resolveBeatorajaChartText(ref, { chart: chartEntry, skin, playOptions: DEFAULT_PLAY_OPTIONS, hostFacts });
    expect([1030, 1031].map((ref) => read(ref))).toEqual(['', '']);
    const hashes = { md5: '0'.repeat(32), sha256: '1'.repeat(64) };
    expect([1030, 1031].map((ref) => read(ref, { hashes }))).toEqual([hashes.md5, hashes.sha256]);
    expect(read(61)).toBeTruthy();
  });

  it("reads the player's name, and the course title before a course stage", () => {
    const chartEntry = makeSong();
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.PLAYER, { chart: chartEntry, skin, playerName: 'Me' })).toBe('Me');
    const course = { kind: 'grade', title: 'Course', stages: [{ title: 'First' }, { title: 'Second' }] } as const;
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.TITLE, { chart: chartEntry, skin, course })).toBe('Course');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.FULLTITLE, { chart: chartEntry, skin, course })).toBe('Course');
    expect(resolveBeatorajaChartText(BEATORAJA_TEXT.SUBTITLE, { chart: chartEntry, skin, course })).toBe('Sub');
    expect([150, 151, 152].map((id) => resolveBeatorajaChartText(id, { chart: chartEntry, skin, course }))).toEqual([
      'First',
      'Second',
      '',
    ]);
  });
});

describe('resolveBeatorajaChartText before a course stage', () => {
  // The app names the song after the course and drops the stage's own lines, as LR2's decide screen shows it.
  const { subtitle: _subtitle, genre: _genre, artist: _artist, ...stripped } = makeSong();
  const chartEntry = { ...stripped, title: 'Course' };
  const stages = [
    { title: 'First', subtitle: '[SPA]', genre: 'TRANCE', artist: 'DJ A' },
    { title: 'Second', subtitle: '[SPH]', genre: 'HOUSE', artist: 'DJ B' },
  ];
  const read = (stageIndex?: number) =>
    [10, 11, 12, 13, 14, 15, 16].map((id) =>
      resolveBeatorajaChartText(id, {
        chart: chartEntry,
        skin,
        course: { kind: 'grade', title: 'Course', stages, ...(stageIndex !== undefined ? { stageIndex } : {}) },
      }),
    );

  it("names the course on the titles, and keeps the stage's subtitle, genre and artist", () => {
    expect(read(0)).toEqual(['Course', '[SPA]', 'Course', 'TRANCE', 'DJ A', 'movie:artist', 'DJ A movie:artist']);
    expect(read(1).slice(1, 5)).toEqual(['[SPH]', 'Course', 'HOUSE', 'DJ B']);
  });

  it('reads the chart alone without a stage', () => {
    expect(read()).toEqual(['Course', '', 'Course', '', '', 'movie:artist', 'movie:artist']);
  });
});

describe('resolveBeatorajaSkinTimingMs', () => {
  it('resolves finite skin timing fields with a fallback', () => {
    expect(resolveBeatorajaSkinTimingMs(250, 500)).toBe(250);
    expect(resolveBeatorajaSkinTimingMs(undefined, 500)).toBe(500);
    expect(resolveBeatorajaSkinTimingMs(Number.NaN, 500)).toBe(500);
    expect(resolveBeatorajaSkinTimingMs(-1, 500, { min: 0 })).toBe(500);
  });
});

describe('resolveBeatorajaFadeOutMs', () => {
  it("reads the skin's fadeout, else the reference themes' 500 ms", () => {
    expect(resolveBeatorajaFadeOutMs(200)).toBe(200);
    expect(resolveBeatorajaFadeOutMs(800)).toBe(800);
    expect(resolveBeatorajaFadeOutMs(0)).toBe(0);
    expect(resolveBeatorajaFadeOutMs(undefined)).toBe(DEFAULT_BEATORAJA_FADEOUT_MS);
    expect(DEFAULT_BEATORAJA_FADEOUT_MS).toBe(500);
    expect(resolveBeatorajaFadeOutMs(-1)).toBe(500);
    expect(resolveBeatorajaFadeOutMs(Number.NaN)).toBe(500);
  });
});

describe('resolveBeatorajaSceneTimers', () => {
  const clock = { nowMs: 1100, enteredAtMs: 1000 };

  it("runs the scene, input, READY and PLAY timers on the screen's own clock", () => {
    expect(beatorajaSceneNowMs(clock)).toBe(100);
    const timers = resolveBeatorajaSceneTimers({ clock, inputOpenAtMs: 1500 }, 'input');
    expect([...timers]).toEqual([
      [TIMER_SCENE_START, 0],
      [TIMER_STARTINPUT, 500],
      [TIMER_READY, 500],
      [TIMER_PLAY, 500],
    ]);
    expect(timers.has(TIMER_FADEOUT)).toBe(false);
  });

  it('starts supported JSON/Lua result graph and score-update timers at entry, independently of input', () => {
    const timers = resolveBeatorajaSceneTimers({ clock, inputOpenAtMs: 1500 }, 'entry', 'result');
    expect(timers.get(150)).toBe(0);
    expect(timers.get(151)).toBe(0);
    expect(timers.get(152)).toBe(0);
    expect(resolveBeatorajaSceneTimers({ clock, inputOpenAtMs: 1500 }, 'input').has(150)).toBe(false);
    const next = resolveBeatorajaSceneTimers(
      { clock: { enteredAtMs: 9000, nowMs: 9100 }, inputOpenAtMs: 9500 },
      'entry',
      'result',
    );
    expect(next.get(150)).toBe(0);
    expect(next.get(152)).toBe(0);
  });

  it('starts READY and PLAY at the entry, and the fade-out once the screen leaves', () => {
    const timers = resolveBeatorajaSceneTimers({ clock, inputOpenAtMs: 1500, leaving: { atMs: 1800 } }, 'entry');
    expect(timers.get(TIMER_READY)).toBe(0);
    expect(timers.get(TIMER_PLAY)).toBe(0);
    expect(timers.get(TIMER_FADEOUT)).toBe(800);
  });
});

describe('fitBeatorajaViewToStage', () => {
  const host = { app: { screen: { width: 2000, height: 1200 } } } as unknown as PixiSceneHost;
  const NEVER_FITTED = { width: 0, height: 0 };

  /** Where the canvas of a 1000 x 500 skin lands on a 2000 x 1200 screen. */
  function fit(overall?: Parameters<typeof fitBeatorajaViewToStage>[4]) {
    const container = new Container();
    const view = { width: 1000, height: 500, container };
    expect(fitBeatorajaViewToStage(host, view, new Graphics(), NEVER_FITTED, overall)).toEqual(host.app.screen);
    return { x: container.x, y: container.y, scaleX: container.scale.x, scaleY: container.scale.y };
  }

  it('scales the canvas to the screen and centres it', () => {
    expect(fit()).toEqual({ x: 0, y: 100, scaleX: 2, scaleY: 2 });
  });

  it("moves it and grows it from its bottom left by the player's offset, in percent", () => {
    expect(fit({ x: 10, y: 5, w: 0, h: 0 })).toEqual({ x: 200, y: 50, scaleX: 2, scaleY: 2 });
    // The bottom left stays: 100 + 1000 = 1100 down the screen.
    expect(fit({ x: 0, y: 0, w: 50, h: -10 })).toEqual({ x: 0, y: 200, scaleX: 3, scaleY: 1.8 });
  });

  it('does nothing until the screen changes', () => {
    const view = { width: 1000, height: 500, container: new Container() };
    expect(fitBeatorajaViewToStage(host, view, new Graphics(), { width: 2000, height: 1200 })).toBeUndefined();
  });
});

describe('BeatorajaSkinStage', () => {
  it('follows the pointer on the canvas, off it until the pointer first moves', () => {
    const view = { width: 1000, height: 500, container: new Container(), dispose: () => undefined };
    const stage = new BeatorajaSkinStage(view as unknown as BeatorajaPlaySkinView);
    stage.fitTo({ app: { screen: { width: 2000, height: 1200 } } } as unknown as PixiSceneHost);
    expect(stage.pointer).toEqual({ x: -1, y: -1 });

    const boundary = new EventBoundary(stage.root);
    const move = new FederatedPointerEvent(boundary);
    Object.assign(move, { type: 'pointermove', pointerType: 'mouse', pointerId: 1 });
    move.global.set(200, 300);
    boundary.mapEvent(move);
    // Drawn at twice its size, 100 down the screen.
    expect(stage.pointer).toEqual({ x: 100, y: 100 });
    // Lua counts from the bottom of the canvas, and has the place on the screen too.
    expect(stage.input).toMatchObject({ mouseX: 100, mouseY: 400, screenX: 200, screenY: 300 });
    // The listener takes no click of its own.
    expect(boundary.hitTest(200, 300)).toBeFalsy();
  });
});
