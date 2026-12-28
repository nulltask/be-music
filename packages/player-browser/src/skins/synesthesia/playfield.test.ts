import { FillGradient, type Container, type Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { BUTTON_NOTE_LOOKS, buttonLaneColor, type BeMusicGameplayLayout } from '@be-music/player-skin-sdk';
import { layerWithGraphics, shownShapes } from '../pixi-kit/test-support.ts';
import {
  mineFilamentLit,
  renderSynesthesiaLanes,
  renderSynesthesiaLongNote,
  renderSynesthesiaMine,
  renderSynesthesiaNote,
  synesthesiaBombCrossAngle,
} from './playfield.ts';

// Painting a gradient's texture takes a canvas, which Node has none of.
vi.spyOn(FillGradient.prototype, 'buildGradient').mockImplementation(() => undefined);

describe('mineFilamentLit', () => {
  it('lights about two segments in three', () => {
    let lit = 0;
    const total = 2000;
    for (let index = 0; index < total; index += 1) if (mineFilamentLit(120, index % 8, index * 37)) lit += 1;
    expect(lit / total).toBeGreaterThan(0.55);
    expect(lit / total).toBeLessThan(0.75);
  });

  it('holds steady within one flicker tick and re-rolls across ticks', () => {
    const pattern = (nowMs: number) => Array.from({ length: 16 }, (_, segment) => mineFilamentLit(200, segment, nowMs));
    expect(pattern(1000)).toEqual(pattern(1010));
    const later = Array.from({ length: 20 }, (_, tick) => pattern(1000 + tick * 100).join());
    expect(new Set(later).size).toBeGreaterThan(1);
  });
});

describe('lane beam fill', () => {
  it.each([16, 24, 48])('fills a %i-pixel lane to its rails without a horizontal inset', (w) => {
    const { layer, graphics } = layerWithGraphics();
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ channel: '11', kind: 'white', x: 40, w, top: 20, bottom: 320, beam: 1 }],
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    const rectangles = shownShapes(layer).map((shape) => [shape.x, shape.y, shape.w, shape.h]);
    expect(rectangles).toContainEqual([40, 70, w, 250]);
    expect(rectangles).toContainEqual([40, 294, w, 26]);
    const railIndex = rectangles.findIndex(
      (rect) => rect[0] === 40 && rect[1] === 20 && rect[2] === 1 && rect[3] === 300,
    );
    const beamIndex = rectangles.findIndex((rect) => rect[1] === 70 && rect[3] === 250);
    expect(railIndex).toBeGreaterThan(beamIndex);
  });

  it('keeps both beam layers inside a short lifted lane', () => {
    const { layer, graphics } = layerWithGraphics();
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ channel: '11', kind: 'white', x: 40, w: 24, top: 310, bottom: 320, beam: 1 }],
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    const rectangles = shownShapes(layer).map((shape) => [shape.x, shape.y, shape.w, shape.h]);
    expect(rectangles.slice(1, 3)).toEqual([
      [40, 310, 24, 10],
      [40, 310, 24, 10],
    ]);
  });
});

describe('9 KEY lanes', () => {
  const lane = { channel: '15', kind: 'white', button: 'red', x: 40, w: 24, top: 20, bottom: 320 } as const;

  /** What the red lane draws, and the outlines of what lies under the judgement line, on a stage of `layout`. */
  function draw(layout: { orientation: string; mode: string; stage: { height: number } }, beam = 0) {
    const { layer, graphics } = layerWithGraphics();
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ ...lane, beam }],
      layout: layout as unknown as BeMusicGameplayLayout,
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    const shapes = shownShapes(layer);
    const under = shapes.filter(({ y }) => y > lane.bottom).map(({ kind, x, y, w, h }) => ({ kind, x, y, w, h }));
    return { shapes, under };
  }

  it("tints the bed with the button's colour", () => {
    const { shapes } = draw({ orientation: 'landscape', mode: 'standard', stage: { height: 480 } });
    expect(shapes[0]).toMatchObject({ color: buttonLaneColor('red', 0x050201), alpha: 0.88 });
  });

  it('draws a round key under a portrait lane, clear of the notes on the line and inside the stage', () => {
    const tall = { orientation: 'portrait', mode: 'touch', stage: { height: 480 } };
    const circle = (x: number, y: number, radius: number) => {
      const size = radius * 2;
      return { kind: 'circle', x: x - radius, y: y - radius, w: size, h: size };
    };
    // The void, the colour over it, and the rim.
    const key = (y: number, radius: number) => [
      circle(52, y, radius),
      circle(52, y, radius),
      circle(52, y, radius - 0.5),
    ];
    expect(draw(tall).under).toEqual(key(338, 11));
    expect(draw({ ...tall, stage: { height: 342 } }).under).toEqual(key(334, 7));
  });

  it('draws a low bar with round ends in the landscape touch layout, and leaves the cabinet its own keys', () => {
    const bar = { kind: 'roundRect', x: 41, y: 323, w: 22, h: 10 };
    expect(draw({ orientation: 'landscape', mode: 'touch', stage: { height: 360 } }).under).toEqual([bar, bar]);
    expect(draw({ orientation: 'landscape', mode: 'standard', stage: { height: 480 } }).under).toEqual([]);
  });

  it("lights the key in the button's own colour while it is held", () => {
    const touch = { orientation: 'landscape', mode: 'touch', stage: { height: 360 } };
    const face = BUTTON_NOTE_LOOKS.red.face;
    expect(draw(touch, 0).shapes).toContainEqual(expect.objectContaining({ color: face, alpha: 0.3 }));
    expect(draw(touch, 1).shapes).toContainEqual(expect.objectContaining({ color: face, alpha: 1 }));
  });
});

