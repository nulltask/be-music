import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetId } from '../ruleset/index.ts';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { parseReplay, serializeReplay, type ReplayInputEvent, type ReplayRulesetResult } from './format.ts';
import { simulateReplay } from './simulate.ts';

/**
 * How LR2 gives a press to the objects of a lane: one after another in time order, notes and mines alike. Windows at
 * NORMAL (`#RANK 2`): PGREAT 18, GREAT 40, GOOD 100, BAD 200 ms, an empty POOR less than a second early.
 */
type LaneObject =
  | { readonly kind: 'note' | 'mine' | 'invisible'; readonly ms: number }
  | { readonly kind: 'long'; readonly ms: number; readonly endMs: number };

/** `lane 11` of a play: its objects, and its presses as `[down, up]` ms. A tap on 12 at 4.5 s ends the chart. */
interface LanePlay {
  readonly objects: readonly LaneObject[];
  readonly presses: readonly (readonly [down: number, up: number])[];
}

const note = (ms: number): LaneObject => ({ kind: 'note', ms });
const mine = (ms: number): LaneObject => ({ kind: 'mine', ms });
const long = (ms: number, endMs: number): LaneObject => ({ kind: 'long', ms, endMs });
/** A press let go 10 ms later. */
const tapAt = (ms: number): readonly [number, number] => [ms, ms + 10];

function chartOf(objects: readonly LaneObject[], lnMode?: 1 | 2 | 3): BeMusicJSON {
  const json = createEmptyJSON('bms');
  // One measure per second.
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.bms.lnObjs = ['ZZ'];
  if (lnMode !== undefined) json.metadata.lnMode = lnMode;
  const place = (channel: string, ms: number, value: string): void => {
    json.events.push({
      measure: Math.floor(ms / 1000),
      channel,
      position: [Math.round((ms % 1000) * 10_000), 10_000_000],
      value,
    });
  };
  for (const object of objects) {
    if (object.kind === 'mine') place('D1', object.ms, '05');
    else if (object.kind === 'invisible') place('31', object.ms, '01');
    else place('11', object.ms, '01');
    if (object.kind === 'long') place('11', object.endMs, 'ZZ');
  }
  place('12', 4500, '01');
  return json;
}

function inputsOf(presses: LanePlay['presses']): ReplayInputEvent[] {
  return presses.flatMap(([down, up]) => [
    { timeUs: Math.round(down * 1000), action: 'down' as const, channels: ['11'], source: 0 },
    { timeUs: Math.round(up * 1000), action: 'up' as const, channels: ['11'], source: 0 },
  ]);
}

const compared = ({ judge, minePoor, exScore, maxCombo, fast, slow, gauge }: ReplayRulesetResult) => ({
  judge,
  minePoor: minePoor ?? 0,
  exScore,
  maxCombo,
  fast,
  slow,
  gauge: Math.round(gauge.final * 1e6),
});

/** Plays the lane live, re-judges the replay, and checks that both came to the same. */
async function play({ objects, presses }: LanePlay, ruleset: RulesetId = 'lr2', lnMode?: 1 | 2 | 3) {
  const { replay: recorded } = await runRecordedPlay(chartOf(objects, lnMode), inputsOf(presses), ruleset);
  const replay = parseReplay(serializeReplay(recorded));
  const result = compared(simulateReplay(replay, { ruleset }));
  expect(compared(Object.values(replay.results!)[0]!)).toEqual(result);
  return result;
}

/** The judgments of a lane, without the POOR of the tap that ends the chart. */
async function judgeLane(lane: LanePlay, ruleset: RulesetId = 'lr2', lnMode?: 1 | 2 | 3) {
  const { judge, minePoor } = await play(lane, ruleset, lnMode);
  return { ...judge, poor: judge.poor - 1 - minePoor, mines: minePoor };
}

const NONE = { pgreat: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, mines: 0 };

describe('a mine ahead of the next note under LR2', () => {
  const objects = [mine(2000), note(2030)];

  test.each([
    // Less than the GREAT window ahead of the mine: it goes off, and the note behind it is missed.
    { atMs: 1960.001, expected: { mines: 1, poor: 1 } },
    { atMs: 2000, expected: { mines: 1, poor: 1 } },
    // Farther ahead the mine still takes the press: a BAD, a GOOD and an empty POOR do not reach the note.
    { atMs: 1960, expected: { poor: 1 } },
    { atMs: 1900, expected: { poor: 1 } },
    { atMs: 1500, expected: { poor: 1 } },
    // Past the mine the note is next.
    { atMs: 2000.001, expected: { great: 1 } },
  ])('takes a press at $atMs ms', async ({ atMs, expected }) => {
    expect(await judgeLane({ objects, presses: [[atMs, atMs + 0.001]] })).toEqual({ ...NONE, ...expected });
  });

  test('leaves the press to the note under beatoraja', async () => {
    const lane = { objects, presses: [tapAt(1970)] };
    // beatoraja's mines take gauge alone, as they cross the line.
    expect(await judgeLane(lane, 'beatoraja')).toMatchObject({ pgreat: 0, poor: 0, mines: 0 });
  });
});

