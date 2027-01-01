/**
 * The record consequence of a play before it is played: the options picked, classified by the classifier a finished
 * play goes through ({@link classifyReplayAssists}). Some findings depend on the chart (a BPM GUIDE on a chart whose BPM
 * changes, a REMOVE modifier that removed something, a 2P option on a chart with a 2P side), and the chart is not
 * prepared yet, so the plan is classified twice: once as if no chart-dependent case arises and once as if every one
 * does. A finding only in the second is conditional.
 */
import { withoutUndefined } from '@be-music/shared-utils/core';
import type { EffectiveBattleMode } from '../core/battle-mode.ts';
import type { LongNoteModifier } from '../core/long-note-modifier.ts';
import type { LongNoteOverride } from '../core/long-note-override.ts';
import type { LR2ManiaChartRates } from '../core/lr2-mania-chart.ts';
import type { MineModifier } from '../core/mine-modifier.ts';
import type { ScrollModifier } from '../core/scroll-modifier.ts';
import type { ReplayPlay } from '../replay/format.ts';
import type { RulesetId } from '../ruleset/definitions.ts';
import {
  classifyReplayAssists,
  resolveRecordPolicy,
  type AssistChart,
  type AssistFinding,
  type AssistPlay,
  type AssistReplay,
  type RecordPolicy,
} from './assist-policy.ts';

/**
 * The options a play is about to start with. The ones a replay records as they are picked have its fields
 * (`BeMusicReplay.play`). Of the ones that change the chart, the plan holds only which is on: what they change is not
 * known yet. `playerChartPlayOptions` holds the player's picks; a NOTES COPY counts only on a chart it copies.
 */
export interface PlannedPlay extends Partial<
  Pick<ReplayPlay, 'anyKey' | 'customJudge' | 'view' | 'randomLane' | 'playerChartPlayOptions'>
> {
  readonly judgeRuleset?: RulesetId;
  readonly autoScratch?: Readonly<Partial<ReplayPlay['autoScratch']>>;
  /** beatoraja's PRACTICE, which records no replay. */
  readonly practice?: boolean;
  readonly battleMode?: EffectiveBattleMode;
  readonly lr2Mania?: LR2ManiaChartRates;
  readonly lr2ExtraMode?: boolean;
  readonly mineModifier?: MineModifier;
  readonly scrollModifier?: ScrollModifier;
  readonly longNoteModifier?: LongNoteModifier;
  readonly longNoteOverride?: LongNoteOverride;
  /** An option that adds notes to the chart is on (beatoraja's extra note depth). */
  readonly extraNotes?: boolean;
  /** A 7-to-9 pattern is on. */
  readonly sevenToNine?: boolean;
}

/** What a planned play does to its record: for certain, and at most. */
export interface PlannedRecordPolicy {
  /** The findings that hold on any chart. */
  readonly findings: readonly AssistFinding[];
  /** The findings that hold only on a chart the option changes something on. */
  readonly conditionalFindings: readonly AssistFinding[];
  /** The policy of the certain findings: what the play does to its record on a chart no conditional finding holds on. */
  readonly policy: RecordPolicy;
  /** The policy with every conditional finding holding; equal to `policy` when there is none. */
  readonly conditionalPolicy: RecordPolicy;
}

/**
 * A chart on which every chart-dependent finding holds: a 2P side, notes each long-note option changed and a changing
 * BPM.
 */
const EVERY_CASE_CHART: AssistChart = {
  notes: [
    { channel: '21', timeUs: 0, generatedLongNote: true, lnMode: 2 },
    { channel: '21', timeUs: 0, tailRemoved: true },
    { channel: '21', timeUs: 0, lnMode: 2, sourceLNMode: 1 },
  ],
  bpmRange: { min: 1, max: 2 },
};

/** A chart on which none does: no 2P side, no generated note, one BPM. */
const NO_CASE_CHART: AssistChart = { notes: [], bpmRange: { min: 1, max: 1 } };

