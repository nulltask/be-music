import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { isReplayGivenUp } from './end.ts';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, tap, type ScriptStep } from '../core/characterization/harness.ts';
import type { ReplayRulesetResult } from './format.ts';
import type { RulesetId } from './rulesets.ts';

/**
 * A live play judges a frame at a time (every 1/60 s from the last key event), while re-judging its replay settles
 * every judgment at its own instant. These plays put several judgments into one frame, or a key event between a
 * deadline and the frame after it, where the order decides the gauge, the combo or the judgment. A key event can also
 * reach the engine after a frame that ran past its own instant.
 */

function event(measure: number, channel: string, position: [number, number] = [0, 1], value = '01'): BeMusicEvent {
  return { measure, channel, position, value };
}

/** BPM 240: measure `n` starts at `n` s, and a position in 1000ths is the milliseconds after it. */
function chart(events: BeMusicEvent[], edit?: (json: BeMusicJSON) => void): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.metadata.total = { value: 400, unit: 'absolute' };
  json.events = events;
  edit?.(json);
  return json;
}

type LNMode = 1 | 2 | 3 | 4;

const longNotes =
  (lnMode: LNMode) =>
  (json: BeMusicJSON): void => {
    json.bms.lnType = 1;
    json.metadata.lnMode = lnMode;
  };

const hellCharge = longNotes(3);

const comparable = ({ judge, maxCombo, exScore, gauge }: ReplayRulesetResult) => ({ judge, maxCombo, exScore, gauge });

/** Plays `script` live, checks that re-judging its replay gives the same result, and returns it with the inputs. */
async function recordLive(json: BeMusicJSON, script: ScriptStep[], ruleset: RulesetId = 'lr2') {
  const observation = await observePlay({
    driver: 'manual',
    chart: json,
    script: [...script].sort((left, right) => left.atMs - right.atMs),
    ui: false,
    options: { judgeRuleset: ruleset },
  });
  expect(observation.outcome).toBe('completed');
  const native = observation.replay!.results!.native!;
  expect(comparable(observation.simulated![ruleset]!)).toEqual(comparable(native));
  return { native, inputs: observation.replay!.inputs };
}

/** {@link recordLive}, for the plays whose result is all there is to check. */
async function playLive(json: BeMusicJSON, script: ScriptStep[], ruleset: RulesetId = 'lr2') {
  return (await recordLive(json, script, ruleset)).native;
}

