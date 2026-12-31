import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import type { RulesetId } from '../ruleset/index.ts';
import { createTestJudgeCore } from '../test-support/judge-core.ts';
import { stepJudgeCore, type JudgeCoreState } from './judge-core.ts';

/** Taps on `11` at 1.0 s and 2.0 s (one measure per second) and a mine on `12` at 1.5 s, on 7 KEY or 5 KEY. */
function chart(keys: 5 | 7): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 240;
  json.metadata.rank = { value: 2, unit: 'index' };
  json.events = [
    { measure: 1, channel: '11', position: [0, 1], value: '01' },
    { measure: 1, channel: 'D2', position: [1, 2], value: '0A' },
    { measure: 2, channel: '11', position: [0, 1], value: '01' },
    { measure: 9, channel: keys === 7 ? '18' : '13', position: [0, 1], value: '01' },
  ];
  return json;
}

/** When `step` shows the POOR image. */
function shown(state: JudgeCoreState, step: Parameters<typeof stepJudgeCore>[1]): number[] {
  return stepJudgeCore(state, step).flatMap((effect) => (effect.kind === 'poor-bga' ? [effect.seconds] : []));
}

const at = (seconds: number) => ({ nowSec: seconds, nowMs: seconds * 1000 });
const press = (seconds: number, channel = '11') =>
  ({ kind: 'press', channels: new Set([channel]), tokens: [], ...at(seconds) }) as const;
const RULESETS: readonly RulesetId[] = ['lr2', 'beatoraja', 'dx', 'plugout'];

describe('the POOR image', () => {
  test.each(RULESETS)('shows for a BAD and a missed note, and for no hit, under %s', (ruleset) => {
    const state = createTestJudgeCore(chart(7), ruleset);
    expect(shown(state, press(1.14))).toEqual([1.14]);
    expect(state.summary).toMatchObject({ bad: 1, poor: 0, emptyPoor: 0 });
    expect(shown(state, press(2))).toEqual([]);
    expect(state.combo).toBe(1);

    const missed = createTestJudgeCore(chart(7), ruleset);
    expect(shown(missed, { kind: 'advance', ...at(1.45) })).toHaveLength(1);
    expect(missed.summary).toMatchObject({ bad: 0, poor: 1 });
  });

  test.each([
    ['lr2', 7, true],
    ['dx', 7, true],
    ['plugout', 7, true],
    ['beatoraja', 7, false],
    // beatoraja's five-key rule cuts the combo on an empty POOR, so the image shows.
    ['beatoraja', 5, true],
  ] as const)('for an empty POOR during a combo under %s on %d KEY: %s', (ruleset, keys, shows) => {
    const state = createTestJudgeCore(chart(keys), ruleset);
    expect(shown(state, press(1))).toEqual([]);
    expect(shown(state, press(1.7))).toEqual(shows ? [1.7] : []);
    expect(state.summary).toMatchObject({ perfect: 1, emptyPoor: 1 });
  });

  test.each(RULESETS)('shows for an empty POOR without a combo under %s', (ruleset) => {
    const state = createTestJudgeCore(chart(7), ruleset);
    expect(shown(state, press(0.7))).toEqual([0.7]);
    expect(state.summary.emptyPoor).toBe(1);
  });

  test.each(RULESETS)('shows for no mine under %s', (ruleset) => {
    const state = createTestJudgeCore(chart(7), ruleset);
    const gauge = () => state.summary.gauge!.current;
    expect(shown(state, press(1))).toEqual([]);
    const before = gauge();
    expect([...shown(state, press(1.499, '12')), ...shown(state, { kind: 'advance', ...at(1.6) })]).toEqual([]);
    expect(gauge()).toBeLessThan(before);
  });
});
