import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { recordPlayFromSummary } from '../records/best-record.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent, type ReplayRulesetResult } from './format.ts';
import { resolveReplayJudgmentTimeline } from './judgment-timeline.ts';
import { resolveRulesetResultLamp, resolveRulesetResultMissCount } from './result-lamp.ts';
import { simulateReplay } from './simulate.ts';

/**
 * beatoraja's 9 KEY rule (`JudgeProperty.PMS`): a note draws one miss at most, and a BAD does not take it. Windows at
 * EASY (`#RANK 3`): PGREAT 20, GREAT 50, GOOD 117, BAD 183 ms, an empty POOR up to 500 ms early and 175 ms late.
 */
function chart(notes: readonly { channel: string; ms: number; endMs?: number }[], lnMode?: 1 | 2 | 3): BeMusicJSON {
  const json = createEmptyJSON('bms');
  // One measure per second.
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 3, unit: 'index' };
  json.bms.lnObjs = ['ZZ'];
  if (lnMode !== undefined) json.metadata.lnMode = lnMode;
  const place = (channel: string, ms: number, value: string): void => {
    json.events.push({ measure: Math.floor(ms / 1000), channel, position: [ms % 1000, 1000], value });
  };
  for (const { channel, ms, endMs } of notes) {
    place(channel, ms, '01');
    if (endMs !== undefined) place(channel, endMs, 'ZZ');
  }
  return json;
}

/** Presses of `channel` at each of `ms`, let go 10 ms later, or as long as given. */
function presses(channel: string, ...ms: readonly (number | readonly [down: number, up: number])[]) {
  return ms.flatMap((press) => {
    const [down, up] = typeof press === 'number' ? [press, press + 10] : press;
    return [
      { timeUs: down * 1000, action: 'down' as const, channels: [channel], source: Number(channel) },
      { timeUs: up * 1000, action: 'up' as const, channels: [channel], source: Number(channel) },
    ];
  });
}

const inOrder = (inputs: readonly Omit<ReplayInputEvent, 'seq'>[]): ReplayInputEvent[] =>
  [...inputs].sort((left, right) => left.timeUs - right.timeUs).map((input, seq) => ({ ...input, seq }));

const compared = ({ judge, exScore, maxCombo, judgedNotes, fullCombo, fast, slow, gauge }: ReplayRulesetResult) => ({
  judge,
  exScore,
  maxCombo,
  judgedNotes,
  fullCombo,
  fast,
  slow,
  gauge: Math.round(gauge.final * 1e6),
});

/** Plays `inputs` live, re-judges the replay, and checks that both came to the same. */
async function play(json: BeMusicJSON, inputs: readonly Omit<ReplayInputEvent, 'seq'>[], playVariant: '7' | '9' = '9') {
  const { summary, replay: recorded } = await runRecordedPlay(json, inOrder(inputs), 'beatoraja', { playVariant });
  const replay = parseReplay(serializeReplay(recorded));
  const result = simulateReplay(replay, { ruleset: 'beatoraja' });
  expect(compared(Object.values(replay.results!)[0]!)).toEqual(compared(result));
  expect(recordPlayFromSummary(summary, 0, 'beatoraja').missCount).toBe(resolveRulesetResultMissCount(result));
  return { summary, replay, result };
}

const counts = (judge: Partial<ReplayRulesetResult['judge']>) => ({
  pgreat: 0,
  great: 0,
  good: 0,
  bad: 0,
  poor: 0,
  emptyPoor: 0,
  ...judge,
});

describe('beatoraja 9 KEY charges a note one miss at most', () => {
  test('a BAD leaves its note to be hit, and a play that then hits every note is a FULL COMBO', async () => {
    const { result, summary } = await play(chart([{ channel: '11', ms: 1000 }]), presses('11', 850, 1000));
    expect(result.judge).toEqual(counts({ pgreat: 1, bad: 1 }));
    expect(result).toMatchObject({ judgedNotes: 1, maxCombo: 1, fullCombo: true });
    expect(summary).toMatchObject({ judgedNotes: 1, fullCombo: true });
    expect(resolveRulesetResultMissCount(result)).toBe(1);
  });

  test('on 7 KEY a BAD takes its note, and the second press is an empty POOR', async () => {
    const { result } = await play(chart([{ channel: '11', ms: 1000 }]), presses('11', 800, 1000), '7');
    expect(result.judge).toEqual(counts({ bad: 1, emptyPoor: 1 }));
    expect(result).not.toHaveProperty('judgedNotes');
  });

  test('a note that drew an empty POOR draws no other, and goes by without a POOR', async () => {
    const taps = presses('11', 600, 700, 800);
    const { result } = await play(chart([{ channel: '11', ms: 1000 }]), taps);
    expect(result.judge).toEqual(counts({ emptyPoor: 1 }));
    expect(result).toMatchObject({ judgedNotes: 1, fullCombo: false });
    expect(resolveRulesetResultMissCount(result)).toBe(1);
    expect(resolveRulesetResultLamp(result, 'beatoraja')).not.toBe('FULL_COMBO');
    // The presses 400 and 300 ms early are both empty POORs on 7 KEY, and the BAD takes the note.
    const seven = await play(chart([{ channel: '11', ms: 1000 }]), taps, '7');
    expect(seven.result.judge).toEqual(counts({ emptyPoor: 2, bad: 1 }));
  });

  test('only a press within GOOD takes a note that drew its miss', async () => {
    const { result } = await play(chart([{ channel: '11', ms: 1000 }]), presses('11', 600, 860, 900));
    expect(result.judge).toEqual(counts({ good: 1, emptyPoor: 1 }));
    expect(result.judgedNotes).toBe(1);
  });

  test('a press past a note that drew its miss is charged to the next note in reach', async () => {
    const notes = [
      { channel: '11', ms: 1000 },
      { channel: '11', ms: 1200 },
    ];
    // 850: a BAD on the first. 860: too far from the first now, an empty POOR on the second.
    const { result } = await play(chart(notes), presses('11', 850, 860, 870));
    expect(result.judge).toEqual(counts({ bad: 1, emptyPoor: 1 }));
    expect(result.judgedNotes).toBe(2);
  });

  test.each([2, 3] as const)('a charge note (#LNMODE %i) that drew its miss still misses its tail', async (lnMode) => {
    const json = chart([{ channel: '11', ms: 1000, endMs: 1500 }], lnMode);
    const { result } = await play(json, presses('11', 850));
    expect(result.judge).toEqual(counts({ bad: 1, poor: 1 }));
    expect(result.judgedNotes).toBe(2);
  });

  test('a BAD head starts no hold: the note is pressed again and held', async () => {
    const json = chart([{ channel: '11', ms: 1000, endMs: 1500 }], 1);
    const { result } = await play(json, presses('11', [850, 990], [1000, 1500]));
    expect(result.judge).toEqual(counts({ pgreat: 1, bad: 1 }));
  });

  test('the judgment events count the notes judged, a note that went by in silence with the next', async () => {
    const notes = [
      { channel: '11', ms: 1000 },
      { channel: '12', ms: 2000 },
    ];
    const { replay } = await play(chart(notes), [...presses('11', 850), ...presses('12', 2000)]);
    const { events } = resolveReplayJudgmentTimeline(replay, { ruleset: 'beatoraja' });
    expect(events.map(({ judgment, judgedNotes, settlesNote }) => [judgment, judgedNotes, settlesNote])).toEqual([
      ['bad', 0, false],
      ['pgreat', 2, true],
    ]);
    expect(resolveReplayJudgmentTimeline(replay, { ruleset: 'lr2' }).events[0]).not.toHaveProperty('judgedNotes');
  });
});

