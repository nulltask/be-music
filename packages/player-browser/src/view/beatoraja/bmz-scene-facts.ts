/**
 * What bmz-player's own ids read on the decide and result screens, for a beatoraja skin and for an LR2 one of its
 * dialect.
 */

import { getPlayModeLayouts } from '@be-music/chart-model';
import { countJudgedNotes, resolveMissCount } from '@be-music/player-engine/ruleset';
import {
  isAutoPlayResult,
  playResultRun,
  resolveLibraryChartPlayVariant,
  type CourseStageHistory,
  type PlayResult,
} from '@be-music/player-scene-model';
import {
  beatorajaPlannedPlayStyle,
  bmzHiSpeedOfOptions,
  bmzKeyMode,
  planBMZKeyMode,
  planBMZSessionMode,
  type BMZCourseStage,
  type BMZFacts,
} from '@be-music/skin-beatoraja/scene';
import { resolveBMZLongNoteProfile } from '../../chart/beatoraja/bmz-chart.ts';
import { resolveShownChart } from '../../chart/main-bpm.ts';
import type { DecideFrame, ResultFrame } from '../types.ts';

const PLAY_VARIANTS = ['5', '7', '9', '10', '14', '24', '48'] as const;

const longNoteProfiles = new WeakMap<DecideFrame['playChart'], number | null>();

/** Worked out once per chart, since the decide screen reads its facts on every frame; absent for one that does not resolve. */
function longNoteProfileOf(chart: DecideFrame['playChart'], chartPath: string | undefined): number | undefined {
  let profile = longNoteProfiles.get(chart);
  if (profile === undefined) {
    const resolved = resolveShownChart(chart, chartPath);
    profile = resolved !== undefined ? resolveBMZLongNoteProfile(resolved) : null;
    longNoteProfiles.set(chart, profile);
  }
  return profile ?? undefined;
}

function chartFactsOf(
  playChart: DecideFrame['playChart'] | undefined,
  chart: DecideFrame['chart'],
): Pick<BMZFacts, 'sourceKeyMode' | 'longNoteProfile'> {
  const longNoteProfile = playChart !== undefined ? longNoteProfileOf(playChart, chart.chartPath) : undefined;
  const sourceKeyMode = bmzKeyMode(resolveLibraryChartPlayVariant(chart, playChart));
  return {
    ...(sourceKeyMode !== undefined ? { sourceKeyMode } : {}),
    ...(longNoteProfile !== undefined ? { longNoteProfile } : {}),
  };
}

/** On the decide screen, of the play about to start. A course names no difficulty table. */
export function readBMZDecideFacts(
  frame: Pick<DecideFrame, 'chart' | 'playChart' | 'playOptions' | 'chartFacts' | 'judgeRuleset' | 'course' | 'replay'>,
): BMZFacts {
  const { chart, playChart, playOptions, chartFacts, judgeRuleset, replay } = frame;
  const course = frame.course !== undefined;
  const keyMode = planBMZKeyMode(
    resolveLibraryChartPlayVariant(chart, playChart),
    playOptions.battleMode,
    playOptions.sevenToNinePattern,
  );
  return {
    sessionMode: planBMZSessionMode({
      replay: replay === true,
      course,
      practice: playOptions.practice,
      autoPlay: playOptions.autoPlay,
      battle: beatorajaPlannedPlayStyle(resolveLibraryChartPlayVariant(chart), playOptions.battleMode) === 'BATTLE',
    }),
    ...(!course && chartFacts?.tableLevels !== undefined ? { tableLevels: chartFacts.tableLevels } : {}),
    ...chartFactsOf(playChart, chart),
    ...(keyMode !== undefined ? { keyMode } : {}),
    ...(judgeRuleset !== undefined ? { judgeRuleset } : {}),
    longNotes: playOptions,
    hiSpeed: bmzHiSpeedOfOptions(playOptions),
    firstPlay: chartFacts !== undefined && chartFacts.record === undefined,
  };
}

/** The keys a result's play was judged on: as its replay recorded them, else as its options say. */
function resultKeyMode({ chart, replay, playOptions, secondPlayer }: PlayResult): number | undefined {
  if (replay !== undefined) {
    const { laneMode } = replay.chart;
    const recorded = PLAY_VARIANTS.find((variant) =>
      getPlayModeLayouts(variant).some(({ label }) => label === laneMode),
    );
    if (recorded !== undefined) return bmzKeyMode(recorded);
  }
  return planBMZKeyMode(
    resolveLibraryChartPlayVariant(chart),
    secondPlayer !== undefined ? 'TWO-PLAYER' : (replay?.play.battle?.mode ?? playOptions?.battleMode),
    playOptions?.sevenToNinePattern,
  );
}

/** A course stage's figures, from its outcome, else from the ends of its graphs; none for a stage never reached. */
function courseStageOf({ stageOutcome, gaugeHistory, scoreHistory }: CourseStageHistory): BMZCourseStage {
  if (stageOutcome === undefined) {
    const exScore = scoreHistory.at(-1)?.exScore;
    const gauge = gaugeHistory.at(-1)?.value;
    return { ...(exScore !== undefined ? { exScore } : {}), ...(gauge !== undefined ? { gauge } : {}) };
  }
  const { judge, exScore, noteCount, playedNoteCount = noteCount, minePoor, judgedNotes } = stageOutcome;
  const judged = countJudgedNotes({ ...judge, perfect: judge.pgreat, minePoor, judgedNotes });
  const gauge = gaugeHistory.at(-1)?.value;
  return {
    exScore,
    notes: noteCount,
    missCount: resolveMissCount(judge, Math.max(0, playedNoteCount - judged)),
    ...(gauge !== undefined ? { gauge } : {}),
  };
}

/**
 * On the result screen, of the play it shows. A PRACTICE never reaches one: `practice` tells of a play that was sought.
 * Only a single play's result names the chart's difficulty tables, not that of a course or of a stage.
 */
export function readBMZResultFacts(
  result: PlayResult,
  { playChart, chartFacts, previousBest }: Pick<ResultFrame, 'playChart' | 'chartFacts' | 'previousBest'>,
): BMZFacts {
  const { playOptions, replay, judgeRuleset, courseRun, fromReplay, secondPlayer } = result;
  const course = playResultRun(result) !== 'single' || result.course !== undefined || courseRun !== undefined;
  const keyMode = resultKeyMode(result);
  const knowsRecord = chartFacts !== undefined || courseRun !== undefined;
  const stages = courseRun?.stageHistories;
  return {
    sessionMode: planBMZSessionMode({
      replay: fromReplay === true,
      course,
      autoPlay: isAutoPlayResult(result),
      battle: secondPlayer !== undefined,
    }),
    ...(!course && chartFacts?.tableLevels !== undefined ? { tableLevels: chartFacts.tableLevels } : {}),
    ...chartFactsOf(playChart, result.chart),
    ...(keyMode !== undefined ? { keyMode } : {}),
    ...(judgeRuleset !== undefined ? { judgeRuleset } : {}),
    ...(playOptions !== undefined
      ? {
          longNotes: {
            longNoteMode: playOptions.longNoteMode,
            longNoteOverride:
              replay !== undefined ? (replay.play.longNoteOverride ?? 'AUTO') : playOptions.longNoteOverride,
          },
          hiSpeed: bmzHiSpeedOfOptions(playOptions),
        }
      : {}),
    score: result.score,
    firstPlay: knowsRecord && (previousBest ?? chartFacts?.record) === undefined,
    ...(stages !== undefined ? { courseStages: stages.map(courseStageOf) } : {}),
  };
}
