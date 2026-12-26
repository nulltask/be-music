import { expect } from 'vite-plus/test';
import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { verifyReplayChart } from '../../replay/chart-verification.ts';
import { parseReplay, serializeReplay, simulateReplay } from '../../replay/index.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { observePlay, type ScriptStep } from './harness.ts';

export type ConditionalRuleset = 'lr2' | 'beatoraja';

export interface ConditionalPlayRequest {
  readonly lines: readonly string[];
  readonly script: ScriptStep[];
  readonly judgeRuleset: ConditionalRuleset;
  readonly driver?: 'manual' | 'auto';
  readonly options?: Partial<PlayerOptions>;
}

/**
 * Plays a chart with `#CONDITIONAL` blocks at BPM 240, where a measure lasts one second. Whatever the test looks at,
 * judging the replay again must give what the play gave, and the replay's chart must be the one of the fingerprint: all
 * of it when the play kept to the `#DEFAULT` branches, which is what a fingerprint document holds.
 */
export async function playConditional(request: ConditionalPlayRequest) {
  const { lines, script, judgeRuleset, driver = 'manual', options } = request;
  const source = parseBMS(['#BPM 240', '#WAV01 a.wav', '#WAV02 b.wav', ...lines].join('\n'));
  const { chart, conditionalChart } = resolvePlayChart(source, { conditionalBranches: true });
  const {
    summary,
    replay: recorded,
    judges,
    emptyPoorDeltasMs,
    audio,
  } = await observePlay({
    driver,
    chart,
    options: { ...options, conditionalChart, judgeRuleset },
    script,
  });
  if (summary === undefined || recorded === undefined) throw new Error('the play did not finish');
  const counts = {
    pgreat: summary.perfect,
    great: summary.great,
    good: summary.good,
    bad: summary.bad,
    poor: summary.poor,
    emptyPoor: summary.emptyPoor ?? 0,
  };
  const replay = parseReplay(serializeReplay(recorded));
  const simulated = simulateReplay(replay, { ruleset: judgeRuleset });
  expect(simulated.judge).toMatchObject(counts);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  expect(simulated.maxCombo).toBe(replay.results!.native!.maxCombo);
  // A two-player play records the doubled chart, which no fingerprint document of this one holds.
  if (options?.battleMode === 'TWO-PLAYER') return { summary, counts, judges, emptyPoorDeltasMs, audio, replay };
  const document = JSON.parse(JSON.stringify(createPlayFingerprintDocument(chart, { chartPath: undefined })));
  const leavesDefault = replay.chart.conditionalBlocks?.some(
    ({ branch, defaultBranch }) => (branch ?? defaultBranch) !== defaultBranch,
  );
  expect(verifyReplayChart(replay, document)).toEqual(
    leavesDefault ? { status: 'unchecked', reason: 'conditional' } : { status: 'verified' },
  );
  return { summary, counts, judges, emptyPoorDeltasMs, audio, replay };
}