describe('a live play settles its judgments in the order re-judging does', () => {
  test('a miss and the Hell Charge tick after it, in one frame with the gauge at its top', async () => {
    // The tap at 1.205 s is missed at 1.405 s. Held from 1.010 s, the HCN ticks right after it at 1.410 s; held from
    // 1 s, it ticks before the miss, at 1.4 s, where the top of the gauge takes the gain away. The tap on 12 ends 0.1 s
    // before, so a frame runs at 1.4 s and the next one 16.7 ms later.
    const heldFrom = (headMs: number) =>
      playLive(
        chart([event(1, '58'), event(3, '58'), event(1, '11', [205, 1000]), event(1, '12', [250, 1000])], hellCharge),
        [{ atMs: headMs, down: ['18'] }, ...tap(1250, '12', 50), { atMs: 1500, up: ['18'] }],
      );
    const tickAfterMiss = await heldFrom(1010);
    const tickBeforeMiss = await heldFrom(1000);
    expect(tickAfterMiss.judge).toEqual(tickBeforeMiss.judge);
    expect(tickAfterMiss.gauge.final).toBeGreaterThan(tickBeforeMiss.gauge.final);
  });

  test('a miss due before a press breaks the combo before the press adds to it', async () => {
    // The tap at 1 s is missed at 1.2 s, and the one on the next lane pressed at 1.205 s, before the next frame.
    const native = await playLive(chart([event(0, '11', [500, 1000]), event(1, '11'), event(1, '12', [205, 1000])]), [
      ...tap(500, '11'),
      ...tap(1205, '12'),
    ]);
    expect(native.judge).toMatchObject({ pgreat: 2, poor: 1 });
    expect(native.maxCombo).toBe(1);
  });

  test('a press just after a FREE ZONE without a pending inner note comes too late for it', async () => {
    const json = chart([event(1, '11'), event(2, 'SG'), event(3, 'SG')]);
    const inside = await playLive(json, [...tap(1000, '11'), ...tap(2990, '16')]);
    expect(inside.judge).toMatchObject({ pgreat: 2, poor: 0 });
    // The zone ends at 3 s: 5 ms later it has been judged, though the next frame is still to come.
    const after = await playLive(json, [...tap(1000, '11'), ...tap(3005, '16')]);
    expect(after.judge).toMatchObject({ pgreat: 1, poor: 1 });
  });

  test('a FREE ZONE waits past its end for an inner note that can still be pressed', async () => {
    const json = chart([event(1, '11'), event(2, 'SG'), event(2, '16', [950, 1000]), event(3, 'SG')]);
    const native = await playLive(json, [...tap(1000, '11'), ...tap(3005, '16')]);
    expect(native.judge).toMatchObject({ pgreat: 2, poor: 0 });
  });

  test('a terminal press just after a mine finds the lane up as the mine crosses', async () => {
    // The key state is inferred: the lane is held from the press on, not from before the mine at 2.005 s.
    const json = chart([event(1, '11'), event(2, 'D2', [5, 1000], 'ZZ'), event(2, '12', [20, 1000])]);
    const native = await playLive(json, [
      { atMs: 1000, press: ['11'] },
      { atMs: 2010, press: ['12'] },
    ]);
    expect(native.judge).toMatchObject({ pgreat: 2, poor: 0 });
    expect(native.gauge.final).toBe(100);
  });
});

describe('a very short long note', () => {
  test.each([1, 2, 3, 4] as const)('mode %i: a scratch pressed after the tail holds the note', async (lnMode) => {
    // The long note goes from 1 s to 1.04 s. plugout's scratch notes have no release margin, so the tail settles with
    // the press, before the host says that the key stays down.
    const json = chart([event(1, '56'), event(1, '56', [40, 1000]), event(3, '12')], longNotes(lnMode));
    const native = await playLive(json, [...tap(1060, '16', 300), ...tap(3000, '12')], 'plugout');
    expect(native.judge).toMatchObject({ bad: 0, poor: 0 });
  });

  test.each([1, 2, 3, 4] as const)(
    'one that ends in the microsecond it starts in is a long note of mode %i',
    async (lnMode) => {
      // At BPM 1e12 a quarter of a measure takes less than a nanosecond.
      const json = chart(
        [event(1, '51', [500, 1000]), event(1, '51', [750, 1000]), event(1, '08'), event(2, '08', [0, 1], '02')],
        (chart) => {
          longNotes(lnMode)(chart);
          chart.resources.bpm = { '01': 1e12, '02': 240 };
        },
      );
      const missed = await playLive(json, []);
      expect(missed.judge.poor).toBe(lnMode === 1 || lnMode === 4 ? 1 : 2);
      const pressed = await playLive(json, tap(1000, '11'));
      expect(pressed.judge.poor).toBe(0);
    },
  );
});

/**
 * A key event that reaches the engine after a frame ran past its instant is judged and recorded there, or right after
 * the last timed judgment the frame settled. The events here come 25 ms late, so a frame always lies in between.
 */
