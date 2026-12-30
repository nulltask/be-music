import { describe, expect, test } from 'vite-plus/test';
import { withoutChartPath } from './chart-path.ts';

const replay = (native?: Record<string, unknown>) => ({
  format: 'be-music-replay',
  chart: { title: 'the "chartPath" song', notes: [{ timeUs: 0 }] },
  play: { mode: 'manual', gauge: 'GROOVE', ...(native !== undefined ? { native } : {}) },
  results: { native: { exScore: 2 } },
});

describe('withoutChartPath', () => {
  test('leaves the path out of a replay and keeps the rest', () => {
    const text = JSON.stringify(replay({ chartPath: 'Real Name/song/a.bms', skin: 'x' }));
    expect(JSON.parse(withoutChartPath(text))).toEqual(replay({ skin: 'x' }));
  });

  test('leaves it out of every replay a course replay holds', () => {
    const course = (native?: Record<string, unknown>) => ({
      stages: [{ played: true, replay: replay(native) }, { played: false }, { played: true, replay: replay(native) }],
      nonstop: { replay: replay(native) },
    });
    const text = withoutChartPath(JSON.stringify(course({ chartPath: 'Real Name/a.bms' })));
    expect(text).not.toContain('Real Name');
    expect(JSON.parse(text)).toEqual(course({}));
  });

  test('returns a replay without a path as it is', () => {
    const text = JSON.stringify(replay(), null, 1);
    expect(withoutChartPath(text)).toBe(text);
  });
});
