import { expect, test } from 'vite-plus/test';
import { parseBMS } from '@be-music/chart-parser';
import { observePlay } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

test.each([0, 50, 250])('AUTO schedules only selected sounds with a %i ms write head', async (writeAheadMs) => {
  const source = parseBMS(
    [
      '#BPM 240',
      '#WAV01 a.wav',
      '#WAV02 b.wav',
      '#00111:01',
      '#CONDITIONAL 2',
      '#WHEN AUTO==1',
      '#00211:02',
      '#00201:02',
      '#DEFAULT',
      '#00211:01',
      '#00201:01',
      '#ENDCONDITIONAL',
      '#00311:01',
    ].join('\n'),
  );
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const played = await observePlay({
    driver: 'auto',
    chart,
    options: { conditionalChart },
    audio: { writeAheadMs, schedulesAhead: true },
  });
  const boundary = played.audio.filter((line) => line.includes(' schedule ') && line.endsWith('@2'));
  expect(boundary).toHaveLength(2);
  expect(boundary.map((line) => line.split(' ')[2]).sort()).toEqual(['01:02@2+0/1', '11:02@2+0/1']);
  for (const line of boundary) {
    const now = Number.parseFloat(line);
    expect(now).toBeGreaterThanOrEqual(2000 - 1e-6);
    expect(now).toBeLessThanOrEqual(2000 + 1000 / 60 + 1e-6);
  }
});
