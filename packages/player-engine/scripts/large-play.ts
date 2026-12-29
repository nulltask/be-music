import { resolveChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { preparePlaybackChart } from '@be-music/player-engine';
import { createReplayRecorder, type BeMusicReplay } from '@be-music/player-engine/replay';
import type { BenchFixtures } from '../../../scripts/bench/exports.types.ts';
import { oncePerFixtures } from '../../../scripts/bench/once-per-fixtures.ts';

/** How far off each press is, in turn: PGREAT to GOOD, early and late. */
const PRESS_ERRORS_MS = [0, 8, -12, 22, -5, 35, 3, -18];

/** A finished play of `json`: every note but each fiftieth is pressed, and every press has its release. */
function recordPlay(json: BeMusicJSON): BeMusicReplay {
  const chart = preparePlaybackChart(resolveChart(json, { chartPath: 'bench.bms' }));
  const recorder = createReplayRecorder({
    json,
    chart,
    chartPath: 'bench.bms',
    play: { mode: 'manual', autoScratch: { p1: false, p2: false }, gauge: 'GROOVE' },
    now: () => new Date(0),
  });
  const inputs = chart.scorableNotes.flatMap(({ channel, seconds, endSeconds }, index) => {
    if (index % 50 === 49) return [];
    const pressedAt = seconds + PRESS_ERRORS_MS[index % PRESS_ERRORS_MS.length]! / 1000;
    return [
      { action: 'down' as const, seconds: pressedAt, channel },
      { action: 'up' as const, seconds: (endSeconds ?? pressedAt) + 0.04, channel },
    ];
  });
  inputs.sort((left, right) => left.seconds - right.seconds);
  for (const { action, seconds, channel } of inputs) {
    recorder.recordInput(action, seconds, { kind: 'key', device: 'keyboard', label: channel }, [channel]);
  }
  const summary = { total: 0, perfect: 0, fast: 0, slow: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 };
  return recorder.finalize({ summary: { ...summary, exScore: 0, score: 0 } });
}

/** A replay of the large chart: about 2,000 notes and twice as many inputs. */
export const largeReplay: (fixtures: BenchFixtures) => BeMusicReplay = oncePerFixtures(({ largeBmsJSON }) =>
  recordPlay(largeBmsJSON),
);

/** A replay of the chart that `courseOf` stitched from large charts. */
export function largeReplayOf(courseOf: (fixtures: BenchFixtures) => { chart: BeMusicJSON }) {
  return oncePerFixtures((fixtures) => recordPlay(courseOf(fixtures).chart));
}