describe('a long note let go around a negative-BPM reversal', () => {
  // BPM 240: a long note on 11 from 1 s to 2 s, the reversal at 1.5 s, and taps behind it. A nine-key lane has
  // beatoraja's release margin (0.2 s), which runs on the running clock where presses are judged on the mirrored one.
  const reversed = (lnMode: LNMode, tail = event(2, '51')): BeMusicJSON =>
    chart(
      [event(1, '51'), tail, event(1, '08', [500, 1000], '02'), event(3, '11'), event(3, '12', [500, 1000])],
      (json) => {
        longNotes(lnMode)(json);
        json.resources.bpm['02'] = -240;
      },
    );
  const play = async (
    ruleset: RulesetId,
    lnMode: LNMode,
    script: ScriptStep[],
    endMs = 3000,
    tail = event(2, '51'),
  ) => {
    const { replay, simulated } = await observePlay({
      driver: 'manual',
      chart: reversed(lnMode, tail),
      script: [...script, { atMs: endMs, command: { kind: 'interrupt', reason: 'escape' } }],
      ui: false,
      options: { judgeRuleset: ruleset, gauge: 'GROOVE', laneModeExtension: '.pms' },
    });
    expect(isReplayGivenUp(replay!.play)).toBe(true);
    const native = replay!.results!.native!;
    expect(comparable(simulated![ruleset]!)).toEqual(comparable(native));
    return native;
  };

  describe.each(['lr2', 'beatoraja', 'dx', 'plugout'] as const)('%s', (ruleset) => {
    test.each([1, 2, 3, 4] as const)('LNMODE %i re-judges to its live result', async (lnMode) => {
      for (const releaseMs of [1350, 1450, 1600, 1800]) {
        const release: ScriptStep[] = [
          { atMs: 1001, down: ['11'] },
          { atMs: releaseMs, up: ['11'] },
        ];
        for (const afterMs of [60, 190, 210, 400]) {
          await play(ruleset, lnMode, [...release, ...tap(releaseMs + afterMs, '11', 50)]);
          // The play ends there instead.
          await play(ruleset, lnMode, release, releaseMs + afterMs);
        }
      }
    });
  });

  test.each([2, 3] as const)('LNMODE %i let go long after a tail just before the reversal is early', async (lnMode) => {
    // The tail is at 1.35 s. At 1.9 s the mirrored clock is back at 1.1 s, 250 ms before it. Its late window would have
    // closed past the reversal, at a time the mirrored clock has gone back from.
    const release: ScriptStep[] = [
      { atMs: 1001, down: ['11'] },
      { atMs: 1900, up: ['11'] },
    ];
    const tail = event(1, '51', [350, 1000]);
    // plugout judges an early release a BAD.
    expect((await play('plugout', lnMode, release, 3000, tail)).judge).toMatchObject({ pgreat: 1, bad: 1, poor: 0 });
    expect((await play('lr2', lnMode, release, 3000, tail)).judge).toMatchObject({ pgreat: 1, bad: 0, poor: 1 });
  });

  test('beatoraja: a press within the margin resumes the hold, and one after it does not', async () => {
    const release: ScriptStep[] = [
      { atMs: 1001, down: ['11'] },
      { atMs: 1600, up: ['11'] },
    ];
    // Held again to the end: the mirrored clock never reaches the tail.
    const resumed = await play('beatoraja', 1, [...release, { atMs: 1750, down: ['11'] }]);
    expect(resumed.judge).toMatchObject({ pgreat: 0, bad: 0, poor: 0 });
    const letGo = await play('beatoraja', 1, [...release, { atMs: 1850, down: ['11'] }]);
    expect(letGo.judge.bad + letGo.judge.poor).toBe(1);
  });
});

