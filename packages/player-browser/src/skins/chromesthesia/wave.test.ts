import { describe, expect, it } from 'vite-plus/test';
import { SurfaceWave } from './wave.ts';

describe('SurfaceWave', () => {
  it('is level and still until it is hit', () => {
    const wave = new SurfaceWave();
    wave.step(1 / 60);
    expect(wave.still).toBe(true);
    expect(wave.heightAt(0.5)).toBe(0);
  });

  it('dips under a hit and rises beside it', () => {
    const wave = new SurfaceWave();
    wave.hit(0.5, 0.08, 240);
    wave.step(1 / 60);
    expect(wave.heightAt(0.5)).toBeLessThan(-0.5);
    expect(wave.heightAt(0.63)).toBeGreaterThan(0);
    expect(wave.heightAt(0.37)).toBeGreaterThan(0);
  });

  it('neither rises nor sinks as a whole, at the edge either', () => {
    const wave = new SurfaceWave();
    wave.hit(0.02, 0.1, 200);
    wave.step(1 / 120);
    const sum = wave.heights.reduce((total, height) => total + height, 0);
    expect(Math.abs(sum)).toBeLessThan(1e-3);
  });

  it('comes to rest', () => {
    const wave = new SurfaceWave();
    wave.hit(0.3, 0.1, 300);
    for (let frame = 0; frame < 60 * 5; frame += 1) wave.step(1 / 60);
    expect(wave.still).toBe(true);
  });

  it('stays within its reach under a stream of hits', () => {
    const wave = new SurfaceWave();
    for (let frame = 0; frame < 300; frame += 1) {
      wave.hit((frame % 9) / 8, 0.1, 500);
      wave.step(1 / 60);
    }
    for (const height of wave.heights) expect(Math.abs(height)).toBeLessThanOrEqual(6);
  });
});
