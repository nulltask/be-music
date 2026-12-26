import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, it } from 'vite-plus/test';
import type { SelectFrame, SelectIntent } from '../types.ts';
import { isInsideLR2DefaultSearchBox, LR2SelectView } from './select-view.ts';

describe('isInsideLR2DefaultSearchBox', () => {
  it('accepts the LR2 default search-box chrome on the canonical 1280x720 design canvas', () => {
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 460, y: 561 })).toBe(true);
  });

  it('keeps the fallback rectangle boundaries inclusive to match the select-view click path', () => {
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 0, y: 540 })).toBe(true);
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 920, y: 582 })).toBe(true);
  });

  it('rejects clicks just outside the LR2 default search-box rectangle', () => {
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: -0.01, y: 561 })).toBe(false);
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 920.01, y: 561 })).toBe(false);
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 460, y: 539.99 })).toBe(false);
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 720, x: 460, y: 582.01 })).toBe(false);
  });

  it('does not apply the hardcoded fallback to custom design sizes', () => {
    expect(isInsideLR2DefaultSearchBox({ width: 640, height: 480, x: 460, y: 561 })).toBe(false);
    expect(isInsideLR2DefaultSearchBox({ width: 1280, height: 800, x: 460, y: 561 })).toBe(false);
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

  it('toggles a panel, steps the sort and the hi-speed, and sets the difficulty filter', () => {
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
    emit: (intent: SelectIntent) => void;
    frame: Partial<SelectFrame> | undefined;
    beginSliderDrag(x: number, y: number): boolean;
    moveSliderDrag(x: number, y: number): void;
  };

  const DST_TAIL = '0,255,255,255,255,0,0,0,0,0';
  const slider = (type: number, x: number, extra = '') => [
    `#SRC_SLIDER,0,111,0,0,1,1,1,1,0,0,2,200,${type}${extra}`,
    `#DST_SLIDER,0,0,${x},100,10,20,${DST_TAIL}`,
  ];

  function createView(rows: readonly string[], frame: Partial<SelectFrame>) {
    const intents: SelectIntent[] = [];
    const source = new TextEncoder().encode(['#INFORMATION,5,select,author', '#ENDOFHEADER', ...rows].join('\n'));
    const skin = loadLR2SkinFromSourceFiles(new Map([['skin/select.lr2skin', source]]), { kind: 'select' })!;
    const view = new LR2SelectView({ family: 'lr2', skin }) as unknown as SliderView;
    view.emit = (intent) => intents.push(intent);
    view.frame = {
      clock: { nowMs: 1000, enteredAtMs: 0 },
      entries: Array.from({ length: 10 }, () => ({ kind: 'folder', folder: {} })),
      cursor: 0,
      browse: { searchText: '' },
      library: { charts: [] },
      playOptions: { hiSpeed: 1, laneCover: false, shutter: 0 },
      searchEditing: false,
      ...frame,
    } as unknown as SelectFrame;
    return { view, intents };
  }

  it('moves the cursor with the list slider while the pointer holds it, off its track too', () => {
    const { view, intents } = createView(slider(1, 600), {});
    expect(view.beginSliderDrag(605, 210)).toBe(true);
    view.moveSliderDrag(300, 250);
    expect(intents).toEqual([
      { type: 'browse', command: { type: 'jump', index: 5 } },
      { type: 'browse', command: { type: 'jump', index: 7 } },
    ]);
  });

  it('sets the hi-speed, and nothing from a slider that is off, disabled or missed', () => {
    const { view, intents } = createView([...slider(2, 100), ...slider(4, 200), ...slider(1, 300, ',1')], {});
    expect(view.beginSliderDrag(105, 210)).toBe(true);
    expect(view.beginSliderDrag(205, 210)).toBe(true);
    expect(view.beginSliderDrag(305, 210)).toBe(false);
    expect(view.beginSliderDrag(400, 210)).toBe(false);
    expect(intents).toEqual([{ type: 'set-play-option', key: 'hiSpeed', value: 5 }]);
  });

  it('leaves the sliders alone while a text file shows or the search word is typed', () => {
    const { view } = createView(slider(1, 600), { searchEditing: true });
    expect(view.beginSliderDrag(605, 210)).toBe(false);
    view.frame = { ...view.frame, searchEditing: false, readText: { text: '' } as unknown as SelectFrame['readText'] };
    expect(view.beginSliderDrag(605, 210)).toBe(false);
  });
});
