import { describe, expect, it } from 'vite-plus/test';
import {
  DECIDE_MS,
  DIVE_MS,
  HANDOFF_WINDOW_MS,
  SELECT_OUTRO_MS,
  acceptsHandoff,
  diveSpeed,
  fitInside,
  leaveHandoff,
  passBody,
  resolveDecideLayout,
  resolveLaunchPose,
  takeHandoff,
  type LaunchHandoff,
} from './launch.ts';
import { launchBand } from './launch-title.ts';

describe('resolveLaunchPose', () => {
  it('starts from the select screen as it is', () => {
    expect(resolveLaunchPose(0, 'full')).toMatchObject({ dive: 0, away: 0, band: 0, title: 0, detail: 0, dark: 0 });
  });

  it('has the panels gone before the select screen leaves', () => {
    expect(resolveLaunchPose(SELECT_OUTRO_MS, 'full').away).toBe(1);
  });

  it('has everything in place once the dive is at full speed', () => {
    expect(resolveLaunchPose(DIVE_MS, 'full')).toMatchObject({
      dive: 1,
      band: 1,
      title: 1,
      tracking: 1,
      artist: 1,
      genre: 1,
      detail: 1,
      detailRise: 0,
    });
  });

  it('keeps the fades and drops the moves with reduced effects', () => {
    const pose = resolveLaunchPose(330, 'reduced');
    expect(pose.tracking).toBe(1);
    expect(pose.detailRise).toBe(0);
    expect(pose.genre).toBeGreaterThan(0);
    expect(pose.genre).toBeLessThan(1);
  });

  it('is in place at once with effects off, and never falls to black', () => {
    const pose = resolveLaunchPose(0, 'off', { elapsedMs: DECIDE_MS, durationMs: DECIDE_MS });
    expect(pose).toMatchObject({ dive: 1, away: 1, band: 1, title: 1, detail: 1, dark: 0 });
  });

  it('falls to black at the end of the decide screen', () => {
    const dark = (elapsedMs: number) => resolveLaunchPose(DIVE_MS, 'full', { elapsedMs, durationMs: DECIDE_MS }).dark;
    expect(dark(DECIDE_MS / 2)).toBe(0);
    expect(dark(DECIDE_MS)).toBe(1);
  });
});

describe('diveSpeed', () => {
  it('leaves from the cruise and gains less with reduced effects', () => {
    expect(diveSpeed(1.4, 0, 'full')).toBe(1.4);
    expect(diveSpeed(1.4, 1, 'full')).toBeGreaterThan(diveSpeed(1.4, 1, 'reduced'));
  });
});

describe('passBody', () => {
  const body = { x: 600, y: 300, scale: 100, light: 1, gone: 0 } as Parameters<typeof passBody>[0];

  it('leaves the body alone until the dive starts', () => {
    expect(passBody(body, { x: 427, y: 240 }, 0)).toBe(body);
  });

  it('swells away from the vanishing point and goes dark', () => {
    const passed = passBody(body, { x: 427, y: 240 }, 1);
    expect(passed.x).toBeGreaterThan(body.x);
    expect(passed.y).toBeGreaterThan(body.y);
    expect(passed.scale).toBeGreaterThan(body.scale);
    expect(passed).toMatchObject({ light: 0, gone: 1 });
  });
});

describe('resolveDecideLayout', () => {
  it.each([
    [854, 480],
    [480, 854],
  ])('keeps every line in order and on a %i x %i stage', (width, height) => {
    const layout = resolveDecideLayout(width, height);
    expect(layout.x).toBe(width / 2);
    expect(layout.bandY + layout.bandH / 2).toBe(height / 2);
    expect(layout.genreY).toBeLessThan(layout.bandY);
    expect(layout.titleY).toBeLessThan(layout.artistY);
    expect(layout.artistY).toBeLessThan(layout.bandY + layout.bandH);
    expect(layout.detailY).toBeGreaterThan(layout.bandY + layout.bandH);
    expect(layout.bannerY).toBeGreaterThan(layout.detailY);
    expect(layout.bannerY + layout.bannerH).toBeLessThan(height);
    expect(layout.bannerW).toBeLessThan(width);
  });
});

describe('launchBand', () => {
  const layout = resolveDecideLayout(854, 480);

  it('opens from its middle and runs past both edges', () => {
    const band = launchBand(layout, 854, { ...resolveLaunchPose(DIVE_MS, 'full'), band: 0.5 })!;
    expect(band.h).toBe(layout.bandH / 2);
    expect(band.y + band.h / 2).toBe(layout.bandY + layout.bandH / 2);
    expect(band.x).toBeLessThan(0);
    expect(band.x + band.w).toBeGreaterThan(854);
  });

  it('is not there before it opens', () => {
    expect(launchBand(layout, 854, resolveLaunchPose(0, 'full'))).toBeUndefined();
  });
});

describe('fitInside', () => {
  it('scales an image down to the box, keeping its shape', () => {
    expect(fitInside(600, 160, 300, 80)).toEqual({ width: 300, height: 80 });
    expect(fitInside(400, 400, 300, 80)).toEqual({ width: 80, height: 80 });
  });

  it('never enlarges one, and has no size for an empty image or box', () => {
    expect(fitInside(100, 20, 300, 80)).toEqual({ width: 100, height: 20 });
    expect(fitInside(0, 20, 300, 80)).toEqual({ width: 0, height: 0 });
    expect(fitInside(100, 20, 300, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe('the handoff to the decide screen', () => {
  const handoff = { chartId: 'a', launchedAtMs: 1000, leftAtMs: 1230 } as LaunchHandoff;

  it('is accepted for the same chart while it is fresh', () => {
    expect(acceptsHandoff(handoff, 'a', 1300)).toBe(true);
    expect(acceptsHandoff(handoff, 'b', 1300)).toBe(false);
    expect(acceptsHandoff(handoff, 'a', 1230 + HANDOFF_WINDOW_MS + 1)).toBe(false);
    expect(acceptsHandoff(handoff, 'a', 1000)).toBe(false);
    expect(acceptsHandoff(undefined, 'a', 1300)).toBe(false);
  });

  it('is used once', () => {
    leaveHandoff(handoff);
    expect(takeHandoff('a', 1300)).toBe(handoff);
    expect(takeHandoff('a', 1300)).toBeUndefined();
  });
});
