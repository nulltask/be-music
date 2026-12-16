import { describe, expect, it } from 'vite-plus/test';
import type { SystemSound } from '@be-music/player-scene-model';
import { playChartLayeredSound } from './chart-sounds.ts';

const theme: SystemSound = { path: 'theme.wav' };
const chart: SystemSound = { path: 'chart.wav' };

async function played(
  themeSound: SystemSound | undefined,
  chartSound: Promise<SystemSound | undefined> | undefined,
  mix: boolean,
  live = true,
): Promise<string[]> {
  const paths: string[] = [];
  playChartLayeredSound(
    (sound) => paths.push(sound.path ?? ''),
    themeSound,
    chartSound,
    mix,
    () => live,
  );
  await Promise.resolve();
  await Promise.resolve();
  return paths;
}

describe('playChartLayeredSound', () => {
  it("plays the theme's sound when the chart brings none", async () => {
    expect(await played(theme, undefined, false)).toEqual(['theme.wav']);
    expect(await played(undefined, undefined, true)).toEqual([]);
  });

  it("plays the chart's sound in place of the theme's, or the theme's when the chart's cannot be read", async () => {
    expect(await played(theme, Promise.resolve(chart), false)).toEqual(['chart.wav']);
    expect(await played(theme, Promise.resolve(undefined), false)).toEqual(['theme.wav']);
  });

  it("plays both under MIX, the theme's first", async () => {
    expect(await played(theme, Promise.resolve(chart), true)).toEqual(['theme.wav', 'chart.wav']);
    expect(await played(theme, Promise.resolve(undefined), true)).toEqual(['theme.wav']);
  });

  it('plays nothing read after the screen left', async () => {
    expect(await played(theme, Promise.resolve(chart), false, false)).toEqual([]);
    expect(await played(theme, Promise.resolve(chart), true, false)).toEqual(['theme.wav']);
  });
});