describe('notes', () => {
  const lane = { kind: 'white', x: 40, w: 24, nowMs: 0, whiteLaneWidth: 24 } as const;
  const contexts = (layer: Container) =>
    layer.getChildByLabel('retained-shapes')!.children.map((child) => (child as Graphics).context);

  it('moves a falling note, mine and plain hold without building them again', () => {
    const { layer, graphics } = layerWithGraphics();
    const draw = (y: number) => {
      renderSynesthesiaNote({ ...lane, graphics, y });
      renderSynesthesiaMine({ ...lane, graphics, y: y - 40 });
      renderSynesthesiaLongNote({ ...lane, graphics, top: y - 120, bottom: y - 60, mode: 'cn', judgedTail: true });
      return shownShapes(layer);
    };
    const first = draw(200);
    const clears = contexts(layer).map((context) => vi.spyOn(context, 'clear'));
    const second = draw(210);
    expect(second).toEqual(first.map((shape) => ({ ...shape, y: shape.y + 10 })));
    expect(contexts(layer)).toHaveLength(clears.length);
    for (const clear of clears) expect(clear).not.toHaveBeenCalled();
    expect(graphics.context.instructions).toEqual([]);
  });

  it('fades a note with the graphics it is given', () => {
    const { layer, graphics } = layerWithGraphics();
    graphics.alpha = 0.5;
    renderSynesthesiaNote({ ...lane, graphics, y: 200 });
    const faded = shownShapes(layer).map(({ alpha }) => alpha);
    graphics.alpha = 1;
    renderSynesthesiaNote({ ...lane, graphics, y: 200 });
    expect(faded).toEqual(shownShapes(layer).map(({ alpha }) => alpha / 2));
  });

  it('draws a hold with a mark on its tail afresh, whole, so its parts stay in their order', () => {
    const { layer, graphics } = layerWithGraphics();
    const hold = { ...lane, graphics, top: 80, bottom: 200, mode: 'hcn', judgedTail: true } as const;
    renderSynesthesiaLongNote(hold);
    expect(graphics.context.instructions).not.toEqual([]);
    expect(shownShapes(layer)).toEqual([]);
  });
});

describe('synesthesiaBombCrossAngle', () => {
  it('turns counter-clockwise (negative in y-down screen space) at a steady rate, once every 3.6 s', () => {
    expect(synesthesiaBombCrossAngle(0, 1)).toBeCloseTo(0);
    expect(synesthesiaBombCrossAngle(900, 1)).toBeCloseTo(-Math.PI / 2);
    expect(synesthesiaBombCrossAngle(1800, 1)).toBeCloseTo(-Math.PI);
    const samples = [300, 600, 900, 1200].map((nowMs) => synesthesiaBombCrossAngle(nowMs, 1));
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index - 1]! - samples[index]!).toBeCloseTo(Math.PI / 6);
    }
  });

  it('follows the clock, not the bomb: the same instant gives the same angle, and it keeps turning between bombs', () => {
    expect(synesthesiaBombCrossAngle(4500, 1)).toBeCloseTo(synesthesiaBombCrossAngle(900, 1));
    expect(synesthesiaBombCrossAngle(12_345_678, 1)).toBeCloseTo(synesthesiaBombCrossAngle(12_345_678 % 3600, 1));
    expect(synesthesiaBombCrossAngle(-900, 1)).toBeCloseTo(synesthesiaBombCrossAngle(2700, 1));
  });

  it('holds the cross still under reduced or no effects, or without a clock', () => {
    expect(synesthesiaBombCrossAngle(150, 0.5)).toBe(0);
    expect(synesthesiaBombCrossAngle(150, 0)).toBe(0);
    expect(synesthesiaBombCrossAngle(Number.NaN, 1)).toBe(0);
  });
});
