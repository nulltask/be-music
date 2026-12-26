import {
  BUTTON_NOTE_LOOKS,
  buttonLaneColor,
  resolveButtonNoteHeight,
  resolveNoteHeight,
  TAIL_MARK_COLOR,
  type BeMusicGameplayLayout,
  type BeMusicLaneFrame,
} from '@be-music/player-skin-sdk';
import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import type { PixiLongNoteContext } from '../pixi-kit/index.ts';
import {
  renderChromesthesiaLanes,
  renderChromesthesiaLongNote,
  renderChromesthesiaMine,
  renderChromesthesiaNote,
} from './playfield.ts';

const X = 100;
const W = 40;
const FLAT = resolveNoteHeight(W);
const ROUND = resolveButtonNoteHeight(W);

/** The top and bottom of what `draw` puts down. */
function extent(draw: (graphics: Graphics) => void): { top: number; bottom: number } {
  const graphics = new Graphics();
  draw(graphics);
  const { minY, maxY } = graphics.getLocalBounds();
  return { top: minY, bottom: maxY };
}

/** The colours `draw` fills with, in the order it does. */
function fillColors(draw: (graphics: Graphics) => void): number[] {
  const graphics = new Graphics();
  draw(graphics);
  return graphics.context.instructions.flatMap(({ action, data }) =>
    action === 'fill' ? [(data as { style: { color: number } }).style.color] : [],
  );
}

const longNote = (note: Partial<PixiLongNoteContext>) =>
  extent((graphics) =>
    renderChromesthesiaLongNote({ graphics, kind: 'white', x: X, w: W, top: 100, bottom: 300, nowMs: 0, ...note }),
  );

describe('notes', () => {
  const note = { kind: 'white', x: X, w: W, y: 200, nowMs: 0 } as const;

  it('stand on the judgement position, and in 9 KEY are centred on it', () => {
    expect(extent((graphics) => renderChromesthesiaNote({ graphics, ...note }))).toEqual({
      top: 200 - FLAT,
      bottom: 200,
    });
    expect(extent((graphics) => renderChromesthesiaNote({ graphics, ...note, button: 'red' }))).toEqual({
      top: 200 - ROUND / 2,
      bottom: 200 + ROUND / 2,
    });
  });

  it('have mines that sit where they do', () => {
    expect(extent((graphics) => renderChromesthesiaMine({ graphics, ...note })).bottom).toBeCloseTo(200);
    const mine = extent((graphics) => renderChromesthesiaMine({ graphics, ...note, button: 'red' }));
    expect(Math.abs((mine.top + mine.bottom) / 2 - 200)).toBeLessThanOrEqual(0.5);
  });
});

describe('long notes', () => {
  it('reach from the tail cap to the head, and in 9 KEY half a cap past both', () => {
    expect(longNote({ mode: 'ln' })).toEqual({ top: 100 - FLAT, bottom: 300 });
    expect(longNote({ mode: 'ln', button: 'blue' })).toEqual({ top: 100 - ROUND / 2, bottom: 300 + ROUND / 2 });
  });

  it('carry a mark over a tail to let go of, and none over one that is not judged', () => {
    expect(longNote({ mode: 'cn', releaseTail: true }).top).toBeLessThan(100 - FLAT);
    expect(longNote({ mode: 'hcn', releaseTail: true, button: 'blue' }).top).toBeLessThan(100 - ROUND / 2);
    // The zigzag down the middle is a stroke, and its end reaches a little past the body.
    expect(longNote({ mode: 'hcn', judgedTail: false }).top).toBeGreaterThan(100 - FLAT - 2);
    expect(longNote({ mode: 'cn' }).top).toBe(100 - FLAT);
  });
});

describe('the mark on a tail', () => {
  const colors = (note: Partial<PixiLongNoteContext>) =>
    fillColors((graphics) =>
      renderChromesthesiaLongNote({ graphics, kind: 'white', x: X, w: W, top: 100, bottom: 300, nowMs: 0, ...note }),
    );

  it('is in the colour every built-in skin gives it, whichever way the tail is taken', () => {
    expect(colors({ mode: 'cn', releaseTail: true })).toContain(TAIL_MARK_COLOR);
    expect(colors({ mode: 'cn', kind: 'scratch', backSpinScratch: true })).toContain(TAIL_MARK_COLOR);
    expect(colors({ mode: 'ln' })).not.toContain(TAIL_MARK_COLOR);
  });
});

describe('9 KEY lanes', () => {
  const BOTTOM = 320;
  const lane: BeMusicLaneFrame = {
    channel: '15',
    kind: 'white',
    button: 'red',
    x: X,
    w: W,
    top: 20,
    bottom: BOTTOM,
    beam: 0,
  };
  const layout = (orientation: string, mode: string, height: number) =>
    ({ orientation, mode, stage: { width: 854, height } }) as unknown as BeMusicGameplayLayout;
  const draw =
    (stage: BeMusicGameplayLayout, frame: BeMusicLaneFrame = lane) =>
    (graphics: Graphics) =>
      renderChromesthesiaLanes({ graphics, lanes: [frame], layout: stage, beatPhase: 0, nowMs: 0, effects: 'off' });
  const CABINET = layout('landscape', 'standard', 480);

  it("have a bed tinted with the button's colour, and a beam in it", () => {
    expect(fillColors(draw(CABINET))[0]).toBe(buttonLaneColor('red', 0x040a13));
    expect(fillColors(draw(CABINET, { ...lane, beam: 1 }))[1]).toBe(BUTTON_NOTE_LOOKS.red.face);
  });

  it('have a whole key on a portrait stage, clear of the notes on the line and inside the stage', () => {
    const under = BOTTOM + ROUND / 2;
    const roomy = extent(draw(layout('portrait', 'touch', 854)));
    expect(roomy.bottom).toBeGreaterThan(under + W / 2);
    expect(roomy.bottom).toBeLessThanOrEqual(under + W);
    expect(extent(draw(layout('portrait', 'touch', under + 20))).bottom).toBeLessThanOrEqual(under + 20);
  });

  it('have a low bar on a landscape touch stage, and leave the cabinet its own keys', () => {
    expect(extent(draw(layout('landscape', 'touch', 360))).bottom).toBe(BOTTOM + 14);
    expect(extent(draw(CABINET)).bottom).toBe(BOTTOM);
  });
});
