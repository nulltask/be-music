import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import { BEATORAJA_NUM } from '../runtime-ids.ts';
import { resolveBeatorajaComparisonNumber, resolveBeatorajaScoreRateValue } from './comparison.ts';
import { beatorajaNoteKindNumber } from './note-kinds.ts';
import { BEATORAJA_CLEAR_INDICES } from './option-index.ts';
import { beatorajaVolumeRate } from './rates.ts';
import { beatorajaScoreRate, beatorajaUnplayedNumber } from './score.ts';
import { beatorajaPlayConfigNumber, beatorajaScreenNumber } from './screen-numbers.ts';
import {
  beatorajaJudgeRankNumber,
  beatorajaPlayLevelNumber,
  beatorajaSongLength,
  isBeatorajaLevelNumber,
} from './song-numbers.ts';
import { beatorajaSelectNotes, beatorajaSelectScore } from './select-record.ts';
import type { BeatorajaSelectInput } from './select.ts';

/**
 * The best record's numbers of the focused chart or course (`MusicSelector.getScoreDataProperty`), `undefined` for one
 * that hides and for another id: its EX score (71, 101, 171), the maximum (72) and rates (102 / 103, 115 / 116,
 * 155 / 156), its max combo (75, 105, 174), its miss count (76, 177), its play count (77), and the best EX score, its
 * rate and the points to the next rank (150-154, 170, 172, 183 / 184). No record keeps the displayed score (100) or the
 * judgment counts (110-114, 410-427), so they hide on one; a bar never played reads 0 on them
 * ({@link beatorajaUnplayedNumber}).
 */
function recordNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  const { record } = input;
  if (record === undefined) return beatorajaUnplayedNumber(id);
  const score = beatorajaSelectScore(input);
  switch (id) {
    case BEATORAJA_NUM.BEST_SCORE:
    case BEATORAJA_NUM.SCORE2:
    case BEATORAJA_NUM.SCORE3:
      return record.exScore;
    case BEATORAJA_NUM.BEST_MAXSCORE:
      return score !== undefined ? score.total * 2 : undefined;
    case BEATORAJA_NUM.BEST_MAXCOMBO:
    case BEATORAJA_NUM.MAXCOMBO_LIVE:
    case BEATORAJA_NUM.MAXCOMBO3:
      return record.maxCombo;
    case BEATORAJA_NUM.BEST_MISSCOUNT:
    case BEATORAJA_NUM.MISSCOUNT2:
      return record.missCount;
    case BEATORAJA_NUM.PLAYCOUNT:
      return record.playCount;
    case BEATORAJA_NUM.SCORE_RATE:
    case BEATORAJA_NUM.TOTAL_RATE:
    case BEATORAJA_NUM.SCORE_RATE2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).whole : undefined;
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT:
    case BEATORAJA_NUM.TOTAL_RATE_AFTERDOT:
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).afterDot : undefined;
    default:
      return score !== undefined
        ? resolveBeatorajaComparisonNumber(id, score, score.total, { bestEXScore: score.exScore })
        : undefined;
  }
}

/** The focused folder's lamp counts (320 NO PLAY … 330 MAX) and its charts (300, their sum); `undefined` off a folder. */
function folderNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  if (input.focused?.kind !== 'folder') return undefined;
  const lamps = input.folderLamps?.lamps;
  if (id === BEATORAJA_NUM.FOLDER_TOTALSONGS) {
    return input.folderLamps !== undefined ? input.folderLamps.playable : input.focused.folder.charts.length;
  }
  const lamp = CLEAR_LAMPS.find((name) => BEATORAJA_CLEAR_INDICES[name] === id - BEATORAJA_NUM.FOLDER_NOPLAY);
  return lamp !== undefined ? lamps?.[lamp] : undefined;
}

/**
 * The select screen's number for the bar under the cursor, `undefined` to hide it. On any bar: the clock and the
 * volumes ({@link beatorajaScreenNumber}), the hi-speed, note display time and judge timing (10-12, 310-313, 317) and
 * the play time, 0 (161 / 162). On a folder bar: its chart count and lamps (300, 320-330). On a chart bar: its `#TOTAL`
 * (368), note kinds and densities (350-353, 360-365), BPMs, `#PLAYLEVEL` (96, 45-49), judge rank (400) and length (1163
 * / 1164). On a chart or course bar: its notes (74, 106) and its best record ({@link recordNumber}).
 *
 * The main BPM (92) is the one a play shows ({@link BeatorajaChartFacts.mainBPM}), not the header BPM. Decimals are
 * dropped, as beatoraja's `(int)` drops them.
 */
export function resolveBeatorajaSelectNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  const entry = input.focused;
  if (id === BEATORAJA_NUM.JUDGETIMING) return input.judgeTiming;
  if (id === BEATORAJA_NUM.PLAYTIME_MINUTE || id === BEATORAJA_NUM.PLAYTIME_SECOND) return 0;
  if (id === BEATORAJA_NUM.FOLDER_TOTALSONGS || (id >= BEATORAJA_NUM.FOLDER_NOPLAY && id <= BEATORAJA_NUM.FOLDER_MAX)) {
    return folderNumber(id, input);
  }
  const shared = beatorajaScreenNumber(id, input) ?? beatorajaPlayConfigNumber(id, input.playConfig ?? {});
  if (shared !== undefined) return shared;
  if (id === BEATORAJA_NUM.TOTALNOTES || id === BEATORAJA_NUM.TOTALNOTES_LIVE) return beatorajaSelectNotes(input);
  return (entry?.kind === 'chart' ? chartNumber(id, input) : undefined) ?? recordNumber(id, input);
}

