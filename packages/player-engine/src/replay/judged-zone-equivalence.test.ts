import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { autoPlay } from '../index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type BeMusicReplay, type ReplayInputEvent } from './format.ts';
import { simulateReplay } from './simulate.ts';

function event(measure: number, channel: string, position: [number, number] = [0, 1], value = '01'): BeMusicEvent {
  return { measure, channel, position, value };
}

/**
 * BPM 240: measure `n` starts at `n` s. A tap on 11 at 1 s, a FREE ZONE from 2 s to 4 s (`SG` pair) with scratch notes
 * at 2.5 s, 3 s and 3.5 s inside it, and a tap on 11 at 6 s.
 */
function chart(extra: BeMusicEvent[] = []): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = 2;
  json.metadata.total = 100;
  json.events = [
    event(1, '11'),
    event(2, 'SG'),
    event(2, '16', [1, 2]),
    event(3, '16'),
    event(3, '16', [1, 2]),
    event(4, 'SG'),
    ...extra,
    event(6, '11'),
  ];
  return json;
}

let seq = 0;
function tap(timeUs: number, channel: string): ReplayInputEvent[] {
  return [
    { seq: seq++, timeUs, action: 'down', channels: [channel], source: 0 },
    { seq: seq++, timeUs: timeUs + 20_000, action: 'up', channels: [channel], source: 0 },
  ];
}

const KEYS = [...tap(1_000_000, '11'), ...tap(6_000_000, '11')];
const byTime = (inputs: ReplayInputEvent[]): ReplayInputEvent[] =>
  [...inputs].sort((left, right) => left.timeUs - right.timeUs).map((input, index) => ({ ...input, seq: index }));

const RULESETS = ['lr2', 'beatoraja'] as const;
/** BM98's FREE ZONE is judged under every ruleset. */
const BM98_RULESETS = ['lr2', 'beatoraja', '____'] as const;

async function play(
  inputs: ReplayInputEvent[],
  ruleset: (typeof BM98_RULESETS)[number],
  json = chart(),
  extra: Parameters<typeof runRecordedPlay>[3] = {},
) {
  const run = await runRecordedPlay(json, byTime(inputs), ruleset, { gauge: 'GROOVE', ...extra });
  const replay = parseReplay(serializeReplay(run.replay));
  const simulated = simulateReplay(replay, { ruleset });
  expect(simulated.judge).toEqual(replay.results!.native!.judge);
  expect(simulated.gauge).toEqual(replay.results!.native!.gauge);
  expect(simulated.maxCombo).toBe(replay.results!.native!.maxCombo);
  expect(simulated.exScore).toBe(replay.results!.native!.exScore);
  // Re-judging under the other ruleset runs the same zone rule on the recorded notes.
  for (const other of BM98_RULESETS) {
    const judge = simulateReplay(replay, { ruleset: other }).judge;
    expect(judge.pgreat + judge.great + judge.good + judge.bad + judge.poor).toBe(simulated.noteCount);
  }
  return { replay, summary: run.summary, simulated };
}

function zoneNotes(replay: BeMusicReplay) {
  return replay.chart.notes.filter((note) => note.zone === true || note.zoneInner === true);
}