/** The player's picks as a play would run them: a NOTES COPY takes effect only on a 5 / 7 KEY chart outside a course. */
function plannedPlayerOptions(
  player: NonNullable<PlannedPlay['playerChartPlayOptions']>,
  everyCase: boolean,
): NonNullable<PlannedPlay['playerChartPlayOptions']> {
  if (everyCase || (player.notes !== 'COPY' && player.notes !== 'DBLCOPY')) return player;
  // Elsewhere COPY does nothing and DBLCOPY keeps its DOUBLE.
  const { notes, ...others } = player;
  return notes === 'DBLCOPY' ? { ...others, notes: 'DOUBLE' } : others;
}

/**
 * The plan as the replay of a play that changed its chart, or not. A fact the classifier learns to read does not compile
 * until the plan says what it is.
 */
function planAsReplay(plan: PlannedPlay, everyCase: boolean): AssistReplay {
  const { mineModifier = 'OFF', scrollModifier = 'OFF', longNoteModifier = 'OFF', longNoteOverride = 'AUTO' } = plan;
  const { battleMode = 'OFF', lr2Mania } = plan;
  const play = withoutUndefined<AssistPlay>({
    rules: { ruleset: plan.judgeRuleset ?? 'lr2' },
    autoScratch: { p1: plan.autoScratch?.p1 === true, p2: plan.autoScratch?.p2 === true },
    anyKey: plan.anyKey,
    // A debug override, which no plan is shown for.
    judgeWindowOverrideMs: undefined,
    customJudge: plan.customJudge,
    view: plan.view,
    viewChanges: undefined,
    randomLane: plan.randomLane,
    playerChartPlayOptions: plan.playerChartPlayOptions && plannedPlayerOptions(plan.playerChartPlayOptions, everyCase),
    battle: battleMode === 'OFF' ? undefined : { mode: battleMode },
    lr2Mania: lr2Mania && { addNotes: 0, loudness: 0, addLongNotes: 0, addMines: 0, ...lr2Mania },
    lr2Extra: plan.lr2ExtraMode === true ? {} : undefined,
    mines:
      mineModifier === 'OFF'
        ? undefined
        : mineModifier === 'REMOVE'
          ? { modifier: mineModifier, removed: everyCase ? 1 : 0 }
          : { modifier: mineModifier },
    scroll:
      scrollModifier === 'OFF'
        ? undefined
        : scrollModifier === 'REMOVE'
          ? { modifier: scrollModifier, changed: everyCase }
          : { modifier: scrollModifier },
    longNotes: longNoteModifier === 'OFF' ? undefined : { modifier: longNoteModifier },
    longNoteOverride: longNoteOverride === 'AUTO' ? undefined : longNoteOverride,
    extraNotes: { changed: plan.extraNotes === true && everyCase },
    sevenToNine: { applied: plan.sevenToNine === true && everyCase },
  });
  return { play, chart: everyCase ? EVERY_CASE_CHART : NO_CASE_CHART };
}

/** PRACTICE is beatoraja's mode, offered under every ruleset (#933); it saves nothing whatever the ruleset. */
const PRACTICE_FINDING: AssistFinding = { option: 'practice', source: 'beatoraja', assistClass: 'no-save' };

/** The assist findings of a planned play: the certain ones, and the ones that depend on the chart. */
export function classifyPlannedAssists(
  plan: PlannedPlay,
): Pick<PlannedRecordPolicy, 'findings' | 'conditionalFindings'> {
  const findings = classifyReplayAssists(planAsReplay(plan, false));
  if (plan.practice === true) findings.push(PRACTICE_FINDING);
  const every = classifyReplayAssists(planAsReplay(plan, true));
  return {
    findings,
    conditionalFindings: every.filter((finding) => !findings.some((known) => known.option === finding.option)),
  };
}

/**
 * What a planned play does to its record under `ruleset` (the plan's judge ruleset by default), from the resolver a
 * finished play's record goes through ({@link resolveRecordPolicy}).
 */
export function resolvePlannedRecordPolicy(plan: PlannedPlay, ruleset?: RulesetId): PlannedRecordPolicy {
  const judged = ruleset ?? plan.judgeRuleset ?? 'lr2';
  const { findings, conditionalFindings } = classifyPlannedAssists(plan);
  return {
    findings,
    conditionalFindings,
    policy: resolveRecordPolicy(findings, judged),
    conditionalPolicy: resolveRecordPolicy([...findings, ...conditionalFindings], judged),
  };
}
