import { buildChartTextTimeline, resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, it } from 'vite-plus/test';
import { BMZChartText } from './bmz-chart-text.ts';

const json = parseChart('#BPM 120\n#TEXT00 miss\n#TEXT01 one\n#00199:01\n#00299:01\n#00311:01', 'bms');
const chart = resolveChart(json);

describe('BMZChartText', () => {
  it('starts a text again at each of its events, and none before the first', () => {
    const texts = new BMZChartText(chart);
    expect(texts.at(1)).toMatchObject({ missText: 'miss' });
    expect(texts.at(1)?.selectedAt).toBeUndefined();
    expect([2, 3.9, 4].map((seconds) => texts.at(seconds)?.selectedAt)).toEqual([2, 2, 4]);
  });

  it("reads a NONSTOP play's stages on their own clocks, each from no text", () => {
    const timeline = buildChartTextTimeline(json);
    const stage = { timeline, rate: 2 };
    const texts = new BMZChartText(chart, [
      { ...stage, startSeconds: 0, endSeconds: 10, offsetSeconds: 0 },
      { ...stage, startSeconds: 10, endSeconds: 20, offsetSeconds: 10, timeline: { cues: timeline.cues } },
    ]);
    expect([0.5, 1, 2, 10.5, 11].map((seconds) => texts.at(seconds)?.selectedAt)).toEqual([
      undefined,
      1,
      2,
      undefined,
      11,
    ]);
    expect(texts.at(12)?.missText).toBeUndefined();
  });
});
