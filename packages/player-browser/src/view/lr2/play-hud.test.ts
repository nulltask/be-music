import type { BeatorajaGaugeState } from '@be-music/skin-beatoraja';
import type { LR2BeatorajaGauge, LR2GrooveGaugeElement } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import {
  layoutBeatorajaGauge,
  layoutBeatorajaJudge,
  layoutLR2Judge,
  LR2_GROOVE_GAUGE_CLEAR_ZONE_PERCENT,
  LR2_GROOVE_GAUGE_UNITS,
  resolveBeatorajaGaugeGlow,
  resolveGrooveGaugeBeads,
  resolveJudgeSkinKind,
  resolveLR2GaugeFlicker,
} from './play-hud.ts';

// Cell offsets within the LR2 4-cell frame (order: 表赤/表緑/裏赤/裏緑).
const LIT_RED = 0;
const LIT_GREEN = 1;
const UNLIT_RED = 2;
const UNLIT_GREEN = 3;

describe('resolveJudgeSkinKind', () => {
  test('names the plate of each judgment, with one of its own for a POOR no note was near', () => {
    expect(['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'].map((judge) => resolveJudgeSkinKind(judge))).toEqual([
      'perfect',
      'great',
      'good',
      'bad',
      'poor',
    ]);
    expect(resolveJudgeSkinKind('POOR', true)).toBe('emptyPoor');
    expect(resolveJudgeSkinKind('READY')).toBeUndefined();
  });
});

describe('layoutLR2Judge', () => {
  test('keeps the plate and its combo centred together', () => {
    expect(layoutLR2Judge(7, 40, false)).toEqual({ plate: -20, combo: -20 });
    expect(layoutLR2Judge(123, 40, false)).toEqual({ plate: -60, combo: -60 });
  });

  test('centres the combo alone when the plate does not shift', () => {
    expect(layoutLR2Judge(123, 40, true)).toEqual({ plate: 0, combo: -40 });
  });

  test('leaves the plate at its place without a combo', () => {
    expect(layoutLR2Judge(0, 40, false)).toEqual({ plate: 0, combo: 0 });
  });
});

describe('resolveLR2GaugeFlicker', () => {
  test('puts out 0 to 2 beads, by the clock alone', () => {
    const frames = Array.from({ length: 300 }, (_, frame) => resolveLR2GaugeFlicker(frame * 17));
    expect(new Set(frames)).toEqual(new Set([0, 1, 2]));
    expect(resolveLR2GaugeFlicker(1700)).toBe(resolveLR2GaugeFlicker(1700));
  });
});

describe('resolveGrooveGaugeBeads', () => {
  test('emits exactly 50 beads', () => {
    expect(resolveGrooveGaugeBeads(50)).toHaveLength(LR2_GROOVE_GAUGE_UNITS);
  });

  test('GROOVE: green below the 80% clear border, red from it on, lit up to the fill', () => {
    const beads = resolveGrooveGaugeBeads(90); // 45 lit
    const at = (i: number) => beads[i]!.cellOffset;
    expect(at(0)).toBe(LIT_GREEN);
    expect(at(38)).toBe(LIT_GREEN); // LR2's bead 39
    expect(at(39)).toBe(LIT_RED); // bead 40, the first red one
    expect(at(44)).toBe(LIT_RED); // the last lit bead
    expect(at(45)).toBe(UNLIT_RED);
    expect(at(49)).toBe(UNLIT_RED);
  });

  test('GROOVE: a gauge below the border lights only green beads; the clear zone stays red', () => {
    const beads = resolveGrooveGaugeBeads(50); // 25 lit
    expect(beads.some((b) => b.cellOffset === LIT_RED)).toBe(false);
    expect(beads[24]!.cellOffset).toBe(LIT_GREEN);
    expect(beads[25]!.cellOffset).toBe(UNLIT_GREEN);
    expect(beads[39]!.cellOffset).toBe(UNLIT_RED);
  });

  test('survival gauges (HARD / DEATH) render the whole bar red', () => {
    const beads = resolveGrooveGaugeBeads(100, { survivalGauge: true });
    expect(beads.every((b) => b.cellOffset === LIT_RED)).toBe(true);

    const partial = resolveGrooveGaugeBeads(50, { survivalGauge: true });
    expect(partial.some((b) => b.cellOffset === LIT_GREEN || b.cellOffset === UNLIT_GREEN)).toBe(false);
    expect(partial[24]!.cellOffset).toBe(LIT_RED);
    expect(partial[25]!.cellOffset).toBe(UNLIT_RED);
  });

  test('puts out up to two beads before the last lit one as the gauge flickers', () => {
    const lit = (flicker: number): number[] =>
      resolveGrooveGaugeBeads(20, { flicker }).flatMap((b) => (b.cellOffset < 2 ? [b.unitIndex] : []));
    expect(lit(0)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(lit(1)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 9]);
    expect(lit(2)).toEqual([0, 1, 2, 3, 4, 5, 6, 9]);
  });

  test('does not paint a peak-hold bead: beads above the live fill are always the unlit track', () => {
    const beads = resolveGrooveGaugeBeads(40); // 20 lit
    for (let i = 20; i < LR2_GROOVE_GAUGE_UNITS; i += 1) {
      expect(beads[i]!.cellOffset === UNLIT_RED || beads[i]!.cellOffset === UNLIT_GREEN).toBe(true);
    }
  });

  test('clamps out-of-range / non-finite input', () => {
    expect(resolveGrooveGaugeBeads(200).every((b) => b.cellOffset === LIT_RED || b.cellOffset === LIT_GREEN)).toBe(
      true,
    );
    expect(resolveGrooveGaugeBeads(-10).every((b) => b.cellOffset === UNLIT_RED || b.cellOffset === UNLIT_GREEN)).toBe(
      true,
    );
    expect(resolveGrooveGaugeBeads(Number.NaN)[0]!.cellOffset).toBe(UNLIT_GREEN);
  });

  test('exposes the LR2 constants', () => {
    expect(LR2_GROOVE_GAUGE_UNITS).toBe(50);
    expect(LR2_GROOVE_GAUGE_CLEAR_ZONE_PERCENT).toBe(80);
  });
});

