import { resolveChart } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import { preparePlaybackChart } from './bootstrap.ts';
import { expectSameAudioCalls, readAudioCalls, writeOutBranches } from './characterization/conditional.ts';
import { observePlay, tap } from './characterization/harness.ts';
import { resolvePlayChart } from './play-chart.ts';

/*
 * A host that prepares the chart itself (`PlayerOptions.preparedChart`), as the browser does, plays the volume (`97` /
 * `98`) and `#EXRANKxx` (`A0`) changes of the branches taken too. At BPM 240 a measure lasts one second.
 */

const HEADER = ['#BPM 240', '#BPM01 120', '#RANK 3', '#EXRANK01 10', '#EXRANK03 150', '#WAV01 a.wav'];
const LINES = [
  '#00111:01',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00208:01',
  '#00297:40',
  '#002A0:01',
  '#DEFAULT',
  '#00297:80',
  '#002A0:03',
  '#ENDCONDITIONAL',
  '#00301:01',
  '#00311:01',
  '#00498:70',
  '#004A0:03',
  '#00411:01',
];

async function play(lines: readonly string[], script: ReturnType<typeof tap>) {
  const { chart, conditionalChart } = resolvePlayChart(parseBMS([...HEADER, ...lines].join('\n')), {
    conditionalBranches: true,
  });
  const branches = conditionalChart !== undefined ? { conditionalChart } : {};
  const preparedChart = preparePlaybackChart(resolveChart(chart), branches, 0, () => 0.5);
  const { audio, judges, replay } = await observePlay({
    driver: 'manual',
    chart,
    script,
    options: { judgeRuleset: 'lr2', preparedChart, ...branches },
  });
  return { audio: readAudioCalls(audio, /^9[78]/), judges, timeline: replay!.chart.judgeRank.timeline };
}

describe('a chart the host prepared', () => {
  test.each([
    // The branch's tempo puts measures 3 and 4 at 4 s and 6 s.
    ['the branch taken', 0, [1000, 4017, 6017], [2, 6], [10, 150]],
    ['the #DEFAULT branch', 1, [3017, 4017], [2, 4], [150, 150]],
  ])('follows the changes of %s', async (_name, branch, presses, seconds, ranks) => {
    const script = presses.flatMap((atMs) => tap(atMs, '11'));
    const played = await play(LINES, script);
    const written = await play(writeOutBranches(LINES, [branch]), script);
    expect(played.timeline).toEqual(
      seconds.map((second, index) => ({ timeUs: second * 1_000_000, exRankValue: ranks[index] })),
    );
    expect(played.timeline).toEqual(written.timeline);
    expect(played.judges).toEqual(written.judges);
    expect(played.audio).toHaveLength(2);
    expectSameAudioCalls(played.audio, written.audio);
  });
});
