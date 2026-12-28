import { describe, expect, it } from 'vite-plus/test';
import {
  SPECTRUM_HISTORY_HZ,
  SPECTRUM_RIDGE_HEIGHT,
  SpectrumHistory,
  floorRowStep,
  spectrumLevels,
  spectrumRidge,
} from './spectrum-floor.ts';

const TICK = 1 / SPECTRUM_HISTORY_HZ;

describe('SpectrumHistory', () => {
  it('is silent before anything is pushed', () => {
    const history = new SpectrumHistory(4, 10);
    expect(history.sample(0.5, 0)).toBe(0);
  });

  it('keeps the newest snapshot at age zero and older ones behind it', () => {
    const history = new SpectrumHistory(2, 10);
    history.push([1, 0], TICK);
    history.push([0, 1], TICK);
    expect(history.sample(0, 0)).toBe(0);
    expect(history.sample(1, 0)).toBe(1);
    expect(history.sample(0, TICK)).toBeCloseTo(1, 6);
    expect(history.sample(1, TICK)).toBeCloseTo(0, 6);
  });

  it('blends between bands and between snapshots', () => {
    const history = new SpectrumHistory(2, 10);
    history.push([0, 0], TICK);
    history.push([0, 1], TICK);
    expect(history.sample(0.5, 0)).toBeCloseTo(0.5, 6);
    expect(history.sample(1, TICK / 2)).toBeCloseTo(0.5, 6);
  });

  it('samples a whole row at the same depth as individual points across the floor', () => {
    const history = new SpectrumHistory(4, 3);
    for (let i = 0; i < 5; i++) history.push([i / 8, 1 - i / 8, i / 16, 1], TICK);
    const levels = new Float64Array(history.bands);
    for (const age of [-TICK, 0, TICK / 2, 2.5 * TICK, 3 * TICK]) {
      history.sampleRow(age, levels);
      for (let i = 0; i < 13; i++) {
        const band = i / 4;
        const low = Math.floor(band);
        const level = levels[low]!;
        const high = levels[Math.min(low + 1, history.bands - 1)]!;
        expect(level + (high - level) * (band - low)).toBeCloseTo(history.sample(i / 12, age), 12);
      }
    }
  });

  it('writes one snapshot per elapsed tick and carries the remainder', () => {
    const history = new SpectrumHistory(1, 10);
    history.push([1], TICK * 0.6);
    expect(history.sample(0, 0)).toBe(0);
    history.push([1], TICK * 0.6);
    expect(history.sample(0, 0)).toBe(1);
  });

  it('forgets what falls off the end of the ring', () => {
    const history = new SpectrumHistory(1, 3);
    history.push([1], TICK * 10);
    expect(history.sample(0, TICK * 2)).toBe(1);
    expect(history.sample(0, TICK * 3)).toBe(0);
  });
});

describe('spectrumLevels', () => {
  it('maps silence to zero and a loud spectrum to full level', () => {
    const out = new Float32Array(16);
    expect(
      [
        ...spectrumLevels(
          Array.from({ length: 16 }, () => 0),
          out,
        ),
      ].every((level) => level === 0),
    ).toBe(true);
    expect(
      [
        ...spectrumLevels(
          Array.from({ length: 16 }, () => 1),
          out,
        ),
      ].every((level) => level === 1),
    ).toBe(true);
  });
});

describe('spectrumRidge', () => {
  it('raises the band under x as it was when the wave at z left the viewer', () => {
    const history = new SpectrumHistory(2, 120);
    history.push([1, 0], TICK);
    history.push([0, 0], 0.5 + TICK / 2);
    // Bass (left) was loud half a second ago (30 ticks back) and is quiet now.
    expect(spectrumRidge(history.sample(0, 0))).toBe(0);
    expect(spectrumRidge(history.sample(0, 0.5))).toBe(SPECTRUM_RIDGE_HEIGHT);
    // The highs (right) never played.
    expect(spectrumRidge(history.sample(1, 0.5))).toBe(0);
  });

  it('eases quiet bands down', () => {
    expect(spectrumRidge(0.25)).toBeCloseTo(SPECTRUM_RIDGE_HEIGHT * 0.25 ** 1.5, 9);
  });
});

describe('floorRowStep', () => {
  it('is coarse far away and halves toward the viewer', () => {
    expect(floorRowStep(2400, 200, 6)).toBe(50);
    expect(floorRowStep(0, 200, 6)).toBe(6.25);
    expect(floorRowStep(400, 200, 6)).toBe(25);
  });

  it('never gets finer than three halvings or coarser than the widest gap', () => {
    expect(floorRowStep(0, 200, 0.1)).toBe(6.25);
    expect(floorRowStep(100000, 200, 6)).toBe(50);
  });
});

it('reports silence only while every snapshot held is silent', () => {
  const history = new SpectrumHistory(2, 4);
  expect(history.silent).toBe(true);
  history.push([0, 0], 2 / SPECTRUM_HISTORY_HZ);
  expect(history.silent).toBe(true);
  history.push([0, 0.5], 1 / SPECTRUM_HISTORY_HZ);
  expect(history.silent).toBe(false);
  history.push([0, 0], 3 / SPECTRUM_HISTORY_HZ);
  expect(history.silent).toBe(false);
  history.push([0, 0], 1 / SPECTRUM_HISTORY_HZ);
  expect(history.silent).toBe(true);
  expect(history.sample(1, 0)).toBe(0);
});
