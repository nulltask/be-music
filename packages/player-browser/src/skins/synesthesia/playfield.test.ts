import { describe, expect, it } from 'vite-plus/test';
import type { Graphics } from 'pixi.js';
import { BUTTON_NOTE_LOOKS, buttonLaneColor, type BeMusicGameplayLayout } from '@be-music/player-skin-sdk';
import { mineFilamentLit, renderSynesthesiaLanes, synesthesiaBombCrossAngle } from './playfield.ts';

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
    const rectangles: number[][] = [];
    const graphics = {
      rect(...rect: number[]) {
        rectangles.push(rect);
        return this;
      },
      fill() {
        return this;
      },
    } as unknown as Graphics;
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ channel: '11', kind: 'white', x: 40, w, top: 20, bottom: 320, beam: 1 }],
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    expect(rectangles).toContainEqual([40, 70, w, 250]);
    expect(rectangles).toContainEqual([40, 294, w, 26]);
    const railIndex = rectangles.findIndex(
      (rect) => rect[0] === 40 && rect[1] === 20 && rect[2] === 1 && rect[3] === 300,
    );
    const beamIndex = rectangles.findIndex((rect) => rect[1] === 70 && rect[3] === 250);
    expect(railIndex).toBeGreaterThan(beamIndex);
  });

  it('keeps both beam layers inside a short lifted lane', () => {
    const rectangles: number[][] = [];
    const graphics = {
      rect(...rect: number[]) {
        rectangles.push(rect);
        return this;
      },
      fill() {
        return this;
      },
    } as unknown as Graphics;
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ channel: '11', kind: 'white', x: 40, w: 24, top: 310, bottom: 320, beam: 1 }],
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    expect(rectangles.slice(1, 3)).toEqual([
      [40, 310, 24, 10],
      [40, 310, 24, 10],
    ]);
  });
});

describe('9 KEY lanes', () => {
  const lane = { channel: '15', kind: 'white', button: 'red', x: 40, w: 24, top: 20, bottom: 320 } as const;

  /** What the red lane draws under the judgement line on a stage of `layout`, and its bed's colour. */
  function draw(layout: { orientation: string; mode: string; stage: { height: number } }, beam = 0) {
    const under: string[] = [];
    const fills: { color?: number; alpha: number }[] = [];
    const shape =
      (name: string) =>
      (...args: number[]) => {
        if (args[1]! > lane.bottom) under.push(`${name} ${args.join()}`);
        return graphics;
      };
    const graphics = {
      rect: shape('rect'),
      roundRect: shape('roundRect'),
      circle: shape('circle'),
      stroke: () => graphics,
      fill: (style: { color?: number; alpha: number }) => {
        fills.push(style);
        return graphics;
      },
    } as unknown as Graphics;
    renderSynesthesiaLanes({
      graphics,
      lanes: [{ ...lane, beam }],
      layout: layout as unknown as BeMusicGameplayLayout,
      beatPhase: 0,
      nowMs: 0,
      effects: 'off',
    });
    return { under: [...new Set(under)], fills };
  }

  it("tints the bed with the button's colour", () => {
    const { fills } = draw({ orientation: 'landscape', mode: 'standard', stage: { height: 480 } });
    expect(fills[0]).toEqual({ color: buttonLaneColor('red', 0x050201), alpha: 0.88 });
  });

  it('draws a round key under a portrait lane, clear of the notes on the line and inside the stage', () => {
    const tall = { orientation: 'portrait', mode: 'touch', stage: { height: 480 } };
    expect(draw(tall).under).toEqual(['circle 52,338,11', 'circle 52,338,10.5']);
    expect(draw({ ...tall, stage: { height: 342 } }).under).toEqual(['circle 52,334,7', 'circle 52,334,6.5']);
  });

  it('draws a low bar with round ends in the landscape touch layout, and leaves the cabinet its own keys', () => {
    expect(draw({ orientation: 'landscape', mode: 'touch', stage: { height: 360 } }).under).toEqual([
      'roundRect 41,323,22,10,5',
    ]);
    expect(draw({ orientation: 'landscape', mode: 'standard', stage: { height: 480 } }).under).toEqual([]);
  });

  it("lights the key in the button's own colour while it is held", () => {
    const touch = { orientation: 'landscape', mode: 'touch', stage: { height: 360 } };
    const face = BUTTON_NOTE_LOOKS.red.face;
    expect(draw(touch, 0).fills).toContainEqual({ color: face, alpha: 0.3 });
    expect(draw(touch, 1).fills).toContainEqual({ color: face, alpha: 1 });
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
