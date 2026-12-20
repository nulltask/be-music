import { expect, test, vi } from 'vite-plus/test';
import * as model from '@be-music/chart-model';
import { observePlay, tap, virtualTime } from '../../../packages/player-engine/src/core/characterization/harness.ts';
import { boundary, prepare, semanticsVersion } from './fixtures.ts';
import { differences, type Observation } from './compare.ts';
async function trace(quantumMs = 1, timerQuantumMs?: number, judgeRuleset: 'lr2' | 'beatoraja' = 'lr2') {
  const { chart, conditionalChart, randomDraws } = prepare('boundary.bms', boundary);
  const clock = virtualTime(timerQuantumMs);
  const events: Observation[] = [];
  const spy = vi.spyOn(model, 'selectConditionalBranch');
  try {
    const run = await observePlay(
      {
        driver: 'manual',
        chart,
        options: { conditionalChart, randomDraws, laneModeExtension: 'boundary.bms', judgeRuleset },
        script: [...tap(1000, '11'), ...tap(2000, '12'), ...tap(3000, '11')],
        audio: {
          schedulesAhead: true,
          writeAheadMs: 250,
          quantumMs,
          onTrigger: (event) =>
            events.push({ kind: 'audio', timeUs: Math.round(clock.now() * 1000), data: event.value }),
          onSchedule: (event, t) => events.push({ kind: 'audio', timeUs: Math.round(t * 1e6), data: event.value }),
        },
        onJudgment: (data, gauge) => {
          const timeUs = Math.round(clock.now() * 1000);
          events.push({ kind: 'judgment', timeUs, data }, { kind: 'gauge', timeUs, data: structuredClone(gauge) });
        },
      },
      clock,
    );
    expect(run.outcome).toBe('completed');
    const replay = run.replay!;
    const blocks = replay.chart.conditionalBlocks!;
    expect(spy.mock.calls.map((c) => c[1])).toMatchObject([{ COMBO: 1 }]);
    expect(blocks).toMatchObject([{ branch: 0, defaultBranch: 1 }]);
    expect(run.summary?.perfect).toBe(3);
    const series: Observation[] = [
      { kind: 'layout', timeUs: 0, data: { mode: replay.chart.laneMode, randomDraws, judgeRuleset } },
    ];
    const { timing } = model.resolveChart(conditionalChart!);
    for (const event of conditionalChart!.events)
      series.push({
        kind: 'object',
        timeUs: Math.round(timing.eventToSeconds(event) * 1e6),
        data: event,
      });
    for (const data of replay.chart.notes) series.push({ kind: 'note', timeUs: data.timeUs, data });
    for (const data of replay.inputs) series.push({ kind: 'input', timeUs: data.timeUs, data });
    for (const [i, data] of blocks.entries())
      series.push(
        { kind: 'condition', timeUs: data.timeUs, data: spy.mock.calls[i]![1] },
        { kind: 'choice', timeUs: data.timeUs, data },
      );
    for (const cue of replay.chart.chartOptions!.cues)
      series.push({ kind: 'visual', timeUs: cue.timeUs, data: cue.state });
    series.push(...events, { kind: 'state', timeUs: events.at(-1)!.timeUs, data: run.summary });
    return { series, frames: run.frames.count };
  } finally {
    spy.mockRestore();
  }
}
test('record the boundary under fixed semantics', async () => {
  const { series } = await trace();
  await expect(JSON.stringify(series, null, 2) + '\n').toMatchFileSnapshot(
    '../__expected__/compatibility-v' + semanticsVersion + '.json',
  );
});
for (const ruleset of ['lr2', 'beatoraja'] as const)
  test('repeat and vary timer and audio resolution under ' + ruleset, async () => {
    const base = await trace(1, undefined, ruleset);
    expect(differences(base.series, (await trace(1, undefined, ruleset)).series)).toEqual([]);
    for (const [audio, timer] of [
      [4, 32],
      [2, 50],
    ] as const) {
      const slow = await trace(audio, timer, ruleset);
      expect(slow.frames).toBeLessThan(base.frames);
      expect(differences(base.series, slow.series)).toEqual([]);
    }
  });
test('an 8 ms audio clock floors releases without changing judgments', async () => {
  const base = await trace();
  const coarse = await trace(8);
  const changes = differences(base.series, coarse.series);
  expect(changes.map((d) => d.actual?.timeUs)).toEqual([1056000, 2056000, 3056000]);
  for (const { expected, actual } of changes) {
    expect(expected).toMatchObject({ kind: 'input', data: { action: 'up' } });
    expect(actual).toEqual({
      ...expected,
      timeUs: expected!.timeUs - 4000,
      data: { ...(expected!.data as object), timeUs: expected!.timeUs - 4000 },
    });
  }
});
