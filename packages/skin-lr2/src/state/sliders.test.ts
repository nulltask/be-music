import { describe, expect, it } from 'vite-plus/test';
import { LR2_SLIDER } from '../ids/index.ts';
import { resolveLR2ListSlider, resolveLR2SliderChange, resolveLR2SliderGrip, type LR2SliderTrack } from './sliders.ts';

type LR2SliderMuki = LR2SliderTrack['muki'];

const slider = (muki: LR2SliderMuki, extra: { type?: number; range?: number; disabled?: boolean } = {}) => ({
  type: LR2_SLIDER.SELECT_POSITION as number,
  muki,
  range: 200,
  disabled: false,
  ...extra,
});

describe('resolveLR2SliderGrip on an LR2 skin', () => {
  const rest = { x: 100, y: 300, w: 10, h: 20 };

  it.each<[LR2SliderMuki, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }]>([
    // The middle of the knob at rest, at half the range and at the end of it.
    ['down', { x: 105, y: 310 }, { x: 105, y: 410 }, { x: 105, y: 510 }],
    ['up', { x: 105, y: 310 }, { x: 105, y: 210 }, { x: 105, y: 110 }],
    ['right', { x: 105, y: 310 }, { x: 205, y: 310 }, { x: 305, y: 310 }],
    ['left', { x: 105, y: 310 }, { x: 5, y: 310 }, { x: -95, y: 310 }],
  ])('puts the middle of the knob under the pointer (muki %s)', (muki, start, half, end) => {
    expect(resolveLR2SliderGrip(slider(muki), rest, start)).toBe(0);
    expect(resolveLR2SliderGrip(slider(muki), rest, half)).toBe(0.5);
    expect(resolveLR2SliderGrip(slider(muki), rest, end)).toBe(1);
  });

  it('takes a press on the whole track, its edges included, and pins the ends', () => {
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 100, y: 300 })).toBe(0);
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 110, y: 520 })).toBe(1);
    expect(resolveLR2SliderGrip(slider('up'), rest, { x: 110, y: 100 })).toBe(1);
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 105, y: 299 })).toBeUndefined();
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 105, y: 521 })).toBeUndefined();
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 111, y: 400 })).toBeUndefined();
  });

  it('keeps a held slider with the pointer off its track', () => {
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 400, y: 410 }, { held: true })).toBe(0.5);
    expect(resolveLR2SliderGrip(slider('down'), rest, { x: 400, y: 900 }, { held: true })).toBe(1);
  });

  it('leaves a disabled slider and one without a range alone', () => {
    expect(resolveLR2SliderGrip(slider('down', { disabled: true }), rest, { x: 105, y: 310 })).toBeUndefined();
    expect(resolveLR2SliderGrip(slider('down', { range: 0 }), rest, { x: 105, y: 310 })).toBeUndefined();
  });
});

describe('resolveLR2SliderGrip on a skin of beatoraja’s dialect', () => {
  const rest = { x: 100, y: 300, w: 10, h: 20 };
  const grip = (muki: LR2SliderMuki, x: number, y: number, held = false) =>
    resolveLR2SliderGrip(slider(muki), rest, { x, y }, { dialect: 'beatoraja', held });

  it('measures the range from the knob’s lower left corner', () => {
    expect(grip('down', 105, 420)).toBe(0.5);
    expect(grip('up', 105, 220)).toBe(0.5);
    expect(grip('right', 200, 310)).toBe(0.5);
    expect(grip('left', 0, 310)).toBe(0.5);
    // On the knob at rest, above where the range starts.
    expect(grip('down', 105, 310)).toBeUndefined();
  });

  it('snaps within a pixel of an end, and lets go of a held slider outside the range', () => {
    expect(grip('down', 105, 320.5)).toBe(0);
    expect(grip('down', 105, 519.5)).toBe(1);
    expect(grip('down', 105, 521, true)).toBeUndefined();
    expect(grip('down', 111, 420, true)).toBeUndefined();
  });

  it('lets a press through a slider beatoraja sets nothing from', () => {
    const hiSpeed = slider('down', { type: LR2_SLIDER.HISPEED_1P });
    expect(resolveLR2SliderGrip(hiSpeed, rest, { x: 105, y: 420 }, { dialect: 'beatoraja' })).toBeUndefined();
    expect(resolveLR2SliderGrip(hiSpeed, rest, { x: 105, y: 410 })).toBe(0.5);
  });
});

