import { clamp } from '@be-music/shared-utils/core';
import { resolveLibraryChartDifficultyValue, type CourseView, type LibraryChart } from '@be-music/player-scene-model';
import { BEATORAJA_NUM, BEATORAJA_OP } from '../runtime-ids.ts';
import { beatorajaDifficultyOps, resolveBeatorajaChartOps } from './chart-ops.ts';
import { resolveBeatorajaCourseStageOps } from './course.ts';
import type { BeatorajaChartFacts } from './inputs.ts';
import { beatorajaVolumeRate } from './rates.ts';
import { resolveBeatorajaConstantOps } from './play-ops.ts';
import { resolveBeatorajaScreenOps, type BeatorajaScreenOpInput } from './screen-ops.ts';
import { beatorajaUnplayedNumber } from './score.ts';
import {
  beatorajaPlayConfigNumber,
  beatorajaScreenNumber,
  type BeatorajaPlayConfigOptions,
  type BeatorajaScreenNumberInput,
} from './screen-numbers.ts';
import { beatorajaSongNumber } from './song-numbers.ts';

/** What the decide screen's skin reads: the chart about to be played, and how far the play behind it has loaded. */
export interface BeatorajaDecideInput extends BeatorajaScreenNumberInput, BeatorajaScreenOpInput {
  readonly chart: Pick<LibraryChart, 'playLevel' | 'bpm' | 'chart'> & Partial<Pick<LibraryChart, 'totalNotes'>>;
  /** What the screen reads of the chart beyond its library entry; only its difficulty lights ops without them. */
  readonly facts?: BeatorajaChartFacts;
  /**
   * The BPM the most judged notes of the chart as the play will play it sit at (beatoraja's MAINBPM,
   * `resolveChartMainBPM` of `@be-music/chart-model`, the rule the play reads); the facts' or the listed BPM when 0 or
   * absent.
   */
  readonly mainBPM?: number;
  /** The course and the stage about to be played, for a course stage. */
  readonly course?: CourseView;
  /** How far the play behind the screen has loaded, 0..1. */
  readonly progress: number;
  /** Whether the play will show its BGA; neither BGA op is lit when absent. */
  readonly bga?: boolean;
  /** The play options the hi-speed, note display time and judge timing numbers show. */
  readonly playConfig?: BeatorajaPlayConfigOptions;
}

function clampUnit(value: number): number {
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

/**
 * The ops the decide screen lights: every screen's ({@link resolveBeatorajaScreenOps}), the chart's ({@link
 * resolveBeatorajaChartOps}; only its difficulty without facts), the course stage's ({@link
 * resolveBeatorajaCourseStageOps}), the BGA's, CONSTANT's, and `NOW_LOADING` while the play loads, then `LOADED` (the
 * loading bar shows on the one, a "press to continue" prompt on the other). beatoraja loads on the play screen and lights
 * those two there alone; Be-Music's decide screen covers the load, so it lights them too.
 */
export function resolveBeatorajaDecideOps(input: BeatorajaDecideInput): number[] {
  return [
    ...resolveBeatorajaScreenOps(input),
    ...resolveBeatorajaConstantOps(input.playConfig?.visualConstant),
    ...(input.facts !== undefined
      ? resolveBeatorajaChartOps(input.facts)
      : beatorajaDifficultyOps(resolveLibraryChartDifficultyValue(input.chart))),
    ...(input.course !== undefined ? resolveBeatorajaCourseStageOps(input.course) : []),
    ...(input.bga !== undefined ? [input.bga ? BEATORAJA_OP.BGA_ON : BEATORAJA_OP.BGA_OFF] : []),
    clampUnit(input.progress) < 1 ? BEATORAJA_OP.NOW_LOADING : BEATORAJA_OP.LOADED,
  ];
}

/**
 * The decide screen's number (`value[].ref`), `undefined` to hide it: the chart's BPMs, `#PLAYLEVEL`, `#TOTAL`, length,
 * note kinds and densities ({@link beatorajaSongNumber}) and its notes (74, 106), the hi-speed, note display time and judge
 * timing (10, 12, 310-313), the clock and volumes ({@link beatorajaScreenNumber}) and the loading progress in whole
 * percent (165). There is no score, combo or gauge before the play: those hide, and the counts beatoraja reads 0
 * without a score read 0 ({@link beatorajaUnplayedNumber}).
 */
export function resolveBeatorajaDecideNumber(id: number, input: BeatorajaDecideInput): number | undefined {
  switch (id) {
    case BEATORAJA_NUM.LOADING_PROGRESS:
      return Math.trunc(clampUnit(input.progress) * 100);
    case BEATORAJA_NUM.TOTALNOTES:
    case BEATORAJA_NUM.TOTALNOTES_LIVE:
      return input.chart.totalNotes;
    default:
      return (
        beatorajaSongNumber(id, {
          playLevel: input.chart.playLevel,
          ...(input.chart.bpm !== undefined ? { bpm: input.chart.bpm } : {}),
          ...(input.mainBPM !== undefined ? { mainBPM: input.mainBPM } : {}),
          ...(input.facts !== undefined ? { facts: input.facts } : {}),
        }) ??
        beatorajaPlayConfigNumber(id, input.playConfig ?? {}) ??
        beatorajaScreenNumber(id, input) ??
        beatorajaUnplayedNumber(id)
      );
  }
}

/**
 * The decide screen's bar graph or slider as a fill ratio: the loading progress (102) and the volumes (17-19), else
 * `undefined`.
 */
export function resolveBeatorajaDecideGraphValue(type: number, input: BeatorajaDecideInput): number | undefined {
  return type === 102 ? clampUnit(input.progress) : beatorajaVolumeRate(type, input.volumes);
}
