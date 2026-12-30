import { createReplayRules } from './rules.ts';
import { describe, expect, test } from 'vite-plus/test';
import { checkReplayEligibility } from './eligibility.ts';
import type { BeMusicReplay } from './format.ts';

function replay(play: Partial<BeMusicReplay['play']> = {}, chart: Partial<BeMusicReplay['chart']> = {}) {
  return {
    format: 'be-music-replay',
    version: '0.0.0',
    clock: { unit: 'us', origin: 'chart-zero' },
    chart: {
      sourceFormat: 'bms',
      laneMode: '7 KEY SP',
      lnMode: 1,
      judgeRank: {},
      notes: [],
      chartFingerprint: 'bmfp0:c',
      playFingerprint: 'bmfp0:p',
      ...chart,
    },
    inputs: [],
    play: {
      mode: 'manual',
      rules: createReplayRules('lr2'),
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      ...play,
    },
  } as BeMusicReplay;
}

describe('checkReplayEligibility', () => {
  test('accepts a manual play with both fingerprints and no assist', () => {
    expect(checkReplayEligibility(replay())).toEqual({
      eligible: true,
      chartFingerprint: 'bmfp0:c',
      playFingerprint: 'bmfp0:p',
      assistFlags: [],
      assistClass: 'none',
    });
  });

  test('accepts a play given up with ESC, ranked as a failed play', () => {
    expect(checkReplayEligibility(replay({ end: { reason: 'quit', timeUs: 1_000_000 } }))).toMatchObject({
      eligible: true,
    });
  });

  test('rejects auto plays', () => {
    expect(checkReplayEligibility(replay({ mode: 'auto' }))).toEqual({ eligible: false, reason: 'auto-play' });
  });

  test('accepts a course stage, unranked', () => {
    expect(checkReplayEligibility(replay({ course: { kind: 'grade' } }))).toMatchObject({
      eligible: true,
      unranked: 'course-stage',
    });
  });

  test('accepts a play at another tempo, which is practice, unranked', () => {
    expect(checkReplayEligibility(replay({ tempo: 0.8 }))).toMatchObject({ eligible: true, unranked: 'tempo' });
    expect(checkReplayEligibility(replay({ tempo: 1.5 }))).toMatchObject({ eligible: true, unranked: 'tempo' });
    expect(checkReplayEligibility(replay({ tempo: 1 }))).not.toHaveProperty('unranked');
  });

  test('rejects a log without either fingerprint', () => {
    expect(checkReplayEligibility(replay({}, { chartFingerprint: undefined }))).toEqual({
      eligible: false,
      reason: 'missing-fingerprint',
    });
    expect(checkReplayEligibility(replay({}, { playFingerprint: undefined }))).toEqual({
      eligible: false,
      reason: 'missing-fingerprint',
    });
  });

  test('flags assists instead of rejecting them', () => {
    const result = checkReplayEligibility(replay({ autoScratch: { p1: true, p2: true }, judgeWindowOverrideMs: 500 }));
    expect(result).toMatchObject({
      eligible: true,
      assistFlags: ['auto-scratch', 'judge-window-override'],
      assistClass: 'assist',
    });
    expect(result).not.toHaveProperty('unranked');
  });

  test('classifies an option by its source: a light one ranks apart, a no-save one is stored unranked', () => {
    const BATTLE = { mode: 'BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } as const;
    expect(checkReplayEligibility(replay({ randomLane: { p1: 'H-RANDOM' } }))).toMatchObject({
      eligible: true,
      assistFlags: ['H-RANDOM'],
      assistClass: 'light',
    });
    // That-Which-Must-Not-Be-Named's BATTLE saves no score data; beatoraja's is a light assist.
    expect(checkReplayEligibility(replay({ battle: BATTLE, rules: createReplayRules('dx') }))).toMatchObject({
      eligible: true,
      assistClass: 'no-save',
      unranked: 'no-save',
    });
    expect(checkReplayEligibility(replay({ battle: BATTLE, rules: createReplayRules('beatoraja') }))).toMatchObject({
      assistClass: 'light',
    });
    expect(
      checkReplayEligibility(replay({ battle: BATTLE, rules: createReplayRules('beatoraja') })),
    ).not.toHaveProperty('unranked');
  });
});

test.each(['COUPLE', 'TWO-PLAYER'] as const)(
  '%s retains its replay without entering single-player rankings',
  (battleMode) => {
    expect(
      checkReplayEligibility(
        replay({ battle: { mode: battleMode, sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } } }),
      ),
    ).toEqual({ eligible: false, reason: 'two-player' });
  },
);

test('only an affected no-recovery play is stored unranked; fingerprints remain chart identities', () => {
  const chart = { sourceFormat: 'bmson' as const, total: { value: 0, unit: 'percent' as const } };
  expect(checkReplayEligibility(replay({ bmsonTotalMode: 'spec' }, chart))).toMatchObject({
    eligible: true,
    unranked: 'bmson-total',
    chartFingerprint: 'bmfp0:c',
  });
  for (const value of [100, undefined, -100]) {
    const total = value === undefined ? undefined : { value, unit: 'percent' as const };
    expect(checkReplayEligibility(replay({ bmsonTotalMode: 'spec' }, { ...chart, total }))).not.toHaveProperty(
      'unranked',
    );
  }
  expect(checkReplayEligibility(replay({}, chart))).not.toHaveProperty('unranked');
  expect(checkReplayEligibility(replay({ bmsonTotalMode: 'beatoraja' }, chart))).not.toHaveProperty('unranked');
  expect(
    checkReplayEligibility(replay({ bmsonTotalMode: 'spec' }, { ...chart, total: { value: 0, unit: 'absolute' } })),
  ).not.toHaveProperty('unranked');
});

test('chart BASE-SPEED ranks at its standard speed and player tempo changes count as practice', () => {
  const chart = { chartPlayOptions: { version: 0 as const, options: { baseSpeed: 2 as const } } };
  expect(checkReplayEligibility(replay({}, chart))).not.toHaveProperty('unranked');
  expect(checkReplayEligibility(replay({ tempo: 0.5 }, chart))).toMatchObject({ unranked: 'tempo' });
  expect(checkReplayEligibility(replay({ tempoChanges: [{ timeUs: 1000, tempo: 1.1 }] }, chart))).toMatchObject({
    unranked: 'tempo',
  });
});