describe('a key event delivered late', () => {
  const LATE_MS = 25;
  const down = (atMs: number, lane: string): ScriptStep => ({ atMs: atMs + LATE_MS, down: [lane], pressedAtMs: atMs });
  const up = (atMs: number, lane: string): ScriptStep => ({ atMs: atMs + LATE_MS, up: [lane], pressedAtMs: atMs });

  test('keeps its own instant when nothing was settled since', async () => {
    const { native, inputs } = await recordLive(chart([event(1, '11')]), [down(1000, '11'), up(1060, '11')]);
    expect(native.judge).toMatchObject({ pgreat: 1, poor: 0 });
    expect(inputs.map(({ timeUs }) => timeUs)).toEqual([1_000_000, 1_060_000]);
  });

  test.each([
    ['lr2', 1890],
    ['beatoraja', 1870],
  ] as const)('a release ends a Charge note at its own instant under %s', async (ruleset, releaseMs) => {
    const json = chart([event(1, '51'), event(2, '51')], longNotes(2));
    const releasedAt = async (release: ScriptStep) => {
      const { native, inputs } = await recordLive(json, [{ atMs: 1000, down: ['11'] }, release], ruleset);
      expect(inputs).toHaveLength(2);
      return { result: comparable(native), releasedUs: inputs[1]!.timeUs };
    };
    const onTime = await releasedAt({ atMs: releaseMs, up: ['11'] });
    expect(await releasedAt(up(releaseMs, '11'))).toEqual(onTime);
    // Where the late release is drained, a better window of the tail applies.
    expect((await releasedAt({ atMs: releaseMs + LATE_MS, up: ['11'] })).result.judge).not.toEqual(onTime.result.judge);
  });

  test('a press stamped before a miss that already settled comes right after it', async () => {
    // The tap at 1 s could still be hit at 1.195 s, but the frame past 1.2 s has missed it.
    const json = chart([event(1, '11'), event(3, '11')]);
    const onTime = await playLive(json, [...tap(1195, '11', 40), ...tap(3000, '11')]);
    expect(onTime.judge).toMatchObject({ pgreat: 1, bad: 1, poor: 0 });
    const { native, inputs } = await recordLive(json, [down(1195, '11'), up(1235, '11'), ...tap(3000, '11')]);
    expect(native.judge).toMatchObject({ pgreat: 1, bad: 0, poor: 1 });
    expect(inputs.map(({ timeUs }) => timeUs)).toEqual([1_200_001, 1_235_000, 3_000_000, 3_060_000]);
  });

  test('a release stamped before a Hell Charge tick that already settled comes right after it', async () => {
    // Held from 1 s, the note gains a tick just past 1.2 s and another just past 1.4 s.
    const json = chart([event(1, '58'), event(3, '58')], hellCharge);
    const { inputs } = await recordLive(json, [{ atMs: 1000, down: ['18'] }, up(1395, '18')]);
    expect(inputs.map(({ timeUs }) => timeUs)).toEqual([1_000_000, 1_400_002]);
  });

  test('a scratch stamped before the end of a FREE ZONE that already settled comes too late for it', async () => {
    const json = chart([event(1, '11'), event(2, 'SG'), event(3, 'SG')]);
    const { native, inputs } = await recordLive(json, [...tap(1000, '11'), down(2990, '16'), up(3050, '16')]);
    expect(native.judge).toMatchObject({ pgreat: 1, poor: 1 });
    expect(inputs.map(({ timeUs }) => timeUs)).toEqual([1_000_000, 1_060_000, 3_000_001, 3_050_000]);
  });

  test('a terminal press stamped before a miss that already settled comes right after it', async () => {
    const { native, inputs } = await recordLive(chart([event(1, '11'), event(3, '11')]), [
      { atMs: 1195 + LATE_MS, press: ['11'], pressedAtMs: 1195 },
      { atMs: 3000, press: ['11'] },
    ]);
    expect(native.judge).toMatchObject({ pgreat: 1, bad: 0, poor: 1 });
    expect(inputs[0]!.timeUs).toBe(1_200_001);
  });
});