describe('judged FREE ZONE (KaleidBeat SF-SI)', () => {
  test.each(RULESETS)('the zone is recorded as one note with its inner notes under %s rules', async (ruleset) => {
    const { replay, summary } = await play(KEYS, ruleset);
    expect(zoneNotes(replay)).toEqual([
      expect.objectContaining({ channel: '17', type: 'freezone', zone: true, timeUs: 2_000_000, endTimeUs: 4_000_000 }),
      expect.objectContaining({ channel: '16', type: 'normal', zoneInner: true, timeUs: 2_500_000 }),
      expect.objectContaining({ channel: '16', type: 'normal', zoneInner: true, timeUs: 3_000_000 }),
      expect.objectContaining({ channel: '16', type: 'normal', zoneInner: true, timeUs: 3_500_000 }),
    ]);
    // Two taps and the zone.
    expect(replay.chart.noteCount).toBe(3);
    expect(summary.total).toBe(3);
  });

  test.each(RULESETS)('a zone nobody pressed is one missed POOR under %s rules', async (ruleset) => {
    const { simulated } = await play(KEYS, ruleset);
    expect(simulated.judge).toMatchObject({ pgreat: 2, great: 0, good: 0, bad: 0, poor: 1 });
  });

  test.each(RULESETS)('a zone with every inner note hit is a PGREAT under %s rules', async (ruleset) => {
    const inputs = [...KEYS, ...tap(2_500_000, '16'), ...tap(3_010_000, '16'), ...tap(3_500_000, '16')];
    const { simulated } = await play(inputs, ruleset);
    expect(simulated.judge).toMatchObject({ pgreat: 3, great: 0, good: 0, bad: 0, poor: 0 });
    expect(simulated.maxCombo).toBe(3);
  });

  test.each(RULESETS)('a zone with an inner note missed is a GREAT under %s rules', async (ruleset) => {
    const inputs = [...KEYS, ...tap(2_500_000, '16'), ...tap(3_500_000, '16')];
    const { simulated } = await play(inputs, ruleset);
    expect(simulated.judge).toMatchObject({ pgreat: 2, great: 1, good: 0, bad: 0, poor: 0 });
  });

  test.each(RULESETS)(
    'a press inside the zone that reaches no note charges nothing under %s rules',
    async (ruleset) => {
      // 2.2 s is in LR2's empty-POOR reach of nothing but the inner note at 2.5 s; 3.75 s follows the last inner note.
      const inputs = [...KEYS, ...tap(2_200_000, '16'), ...tap(3_750_000, '16')];
      const { simulated } = await play(inputs, ruleset);
      expect(simulated.judge).toMatchObject({ pgreat: 2, great: 1, good: 0, bad: 0, poor: 0 });
      expect(simulated.judge.emptyPoor ?? 0).toBe(0);
    },
  );

  test.each(RULESETS)(
    'a scratch press recorded with the FREE ZONE column plays the zone under %s rules',
    async (ruleset) => {
      // A scratch key presses its lane and the FREE ZONE column beside it.
      const both = (timeUs: number): ReplayInputEvent[] =>
        tap(timeUs, '16').map((input) => ({ ...input, channels: ['16', '17'] }));
      const { simulated } = await play([...KEYS, ...both(2_500_000), ...both(3_000_000), ...both(3_500_000)], ruleset);
      expect(simulated.judge).toMatchObject({ pgreat: 3, poor: 0 });
    },
  );

  test.each(RULESETS)('a BAD on a note outside the zone is not judged inside it under %s rules', async (ruleset) => {
    // A tap on the scratch lane 187.5 ms after the zone: a press at 3.99 s, inside the zone, reaches it as a BAD, so
    // the press is not judged and the tap stays for the press at its own time.
    const json = chart([event(4, '16', [3, 16])]);
    const inputs = [...KEYS, ...tap(2_500_000, '16'), ...tap(3_000_000, '16'), ...tap(3_500_000, '16')];
    const early = await play([...inputs, ...tap(3_990_000, '16'), ...tap(4_187_500, '16')], ruleset, json);
    expect(early.simulated.judge).toMatchObject({ pgreat: 4, bad: 0, poor: 0 });
    // Without the zone the same press is a BAD under LR2's windows (beatoraja's do not reach the tap from there).
    if (ruleset !== 'lr2') return;
    const plain = { ...json, events: json.events.filter((entry) => entry.channel !== 'SG') };
    const bad = await play([...inputs, ...tap(3_990_000, '16'), ...tap(4_187_500, '16')], ruleset, plain);
    expect(bad.simulated.judge).toMatchObject({ bad: 1 });
  });

  test.each(RULESETS)('AUTO SCRATCH plays the zone without a press under %s rules', async (ruleset) => {
    const { simulated } = await play(KEYS, ruleset, chart(), { autoScratch: true });
    expect(simulated.judge.poor).toBe(0);
    expect(simulated.judge.bad).toBe(0);
  });

  test.each(RULESETS)('full AUTO judges the zone a PGREAT under %s rules', async (ruleset) => {
    let replay: BeMusicReplay | undefined;
    const summary = await autoPlay(chart(), {
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      judgeRuleset: ruleset,
      recordReplay: {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    });
    expect(summary.total).toBe(3);
    expect(summary.perfect).toBe(3);
    const simulated = simulateReplay(parseReplay(serializeReplay(replay!)), { ruleset });
    expect(simulated.judge).toMatchObject({ pgreat: 3, great: 0, good: 0, bad: 0, poor: 0 });
  });

  test('the zone flags are rejected on any other note', async () => {
    const { replay } = await play(KEYS, 'lr2');
    const edited = (edit: (notes: BeMusicReplay['chart']['notes']) => void): string => {
      const copy = parseReplay(serializeReplay(replay));
      edit(copy.chart.notes);
      return serializeReplay(copy);
    };
    const tapNote = (notes: BeMusicReplay['chart']['notes']) => notes.find((note) => note.channel === '11')!;
    expect(() => parseReplay(edited((notes) => (tapNote(notes).zone = true)))).toThrow(/zone/);
    expect(() => parseReplay(edited((notes) => (notes.find((note) => note.zone === true)!.zoneInner = true)))).toThrow(
      /zoneInner/,
    );
    expect(() => parseReplay(edited((notes) => delete notes.find((note) => note.zone === true)!.endTimeUs))).toThrow(
      /zone/,
    );
  });

  test('a recorded inner note outside every zone is judged on its own', async () => {
    const { replay } = await play(KEYS, 'lr2');
    replay.chart.notes = replay.chart.notes.filter((note) => note.zone !== true);
    replay.chart.noteCount = 5;
    const judge = simulateReplay(replay, { ruleset: 'lr2' }).judge;
    expect(judge).toMatchObject({ pgreat: 2, poor: 3 });
  });
});

/**
 * BPM 240: measure `n` starts at `n` s and a beat lasts 250 ms. BM98 FREE ZONE objects on 17 at 2 s, 2.25 s and
 * 2.5 s make one zone from 2 s to 2.75 s, with scratch notes at 2.125 s and 2.5 s inside it; taps on 11 at 1 s and 6 s.
 */
function bm98Chart(scratch = true): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = 2;
  json.metadata.total = 100;
  json.events = [
    event(1, '11'),
    event(2, '17'),
    event(2, '17', [1, 4]),
    event(2, '17', [2, 4]),
    ...(scratch ? [event(2, '16', [1, 8]), event(2, '16', [1, 2])] : []),
    event(6, '11'),
  ];
  return json;
}

