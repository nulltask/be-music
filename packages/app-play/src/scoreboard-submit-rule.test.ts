import { describe, expect, test } from 'vite-plus/test';
import { createReplayRules, type BeMusicReplay } from '@be-music/player-engine/replay';
import {
  DEFAULT_SCOREBOARD_SUBMIT_RULE,
  resolvePlayStanding,
  SCOREBOARD_SUBMIT_RULES,
  shouldSubmitPlay,
} from './scoreboard-submit-rule.ts';

describe('shouldSubmitPlay', () => {
  test('sends every play under "always"', () => {
    expect(shouldSubmitPlay('always', 1000, 1200)).toBe(true);
    expect(shouldSubmitPlay('always', 1200, 1200)).toBe(true);
    expect(shouldSubmitPlay('always', 1300, 1200)).toBe(true);
    expect(shouldSubmitPlay('always', 0, undefined)).toBe(true);
  });

  test('sends a play that beats the best the Scoreboard has under "improved"', () => {
    expect(shouldSubmitPlay('improved', 1201, 1200)).toBe(true);
  });

  test('holds back a play that ties or falls short of the best the Scoreboard has under "improved"', () => {
    expect(shouldSubmitPlay('improved', 1200, 1200)).toBe(false);
    expect(shouldSubmitPlay('improved', 900, 1200)).toBe(false);
    expect(shouldSubmitPlay('improved', 0, 0)).toBe(false);
  });

  test('sends a play when the Scoreboard is not known to have one under "improved"', () => {
    expect(shouldSubmitPlay('improved', 0, undefined)).toBe(true);
    expect(shouldSubmitPlay('improved', 1500, undefined)).toBe(true);
  });

  test('sends a play whose EX-SCORE is unknown', () => {
    expect(shouldSubmitPlay('improved', undefined, 1200)).toBe(true);
  });
});

describe('scoreboard submit rules', () => {
  test('default to sending improvements, and list both rules', () => {
    expect(DEFAULT_SCOREBOARD_SUBMIT_RULE).toBe('improved');
    expect(SCOREBOARD_SUBMIT_RULES).toEqual(['improved', 'always']);
  });
});

describe('resolvePlayStanding', () => {
  const replay = (play: object = {}, chart: object = {}): BeMusicReplay =>
    ({
      chart: { chartFingerprint: 'chart', playFingerprint: 'play', ...chart },
      play: { mode: 'manual', autoScratch: { p1: false, p2: false }, rules: createReplayRules('beatoraja'), ...play },
    }) as unknown as BeMusicReplay;

  test('is the chart, the ruleset played under and the board the play goes to', () => {
    const standing = { chartFingerprint: 'chart', ruleset: 'beatoraja', board: 'main', exScore: 200 };
    expect(resolvePlayStanding(replay(), 200)).toEqual(standing);
    expect(resolvePlayStanding(replay({ autoScratch: { p1: true, p2: false } }), 200)).toEqual({
      ...standing,
      board: 'assisted',
    });
    expect(resolvePlayStanding(replay({ course: {} }), 200)).toEqual({ ...standing, board: 'unranked' });
  });

  test('is none of a play that cannot be submitted, or without an EX-SCORE', () => {
    expect(resolvePlayStanding(replay({ mode: 'auto' }), 200)).toBeUndefined();
    expect(resolvePlayStanding(replay({}, { chartFingerprint: undefined }), 200)).toBeUndefined();
    expect(resolvePlayStanding(replay(), undefined)).toBeUndefined();
  });
});