/** A seeded generator (mulberry32), so a failing play can be run again. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface RandomPlay {
  json: BeMusicJSON;
  script: ScriptStep[];
}

/** Taps on 11 to 13 with a fifth of them left out, over a long note a measure let go early at random. */
function randomLongNotePlay(seed: number, lnMode: LNMode): RandomPlay {
  const random = createRandom(seed);
  const events: BeMusicEvent[] = [];
  const script: ScriptStep[] = [];
  const freeFromMs = new Map<string, number>();
  const hold = (lane: string, downMs: number, upMs: number): void => {
    if (downMs < (freeFromMs.get(lane) ?? 0)) return;
    freeFromMs.set(lane, upMs + 5);
    script.push({ atMs: downMs, down: [lane] }, { atMs: upMs, up: [lane] });
  };
  for (let measure = 1; measure <= 8; measure += 1) {
    for (const lane of ['11', '12', '13']) {
      for (let step = 0; step < 10; step += 1) {
        if (random() < 0.5) continue;
        events.push(event(measure, lane, [step, 10]));
        const downMs = measure * 1000 + step * 100 + (random() - 0.5) * 60;
        if (random() < 0.8) hold(lane, downMs, downMs + 20 + random() * 20);
      }
    }
    events.push(event(measure, '58', [1, 10]), event(measure, '58', [8, 10]));
    const headMs = measure * 1000 + 100 + (random() - 0.5) * 60;
    hold('18', headMs, headMs + 50 + random() * 700);
  }
  return { json: chart(events, longNotes(lnMode)), script };
}

/** A FREE ZONE a measure with random inner notes, scratched at random and often right around its end. */
function randomFreeZonePlay(seed: number): RandomPlay {
  const random = createRandom(seed);
  const events: BeMusicEvent[] = [];
  const script: ScriptStep[] = [];
  for (let measure = 1; measure <= 8; measure += 1) {
    events.push(event(measure, 'SG'), event(measure, 'SG', [1, 2]), event(measure, '11'));
    for (let step = 0; step < 10; step += 1) if (random() < 0.25) events.push(event(measure, '16', [step, 10]));
    const pressesMs = [measure * 1000 + 500 + (random() - 0.3) * 60];
    for (let press = 0; press < 4; press += 1) pressesMs.push(measure * 1000 + random() * 900);
    let freeFromMs = 0;
    for (const downMs of pressesMs.sort((left, right) => left - right)) {
      if (downMs < freeFromMs || random() < 0.3) continue;
      const upMs = downMs + 15 + random() * 20;
      freeFromMs = upMs + 5;
      script.push({ atMs: downMs, down: ['16'] }, { atMs: upMs, up: ['16'] });
    }
  }
  return { json: chart(events), script };
}

/** The same play with each key event reaching the engine up to 30 ms after it happened, in order. */
function deliverLate({ json, script }: RandomPlay, seed: number): RandomPlay {
  const random = createRandom(seed + 1000);
  let deliveredMs = 0;
  const late = [...script]
    .sort((left, right) => left.atMs - right.atMs)
    .map((step): ScriptStep => {
      deliveredMs = Math.max(deliveredMs, step.atMs + random() * 30);
      return { ...step, atMs: deliveredMs, pressedAtMs: step.atMs };
    });
  return { json, script: late };
}

describe.each(['lr2', 'beatoraja'] as const)('random plays re-judge to their live result under %s', (ruleset) => {
  // Each test runs 20 plays, a second or so in all: the timeout is for a loaded machine.
  const seeds = Array.from({ length: 20 }, (_, index) => index + 1);
  const playAll = async (createPlay: (seed: number) => RandomPlay): Promise<void> => {
    for (const seed of seeds) {
      const { json, script } = createPlay(seed);
      await playLive(json, script, ruleset);
    }
  };

  test('Hell Charge notes let go early among misses', { timeout: 30_000 }, () =>
    playAll((seed) => randomLongNotePlay(seed, 3)),
  );

  test('scratches around the end of a FREE ZONE', { timeout: 30_000 }, () => playAll(randomFreeZonePlay));

  test.each([1, 2, 3, 4] as const)(
    'key events delivered late, with long notes of `#LNMODE %i` let go early among misses',
    { timeout: 30_000 },
    (lnMode) => playAll((seed) => deliverLate(randomLongNotePlay(seed, lnMode), seed)),
  );

  test('scratches delivered late around the end of a FREE ZONE', { timeout: 30_000 }, () =>
    playAll((seed) => deliverLate(randomFreeZonePlay(seed), seed)),
  );
});
