import { createEmptyJSON, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { observePlay, tap, type ScriptStep } from '../core/characterization/harness.ts';
import type { ReplayRulesetResult } from './format.ts';
import type { RulesetId } from './rulesets.ts';

/**
 * A live play judges a frame at a time (every 1/60 s from the last key event), while re-judging its replay settles
 * every judgment at its own instant. These plays put several judgments into one frame, or a key event between a
 * deadline and the frame after it, where the order decides the gauge, the combo or the judgment.
 */

function event(measure: number, channel: string, position: [number, number] = [0, 1], value = '01'): BeMusicEvent {
  return { measure, channel, position, value };
}

/** BPM 240: measure `n` starts at `n` s, and a position in 1000ths is the milliseconds after it. */
function chart(events: BeMusicEvent[], edit?: (json: BeMusicJSON) => void): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = 2;
  json.metadata.total = 400;
  json.events = events;
  edit?.(json);
  return json;
}

const hellCharge = (json: BeMusicJSON): void => {
  json.bms.lnType = 1;
  json.bms.lnMode = 3;
};

const comparable = ({ judge, maxCombo, exScore, gauge }: ReplayRulesetResult) => ({ judge, maxCombo, exScore, gauge });

/** Plays `script` live and returns the play's result, after checking that re-judging its replay gives the same. */
async function playLive(json: BeMusicJSON, script: ScriptStep[], ruleset: RulesetId = 'lr2') {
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
  return native;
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

/** Taps on 11 to 13 with a fifth of them left out, over a Hell Charge note a measure let go early at random. */
function randomHellChargePlay(seed: number): { json: BeMusicJSON; script: ScriptStep[] } {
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
  return { json: chart(events, hellCharge), script };
}

/** A FREE ZONE a measure with random inner notes, scratched at random and often right around its end. */
function randomFreeZonePlay(seed: number): { json: BeMusicJSON; script: ScriptStep[] } {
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

describe.each(['lr2', 'beatoraja'] as const)('random plays re-judge to their live result under %s', (ruleset) => {
  // Each test runs 20 plays, a fraction of a second in all: the timeout is for a loaded machine.
  const seeds = Array.from({ length: 20 }, (_, index) => index + 1);

  test('Hell Charge notes let go early among misses', { timeout: 30_000 }, async () => {
    for (const seed of seeds) {
      const { json, script } = randomHellChargePlay(seed);
      await playLive(json, script, ruleset);
    }
  });

  test('scratches around the end of a FREE ZONE', { timeout: 30_000 }, async () => {
    for (const seed of seeds) {
      const { json, script } = randomFreeZonePlay(seed);
      await playLive(json, script, ruleset);
    }
  });
});