describe('resolveLR2SliderChange', () => {
  it('puts the list where LR2 does, between two bars, with the cursor on the nearest', () => {
    const at = (value: number, count = 10) => resolveLR2SliderChange(LR2_SLIDER.SELECT_POSITION, value, {}, count);
    expect(at(0)).toEqual({ kind: 'list', index: 0, position: 0 });
    // 0.24 of 9999 thousandths is 2.399 bars.
    expect(at(0.24)).toMatchObject({ kind: 'list', index: 2, position: expect.closeTo(2.399) });
    expect(at(0.26)).toMatchObject({ kind: 'list', index: 3, position: expect.closeTo(2.599) });
    // The end is past the last bar, which is the first again.
    expect(at(1)).toMatchObject({ kind: 'list', index: 0, position: expect.closeTo(-0.001) });
    expect(at(0.5, 0)).toBeUndefined();
  });

  it('puts the cursor on a bar outright on beatoraja’s dialect, and not at the very end', () => {
    const at = (value: number) => resolveLR2SliderChange(LR2_SLIDER.SELECT_POSITION, value, {}, 10, 'beatoraja');
    expect(at(0.29)).toEqual({ kind: 'list', index: 2, position: 2 });
    expect(at(0.999)).toEqual({ kind: 'list', index: 9, position: 9 });
    expect(at(1)).toBeUndefined();
  });

  it('sets the hi-speed from 0.10 to 9.90 in hundredths, for either side', () => {
    expect(resolveLR2SliderChange(LR2_SLIDER.HISPEED_1P, 0, {}, 1)).toEqual({
      kind: 'option',
      key: 'hiSpeed',
      value: 0.1,
    });
    expect(resolveLR2SliderChange(LR2_SLIDER.HISPEED_2P, 0.5, {}, 1)).toMatchObject({ key: 'hiSpeed', value: 5 });
    expect(resolveLR2SliderChange(LR2_SLIDER.HISPEED_1P, 1, {}, 1)).toMatchObject({ value: 9.9 });
  });

  it('moves the lane cover and LIFT only while they are on', () => {
    const at = (type: number, options: Parameters<typeof resolveLR2SliderChange>[2]) =>
      resolveLR2SliderChange(type, 0.256, options, 1);
    expect(at(LR2_SLIDER.LANE_COVER_1P, { laneCover: true })).toEqual({ kind: 'option', key: 'shutter', value: 0.25 });
    expect(at(LR2_SLIDER.LANE_COVER_2P, { laneCover: true })).toMatchObject({ key: 'shutter' });
    expect(at(LR2_SLIDER.LANE_COVER_1P, { laneCover: false })).toBeUndefined();
    expect(at(LR2_SLIDER.LIFT_1P, { liftOn1P: true })).toMatchObject({ key: 'lift1P', value: 0.25 });
    expect(at(LR2_SLIDER.LIFT_1P, {})).toBeUndefined();
    // The second side's slider has its own LIFT only in a battle of two players.
    expect(at(LR2_SLIDER.LIFT_2P, { liftOn1P: true, liftOn2P: true })).toMatchObject({ key: 'lift1P' });
    expect(at(LR2_SLIDER.LIFT_2P, { liftOn2P: true, battleMode: 'TWO-PLAYER' })).toMatchObject({ key: 'lift2P' });
    expect(at(LR2_SLIDER.LIFT_2P, { liftOn1P: true, battleMode: 'TWO-PLAYER' })).toBeUndefined();
  });

  it('sets the volumes, in hundredths but on beatoraja’s dialect', () => {
    const at = (type: number, dialect?: 'beatoraja') => resolveLR2SliderChange(type, 0.759, {}, 1, dialect);
    expect(at(LR2_SLIDER.MASTER_VOLUME)).toEqual({ kind: 'volume', channel: 'master', value: 0.75 });
    expect(at(LR2_SLIDER.KEY_VOLUME)).toEqual({ kind: 'volume', channel: 'key', value: 0.75 });
    expect(at(LR2_SLIDER.BGM_VOLUME, 'beatoraja')).toEqual({ kind: 'volume', channel: 'bgm', value: 0.759 });
  });

  it('sets nothing from a readout, the equalizer or any option on beatoraja’s dialect', () => {
    for (const type of [LR2_SLIDER.PLAY_PROGRESS, LR2_SLIDER.EQ0, LR2_SLIDER.PITCH]) {
      expect(resolveLR2SliderChange(type, 0.5, { laneCover: true }, 1)).toBeUndefined();
    }
    expect(resolveLR2SliderChange(LR2_SLIDER.HISPEED_1P, 0.5, {}, 1, 'beatoraja')).toBeUndefined();
  });
});

describe('resolveLR2ListSlider', () => {
  it('stands at the cursor’s share of the list, short of the end on the last bar', () => {
    expect(resolveLR2ListSlider(0, 10)).toBe(0);
    expect(resolveLR2ListSlider(5, 10)).toBeCloseTo(5000 / 9999);
    expect(resolveLR2ListSlider(9, 10, 'beatoraja')).toBe(0.9);
    // The list wraps while it moves past an end.
    expect(resolveLR2ListSlider(-0.5, 10)).toBeCloseTo(9500 / 9999);
    expect(resolveLR2ListSlider(0, 1)).toBe(0);
    expect(resolveLR2ListSlider(0, 0)).toBe(0);
  });

  it('comes back to the value the slider was dragged to', () => {
    const change = resolveLR2SliderChange(LR2_SLIDER.SELECT_POSITION, 0.4, {}, 37);
    expect(change?.kind === 'list' && resolveLR2ListSlider(change.position, 37)).toBeCloseTo(0.4, 4);
  });
});
