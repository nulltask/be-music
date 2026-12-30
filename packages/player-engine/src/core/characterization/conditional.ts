import { expect } from 'vite-plus/test';
import { createPlayFingerprintDocument } from '@be-music/chart-model';
import { parseBMS } from '@be-music/chart-parser/core';
import { verifyReplayChart } from '../../replay/chart-verification.ts';
import { parseReplay, serializeReplay, simulateReplay } from '../../replay/index.ts';
import type { PlayerOptions } from '../engine-types.ts';
import { resolvePlayChart } from '../play-chart.ts';
import { observePlay, type ScriptStep } from './harness.ts';

export type ConditionalRuleset = 'lr2' | 'beatoraja' | 'dx' | 'plugout';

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
  // A document whose `#DEFAULT` branches reverse has no timing to check the notes by.
  const reverses = document.timeline.some(
    ({ type, v }: { type: string; v: unknown }) => type === 'bpm' && String(v).startsWith('-'),
  );
  expect(verifyReplayChart(replay, document)).toEqual(
    leavesDefault ? { status: 'unchecked', reason: reverses ? 'timing' : 'conditional' } : { status: 'verified' },
  );
  return { summary, counts, judges, emptyPoorDeltasMs, audio, replay };
}

/** A line with one object on `channel`, `atMs` into the measure (a second long). */
export function at(measure: number, channel: string, atMs: number, value = '01'): string {
  const cells = Array.from({ length: 1000 / 5 }, (_, index) => (index === atMs / 5 ? value : '00'));
  return `#${String(measure).padStart(3, '0')}${channel}:${cells.join('')}`;
}

/**
 * `lines` as a chart without `#CONDITIONAL` blocks: with branch `picks[n]` of its block `n`, counted in the order they are
 * written, and none of the others. What a play that takes those branches has to match.
 */
export function writeOutBranches(lines: readonly string[], picks: readonly number[]): string[] {
  let block = -1;
  let branch: number | undefined;
  return lines.filter((line) => {
    if (line.startsWith('#CONDITIONAL')) {
      block += 1;
      branch = -1;
    } else if (line.startsWith('#WHEN') || line === '#DEFAULT') branch! += 1;
    else if (line === '#ENDCONDITIONAL') branch = undefined;
    else return branch === undefined || branch === picks[block];
    return false;
  });
}

/** The sounds and volume changes of an observed play, `[ms, call]` each, those on `channels` only. */
export function readAudioCalls(audio: readonly string[], channels = /./): Array<[number, string]> {
  return audio.flatMap((entry) => {
    const [atMs, kind, event, ...rest] = entry.split(' ');
    return event !== undefined && kind !== 'seek' && channels.test(event)
      ? [[Number.parseFloat(atMs!), [kind, event, ...rest].join(' ')] as [number, string]]
      : [];
  });
}

/**
 * Expects the same `calls` as `expected`, in the same order, each within a frame. What waits for a block is queued once
 * the block is due, not `writeAheadMs` before.
 */
export function expectSameAudioCalls(
  calls: ReadonlyArray<[number, string]>,
  expected: ReadonlyArray<[number, string]>,
  writeAheadMs = 0,
): void {
  expect(calls.map(([, call]) => call)).toEqual(expected.map(([, call]) => call));
  for (const [index, [atMs]] of calls.entries())
    expect(Math.abs(atMs - expected[index]![0])).toBeLessThanOrEqual(17 + writeAheadMs);
}

/** The sounds of a play by name: those of one frame have no order of their own. */
const sortSounds = (audio: readonly string[]) =>
  readAudioCalls(audio).sort(([, left], [, right]) => (left < right ? -1 : left > right ? 1 : 0));

/** Plays `lines`, and the same chart written with branch `picks[n]` of block `n` in place, and compares the two. */
export async function playAsWritten(
  request: Omit<ConditionalPlayRequest, 'lines'> & { lines: readonly string[]; picks: readonly number[] },
) {
  const lines = ['#RANK 3', ...request.lines];
  const play = await playConditional({ ...request, lines });
  const written = await playConditional({ ...request, lines: writeOutBranches(lines, request.picks) });
  expect(play.counts).toEqual(written.counts);
  expect(play.summary.maxCombo).toBe(written.summary.maxCombo);
  // The judgments themselves, without the times of the frames that made them.
  const judgments = (judges: readonly string[]) =>
    judges.map((judge) => judge.replace(/^\S+ /u, '').replace(/ gauge=.*$/u, ''));
  expect(judgments(play.judges)).toEqual(judgments(written.judges));
  expectSameAudioCalls(sortSounds(play.audio), sortSounds(written.audio), 1000);
  return play;
}
