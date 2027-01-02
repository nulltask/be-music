import {
  resolveRuntimeJudgmentTotals,
  type BeMusicDOMGameplayFrame,
  type BeMusicSecondPlayerRuntime,
} from '@be-music/player-skin-sdk';
import type { BeMusicGaugeData, BeMusicJudgmentData, BeMusicScoreData } from './models.ts';

/** The panel data and chart facts a gameplay frame shows, shared by the gameplay HUDs. */
export interface BeMusicGameplayPanels {
  readonly score: BeMusicScoreData;
  readonly gauge: BeMusicGaugeData;
  readonly judgments: BeMusicJudgmentData;
  /** The judgments that broke the combo: the BADs and the notes missed, not the empty POORs or mine hits. */
  readonly comboBreaks: number;
  /** The title with its subtitle. */
  readonly title: string;
  /** Genre, key mode and level, joined. */
  readonly facts: string;
  readonly totalNotes: number;
  /** Chart seconds played so far, within the chart. */
  readonly seconds: number;
}

/** Reads the score, gauge and judgment panels and the chart facts out of a gameplay frame. */
export function resolveGameplayPanels(
  frame: BeMusicDOMGameplayFrame,
  { includeGenre = true }: { includeGenre?: boolean } = {},
): BeMusicGameplayPanels {
  const { state: s, runtime: r, chart } = frame;
  const total = r.totalNotes ?? chart?.totalNotes ?? 0;
  const { judgedNotes, comboBreaks, missCount } = resolveRuntimeJudgmentTotals(r, frame.emptyPoor);
  return {
    score: {
      exScore: s.exScore,
      maximum: r.exScoreMax ?? total * 2,
      combo: s.combo,
      maxCombo: s.maxCombo,
      rank: r.rank,
      score: r.score ?? 0,
      totalNotes: total,
      judgedNotes,
      missCount,
      courseCombo: s.courseCombo,
    },
    gauge: {
      value: s.gauge,
      label: r.gaugeLabel ?? s.gaugeType,
      cleared: s.cleared,
      threshold: r.clearThreshold,
      survival: r.gaugeSurvival,
      history: s.gaugeHistory,
    },
    judgments: {
      perfect: r.perfect ?? 0,
      great: r.great ?? 0,
      good: r.good ?? 0,
      bad: r.bad ?? 0,
      poor: r.poor ?? 0,
      emptyPoor: frame.emptyPoor,
      fast: r.fast ?? 0,
      slow: r.slow ?? 0,
      earlyLate: s.earlyLate,
      lastJudge: r.lastJudge,
      lastDeltaMs: s.lastJudgeDeltaMs,
    },
    comboBreaks,
    title: [chart?.title ?? 'Preparing chart', chart?.subtitle].filter(Boolean).join(' '),
    facts: [
      includeGenre ? chart?.genre : undefined,
      r.playVariant?.startsWith('generic-')
        ? `${r.playVariant.slice(8)} KEY GENERIC`
        : r.playVariant
          ? `${r.playVariant} KEY`
          : undefined,
      chart?.playLevel !== undefined ? `Lv. ${chart.playLevel}` : undefined,
    ]
      .filter(Boolean)
      .join(' · '),
    totalNotes: total,
    seconds: Math.max(0, Math.min(s.totalSeconds, frame.seconds)),
  };
}

/** The 2P player's score, gauge and judgment panels in a two-player play (LR2 BATTLE). */
export function resolveSecondPlayerPanels(
  second: BeMusicSecondPlayerRuntime,
  state: BeMusicDOMGameplayFrame['state2P'],
): Pick<BeMusicGameplayPanels, 'score' | 'gauge' | 'judgments'> | undefined {
  if (state === undefined) return undefined;
  const total = second.exScoreMax / 2;
  const { judgedNotes, missCount, emptyPoor } = resolveRuntimeJudgmentTotals(second);
  return {
    score: {
      exScore: second.exScore,
      maximum: second.exScoreMax,
      combo: second.combo,
      maxCombo: second.maxCombo,
      rank: second.rank,
      score: second.score,
      totalNotes: total,
      judgedNotes,
      missCount,
    },
    gauge: {
      value: second.gauge,
      label: second.gaugeLabel,
      cleared: second.clearThreshold !== undefined && second.gauge >= second.clearThreshold,
      threshold: second.clearThreshold,
      survival: second.gaugeSurvival,
      history: state.gaugeHistory,
    },
    judgments: {
      perfect: second.perfect,
      great: second.great,
      good: second.good,
      bad: second.bad,
      poor: second.poor,
      emptyPoor,
      fast: 0,
      slow: 0,
      earlyLate: state.earlyLate,
      lastDeltaMs: state.lastJudgeDeltaMs,
    },
  };
}
