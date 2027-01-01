import { describe, expect, it } from 'vite-plus/test';
import { setTextResolution, textResolution, visibleThickness } from './resolution.ts';

describe('setTextResolution', () => {
  it('follows the surface density, capped at 8 and falling back to 1', () => {
    setTextResolution(2.5);
    expect(textResolution()).toBe(2.5);
    setTextResolution(12);
    expect(textResolution()).toBe(8);
    setTextResolution(0);
    expect(textResolution()).toBe(1);
    setTextResolution(Number.NaN);
    expect(textResolution()).toBe(1);
  });
});

it('a visible thickness never falls under a device pixel', () => {
  setTextResolution(0.5);
  expect(visibleThickness(1)).toBe(2);
  expect(visibleThickness(1.5)).toBe(2);
  expect(visibleThickness(3)).toBe(3);
  setTextResolution(2);
  expect(visibleThickness(1)).toBe(1);
});

it('a size under a design pixel is not widened', () => {
  setTextResolution(0.5);
  expect(visibleThickness(0)).toBe(0);
  expect(visibleThickness(0.5)).toBe(0.5);
});
