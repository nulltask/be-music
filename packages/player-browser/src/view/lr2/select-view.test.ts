import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, it } from 'vite-plus/test';
import type { SelectFrame, SelectIntent } from '../types.ts';
import { LR2SelectView } from './select-view.ts';

/** The columns of a `#DST_*` row after its rect. */
const DST_TAIL = '0,255,255,255,255,0,0,0,0,0';

/** A view of a select skin of `rows` (not attached, so nothing draws), and the intents it sends. */
function createSkinView<View>(
  rows: readonly string[],
  frame: Partial<SelectFrame>,
  canvas: Partial<Pick<LR2Skin, 'width' | 'height'>> = {},
) {
  const intents: SelectIntent[] = [];
  const source = new TextEncoder().encode(['#INFORMATION,5,select,author', '#ENDOFHEADER', ...rows].join('\n'));
  const skin = loadLR2SkinFromSourceFiles(new Map([['skin/select.lr2skin', source]]), { kind: 'select' })!;
  const view = new LR2SelectView({ family: 'lr2', skin: { ...skin, ...canvas } }) as unknown as View & {
    emit: (intent: SelectIntent) => void;
    frame: Partial<SelectFrame> | undefined;
  };
  view.emit = (intent) => intents.push(intent);
  view.frame = {
    clock: { nowMs: 1000, enteredAtMs: 0 },
    entries: Array.from({ length: 10 }, () => ({ kind: 'folder', folder: {} })),
    cursor: 0,
    browse: { searchText: '' },
    library: { charts: [] },
    records: { chart: () => undefined, course: () => undefined },
    playOptions: { hiSpeed: 1, laneCover: false, shutter: 0 },
    searchEditing: false,
    ...frame,
  } as unknown as SelectFrame;
  return { view, intents };
}

