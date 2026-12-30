import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { runRecordedPlay } from '../test-support/recorded-play.ts';
import { simulateReplay } from './simulate.ts';
import type { ReplayInputEvent, ReplayRulesetResult } from './format.ts';
import type { PlayerOptions, PlayerSummary } from '../core/engine.ts';
import type { RulesetId } from '../ruleset/index.ts';

/**
 * ANY KEY (#751): the engine routes each recorded press to the nearest note on any lane, and the replay simulator
 * must route it the same way from the same log, which keeps the keys' own lanes.
 */

/** The keys the inputs are played on: each its own input source, numbered by its place here. */
const KEYS = ['z', 's', 'x'] as const;
const INPUT_SOURCES = KEYS.map((label, id) => ({ id, kind: 'key' as const, device: 'keyboard' as const, label }));

function key(
  timeUs: number,
  action: 'down' | 'up',
  channel: string,
  label: (typeof KEYS)[number] = 'z',
): ReplayInputEvent {
  return { timeUs, action, channels: [channel], source: KEYS.indexOf(label) };
}

/** BPM 240 → one measure per second, so `measure` + `position` read directly as seconds. */
function chart(events: BeMusicJSON['events'], lnObj?: string): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  if (lnObj !== undefined) json.bms.lnObjs = [lnObj];
  json.events = events;
  return json;
}

function judgments(summary: PlayerSummary): Record<string, number> {
  return {
    pgreat: summary.perfect,
    great: summary.great,
    good: summary.good,
    bad: summary.bad,
    poor: summary.poor,
    emptyPoor: summary.emptyPoor,
  };
}

function simulatedJudgments(result: ReplayRulesetResult): Record<string, number> {
  return { ...result.judge };
}

const RULESETS: readonly RulesetId[] = ['lr2', 'beatoraja', 'dx', 'plugout'];

async function playAndSimulate(
  json: BeMusicJSON,
  inputs: readonly ReplayInputEvent[],
  ruleset: RulesetId,
  extra: PlayerOptions = {},
) {
  const { summary, replay } = await runRecordedPlay(json, inputs, ruleset, {
    ...extra,
    anyKey: true,
    replayInputSources: INPUT_SOURCES,
  });
  const simulated = simulateReplay(replay, { ruleset });
  expect(judgments(summary)).toEqual(simulatedJudgments(simulated));
  expect(summary.exScore).toBe(simulated.exScore);
  expect(summary.maxCombo).toBe(simulated.maxCombo);
  expect(summary.fast).toBe(simulated.fast);
  expect(summary.slow).toBe(simulated.slow);
  return { summary, replay, simulated };
}