/** beatoraja's press loop, miss sweep and `updateMicro` under `MissCondition.ONE`, for tap notes. */
function judgeAsBeatoraja(notes: readonly { channel: string; ms: number }[], inputs: readonly ReplayInputEvent[]) {
  const windows = [20_000, 50_000, 117_000, 183_000];
  const states = notes
    .map(({ channel, ms }) => ({ channel, timeUs: ms * 1000, judged: false, charged: false }))
    .sort((left, right) => left.timeUs - right.timeUs || Number(left.channel) - Number(right.channel));
  const judge = [0, 0, 0, 0, 0, 0];
  let [combo, maxCombo, judgedNotes] = [0, 0, 0];
  const update = (note: (typeof states)[number], index: number, takesNote: boolean): void => {
    if (takesNote) {
      note.judged = true;
      judgedNotes += 1;
    }
    if (index === 4 && note.charged) return;
    note.charged = true;
    judge[index]! += 1;
    combo = index < 3 ? combo + 1 : 0;
    maxCombo = Math.max(maxCombo, combo);
  };
  const missUntil = (nowUs: number): void => {
    for (const note of states) if (!note.judged && note.timeUs < nowUs - 183_000) update(note, 4, true);
  };
  for (const { action, channels, timeUs } of inputs) {
    missUntil(timeUs);
    if (action !== 'down') continue;
    let selected: { note: (typeof states)[number]; index: number } | undefined;
    for (const note of states) {
      const deltaUs = note.timeUs - timeUs;
      if (note.channel !== channels[0] || note.judged || deltaUs > 500_000) continue;
      if (note.charged && Math.abs(deltaUs) > 117_000) continue;
      const window = windows.findIndex((us) => Math.abs(deltaUs) <= us);
      const index = window === -1 ? 5 : window;
      const selectedUs = selected === undefined ? undefined : selected.note.timeUs - timeUs;
      // `JudgeAlgorithm.Combo`: a later note takes over once the one before it is past GOOD.
      if (selectedUs !== undefined && !(selectedUs < -117_000 && deltaUs <= 117_000)) continue;
      if (index < 4 || selectedUs === undefined || Math.abs(selectedUs) > Math.abs(deltaUs)) selected = { note, index };
    }
    if (selected !== undefined) update(selected.note, selected.index, selected.index < 3);
  }
  missUntil(Infinity);
  const [pgreat, great, good, bad, poor, emptyPoor] = judge;
  return { judge: { pgreat, great, good, bad, poor, emptyPoor }, maxCombo, judgedNotes };
}

/** A repeatable stream of numbers in 0..1. */
function randomFrom(seed: number): () => number {
  let state = (seed * 7919 + 13) >>> 0;
  return () => (state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0) / 2 ** 32;
}

test('random 9 KEY plays come to what beatoraja judges, live and re-judged', { timeout: 60_000 }, async () => {
  // One play at a time: a virtual clock is the engine's scheduler while its play runs.
  for (let seed = 0; seed < 32; seed += 1) {
    const random = randomFrom(seed);
    const notes: { channel: string; ms: number }[] = [];
    const inputs: Omit<ReplayInputEvent, 'seq'>[] = [];
    for (const channel of ['11', '12', '22']) {
      for (let ms = 1000; ms < 3500; ms += 70 + Math.floor(random() * 500)) notes.push({ channel, ms });
      for (let ms = 600; ms < 3700; ms += 25 + Math.floor(random() * 300)) inputs.push(...presses(channel, ms));
    }
    const { result } = await play(chart(notes), inputs);
    const { judge, maxCombo, judgedNotes } = result;
    expect({ judge, maxCombo, judgedNotes }).toEqual(judgeAsBeatoraja(notes, inOrder(inputs)));
  }
});
