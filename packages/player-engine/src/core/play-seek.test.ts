import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { describe, expect, test } from 'vite-plus/test';
import { preparePlaybackChart } from './bootstrap.ts';
import { createSeekRebuildSink, isPracticeLoopDue, resetPlayNotes } from './play-seek.ts';
import type { PlayerUIFrameSummary } from './ui-signal-bus.ts';

const SUMMARY: PlayerUIFrameSummary = {
  total: 2,
  perfect: 0,
  fast: 0,
  slow: 0,
  great: 0,
  good: 0,
  bad: 0,
  poor: 0,
  emptyPoor: 0,
  exScore: 0,
  score: 0,
  gauge: { current: 20, max: 100, clearThreshold: 80, initial: 20, effectiveTotal: 160, cleared: false },
};

describe('createSeekRebuildSink', () => {
  test('keeps each judgment with the second it was made at and the gauge and EX score after it, and nothing else', () => {
    const summary = structuredClone(SUMMARY);
    const sink = createSeekRebuildSink(summary);
    sink.emit({ kind: 'gauge', seconds: 0.5, reason: 'judge', judge: 'PERFECT', delta: 1 });
    summary.exScore = 2;
    summary.gauge!.current = 21;
    sink.emit({ kind: 'ui', command: { kind: 'flash-lane', channel: '11' } });
    sink.emit({ kind: 'judge-combo', judge: 'PERFECT', combo: 1, channel: '11' });
    sink.emit({ kind: 'frame', seconds: 0.5 });
    sink.emit({ kind: 'combo', seconds: 0.75, value: 0, reason: 'judge', judge: 'POOR' });
    summary.gauge!.current = 15;
    sink.emit({ kind: 'judge-combo', judge: 'POOR', combo: 0, channel: '12', signedDeltaMs: 120 });
    expect(sink.judgments).toEqual([
      { judge: 'PERFECT', combo: 1, channel: '11', seconds: 0.5, gauge: 21, exScore: 2 },
      { judge: 'POOR', combo: 0, channel: '12', deltaMs: 120, seconds: 0.75, gauge: 15, exScore: 2 },
    ]);
  });

  test('tells an empty POOR, which takes no note, from a missed one', () => {
    const sink = createSeekRebuildSink(structuredClone(SUMMARY));
    const cue = { kind: 'judge-combo', judge: 'POOR', combo: 0, channel: '11' } as const;
    sink.emit({ ...cue, seconds: 0.5, poor: 'empty', emptyPoorDeltaMs: -300 });
    sink.emit({ ...cue, seconds: 1 });
    const judgment = { judge: 'POOR', combo: 0, channel: '11', gauge: 20, exScore: 0 };
    expect(sink.judgments).toEqual([
      { ...judgment, seconds: 0.5, poor: 'empty' },
      { ...judgment, seconds: 1 },
    ]);
  });
});

test('seek rebuild tells an empty POOR from a missed note', () => {
  const sink = createSeekRebuildSink(structuredClone(SUMMARY));
  sink.emit({ kind: 'judge-combo', judge: 'POOR', combo: 0, channel: '11', poor: 'empty' });
  sink.emit({ kind: 'judge-combo', judge: 'POOR', combo: 0, channel: '11', signedDeltaMs: 200 });
  expect(sink.judgments.map(({ poor }) => poor)).toEqual(['empty', undefined]);
});

test('seek rebuild tells a BAD that leaves its note from one that takes it', () => {
  const sink = createSeekRebuildSink(structuredClone(SUMMARY));
  sink.emit({ kind: 'judge-combo', judge: 'BAD', combo: 0, channel: '11', signedDeltaMs: -150, keepsNote: true });
  sink.emit({ kind: 'judge-combo', judge: 'BAD', combo: 0, channel: '11', signedDeltaMs: -150 });
  expect(sink.judgments.map(({ keepsNote }) => keepsNote)).toEqual([true, undefined]);
});

describe('resetPlayNotes', () => {
  test("clears every note's judged mark and long-note visibility, and every mine's", () => {
    const chart = parseChart(
      ['#BPM 120', '#LNTYPE 1', '#WAV01 a.wav', '#00013:01', '#00051:0101', '#000D2:01'].join('\n'),
      'bms',
    );
    const prepared = preparePlaybackChart(resolveChart(chart), {}, 0);
    for (const note of [...prepared.notes, ...prepared.invisibleNotes]) {
      note.judged = true;
      note.missDeltaMs = -150;
      note.visibleUntilBeat = 4;
    }
    for (const mine of prepared.landmineNotes) mine.judged = true;
    expect(prepared.notes.length).toBeGreaterThan(1);
    expect(prepared.landmineNotes).toHaveLength(1);
    resetPlayNotes(prepared);
    expect(prepared.notes.every((note) => !note.judged && note.visibleUntilBeat === undefined)).toBe(true);
    expect(prepared.scorableNotes.every((note) => !note.judged)).toBe(true);
    expect(prepared.notes.every((note) => note.missDeltaMs === undefined)).toBe(true);
    expect(prepared.landmineNotes.every((mine) => !mine.judged)).toBe(true);
  });
});

test('seek rebuild retains exact BGA triggers even when a mine emits no judge-combo readout', () => {
  const sink = createSeekRebuildSink(structuredClone(SUMMARY));
  sink.emit({ kind: 'combo', seconds: 1, value: 1, reason: 'judge', judge: 'PERFECT' });
  sink.emit({ kind: 'poor-bga', seconds: 1.2, action: 'trigger' });
  sink.emit({ kind: 'poor-bga', seconds: 1.3, action: 'clear' });
  expect(sink.bmsonBGAInputs).toEqual([
    { seconds: 1, condition: 'play' },
    { seconds: 1.2, condition: 'miss' },
  ]);
  expect(sink.judgments).toEqual([]);
});

describe('isPracticeLoopDue', () => {
  const tick = { nowSec: 4.2, totalSeconds: 4.2, settled: true, closed: false, pastHorizon: false };
  test('loops once the play is over and judged', () => {
    expect(isPracticeLoopDue(tick)).toBe(true);
    expect(isPracticeLoopDue({ ...tick, nowSec: 4.19 })).toBe(false);
    expect(isPracticeLoopDue({ ...tick, settled: false })).toBe(false);
  });
  test('loops at once when the gauge empties, and at the horizon at the latest', () => {
    expect(isPracticeLoopDue({ ...tick, nowSec: 2, settled: false, closed: true })).toBe(true);
    expect(isPracticeLoopDue({ ...tick, nowSec: 6, settled: false, pastHorizon: true })).toBe(true);
  });
  test('loops a seamless play at the range’s end without waiting for the last judgments', () => {
    expect(isPracticeLoopDue({ ...tick, settled: false, seamless: true })).toBe(true);
    expect(isPracticeLoopDue({ ...tick, nowSec: 4.19, settled: false, seamless: true })).toBe(false);
  });
});
