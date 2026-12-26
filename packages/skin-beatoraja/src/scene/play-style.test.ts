import { describe, expect, it } from 'vite-plus/test';
import { beatorajaPlannedPlayStyle, beatorajaPlayStyle, resolveBeatorajaPlayStyleOps } from './play-style.ts';

describe('beatorajaPlayStyle', () => {
  it('tells the sides a play runs on, two players over them', () => {
    expect(['5', '7', '9', '24', undefined].map((variant) => beatorajaPlayStyle(variant, false))).toEqual(
      Array(5).fill('SINGLE'),
    );
    expect(['10', '14', '48'].map((variant) => beatorajaPlayStyle(variant, false))).toEqual(Array(3).fill('DOUBLE'));
    expect(beatorajaPlayStyle('14', true)).toBe('BATTLE');
  });
});

describe('beatorajaPlannedPlayStyle', () => {
  it("follows the BATTLE option where the chart takes it, else the chart's own sides", () => {
    expect(beatorajaPlannedPlayStyle('7')).toBe('SINGLE');
    expect(beatorajaPlannedPlayStyle('14', 'OFF')).toBe('DOUBLE');
    expect(beatorajaPlannedPlayStyle('7', 'beatoraja:BATTLE')).toBe('DOUBLE');
    expect(beatorajaPlannedPlayStyle('24', 'BATTLE-AS')).toBe('DOUBLE');
    expect(beatorajaPlannedPlayStyle('7', 'D-BATTLE')).toBe('DOUBLE');
    expect(beatorajaPlannedPlayStyle('7', 'TWO-PLAYER')).toBe('BATTLE');
    expect(beatorajaPlannedPlayStyle('14', 'COUPLE')).toBe('BATTLE');
    // PMS takes neither.
    expect(beatorajaPlannedPlayStyle('9', 'beatoraja:BATTLE')).toBe('SINGLE');
    expect(beatorajaPlannedPlayStyle('9', 'TWO-PLAYER')).toBe('SINGLE');
  });

  it("reads LR2's SP TO DP by the sides it leaves notes on", () => {
    expect(beatorajaPlannedPlayStyle('7', 'SP-TO-DP')).toBe('DOUBLE');
    expect(beatorajaPlannedPlayStyle('14', 'SP-TO-DP')).toBe('SINGLE');
    expect(beatorajaPlannedPlayStyle('48', 'SP-TO-DP')).toBe('DOUBLE');
  });

  it("shows two players' option without a chart", () => {
    expect(beatorajaPlannedPlayStyle(undefined, 'TWO-PLAYER')).toBe('BATTLE');
    expect(beatorajaPlannedPlayStyle(undefined, 'beatoraja:BATTLE')).toBe('SINGLE');
  });
});

describe('resolveBeatorajaPlayStyleOps', () => {
  it('lights 10-13 as beatoraja does', () => {
    expect(resolveBeatorajaPlayStyleOps('SINGLE')).toEqual([]);
    expect(resolveBeatorajaPlayStyleOps('DOUBLE')).toEqual([10, 12]);
    expect(resolveBeatorajaPlayStyleOps('BATTLE')).toEqual([11, 12, 13]);
  });
});
