import { describe, expect, it } from 'vite-plus/test';
import { skinPlayState } from './skin-state.ts';
import { createPlayState, reducePlayState } from './state.ts';

describe('skinPlayState', () => {
  const played = reducePlayState(createPlayState({ gauge: 20, totalSeconds: 10 }), {
    type: 'judge',
    judge: { judge: 'GREAT', combo: 1, deltaMs: 12, channel: '11' },
    seconds: 5,
    atMs: 5000,
  });

  it('shows the state with its histories as arrays', () => {
    const { gaugeHistory, scoreHistory, judgeTimings, judgments, ...rest } = skinPlayState(played);
    expect(gaugeHistory).toEqual([
      { progress: 0, value: 20 },
      { progress: 0.5, value: 20 },
    ]);
    expect(scoreHistory.map(({ progress }) => progress)).toEqual([0, 0.5]);
    expect(judgeTimings).toEqual([{ atMs: 5000, deltaMs: 12, judge: 'GREAT', channel: '11' }]);
    expect(judgments).toEqual([{ judge: 'GREAT', seconds: 5, deltaMs: 12, channel: '11' }]);
    expect(rest).toMatchObject({ combo: 1, maxCombo: 1, gauge: 20, view: played.view, earlyLate: played.earlyLate });
  });

  it('is the same object with the same arrays until the state changes', () => {
    const shown = skinPlayState(played);
    expect(skinPlayState(played)).toBe(shown);
    expect(shown.gaugeHistory).toBe(shown.gaugeHistory);
    const next = reducePlayState(played, {
      type: 'judge',
      judge: { judge: 'POOR', combo: 1, poor: 'empty' },
      seconds: 6,
      atMs: 6000,
    });
    expect(skinPlayState(next)).not.toBe(shown);
    expect(skinPlayState(next).gaugeHistory).toHaveLength(3);
    expect(shown.gaugeHistory).toHaveLength(2);
  });
});