describe('a mine behind a note still to be judged under LR2', () => {
  const objects = [note(2000), mine(2050)];

  test.each([
    // The note takes the press, however near the mine is.
    { name: 'a press before both', presses: [tapAt(2015)], expected: { pgreat: 1 } },
    { name: 'a press past the mine', presses: [tapAt(2060)], expected: { good: 1, mines: 1 } },
    // The mine is reached as the note is missed, 200 ms late.
    { name: 'a key held until the note is missed', presses: [[900, 2300]], expected: { poor: 1, mines: 1 } },
    { name: 'a key let go before the note is missed', presses: [[900, 2150]], expected: { poor: 1 } },
    { name: 'no press', presses: [], expected: { poor: 1 } },
  ] as const)('$name', async ({ presses, expected }) => {
    expect(await judgeLane({ objects, presses })).toEqual({ ...NONE, ...expected });
  });
});

describe('a mine and a note less than a microsecond apart under LR2', () => {
  // The note before them takes the press as a BAD, and the press goes on to the next object. A replay holds the two at
  // one time: `play` checks that the live play takes them so too.
  test.each([
    { name: 'the mine first', objects: [note(2000), mine(2119.9999), note(2120)] },
    { name: 'the note first', objects: [note(2000), note(2120), mine(2120.0001)] },
  ])('$name', async ({ objects }) => {
    for (const at of [2101, 2110, 2120, 2150]) await play({ objects, presses: [tapAt(at)] });
  });
});

describe('an empty POOR under LR2', () => {
  test.each([
    { name: 'a second ahead of the next note', objects: [note(2000)], presses: [tapAt(1000)], emptyPoor: 0 },
    { name: 'just less than that', objects: [note(2000)], presses: [tapAt(1000.001)], emptyPoor: 1 },
    // Only the lane's next note counts, never the one just judged.
    { name: 'right after the last note', objects: [note(2000)], presses: [tapAt(2000), tapAt(2050)], emptyPoor: 0 },
    {
      name: 'right after a note with the next one far ahead',
      objects: [note(2000), note(3500)],
      presses: [tapAt(2000), tapAt(2050)],
      emptyPoor: 0,
    },
    {
      name: 'right after a note with the next one in reach',
      objects: [note(2000), note(3000)],
      presses: [tapAt(2000), tapAt(2050)],
      emptyPoor: 1,
    },
  ])('$name: $emptyPoor', async ({ objects, presses, emptyPoor }) => {
    expect((await judgeLane({ objects, presses })).emptyPoor).toBe(emptyPoor);
  });

  test('beatoraja charges the press after the note it judged', async () => {
    expect(
      (await judgeLane({ objects: [note(2000)], presses: [tapAt(2000), tapAt(2050)] }, 'beatoraja')).emptyPoor,
    ).toBe(1);
  });
});

describe('what a press goes on to after a BAD under LR2', () => {
  test.each([
    // An LN is judged once, as a tap: it is not held, and its end is not missed.
    { name: 'an LN', next: long(2100, 2500), lnMode: 1, expected: { bad: 1, good: 1 } },
    { name: 'an LN too far', next: long(2350.001, 2600), lnMode: 1, expected: { bad: 1, poor: 1 } },
    // A charge note is missed at both ends.
    { name: 'a CN', next: long(2100, 2500), lnMode: 2, expected: { bad: 1, poor: 2 } },
    { name: 'an HCN', next: long(2100, 2500), lnMode: 3, expected: { bad: 1, poor: 2 } },
    { name: 'a mine less than GREAT ahead', next: mine(2189), lnMode: 1, expected: { bad: 1, mines: 1 } },
    { name: 'a mine farther ahead', next: mine(2190), lnMode: 1, expected: { bad: 1 } },
    { name: 'a mine passed already', next: mine(2100), lnMode: 1, expected: { bad: 1, mines: 1 } },
  ] as const)('$name', async ({ next, lnMode, expected }) => {
    const result = await judgeLane({ objects: [note(2000), next], presses: [tapAt(2150)] }, 'lr2', lnMode);
    expect(result).toEqual({ ...NONE, ...expected });
  });

  test('a mine keeps the press from the note behind it', async () => {
    const lane = { objects: [note(2000), mine(2200), note(2210)], presses: [tapAt(2150)] };
    expect(await judgeLane(lane)).toEqual({ ...NONE, bad: 1, poor: 1 });
  });
});

