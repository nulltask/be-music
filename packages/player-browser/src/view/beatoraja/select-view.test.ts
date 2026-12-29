// Pixi's event mixin (`eventMode`, `isInteractive`) is installed by its events entry; nothing else loads it in Node.
import 'pixi.js/events';
import {
  BEATORAJA_BUTTON,
  BEATORAJA_OP,
  TIMER_SONGBAR_CHANGE,
  type BeatorajaSkin,
  type BeatorajaSkinConfig,
} from '@be-music/skin-beatoraja';
import type { SelectRecords } from '../types.ts';
import { Container, EventBoundary, FederatedPointerEvent, Matrix, Sprite, Text, Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { BrowserChartCollection } from '../../collection/types.ts';
import type { BeatorajaKit } from '../../host/family-kit.ts';
import { SILENT_AUDIO } from '../../runtime/audio-analysis.ts';
import { BEATORAJA_SORTS } from '@be-music/skin-beatoraja/scene';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { SELECT_POLICIES } from '../../session/select/select-policy.ts';
import { SelectSession, type SelectAudio } from '../../session/select/select-session.ts';
import { makeChart, makeCollection, makeCourse, makeCourseFolder } from '../../session/select/test-support.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../skin/beatoraja/textures.ts';
import type { SelectFrame } from '../types.ts';
import { BeatorajaSelectView, type BeatorajaSelectViewOptions } from './select-view.ts';

let canvas = new EventTarget();
beforeEach(() => {
  canvas = new EventTarget();
});
const HOST = {
  app: {
    get canvas() {
      return canvas;
    },
    screen: { width: 1280, height: 720 },
  },
} as unknown as PixiSceneHost;
const MOUSE = { button: 0, pointerType: 'mouse' };
const FINGER = { button: 0, pointerType: 'touch' };

function beatorajaSelectKit(skinConfig?: BeatorajaSkinConfig): BeatorajaKit {
  const skin: BeatorajaSkin = { type: 5, w: 1280, h: 720, image: [], destination: [] };
  const empty = new Map<number | string, Texture>();
  const textures: BeatorajaTextureCache = {
    get: (id) => empty.get(id),
    values: () => empty.values(),
    pathOf: () => undefined,
  };
  return {
    family: 'beatoraja',
    kit: { skin, textures, files: new Map(), ...(skinConfig !== undefined ? { skinConfig } : {}) },
  };
}

function createAudio(): SelectAudio {
  return {
    playBGM: vi.fn(async () => true),
    stopBGM: vi.fn(),
    playCue: vi.fn(async () => true),
    playJingle: vi.fn(async () => true),
    stopOwned: vi.fn(),
    resume: vi.fn(),
    preview: { focus: vi.fn(), playWindow: vi.fn(), prepareWindows: vi.fn(), stop: vi.fn(), playing: false },
    analyzer: { sample: () => SILENT_AUDIO },
  };
}

/** What the tests reach of the view. */
type ViewInternals = {
  scrollPosition: number;
  handleButtonAction(act: number, back: boolean): void;
  handleRowPointerTap(rowOffset: number, pointer: { button: number; pointerType: string }): void;
  rows: { centreRowIndex: number };
  skinState: { resolveSelectionRefValue(ref: number): number; resolveSelectionText(ref: number): string | undefined };
  chartImages: { resolveChartImageForFocus(id: number): Texture | undefined };
};

/**
 * The beatoraja select view drawing a select session's frames under the beatoraja policy, its intents going back to the
 * session, on a clock the test moves.
 */
function setup(
  library: BrowserChartCollection,
  options: { kit?: BeatorajaKit; view?: BeatorajaSelectViewOptions; records?: SelectRecords } = {},
) {
  let clock = 0;
  const start = vi.fn();
  const session = new SelectSession({
    library,
    sounds: {},
    audio: createAudio(),
    policy: SELECT_POLICIES.beatoraja,
    now: () => clock,
    ...(options.records !== undefined ? { records: options.records } : {}),
    on: { start },
  });
  const view = new BeatorajaSelectView(options.kit ?? beatorajaSelectKit(), options.view);
  view.attach(HOST, (intent) => session.dispatch(intent));
  session.enter(0);
  const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
  const draw = (ms = clock): SelectFrame => {
    clock = ms;
    const frame = session.frame(ms);
    view.draw(frame);
    return frame;
  };
  const context = (): BeatorajaRenderContext => update.mock.calls.at(-1)![0] as BeatorajaRenderContext;
  const internals = view as unknown as ViewInternals;
  const press = (act: number, back = false): SelectFrame => {
    internals.handleButtonAction(act, back);
    return draw();
  };
  return { session, view, draw, context, internals, press, start };
}

/** The bar under the cursor: a chart's id, a folder's label or a course's id. */
function focused(frame: SelectFrame): string | undefined {
  const entry = frame.entries[frame.cursor];
  if (entry === undefined) return undefined;
  return entry.kind === 'chart' ? entry.chart.id : entry.kind === 'folder' ? entry.folder.label : entry.course.id;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BeatorajaSelectView', () => {
  it("draws the focused bar's ops, the record's lamp and the skin's options on the screen's own clock", () => {
    const library = makeCollection([makeChart('a', 'pack'), makeChart('b', 'pack')]);
    const records: SelectRecords = {
      chart: (chart) => (chart.id === 'b' ? { lamp: 'HARD', playCount: 1 } : undefined),
      course: () => undefined,
    };
    const { draw, context, session } = setup(library, {
      kit: beatorajaSelectKit({ offset: 0, option: { 900: 901 }, file: {} }),
      records,
    });
    draw(250);
    expect(context().nowMs).toBe(250);
    expect(context().activeOps.has(BEATORAJA_OP.FOLDERBAR)).toBe(true);
    expect(context().activeOps.has(901)).toBe(true);
    session.dispatch({ type: 'activate' });
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    draw(300);
    const ops = context().activeOps;
    expect(ops.has(BEATORAJA_OP.SONGBAR)).toBe(true);
    expect(ops.has(BEATORAJA_OP.CLEAR_LAMP_HARD)).toBe(true);
    expect(ops.has(BEATORAJA_OP.FOLDERBAR)).toBe(false);
  });

  it('starts the bar-change timer at the entry and whenever the bar under the cursor changes', () => {
    const { draw, context, session } = setup(makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]));
    draw(100);
    expect(context().getTimerStart(TIMER_SONGBAR_CHANGE)).toBe(0);
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    draw(500);
    expect(context().getTimerStart(TIMER_SONGBAR_CHANGE)).toBe(500);
    draw(600);
    expect(context().getTimerStart(TIMER_SONGBAR_CHANGE)).toBe(500);
  });

  it('steps the browse position’s key filter and sort on MODE and SORT, Shift stepping back', () => {
    const { draw, press } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    // beatoraja's `ModeFilter` steps to 7 KEYS first, whatever the order of the images.
    expect(press(BEATORAJA_BUTTON.MODE).browse.list.keysFilter).toBe('KEYS_7');
    expect(press(BEATORAJA_BUTTON.MODE, true).browse.list.keysFilter).toBe('ALL');
    expect(press(BEATORAJA_BUTTON.MODE, true).browse.list.keysFilter).toBe('KEYS_48');
    expect(press(BEATORAJA_BUTTON.SORT).browse.list.sort).toBe('TITLE');
    expect(press(BEATORAJA_BUTTON.SORT, true).browse.list.sort).toBe('OFF');
    expect(press(BEATORAJA_BUTTON.SORT, true).browse.list.sort).toBe('LASTPLAY');
  });

  it('steps on when MODE or SORT is pressed again before the next frame', () => {
    const { draw, internals } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    internals.handleButtonAction(BEATORAJA_BUTTON.SORT, false);
    internals.handleButtonAction(BEATORAJA_BUTTON.SORT, false);
    internals.handleButtonAction(BEATORAJA_BUTTON.MODE, false);
    internals.handleButtonAction(BEATORAJA_BUTTON.MODE, false);
    expect(draw().browse.list).toMatchObject({ sort: 'ARTIST', keysFilter: 'KEYS_14' });
  });

  it("draws the focused chart's record: its numbers, its rank and its rates", () => {
    const chart = { ...makeChart('a', 'pack'), totalNotes: 100 };
    const { draw, context, session, view } = setup(makeCollection([chart, makeChart('b', 'pack')]), {
      records: {
        chart: ({ id }) => (id === 'a' ? { lamp: 'HARD', playCount: 4, exScore: 160, maxCombo: 90 } : undefined),
        course: () => undefined,
      },
    });
    draw();
    session.dispatch({ type: 'activate' });
    draw();
    const { stage } = view as unknown as { stage: { view: { lua: { options: BeatorajaPlaySkinViewOptions } } } };
    const { resolveNumberValue, resolveGraphValue } = stage.view.lua.options;
    expect([71, 75, 77].map((id) => resolveNumberValue?.(id))).toEqual([160, 90, 4]);
    // 80 %: AA (seven ninths and more).
    expect(resolveGraphValue?.(110)).toBeCloseTo(0.8);
    expect(context().activeOps.has(BEATORAJA_OP.RANK_AA)).toBe(true);
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    draw();
    expect(resolveNumberValue?.(71)).toBeUndefined();
    expect(context().activeOps.has(BEATORAJA_OP.RANK_AA)).toBe(false);
  });

  it('steps through every sort, those that share an image too', () => {
    const { draw, press } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    const sorts = BEATORAJA_SORTS.map(() => press(BEATORAJA_BUTTON.SORT).browse.list.sort);
    expect(sorts).toEqual([...BEATORAJA_SORTS.slice(1), 'OFF']);
  });

  it('opens the skin settings from SKINSELECT', () => {
    const { draw, internals, view } = setup(makeCollection([makeChart('a', 'pack')]));
    const emit = vi.fn();
    view.attach(HOST, emit);
    draw();
    internals.handleButtonAction(BEATORAJA_BUTTON.SKINSELECT, false);
    expect(emit).toHaveBeenCalledWith({ type: 'skin-config' });
  });

  it('starts the chart from PLAY, AUTO and PRACTICE, and marks its favourites', () => {
    const { draw, press, start, session } = setup(makeCollection([makeChart('a', 'pack')]));
    session.dispatch({ type: 'activate' });
    draw();
    press(BEATORAJA_BUTTON.PLAY);
    press(BEATORAJA_BUTTON.AUTOPLAY);
    // PRACTICE starts in the practice mode and PLAY in the regular one.
    expect(press(BEATORAJA_BUTTON.PRACTICE).playOptions.practice).toBe(true);
    expect(start.mock.calls.map(([, options]) => options)).toEqual([
      { autoPlay: false },
      { autoPlay: true },
      { autoPlay: false },
    ]);
    expect(press(BEATORAJA_BUTTON.PLAY).playOptions.practice).toBe(false);
    expect(press(BEATORAJA_BUTTON.FAVORITTE_SONG).browse.favorites.music).toEqual(['a']);
    expect(press(BEATORAJA_BUTTON.FAVORITTE_CHART).browse.favorites.charts).toEqual(['a']);
  });

  it('starts a course bar from PLAY and AUTO', () => {
    const library = makeCollection([], [makeCourseFolder('Dan', [makeCourse('dan')])]);
    const { draw, press, start, session } = setup(library);
    session.dispatch({ type: 'activate' });
    draw();
    press(BEATORAJA_BUTTON.AUTOPLAY);
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ kind: 'course' }), { autoPlay: true });
  });

  it('moves the cursor onto a bar tapped by the rows between, and takes it when it is the focused one', () => {
    const { draw, internals } = setup(makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]));
    draw();
    internals.handleRowPointerTap(internals.rows.centreRowIndex + 1, FINGER);
    let frame = draw();
    expect(focused(frame)).toBe('two');
    // Let the list glide onto the bar, then tap it.
    frame = draw(1000);
    internals.handleRowPointerTap(internals.rows.centreRowIndex, FINGER);
    frame = draw();
    expect(frame.browse.path.map((folder) => folder.label)).toEqual(['two']);
  });

  it('opens a bar at the first click of a mouse and closes the folder with its right button', () => {
    const { draw, internals } = setup(makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]));
    draw();
    internals.handleRowPointerTap(internals.rows.centreRowIndex + 1, MOUSE);
    expect(draw().browse.path.map((folder) => folder.label)).toEqual(['two']);
    internals.handleRowPointerTap(internals.rows.centreRowIndex, { button: 2, pointerType: 'mouse' });
    const frame = draw();
    expect([frame.browse.path, focused(frame)]).toEqual([[], 'two']);
  });

  it('moves the cursor a bar a notch of the wheel, and leaves the list alone while a panel is open', () => {
    const { draw, internals, session } = setup(makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]));
    draw();
    const wheel = () =>
      canvas.dispatchEvent(
        Object.assign(new Event('wheel', { cancelable: true }), { deltaMode: 0, deltaY: 120, wheelDeltaY: -120 }),
      );
    // Taken from the page, which would scroll.
    expect(wheel()).toBe(false);
    expect(draw().cursor).toBe(1);
    session.dispatch({ type: 'panel', panel: 1 });
    draw();
    wheel();
    internals.handleRowPointerTap(internals.rows.centreRowIndex, MOUSE);
    const frame = draw();
    expect([frame.cursor, frame.browse.path]).toEqual([1, []]);
  });

  it('scrolls the list to where its slider is dragged, and asks for a volume', () => {
    const library = makeCollection(['one', 'two', 'three', 'four'].map((pack) => makeChart(pack, pack)));
    const { draw, view } = setup(library);
    draw();
    const { stage } = view as unknown as { stage: { view: { lua: { options: BeatorajaPlaySkinViewOptions } } } };
    const { onSetRate } = stage.view.lua.options;
    onSetRate?.(1, 0.5);
    expect(draw().cursor).toBe(2);
    onSetRate?.(1, 1);
    expect(draw().cursor).toBe(2);
    const emit = vi.fn();
    view.attach(HOST, emit);
    onSetRate?.(17, 0.3);
    expect(emit.mock.calls).toEqual([[{ type: 'set-volume', channel: 'master', value: 0.3 }]]);
  });

  it("lights the comparison with a chart's rival and names them", () => {
    const records: SelectRecords = {
      chart: () => undefined,
      course: () => undefined,
      hostFacts: (chart) => ({
        ranking: {
          state: 'loaded',
          ...(chart?.id === 'a' ? { rival: { name: 'RIVAL', exScore: 10, lamp: 'HARD' } } : {}),
        },
      }),
    };
    const { draw, context, session, internals } = setup(
      makeCollection([makeChart('a', 'pack'), makeChart('b', 'pack')]),
      {
        records,
      },
    );
    session.dispatch({ type: 'activate' });
    draw();
    expect([624, 625].map((op) => context().activeOps.has(op))).toEqual([false, true]);
    expect(internals.skinState.resolveSelectionText(1)).toBe('RIVAL');
    expect(internals.skinState.resolveSelectionRefValue(371)).toBe(6);
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    draw();
    expect([624, 625].map((op) => context().activeOps.has(op))).toEqual([true, false]);
    expect(internals.skinState.resolveSelectionText(1)).toBe('');
  });

  it('tells a chart whose folder has a text file from one without, and neither on a folder', () => {
    const files = { 'with/README.TXT': new Uint8Array(), 'without/image.png': new Uint8Array() };
    const { draw, context, session } = setup(
      makeCollection([makeChart('a', 'with'), makeChart('b', 'without')], [], files),
    );
    const lit = () => {
      draw();
      return [174, 175].filter((op) => context().activeOps.has(op));
    };
    const enter = (label: string) => {
      while (focused(draw()) !== label) session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
      const onFolder = lit();
      session.dispatch({ type: 'activate' });
      const onChart = lit();
      session.dispatch({ type: 'browse', command: { type: 'close' } });
      return [onFolder, onChart];
    };
    expect(enter('with')).toEqual([[], [175]]);
    expect(enter('without')).toEqual([[], [174]]);
  });

  it("takes the skin's own cursor slot for the bar under the cursor", () => {
    const kit = beatorajaSelectKit();
    const liston = [0, 1, 2, 3].map((slot) => ({ id: 'bar', dst: [{ x: 0, y: 300 - slot * 40, w: 500, h: 36 }] }));
    const skin: BeatorajaSkin = { ...kit.kit.skin, songlist: { center: 2, clickable: [0, 1, 2, 3], liston } };
    const library = makeCollection([makeChart('a', 'one'), makeChart('b', 'two'), makeChart('c', 'three')]);
    const { draw, internals } = setup(library, { kit: { ...kit, kit: { ...kit.kit, skin } } });
    draw();
    expect(internals.rows.centreRowIndex).toBe(2);
    internals.handleRowPointerTap(3, FINGER);
    expect(draw().cursor).toBe(1);
  });

  it('tells the skin where the pointer is on its canvas, off it until the pointer moves', () => {
    const { view, draw, context } = setup(makeCollection([makeChart('a', 'pack')]));
    const small = { app: { canvas: new EventTarget(), screen: { width: 640, height: 360 } } };
    view.attach(small as unknown as PixiSceneHost, () => undefined);
    draw();
    expect(context().mousePosition).toEqual({ x: -1, y: -1 });

    const boundary = new EventBoundary(view.root);
    const move = new FederatedPointerEvent(boundary);
    Object.assign(move, { type: 'pointermove', pointerType: 'mouse', pointerId: 1 });
    move.global.set(100, 50);
    boundary.mapEvent(move);
    draw();
    // The 1280x720 canvas is drawn at half its size.
    expect(context().mousePosition).toEqual({ x: 200, y: 100 });
    // The listener takes no click of its own.
    expect(boundary.hitTest(100, 50)).toBeFalsy();
  });

  it('glides the short way round when the cursor wraps', () => {
    const { draw, internals, session } = setup(
      makeCollection([makeChart('a', 'one'), makeChart('b', 'two'), makeChart('c', 'three')]),
    );
    draw(0);
    session.dispatch({ type: 'browse', command: { type: 'move', delta: -1 } });
    const frame = draw(16);
    expect(frame.cursor).toBe(2);
    // One bar up from the first bar, not across the list: the glide goes from 3 (the first bar, a list further on) to 2.
    expect(internals.scrollPosition).toBeGreaterThan(2);
    expect(internals.scrollPosition).toBeLessThan(3);
    draw(1000);
    draw(1016);
    expect(internals.scrollPosition).toBe(2);
  });

  it("steps the player's LN MODE on the LNMODE button and shows it, not the chart's own #LNMODE", () => {
    const chart = makeChart('a', 'pack');
    chart.chart.metadata.lnMode = 2;
    const { draw, internals, session } = setup(makeCollection([chart]));
    session.dispatch({ type: 'activate' });
    draw();
    expect(internals.skinState.resolveSelectionRefValue(BEATORAJA_BUTTON.LNMODE)).toBe(0);
    internals.handleButtonAction(BEATORAJA_BUTTON.LNMODE, false);
    expect(draw().playOptions.longNoteMode).toBe('CN');
    expect(internals.skinState.resolveSelectionRefValue(BEATORAJA_BUTTON.LNMODE)).toBe(1);
    internals.handleButtonAction(BEATORAJA_BUTTON.LNMODE, true);
    draw();
    internals.handleButtonAction(BEATORAJA_BUTTON.LNMODE, true);
    expect(draw().playOptions.longNoteMode).toBe('HCN');
  });

  it("lights the focused chart's replay slot ops and replays a slot from its button", () => {
    const records: SelectRecords = {
      chart: () => undefined,
      course: () => undefined,
      replaySlots: () => [false, true, false, false],
    };
    const { draw, context, press, session, start } = setup(makeCollection([makeChart('a', 'pack')]), { records });
    session.dispatch({ type: 'activate' });
    draw();
    expect([196, 1197, 1199, 1202, 1206].every((op) => context().activeOps.has(op))).toBe(true);
    press(BEATORAJA_BUTTON.REPLAY);
    expect(start).not.toHaveBeenCalled();
    press(BEATORAJA_BUTTON.REPLAY2);
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ kind: 'chart' }), {
      autoPlay: false,
      replaySlot: 1,
    });
  });

  it('steps the DP option (54) through OFF, FLIP, BATTLE and BATTLE AS', () => {
    const { draw, internals } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    internals.handleButtonAction(54, false);
    expect(draw().playOptions).toMatchObject({ battleMode: 'OFF', dpFlip: true });
    internals.handleButtonAction(54, false);
    expect(draw().playOptions).toMatchObject({ battleMode: 'beatoraja:BATTLE', dpFlip: false });
    expect(internals.skinState.resolveSelectionRefValue(54)).toBe(2);
  });

  it('steps the judge timing play option by 1 ms within ±500 ms, Shift stepping back', () => {
    const { draw, press, session } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    press(BEATORAJA_BUTTON.JUDGE_TIMING);
    press(BEATORAJA_BUTTON.JUDGE_TIMING);
    expect(press(BEATORAJA_BUTTON.JUDGE_TIMING, true).playOptions.judgeTimingMs).toBe(1);
    session.dispatch({ type: 'set-play-option', key: 'judgeTimingMs', value: 500 });
    draw();
    expect(press(BEATORAJA_BUTTON.JUDGE_TIMING).playOptions.judgeTimingMs).toBe(500);
  });

  it("loads the focused chart's own images over the library's files", async () => {
    const banner = Texture.WHITE;
    const loadChartImages = vi.fn(async () => ({ banner }));
    const library = makeCollection([makeChart('a', 'pack')]);
    const { draw, internals, session } = setup(library, { view: { loadChartImages } });
    session.dispatch({ type: 'activate' });
    draw();
    expect(loadChartImages).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), library);
    await Promise.resolve();
    await Promise.resolve();
    expect(internals.chartImages.resolveChartImageForFocus(-102)).toBe(banner);
    draw();
    expect(loadChartImages).toHaveBeenCalledTimes(1);
  });

  it('hits the row’s hit sprite, not the list layer, through the title text above it', () => {
    const { view, draw } = setup(makeCollection([makeChart('a', 'pack')]));
    draw();
    const internals = view as unknown as {
      listLayer: Container;
      rows: { rowHitAreas: (Sprite | undefined)[]; rowLabels: (Text | undefined)[] };
    };
    const hit = internals.rows.rowHitAreas.find((sprite): sprite is Sprite => sprite !== undefined)!;
    const label = internals.rows.rowLabels.find((text): text is Text => text !== undefined)!;
    // Lay one row out by hand: the title text over the left of the row's hit sprite.
    hit.visible = true;
    hit.position.set(0, 0);
    hit.setSize(200, 40);
    label.visible = true;
    label.text = 'Title';
    label.position.set(10, 20);
    // Nothing renders here, so bring the world transforms the hit test reads up to date by hand.
    for (const node of [internals.listLayer, hit, label]) {
      node.worldTransform.copyFrom(node.getGlobalTransform(new Matrix(), false));
    }
    expect(new EventBoundary(internals.listLayer).hitTest(15, 20)).toBe(hit);
  });

  it('destroys its rows, the search prompt and the skin on dispose', () => {
    const { view, draw, session } = setup(makeCollection([makeChart('a', 'pack')]));
    session.setSearch('a');
    draw();
    const internals = view as unknown as {
      listLayer: Container;
      search: { searchPromptText: Text | undefined };
      rows: { rowLabels: (Text | undefined)[] };
    };
    const prompt = internals.search.searchPromptText;
    const label = internals.rows.rowLabels.find((text): text is Text => text !== undefined);
    expect(prompt?.visible).toBe(true);
    view.dispose();
    expect(internals.listLayer.destroyed).toBe(true);
    expect(prompt?.destroyed).toBe(true);
    expect(label?.destroyed).toBe(true);
    expect(internals.search.searchPromptText).toBeUndefined();
    expect(view.root.destroyed).toBe(true);
  });

  it('builds the skin again for a new kit, keeping its place', () => {
    const kit = beatorajaSelectKit();
    const { view, draw, session } = setup(makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]), { kit });
    session.dispatch({ type: 'browse', command: { type: 'move', delta: 1 } });
    draw();
    const before = view.getStageInfo().container;
    // The entry as loaded before: nothing is built again.
    view.updateKit({ family: 'beatoraja', kit: kit.kit });
    expect(view.getStageInfo().container).toBe(before);
    view.updateKit(beatorajaSelectKit({ offset: 0, option: {}, file: {} }));
    expect(view.getStageInfo().container).not.toBe(before);
    expect(before.destroyed).toBe(true);
    expect(focused(draw())).toBe('two');
    view.dispose();
    expect(view.root.destroyed).toBe(true);
  });
});