test('shares one bead list per gauge state', () => {
  const beads = resolveGrooveGaugeBeads(50);
  expect(resolveGrooveGaugeBeads(50.4)).toBe(beads);
  expect(resolveGrooveGaugeBeads(50, { survivalGauge: true })).not.toBe(beads);
  expect(Object.isFrozen(beads)).toBe(true);
  expect(Object.isFrozen(beads[0])).toBe(true);
});

describe('layoutBeatorajaJudge', () => {
  const digits = { places: 4, space: 0 };

  test('centres the field of the combo on its destination and moves the plate by half the digits', () => {
    expect(layoutBeatorajaJudge(123, 40, digits, 'center', false)).toEqual({ plate: -60, combo: -80 });
    expect(layoutBeatorajaJudge(7, 40, { places: 4, space: 10 }, 'center', false)).toEqual({ plate: -25, combo: -80 });
    expect(layoutBeatorajaJudge(123, 40, digits, 'right', false)).toEqual({ plate: -60, combo: 0 });
  });

  test('keeps the plate in place with noshift, and both without a combo', () => {
    expect(layoutBeatorajaJudge(123, 40, digits, 'center', true)).toEqual({ plate: 0, combo: -80 });
    expect(layoutBeatorajaJudge(0, 40, digits, 'center', false)).toEqual({ plate: 0, combo: 0 });
  });

  test('counts no more digits than the field has', () => {
    expect(layoutBeatorajaJudge(12_345, 40, digits, 'center', false).plate).toBe(-80);
  });
});

describe('layoutBeatorajaGauge', () => {
  const gauge = (overrides: Partial<LR2BeatorajaGauge> = {}): LR2BeatorajaGauge => ({
    frameCells: 4,
    nodes: Array.from({ length: 6 }, () => [0, 1, 2, 3, 0, 1]).flat(),
    parts: 10,
    type: 0,
    range: 0,
    cycleMs: 33,
    riseStartMs: 0,
    riseEndMs: 0,
    ...overrides,
  });
  const element = (overrides: object = {}) =>
    ({ source: { divx: 4, divy: 1, cycle: 0 }, addX: 0, addY: 0, ...overrides }) as LR2GrooveGaugeElement;
  const state = (value: number): BeatorajaGaugeState => ({ value, max: 100, border: 80, mode: 2 });
  const dst = { x: 100, y: 50, w: 200, h: 20 };
  const clock = { elapsedMs: 0, clockMs: 0 };

  test('shares the destination between the parts, lit up to the value and split at the border', () => {
    const parts = layoutBeatorajaGauge(element(), gauge(), state(50), dst, clock);
    expect(parts).toHaveLength(10);
    expect(parts[0]).toMatchObject({ x: 100, y: 50, w: 20, h: 20 });
    expect(parts[9]).toMatchObject({ x: 280, w: 20 });
    // Lit below the border, unlit below it, then unlit above it.
    expect(new Set(parts.slice(0, 4).map((part) => part.cell)).size).toBe(1);
    expect(parts[6]!.cell).not.toBe(parts[0]!.cell);
    expect(parts[9]!.cell).not.toBe(parts[6]!.cell);
  });

  test('measures an addX gauge by 50 steps whatever its parts, and leads it left for a negative step', () => {
    const right = layoutBeatorajaGauge(element({ addX: 8 }), gauge(), state(50), dst, clock);
    expect(right.map((part) => part.x).slice(0, 2)).toEqual([100, 140]);
    expect(right[0]!.w).toBe(40);
    const left = layoutBeatorajaGauge(element({ addX: -8 }), gauge({ parts: 50 }), state(50), dst, clock);
    expect(left.slice(0, 2)).toMatchObject([
      { x: 100, w: 8 },
      { x: 92, w: 8 },
    ]);
  });

  test('steps through the frames of an animated sheet', () => {
    const sheet = element({ source: { divx: 4, divy: 2, cycle: 100 } });
    const at = (elapsedMs: number) => layoutBeatorajaGauge(sheet, gauge(), state(50), dst, { elapsedMs, clockMs: 0 });
    expect(at(60)[0]!.cell).toBe(at(0)[0]!.cell + 4);
    expect(at(100)[0]!.cell).toBe(at(0)[0]!.cell);
  });

  test('glows over the last lit part of a flickering gauge', () => {
    const flickering = gauge({ type: 3, nodes: Array.from({ length: 6 }, () => [0, 1, 2, 3, 4, 5]).flat() });
    const parts = layoutBeatorajaGauge(element(), flickering, state(50), dst, clock);
    expect(parts.filter((part) => part.glowCell !== undefined)).toHaveLength(1);
  });
});

describe('resolveBeatorajaGaugeGlow', () => {
  test('comes up and goes down once a cycle', () => {
    expect(resolveBeatorajaGaugeGlow(0, 34)).toBe(0);
    expect(resolveBeatorajaGaugeGlow(16, 34)).toBe(1);
    expect(resolveBeatorajaGaugeGlow(17, 34)).toBe(1);
    expect(resolveBeatorajaGaugeGlow(33, 34)).toBe(0);
    expect(resolveBeatorajaGaugeGlow(34 + 8, 34)).toBe(0.5);
  });

  test('stays lit without a cycle to run', () => {
    expect(resolveBeatorajaGaugeGlow(5, 0)).toBe(1);
  });
});
