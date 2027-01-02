import { describe, expect, it } from 'vite-plus/test';
import type { BeMusicDOMGameplayFrame, BeMusicSecondPlayerRuntime } from '@be-music/player-skin-sdk';
import { resolveGameplayPanels, resolveSecondPlayerPanels } from './gameplay-data.ts';

function frame(overrides: Partial<BeMusicDOMGameplayFrame> = {}): BeMusicDOMGameplayFrame {
  return {
    chart: { title: 'Song', subtitle: '[ANOTHER]', genre: 'TRANCE', playLevel: 12, totalNotes: 500 },
    state: {
      totalSeconds: 120,
      gauge: 80,
      gaugeType: 'HARD',
      cleared: true,
      exScore: 600,
      combo: 40,
      maxCombo: 90,
      gaugeHistory: [],
      scoreHistory: [],
      judgeTimings: [],
      earlyLate: {},
      view: {},
    },
    runtime: { perfect: 200, great: 100, good: 3, bad: 2, poor: 1, fast: 9, slow: 7, playVariant: '7', rank: 'A' },
    emptyPoor: 4,
    seconds: 150,
    ...overrides,
  } as unknown as BeMusicDOMGameplayFrame;
}

describe('resolveGameplayPanels', () => {
  it('reads the score, BP and chart facts from the frame', () => {
    const panels = resolveGameplayPanels(frame());
    expect(panels.score).toMatchObject({ exScore: 600, maximum: 1000, judgedNotes: 306, missCount: 7, rank: 'A' });
    expect(panels.gauge).toMatchObject({ value: 80, label: 'HARD', cleared: true });
    expect(panels.judgments).toMatchObject({ perfect: 200, emptyPoor: 4, fast: 9, slow: 7 });
    expect(panels.title).toBe('Song [ANOTHER]');
    expect(panels.facts).toBe('TRANCE · 7 KEY · Lv. 12');
    expect(resolveGameplayPanels(frame(), { includeGenre: false }).facts).toBe('7 KEY · Lv. 12');
  });

  it('counts each empty POOR once in the BP and never as a judged note or a combo break', () => {
    // An LR2 frame: 1 POOR judgment and 4 empty POORs, which its POOR counts in.
    const judgmentTotals = { notePoor: 1, emptyPoor: 4, judgedNotes: 306, comboBreaks: 3, missCount: 7 };
    const panels = resolveGameplayPanels(frame({ runtime: { ...frame().runtime, poor: 5, judgmentTotals } }));
    expect(panels.score).toMatchObject({ judgedNotes: 306, missCount: 7 });
    expect(panels.judgments).toMatchObject({ poor: 5, emptyPoor: 4 });
    expect(panels.comboBreaks).toBe(3);
    // The same play under a ruleset that shows them apart.
    expect(resolveGameplayPanels(frame())).toMatchObject({ score: panels.score, comboBreaks: 3 });
  });

  it('keeps the time played inside the chart', () => {
    expect(resolveGameplayPanels(frame()).seconds).toBe(120);
    expect(resolveGameplayPanels(frame({ seconds: -2 })).seconds).toBe(0);
  });
});

it('uses the host source label for P.ATTACK while retaining the state gauge id', () => {
  const current = frame();
  const panels = resolveGameplayPanels({
    ...current,
    state: { ...current.state, gaugeType: 'P-ATTACK' },
    runtime: { ...current.runtime, gaugeLabel: 'P.ATTACK' },
  });
  expect(panels.gauge.label).toBe('P.ATTACK');
});

it('names generic keyboards explicitly in the gameplay facts', () => {
  const value = frame({ runtime: { ...frame().runtime, playVariant: 'generic-36' } });
  expect(resolveGameplayPanels(value).facts).toBe('TRANCE · 36 KEY GENERIC · Lv. 12');
});

it('takes the notes from the chart and twice them as the maximum before the runtime counts any', () => {
  const panels = resolveGameplayPanels(frame({ runtime: {}, emptyPoor: 0 }));
  expect(panels.score).toMatchObject({ maximum: 1000, totalNotes: 500, judgedNotes: 0, missCount: 0, score: 0 });
  expect(panels.judgments).toMatchObject({ perfect: 0, fast: 0, slow: 0 });
  expect(panels.gauge.label).toBe('HARD');
});

it('prefers the runtime’s note count and maximum to the chart’s', () => {
  const value = frame({ runtime: { ...frame().runtime, totalNotes: 400, exScoreMax: 700 } });
  expect(resolveGameplayPanels(value).score).toMatchObject({ totalNotes: 400, maximum: 700 });
});

it('shows a placeholder title and no facts before the chart loads', () => {
  const panels = resolveGameplayPanels(frame({ chart: undefined, runtime: {} }));
  expect(panels).toMatchObject({ title: 'Preparing chart', facts: '', totalNotes: 0 });
});

describe('resolveSecondPlayerPanels', () => {
  const second: BeMusicSecondPlayerRuntime = {
    score: 100000,
    exScore: 40,
    exScoreMax: 100,
    combo: 3,
    maxCombo: 9,
    perfect: 15,
    great: 10,
    good: 2,
    bad: 1,
    poor: 2,
    gauge: 82,
    clearThreshold: 80,
    gaugeLabel: 'GROOVE',
  };
  const state = { ...frame().state, gaugeHistory: [{ progress: 0, value: 20 }], lastJudgeDeltaMs: -12 };

  it('has no panels outside a two-player play', () => {
    expect(resolveSecondPlayerPanels(second, undefined)).toBeUndefined();
  });

  it("reads the 2P player's own empty POORs and mine hits as the 1P player's", () => {
    const judgmentTotals = { notePoor: 2, emptyPoor: 5, judgedNotes: 30, comboBreaks: 3, missCount: 9 };
    const panels = resolveSecondPlayerPanels({ ...second, poor: 8, judgmentTotals }, state)!;
    expect(panels.score).toMatchObject({ judgedNotes: 30, missCount: 9 });
    expect(panels.judgments).toMatchObject({ poor: 8, emptyPoor: 5 });
  });

  it('reads the 2P figures and clears the gauge at its threshold', () => {
    const panels = resolveSecondPlayerPanels(second, state)!;
    expect(panels.score).toMatchObject({ exScore: 40, maximum: 100, totalNotes: 50, judgedNotes: 30, missCount: 3 });
    expect(panels.gauge).toMatchObject({ value: 82, cleared: true, threshold: 80, history: state.gaugeHistory });
    expect(panels.judgments).toMatchObject({ emptyPoor: 0, fast: 0, slow: 0, lastDeltaMs: -12 });
    expect(resolveSecondPlayerPanels({ ...second, gauge: 79 }, state)!.gauge.cleared).toBe(false);
    expect(resolveSecondPlayerPanels({ ...second, clearThreshold: undefined }, state)!.gauge.cleared).toBe(false);
  });
});