describe('ANY KEY engine / simulator equivalence', () => {
  test.each(RULESETS)('%s: one key takes the notes of every lane, the scratch included', async (ruleset) => {
    const json = chart([
      { measure: 1, channel: '11', position: [0, 1], value: '01' }, // 1.000
      { measure: 1, channel: '13', position: [1, 4], value: '01' }, // 1.250
      { measure: 1, channel: '16', position: [1, 2], value: '01' }, // 1.500 scratch
      { measure: 1, channel: '18', position: [3, 4], value: '01' }, // 1.750
    ]);
    const inputs = [
      key(1_000_000, 'down', '11', 'z'),
      key(1_050_000, 'up', '11', 'z'),
      key(1_260_000, 'down', '11', 'z'),
      key(1_300_000, 'up', '11', 'z'),
      key(1_500_000, 'down', '11', 'z'),
      key(1_550_000, 'up', '11', 'z'),
      key(1_700_000, 'down', '11', 'z'),
      key(1_720_000, 'up', '11', 'z'),
    ];
    const { summary, replay } = await playAndSimulate(json, inputs, ruleset);
    expect(summary.poor).toBe(0);
    expect(summary.perfect + summary.great + summary.good).toBe(4);
    // The log keeps the key's own lane and the switch, so a simulation routes the presses again.
    expect(replay.play.anyKey).toBe(true);
    expect(new Set(replay.inputs.flatMap((input) => input.channels))).toEqual(new Set(['11']));
  });

  test.each(RULESETS)('%s: a chord is taken by as many presses as it has notes', async (ruleset) => {
    const json = chart([
      { measure: 1, channel: '12', position: [0, 1], value: '01' },
      { measure: 1, channel: '15', position: [0, 1], value: '01' },
      { measure: 1, channel: '18', position: [0, 1], value: '01' },
    ]);
    const inputs = [
      key(1_000_000, 'down', '11', 'z'),
      key(1_000_000, 'down', '13', 'x'),
      key(1_080_000, 'up', '11', 'z'),
      key(1_080_000, 'up', '13', 'x'),
    ];
    const { summary } = await playAndSimulate(json, inputs, ruleset);
    // Two presses take two of the three notes; the third is missed.
    expect(summary.perfect).toBe(2);
    expect(summary.poor).toBe(1);
  });

  test.each(RULESETS)('%s: a long note stays held by the key that took its head', async (ruleset) => {
    const json = chart(
      [
        { measure: 1, channel: '13', position: [0, 1], value: '01' }, // LN 1.0 → 2.0
        { measure: 2, channel: '13', position: [0, 1], value: 'ZZ' },
        { measure: 1, channel: '14', position: [1, 2], value: '01' }, // tap 1.5
        { measure: 1, channel: '15', position: [3, 4], value: '01' }, // tap 1.75
      ],
      'ZZ',
    );
    const inputs = [
      key(1_000_000, 'down', '11', 'z'), // takes the LN head on 13
      key(1_500_000, 'down', '12', 's'), // the LN lane is held: takes the tap on 14
      key(1_550_000, 'up', '12', 's'), // lets go of 14 only
      key(1_750_000, 'down', '12', 's'), // takes the tap on 15
      key(1_800_000, 'up', '12', 's'),
      key(2_000_000, 'up', '11', 'z'), // releases the LN at its tail
    ];
    const { summary } = await playAndSimulate(json, inputs, ruleset);
    expect(summary.poor).toBe(0);
    expect(summary.bad).toBe(0);
    expect(summary.maxCombo).toBeGreaterThanOrEqual(3);
  });

  test.each(RULESETS)('%s: presses of one key route by the key’s own lane', async (ruleset) => {
    const json = chart([
      { measure: 1, channel: '14', position: [0, 1], value: '01' },
      { measure: 1, channel: '16', position: [1, 2], value: '01' },
    ]);
    const inputs = [
      key(1_010_000, 'down', '11'),
      key(1_060_000, 'up', '11'),
      key(1_490_000, 'down', '11'),
      key(1_540_000, 'up', '11'),
    ];
    const { summary } = await playAndSimulate(json, inputs, ruleset);
    expect(summary.poor).toBe(0);
  });

  test.each(RULESETS)('%s: a long note let go stays let go when a key goes down twice', async (ruleset) => {
    const json = chart(
      [
        { measure: 1, channel: '13', position: [0, 1], value: '01' }, // tap 1.0
        { measure: 1, channel: '13', position: [1, 2], value: '01' }, // LN 1.5 → 2.5
        { measure: 2, channel: '13', position: [1, 2], value: 'ZZ' },
        { measure: 1, channel: '14', position: [7, 10], value: '01' }, // tap 1.7
        { measure: 2, channel: '14', position: [0, 1], value: '01' }, // tap 2.0
      ],
      'ZZ',
    );
    const inputs = [
      key(1_000_000, 'down', '11', 'z'), // takes the tap on 13, and its release never comes
      key(1_500_000, 'down', '12', 's'), // takes the LN head on 13
      key(1_600_000, 'up', '12', 's'), // lets it go: on 9 keys beatoraja waits 200 ms for another press of 13
      key(1_700_000, 'down', '11', 'z'), // takes the first tap on 14 meanwhile, and holds 13 no more
      key(1_750_000, 'up', '11', 'z'),
      key(2_000_000, 'down', '12', 's'), // takes the second one, after the BAD of the LN
      key(2_050_000, 'up', '12', 's'),
    ];
    const { summary } = await playAndSimulate(json, inputs, ruleset, { playVariant: '9' });
    expect(summary).toMatchObject({ perfect: 3, bad: 1, poor: 0, maxCombo: 2 });
  });

  test.each(RULESETS)('%s: a press with no note in reach stays on its own lane', async (ruleset) => {
    const json = chart([
      { measure: 1, channel: '13', position: [0, 1], value: '01' },
      { measure: 3, channel: '13', position: [0, 1], value: '01' },
    ]);
    const inputs = [
      key(1_000_000, 'down', '11', 'z'),
      key(1_050_000, 'up', '11', 'z'),
      // Far from any note: harmless, or an empty POOR where the ruleset's miss window reaches a note on 11 (none).
      key(2_000_000, 'down', '11', 'z'),
      key(2_050_000, 'up', '11', 'z'),
      key(3_000_000, 'down', '12', 'x'),
      key(3_050_000, 'up', '12', 'x'),
    ];
    const { summary } = await playAndSimulate(json, inputs, ruleset);
    expect(summary.perfect).toBe(2);
    expect(summary.emptyPoor).toBe(0);
  });
});
