import { parseBMS } from '@be-music/chart-parser/core';
import { expect, test } from 'vite-plus/test';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { selectJudgeWindowSet } from '../ruleset/judge.ts';
import type { RulesetId } from '../ruleset/index.ts';
import type { ReplayInputEvent } from './format.ts';
import { resolveRulesetConfig, simulateReplay } from './simulate.ts';

/**
 * Presses and releases on the very microsecond a window opens or closes, a long note ends or the chart reverses. The play
 * keeps its clock in seconds and the replay in whole microseconds: both must give such an input the same judgment.
 */
const RULESETS = ['lr2', 'beatoraja', 'dx', 'plugout'] as const;

const down = (timeUs: number, channel: string): ReplayInputEvent => ({
  timeUs,
  action: 'down',
  channels: [channel],
  source: 0,
});
const up = (timeUs: number, channel: string): ReplayInputEvent => ({ ...down(timeUs, channel), action: 'up' });

/** Plays `lines` and checks that judging the replay again gives the counts and the gauge the play had. */
async function playTwice(lines: readonly string[], inputs: readonly ReplayInputEvent[], ruleset: RulesetId) {
  const { summary, replay } = await runRecordedPlay(parseBMS(lines.join('\n')), inputs, ruleset);
  const { judge, fast, slow, gauge } = simulateReplay(replay, { ruleset });
  const { perfect: pgreat, great, good, bad, poor, emptyPoor } = summary;
  expect({ judge, fast, slow, gauge: gauge.final }).toEqual({
    judge: { pgreat, great, good, bad, poor, emptyPoor: emptyPoor ?? 0 },
    fast: summary.fast,
    slow: summary.slow,
    gauge: replay.results!.native!.gauge.final,
  });
  return { summary, replay };
}

/** Notes three measures apart, at a tempo and a first measure that put none on a round number. */
const SCATTERED_NOTES = [
  '#BPM 222.22',
  '#00002:0.3333',
  ...Array.from({ length: 50 }, (_, index) => `#${String(1 + index * 3).padStart(3, '0')}11:000000000000000100000000`),
];

test.each(RULESETS)('%s: a press on the edge of a window is judged as in the play', async (ruleset) => {
  const { replay } = await runRecordedPlay(parseBMS(SCATTERED_NOTES.join('\n')), [], ruleset);
  const { judges, ms } = selectJudgeWindowSet(resolveRulesetConfig(replay, ruleset).windowsAt(0), {
    scratch: false,
  });
  const edges = [...judges, ...(ms === undefined ? [] : [ms])].flat();
  const offsets = edges.flatMap((edgeUs) => [-1, 0, 1].map((stepUs) => edgeUs + stepUs));
  expect(offsets.length).toBeLessThanOrEqual(replay.chart.notes.length);
  const inputs = offsets.flatMap((offsetUs, index) => {
    const pressUs = replay.chart.notes[index]!.timeUs - offsetUs;
    return [down(pressUs, '11'), up(pressUs + 1, '11')];
  });

  await playTwice(SCATTERED_NOTES, inputs, ruleset);
});

test('a press exactly 100 ms after a note is GOOD, though the note is a fraction of a microsecond off', async () => {
  // LR2's GOOD ends 100 ms after the note, which the replay has on the nearest microsecond.
  const lines = ['#BPM 400', '#00102:1.25', '#00202:0.3333', '#00213:00000000000001000000000000000000'];
  const { summary, replay } = await playTwice(lines, [down(1_524_993, '13')], 'lr2');

  expect(replay.chart.notes[0]!.timeUs).toBe(1_424_993);
  expect(summary.good).toBe(1);
});

/** A long note on `11` with its tail at 1.485015 s (`#LNTYPE 1`), and a note 90 ms later. */
const LONG_NOTE = ['#BPM 222.22', '#00151:0100000100000000', '#00111:000000000000000000000001000000000000000000000000'];