/**
 * LR2's lane of taps, invisible notes and mines: a cursor stands on the next object, and moves on once a press judges a
 * note or sets off a mine, once a note is missed, or once a mine has passed.
 */
function judgeAsLR2({ objects, presses }: LanePlay) {
  const windows = [18, 40, 100, 200];
  const counts = { ...NONE };
  const names = ['pgreat', 'great', 'good', 'bad'] as const;
  const lane = objects.filter(({ kind }) => kind !== 'invisible').sort((left, right) => left.ms - right.ms);
  const isHeldAt = (ms: number): boolean => presses.some(([down, up]) => down <= ms && ms < up);
  let cursor = 0;
  let reachedMs = 0;
  // Moves past what is over before `ms`.
  const moveTo = (ms: number): void => {
    for (; cursor < lane.length; cursor += 1) {
      const { kind, ms: atMs } = lane[cursor]!;
      const overMs = kind === 'note' ? atMs + 200 : Math.max(atMs, reachedMs);
      if (overMs >= ms) return;
      if (kind === 'note') counts.poor += 1;
      else if (isHeldAt(overMs)) counts.mines += 1;
      reachedMs = overMs;
    }
  };
  for (const [ms] of presses) {
    moveTo(ms);
    let pressed = true;
    for (let first = true; pressed && cursor < lane.length; first = false) {
      const { kind, ms: atMs } = lane[cursor]!;
      const early = atMs - ms;
      pressed = false;
      if (kind === 'mine') {
        if (early >= 40) break;
        counts.mines += 1;
      } else {
        const judge = windows.findIndex((window) => Math.abs(early) <= window);
        if (judge === -1) {
          if (first && early < 1000) counts.emptyPoor += 1;
          break;
        }
        counts[names[judge]!] += 1;
        pressed = judge === 3;
      }
      cursor += 1;
      reachedMs = ms;
    }
  }
  moveTo(Infinity);
  return counts;
}

/** A repeatable stream of numbers in 0..1. */
function randomFrom(seed: number): () => number {
  let state = (seed * 7919 + 13) >>> 0;
  return () => (state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0) / 2 ** 32;
}

function randomLane(random: () => number, withLongNotes: boolean): LanePlay {
  const upTo = (count: number): number => Math.floor(random() * count);
  const objects: LaneObject[] = [];
  for (let ms = 1000 + upTo(200); ms < 3500; ms += 5 + upTo(random() < 0.6 ? 120 : 600)) {
    const kind = random();
    if (kind < 0.5) objects.push(note(ms));
    else if (kind < 0.85 || !withLongNotes) objects.push(kind < 0.9 ? mine(ms) : { kind: 'invisible', ms });
    else {
      const endMs = ms + 60 + upTo(400);
      objects.push(long(ms, endMs));
      ms = endMs;
    }
  }
  const presses: [number, number][] = [];
  for (let ms = 100 + upTo(900); ms < 4000;) {
    const up = ms + 1 + upTo(random() < 0.7 ? 60 : 500);
    presses.push([ms, up]);
    ms = up + 1 + upTo(random() < 0.6 ? 100 : 500);
  }
  return { objects, presses };
}

// One play at a time: a virtual clock is the engine's scheduler while its play runs.
test('random lanes of taps and mines come to what LR2 judges, live and re-judged', { timeout: 60_000 }, async () => {
  for (let seed = 0; seed < 60; seed += 1) {
    const lane = randomLane(randomFrom(seed), false);
    expect(await judgeLane(lane), JSON.stringify(lane)).toEqual(judgeAsLR2(lane));
  }
});

test('random lanes with long notes are judged the same live and re-judged', { timeout: 60_000 }, async () => {
  for (let seed = 0; seed < 60; seed += 1) {
    const ruleset = (['lr2', 'lr2', 'plugout', 'beatoraja'] as const)[seed % 4]!;
    await play(randomLane(randomFrom(1000 + seed), true), ruleset, ((seed % 3) + 1) as 1 | 2 | 3);
  }
});