/** A chart bar's own numbers; `undefined` for another id, or for one the chart does not say. */
function chartNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  if (input.focused?.kind !== 'chart') return undefined;
  const chartEntry = input.focused.chart;
  const chart = input.chart;
  const catalog = chartEntry.catalogStats;
  const whole = (bpm: number | undefined): number | undefined => (bpm !== undefined ? Math.trunc(bpm) : undefined);
  if (isBeatorajaLevelNumber(id)) return beatorajaPlayLevelNumber(chartEntry.playLevel);
  switch (id) {
    case BEATORAJA_NUM.JUDGERANK:
      return chart !== undefined ? beatorajaJudgeRankNumber(chart.judgeRank) : undefined;
    case BEATORAJA_NUM.BMS_TOTAL:
      return chart?.total !== undefined && Number.isFinite(chart.total) ? Math.floor(chart.total) : undefined;
    case BEATORAJA_NUM.MAINBPM:
      return whole(
        catalog !== undefined
          ? catalog.bpm?.initial
          : chart?.mainBPM !== undefined && chart.mainBPM > 0
            ? chart.mainBPM
            : chartEntry.bpm,
      );
    case BEATORAJA_NUM.NOWBPM:
      return whole(catalog === undefined ? chartEntry.bpm : catalog.bpm?.initial);
    case BEATORAJA_NUM.MAXBPM:
      return whole(catalog === undefined ? chart?.bpmRange?.max : catalog.bpm?.max);
    case BEATORAJA_NUM.MINBPM:
      return whole(catalog === undefined ? chart?.bpmRange?.min : catalog.bpm?.min);
    case BEATORAJA_NUM.SONGLENGTH_MINUTE:
    case BEATORAJA_NUM.SONGLENGTH_SECOND:
      return beatorajaSongLength(
        id,
        catalog === undefined
          ? chart?.lengthSeconds
          : catalog.durationMs !== undefined
            ? catalog.durationMs / 1000
            : undefined,
      );
    default:
      return chart !== undefined ? beatorajaNoteKindNumber(id, chart) : undefined;
  }
}

/** The highest `#PLAYLEVEL` a level bar fills at, per play variant (`FloatPropertyFactory.getLevelRate`). */
const MAX_LEVELS: Readonly<Record<string, number>> = {
  '5': 9,
  '10': 9,
  '7': 12,
  '14': 12,
  '9': 50,
  '24': 10,
  '48': 10,
};

/** The level bars: 103 any difficulty, 105 BEGINNER … 109 INSANE its own only. */
function levelRate(type: number, input: BeatorajaSelectInput): number {
  if (input.focused?.kind !== 'chart') return 0;
  const difficulty = type === 103 ? undefined : type - 104;
  if (difficulty !== undefined && input.chart?.difficulty !== difficulty) return 0;
  const maximum = MAX_LEVELS[input.chart?.playVariant ?? ''];
  return maximum !== undefined ? (beatorajaPlayLevelNumber(input.focused.chart.playLevel) ?? 0) / maximum : 0;
}

/**
 * The select screen's bar graph or slider (`graph[].type`, `slider[].type`) as a rate (`FloatPropertyFactory.RateType`,
 * which both read), or `undefined` for a type the screen does not have: the place in the list (1), the volumes (17-19),
 * the level (103, 105-109), and the best record's rate (110-113, 147), combo (145) and judgments (140-144, 0: no record
 * keeps them). There is no target here (114 / 115 read 0). A bar never played reads 1 on 110 / 111, as beatoraja rates
 * a missing score, and 0 on the others.
 */
export function resolveBeatorajaSelectGraphValue(type: number, input: BeatorajaSelectInput): number | undefined {
  if (type === 1) {
    const { index, count } = input.position ?? { index: 0, count: 0 };
    return count > 0 ? index / count : 0;
  }
  if (type === 103 || (type >= 105 && type <= 109)) return levelRate(type, input);
  if (type >= 140 && type <= 144) return 0;
  const score = beatorajaSelectScore(input);
  if (type === 145) {
    const notes = beatorajaSelectNotes(input) ?? 0;
    return notes > 0 ? (input.record?.maxCombo ?? 0) / notes : 0;
  }
  return (
    beatorajaVolumeRate(type, input.volumes) ??
    resolveBeatorajaScoreRateValue(
      type,
      score,
      score?.total ?? 0,
      score !== undefined ? { bestEXScore: score.exScore } : {},
    )
  );
}

/**
 * The sliders of the other screens, which rest at 0 here instead of hiding: the lane covers (4 / 5), the play's
 * progress (6), the skin select's place (7), the place in a ranking (8), of which there is none, and the loading (101 /
 * 102).
 */
const RESTING_SLIDERS: ReadonlySet<number> = new Set([4, 5, 6, 7, 8, 101, 102]);

/**
 * The select screen's slider positions: a graph's value of the same type ({@link resolveBeatorajaSelectGraphValue}), or
 * 0 for what another screen moves.
 */
export function resolveBeatorajaSelectSliderValue(type: number, input: BeatorajaSelectInput): number | undefined {
  return resolveBeatorajaSelectGraphValue(type, input) ?? (RESTING_SLIDERS.has(type) ? 0 : undefined);
}