test.each(RULESETS)('%s: a long note let go at its tail leaves the lane to a press at once', async (ruleset) => {
  const { replay } = await runRecordedPlay(parseBMS(LONG_NOTE.join('\n')), [], ruleset);
  const { timeUs, endTimeUs: tailUs } = replay.chart.notes.find((note) => note.type === 'long')!;
  const inputs = [down(timeUs, '11'), up(tailUs!, '11'), down(tailUs!, '11')];

  const { summary } = await playTwice(LONG_NOTE, inputs, ruleset);
  // The second press is 90 ms early for the note behind the long one, and takes it.
  expect(summary.perfect).toBe(1);
  expect(summary.good + summary.bad).toBe(1);
});

test('beatoraja: a press on the last microsecond of the release margin picks a 9 KEY long note up again', async () => {
  // From 4 s to 7 s. A release this early waits 200 ms for the key.
  const lines = ['#BPM 60', '#00151:0100000100000000', '#00325:01'];
  for (let step = 0; step < 20; step++) {
    const releaseUs = 5_000_000 + step * 12_347;
    const inputs = (pressUs: number) => [down(4_000_000, '11'), up(releaseUs, '11'), down(pressUs, '11')];
    const inTime = await playTwice(lines, inputs(releaseUs + 200_000), 'beatoraja');
    expect(inTime.summary, `let go at ${releaseUs} us`).toMatchObject({ perfect: 1, bad: 0 });
    const late = await playTwice(lines, inputs(releaseUs + 200_001), 'beatoraja');
    expect(late.summary, `let go at ${releaseUs} us`).toMatchObject({ perfect: 0, bad: 1 });
  }
});

test('beatoraja: a release at the tail counts as FAST or SLOW by the head, the worse of the two', async () => {
  const { replay } = await runRecordedPlay(parseBMS(LONG_NOTE.join('\n')), [], 'beatoraja');
  const { timeUs, endTimeUs: tailUs } = replay.chart.notes.find((note) => note.type === 'long')!;

  const early = await playTwice(LONG_NOTE, [down(timeUs - 30_000, '11'), up(tailUs!, '11')], 'beatoraja');
  expect(early.summary).toMatchObject({ great: 1, fast: 1, slow: 0 });
  const late = await playTwice(LONG_NOTE, [down(timeUs + 30_000, '11'), up(tailUs!, '11')], 'beatoraja');
  expect(late.summary).toMatchObject({ great: 1, fast: 0, slow: 1 });
});

test('a note whose window ends at a negative-BPM reversal is not missed', async () => {
  // The note at 10.2 s can be hit until 10.4 s, where the chart reverses and its judging stops.
  const lines = ['#BPM 150', '#BPM05 -150', '#00614:0000000100000000', '#00608:0005'];
  const { summary, replay } = await playTwice(lines, [], 'lr2');

  expect(replay.chart.reversalTimeUs).toBe(replay.chart.notes[0]!.timeUs + 200_000);
  expect(summary.poor).toBe(0);
  expect(summary.gauge!.current).toBe(0);
});

test('a mine left behind a note at a negative-BPM reversal does not go off when a later press judges the note', async () => {
  // A note at 4 s, a mine 20 ms behind it, and the reversal 50 ms behind the note.
  const cell = (index: number, value: string) => `${'00'.repeat(index)}${value}${'00'.repeat(199 - index)}`;
  const lines = ['#BPM 60', '#BPM01 -60', `#00111:${cell(0, '01')}`, `#001D1:${cell(1, '0A')}`];
  const { summary, replay } = await playTwice(
    [...lines, `#00108:${'00'.repeat(5)}01${'00'.repeat(394)}`],
    // The key is held from before the note. The second press is judged as one 30 ms after the note.
    [down(3_000_000, '11'), down(4_070_000, '11')],
    'lr2',
  );
  expect(replay.chart.notes.map(({ type, timeUs }) => [type, timeUs])).toEqual([
    ['normal', 4_000_000],
    ['mine', 4_020_000],
  ]);
  expect(replay.chart.reversalTimeUs).toBe(4_050_000);
  expect(summary).toMatchObject({ great: 1, poor: 0 });
});