describe('LR2SelectView search box', () => {
  type SearchView = {
    handlePointerDown(x: number, y: number): void;
    designSearchFieldRect(): { x: number; y: number; width: number; height: number } | undefined;
  };
  const searchText = (x: number, width: number, { edit = 1, panel = 0 } = {}) => [
    `#SRC_TEXT,0,0,30,0,${edit},${panel}`,
    `#DST_TEXT,0,0,${x},100,${width},20,${DST_TAIL}`,
  ];

  it.each([
    { width: 640, height: 480 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ])('is the skin’s editable search word alone on a $width x $height canvas', (canvas) => {
    const { view, intents } = createSkinView<SearchView>(searchText(200, 300), {}, canvas);
    view.handlePointerDown(460, 561);
    view.handlePointerDown(505, 110);
    expect(intents).toEqual([]);
    view.handlePointerDown(495, 110);
    expect(intents).toEqual([{ type: 'search' }]);
    expect(view.designSearchFieldRect()).toEqual({ x: 200, y: 100, width: 300, height: 20 });
  });

  it('takes no click on a search word that is not editable, or whose panel is closed', () => {
    for (const row of [searchText(200, 300, { edit: 0 }), searchText(200, 300, { panel: 2 })]) {
      const { view, intents } = createSkinView<SearchView>(row, {});
      view.handlePointerDown(300, 110);
      expect(intents).toEqual([]);
    }
  });

  it('widens a field too narrow to type in, up to the canvas’s edge, and has none without a search word', () => {
    const widthAt = (x: number, width: number) =>
      createSkinView<SearchView>(searchText(x, 10), {}, { width, height: 720 }).view.designSearchFieldRect()?.width;
    expect(widthAt(200, 1280)).toBe(320);
    expect(widthAt(1100, 1280)).toBe(180);
    expect(widthAt(1100, 1920)).toBe(320);
    const { view } = createSkinView<SearchView>([], {}, { width: 1280, height: 720 });
    expect(view.designSearchFieldRect()).toBeUndefined();
  });
});

describe('LR2SelectView buttons', () => {
  type ButtonView = {
    emit: (intent: SelectIntent) => void;
    frame: Partial<SelectFrame> | undefined;
    dispatchButtonClick(button: { type: number; plusOnly?: number }, direction: 1 | -1): void;
  };

  /** A view (not attached, so nothing draws) whose buttons report the intents they send. */
  function createView(frame: Partial<SelectFrame> = {}) {
    const intents: SelectIntent[] = [];
    const view = new LR2SelectView({ family: 'lr2', skin: {} as LR2Skin }) as unknown as ButtonView;
    view.emit = (intent) => intents.push(intent);
    view.frame = frame;
    return { view, intents };
  }

  it('starts the bar under the cursor with PLAY (15) and AUTOPLAY (16), and shows its text file with READ TEXT (17)', () => {
    const { view, intents } = createView();
    view.dispatchButtonClick({ type: 15 }, 1);
    view.dispatchButtonClick({ type: 16 }, 1);
    view.dispatchButtonClick({ type: 17 }, 1);
    expect(intents).toEqual([
      { type: 'start', autoPlay: false },
      { type: 'start', autoPlay: true },
      { type: 'readtext' },
    ]);
  });

  it('toggles a panel, steps the sort and the hi-speed, sets the difficulty filter and opens the key config', () => {
    const { view, intents } = createView();
    view.dispatchButtonClick({ type: 1 }, 1);
    view.dispatchButtonClick({ type: 12 }, -1);
    view.dispatchButtonClick({ type: 57, plusOnly: -1 }, 1);
    view.dispatchButtonClick({ type: 94 }, 1);
    view.dispatchButtonClick({ type: 13 }, 1);
    expect(intents).toEqual([
      { type: 'panel', panel: 1 },
      { type: 'play-option', key: 'sort', step: 1 },
      { type: 'play-option', key: 'hiSpeed', step: -1 },
      { type: 'set-play-option', key: 'difficultyFilter', value: 'HYPER' },
      { type: 'key-config' },
    ]);
  });

  it('steps the judge timing (74) by 1 ms within ±99, by plusOnly or the half clicked', () => {
    const step = (judgeTimingMs: number, button: { type: number; plusOnly?: number }, direction: 1 | -1) => {
      const { view, intents } = createView({ playOptions: { judgeTimingMs } as SelectFrame['playOptions'] });
      view.dispatchButtonClick(button, direction);
      return intents;
    };
    expect(step(5, { type: 74, plusOnly: 0 }, 1)).toEqual([
      { type: 'set-play-option', key: 'judgeTimingMs', value: 6 },
    ]);
    expect(step(5, { type: 74, plusOnly: 0 }, -1)).toEqual([
      { type: 'set-play-option', key: 'judgeTimingMs', value: 4 },
    ]);
    expect(step(5, { type: 74, plusOnly: -1 }, 1)).toEqual([
      { type: 'set-play-option', key: 'judgeTimingMs', value: 4 },
    ]);
    // At the end of the range a click changes nothing.
    expect(step(99, { type: 74, plusOnly: 1 }, 1)).toEqual([]);
  });

  it('cycles the automatic judge timing (75) through LR2’s OFF, ON and SILENT by the half clicked', () => {
    const step = (judgeTimingAutoAdjust: string, direction: 1 | -1) => {
      const { view, intents } = createView({ playOptions: { judgeTimingAutoAdjust } as SelectFrame['playOptions'] });
      view.dispatchButtonClick({ type: 75 }, direction);
      return intents;
    };
    expect(step('OFF', 1)).toEqual([{ type: 'set-play-option', key: 'judgeTimingAutoAdjust', value: 'LR2-ON' }]);
    expect(step('LR2-SILENT', 1)).toEqual([{ type: 'set-play-option', key: 'judgeTimingAutoAdjust', value: 'OFF' }]);
    expect(step('OFF', -1)).toEqual([{ type: 'set-play-option', key: 'judgeTimingAutoAdjust', value: 'LR2-SILENT' }]);
    // beatoraja's calibration is not on LR2's cycle: the button starts it over at OFF.
    expect(step('BEATORAJA', 1)).toEqual([{ type: 'set-play-option', key: 'judgeTimingAutoAdjust', value: 'OFF' }]);
  });

  it('steps both gauge buttons (40 / 41) from the corrected gauge’s HAZARD cell to EASY', () => {
    const { view, intents } = createView({
      playOptions: { gauge1P: 'DEATH-CORRECTED', gauge2P: 'DEATH-CORRECTED' } as SelectFrame['playOptions'],
    });
    view.dispatchButtonClick({ type: 40 }, 1);
    view.dispatchButtonClick({ type: 41 }, 1);
    expect(intents).toEqual([
      { type: 'set-play-option', key: 'gauge1P', value: 'EASY' },
      { type: 'set-play-option', key: 'gauge2P', value: 'EASY' },
    ]);
  });

  it('steps a source-qualified gauge on from its gauge type, to a bare gauge (ADR 0019)', () => {
    const { view, intents } = createView({
      playOptions: { gauge1P: 'beatoraja:HARD', gauge2P: 'lr2:DEATH-CORRECTED' } as SelectFrame['playOptions'],
    });
    view.dispatchButtonClick({ type: 40 }, 1);
    view.dispatchButtonClick({ type: 41 }, 1);
    expect(intents).toEqual([
      { type: 'set-play-option', key: 'gauge1P', value: 'DEATH' },
      { type: 'set-play-option', key: 'gauge2P', value: 'EASY' },
    ]);
  });

  it('steps the RANDOM buttons (42 / 43) through LR2’s own lane options only, by the half clicked', () => {
    const step = (random1P: string, type: number, direction: 1 | -1) => {
      const { view, intents } = createView({
        playOptions: { random1P, random2P: random1P } as SelectFrame['playOptions'],
      });
      view.dispatchButtonClick({ type }, direction);
      return intents;
    };
    expect(step('lr2:S-RANDOM', 42, 1)).toEqual([{ type: 'set-play-option', key: 'random1P', value: 'SCATTER' }]);
    expect(step('OFF', 43, -1)).toEqual([{ type: 'set-play-option', key: 'random2P', value: 'lr2:CONVERGE' }]);
    // Another source's S-RANDOM steps from LR2's S-RANDOM cell; a value LR2 lacks starts over at OFF (ADR 0019).
    expect(step('beatoraja:S-RANDOM', 42, 1)).toEqual([{ type: 'set-play-option', key: 'random1P', value: 'SCATTER' }]);
    expect(step('SPIRAL', 42, 1)).toEqual([{ type: 'set-play-option', key: 'random1P', value: 'OFF' }]);
  });

  it('runs the course maker’s buttons only while the player makes courses, stepping by the half clicked', () => {
    const { view, intents } = createView({ courseMaker: { defaultConnection: 'FADE' as never } });
    view.dispatchButtonClick({ type: 230 }, 1);
    view.dispatchButtonClick({ type: 231 }, 1);
    view.dispatchButtonClick({ type: 233 }, 1);
    view.dispatchButtonClick({ type: 242 }, -1);
    view.dispatchButtonClick({ type: 268 }, 1);
    view.dispatchButtonClick({ type: 264 }, -1);
    expect(intents).toEqual([
      { type: 'course-maker', action: { kind: 'finish' } },
      { type: 'course-maker', action: { kind: 'cancel' } },
      { type: 'course-maker', action: { kind: 'delete' } },
      { type: 'course-maker', action: { kind: 'connection', slot: 2, step: -1 } },
      { type: 'course-maker', action: { kind: 'default-connection', step: 1 } },
      { type: 'course-maker', action: { kind: 'random-mix', setting: 'maxBPM', step: -1 } },
    ]);
    const without = createView();
    without.view.dispatchButtonClick({ type: 230 }, 1);
    expect(without.intents).toEqual([]);
  });
});

describe('LR2SelectView sliders', () => {
  type SliderView = {
    beginSliderDrag(x: number, y: number): boolean;
    moveSliderDrag(x: number, y: number): void;
  };

  const slider = (type: number, x: number, extra = '') => [
    `#SRC_SLIDER,0,111,0,0,1,1,1,1,0,0,2,200,${type}${extra}`,
    `#DST_SLIDER,0,0,${x},100,10,20,${DST_TAIL}`,
  ];

  it('moves the cursor with the list slider while the pointer holds it, off its track too', () => {
    const { view, intents } = createSkinView<SliderView>(slider(1, 600), {});
    expect(view.beginSliderDrag(605, 210)).toBe(true);
    view.moveSliderDrag(300, 250);
    expect(intents).toEqual([
      { type: 'browse', command: { type: 'jump', index: 5 } },
      { type: 'browse', command: { type: 'jump', index: 7 } },
    ]);
  });

  it('sets the hi-speed, and nothing from a slider that is off, disabled or missed', () => {
    const { view, intents } = createSkinView<SliderView>(
      [...slider(2, 100), ...slider(4, 200), ...slider(1, 300, ',1')],
      {},
    );
    expect(view.beginSliderDrag(105, 210)).toBe(true);
    expect(view.beginSliderDrag(205, 210)).toBe(true);
    expect(view.beginSliderDrag(305, 210)).toBe(false);
    expect(view.beginSliderDrag(400, 210)).toBe(false);
    expect(intents).toEqual([{ type: 'set-play-option', key: 'hiSpeed', value: 5 }]);
  });

  it('sets a volume the host keeps, and not again at the value it has', () => {
    const volumes = { master: 1, key: 0.5, bgm: 1 };
    const { view, intents } = createSkinView<SliderView>([...slider(17, 100), ...slider(18, 200)], { volumes });
    expect(view.beginSliderDrag(105, 210)).toBe(true);
    expect(view.beginSliderDrag(205, 210)).toBe(true);
    expect(intents).toEqual([{ type: 'set-volume', channel: 'master', value: 0.5 }]);
    const without = createSkinView<SliderView>(slider(17, 100), {});
    without.view.beginSliderDrag(105, 210);
    expect(without.intents).toEqual([]);
  });

  it('leaves the sliders alone while a text file shows or the search word is typed', () => {
    const { view } = createSkinView<SliderView>(slider(1, 600), { searchEditing: true });
    expect(view.beginSliderDrag(605, 210)).toBe(false);
    view.frame = { ...view.frame, searchEditing: false, readText: { text: '' } as unknown as SelectFrame['readText'] };
    expect(view.beginSliderDrag(605, 210)).toBe(false);
  });
});
