import { describe, expect, test } from 'vite-plus/test';
import type { AppContext } from '../context.ts';
import { playChartURL, playCourseURL } from './browse.ts';

const ID = '0d1f6a1e-1f3c-4b5a-9d2e-7c8b9a0f1e2d';
const CHART = '5b0c2f1e-8a3d-4e6f-9a1b-2c3d4e5f6a7b';
const on = (url: string) => ({ req: { url } }) as unknown as AppContext;

describe('playChartURL', () => {
  test("opens the Release on Be-Music Play of the Registry's environment", () => {
    expect(playChartURL(on('https://registry.be-music.app/tracks'), { releaseId: ID })).toBe(
      `https://play.be-music.app/?release=${ID}`,
    );
    expect(playChartURL(on('https://registry.preview.be-music.app/tracks'), { releaseId: ID })).toBe(
      `https://play.preview.be-music.app/?release=${ID}`,
    );
  });

  test('names the chart and the page the link came from', () => {
    const url = new URL(
      playChartURL(on('https://registry.be-music.app/'), { releaseId: ID, chartId: CHART, from: 'table:t1:★3' }),
    );
    expect(url.searchParams.get('release')).toBe(ID);
    expect(url.searchParams.get('chart')).toBe(CHART);
    expect(url.searchParams.get('from')).toBe('table:t1:★3');
  });
});

describe('playCourseURL', () => {
  test("opens the Course on Be-Music Play of the Registry's environment", () => {
    expect(playCourseURL(on('https://registry.preview.be-music.app/courses'), ID)).toBe(
      `https://play.preview.be-music.app/?course=${ID}`,
    );
  });
});