describe('judged FREE ZONE (BM98 17 / 27)', () => {
  test.each(BM98_RULESETS)('the merged zone is recorded as one note of BM98’s rule under %s rules', async (ruleset) => {
    const { replay, summary } = await play(KEYS, ruleset, bm98Chart());
    expect(zoneNotes(replay)).toEqual([
      expect.objectContaining({ channel: '17', type: 'freezone', zone: true, zoneRule: 'bm98', endTimeUs: 2_750_000 }),
      expect.objectContaining({ channel: '16', zoneInner: true, timeUs: 2_125_000 }),
      expect.objectContaining({ channel: '16', zoneInner: true, timeUs: 2_500_000 }),
    ]);
    expect(replay.chart.noteCount).toBe(3);
    expect(summary.total).toBe(3);
  });

  test.each(BM98_RULESETS)('an untouched zone is a POOR under %s rules', async (ruleset) => {
    const { simulated } = await play(KEYS, ruleset, bm98Chart());
    expect(simulated.judge).toMatchObject({ pgreat: 2, great: 0, good: 0, poor: 1 });
  });

  test.each(BM98_RULESETS)('a zone whose hits all land at the top is a GREAT under %s rules', async (ruleset) => {
    // Hitting only one of the two inner notes is enough.
    for (const inputs of [[...tap(2_125_000, '16'), ...tap(2_500_000, '16')], tap(2_125_000, '16')]) {
      const { simulated } = await play([...KEYS, ...inputs], ruleset, bm98Chart());
      expect(simulated.judge).toMatchObject({ pgreat: 2, great: 1, good: 0, poor: 0 });
    }
  });

  test('a hit below GREAT makes the zone a GOOD under lr2 rules', async () => {
    // 80 ms late is a GOOD in LR2's NORMAL windows.
    const { simulated } = await play([...KEYS, ...tap(2_125_000, '16'), ...tap(2_580_000, '16')], 'lr2', bm98Chart());
    expect(simulated.judge).toMatchObject({ pgreat: 2, great: 0, good: 1, poor: 0 });
  });

  test.each(BM98_RULESETS)(
    'a scratch with no note in the zone is a GOOD and no empty POOR under %s rules',
    async (ruleset) => {
      const { simulated } = await play([...KEYS, ...tap(2_300_000, '16')], ruleset, bm98Chart(false));
      expect(simulated.judge).toMatchObject({ pgreat: 2, great: 0, good: 1, poor: 0 });
      expect(simulated.judge.emptyPoor ?? 0).toBe(0);
    },
  );

  test.each(BM98_RULESETS)('AUTO SCRATCH plays the zone GREAT under %s rules', async (ruleset) => {
    const { simulated } = await play(KEYS, ruleset, bm98Chart(), { autoScratch: true });
    expect(simulated.judge).toMatchObject({ great: 1, good: 0, bad: 0, poor: 0 });
  });

  test.each(BM98_RULESETS)('full AUTO plays the zone GREAT under %s rules', async (ruleset) => {
    let replay: BeMusicReplay | undefined;
    const summary = await autoPlay(bm98Chart(), {
      speed: 16,
      leadInMs: 0,
      audio: false,
      tui: false,
      judgeRuleset: ruleset,
      recordReplay: {},
      onReplayRecorded: (recorded) => {
        replay = recorded;
      },
    });
    expect(summary).toMatchObject({ total: 3, perfect: 2, great: 1 });
    const simulated = simulateReplay(parseReplay(serializeReplay(replay!)), { ruleset });
    expect(simulated.judge).toMatchObject({ pgreat: 2, great: 1, good: 0, bad: 0, poor: 0 });
  });

  test('zoneRule is accepted only on a judged zone', async () => {
    const { replay } = await play(KEYS, 'lr2', bm98Chart());
    const copy = parseReplay(serializeReplay(replay));
    copy.chart.notes.find((note) => note.channel === '11')!.zoneRule = 'bm98';
    expect(() => parseReplay(serializeReplay(copy))).toThrow(/zoneRule/);
  });
});
