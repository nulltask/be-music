import { CLEAR_LAMPS } from '@be-music/player-engine/ruleset';
import { BEATORAJA_NUM } from '../runtime-ids.ts';
import {
  resolveBeatorajaComparisonNumber,
  resolveBeatorajaScoreRateValue,
  type BeatorajaComparedScore,
} from './comparison.ts';
import type { BeatorajaComparison } from './inputs.ts';
import { beatorajaNoteKindNumber } from './note-kinds.ts';
import { BEATORAJA_CLEAR_INDICES } from './option-index.ts';
import { beatorajaRankingNumber } from './ranking.ts';
import { beatorajaJudgeRate, beatorajaVolumeRate } from './rates.ts';
import { beatorajaScoreRate, beatorajaUnplayedNumber, resolveBeatorajaScoreNumber } from './score.ts';
import { beatorajaPlayConfigNumber, beatorajaScreenNumber } from './screen-numbers.ts';
import {
  beatorajaJudgeRankNumber,
  beatorajaPlayLevelNumber,
  beatorajaSongLength,
  isBeatorajaLevelNumber,
} from './song-numbers.ts';
import { beatorajaRecordScore, beatorajaSelectNotes, beatorajaSelectScore } from './select-record.ts';
import type { BeatorajaSelectInput } from './select.ts';

/**
 * The best record's numbers of the focused chart or course (`MusicSelector.getScoreDataProperty`), `undefined` for one
 * that hides and for another id: its EX score (71, 101, 171), the maximum (72) and rates (102 / 103, 115 / 116,
 * 155 / 156), its max combo (75, 105, 174), its miss count (76, 177), how often it was played, cleared and failed
 * (77-79), and the best EX score, its rate and the points to the next rank (150-154, 170, 172, 183 / 184); when it was
 * last played (243-249); and of the play with the best EX score the displayed score (100) and the judgments (80-89,
 * 110-114, 410-427). A bar never played reads 0 on the last ({@link beatorajaUnplayedNumber}).
 *
 * beatoraja counts every play that did not clear as failed. A record from before Be-Music counted the clears says only
 * how many plays failed since, and that is what 79 reads; one that never counted them hides 78 and 79, and one from
 * before the judgments were kept hides those.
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
    case BEATORAJA_NUM.CLEARCOUNT:
      return record.clearCount ?? (record.failCount !== undefined ? 0 : undefined);
    case BEATORAJA_NUM.FAILCOUNT:
      return record.failCount ?? (record.clearCount !== undefined ? 0 : undefined);
    case BEATORAJA_NUM.LASTPLAY_TIMESTAMP:
      return record.lastPlayedAtMs !== undefined ? Math.floor(record.lastPlayedAtMs / 1000) : undefined;
    case BEATORAJA_NUM.LASTPLAY_YEAR:
      return input.lastPlayed?.year;
    case BEATORAJA_NUM.LASTPLAY_MONTH:
      return input.lastPlayed?.month;
    case BEATORAJA_NUM.LASTPLAY_DAY:
      return input.lastPlayed?.day;
    case BEATORAJA_NUM.LASTPLAY_HOUR:
      return input.lastPlayed?.hour;
    case BEATORAJA_NUM.LASTPLAY_MINUTE:
      return input.lastPlayed?.minute;
    case BEATORAJA_NUM.LASTPLAY_SECOND:
      return input.lastPlayed?.second;
    case BEATORAJA_NUM.SCORE_RATE:
    case BEATORAJA_NUM.TOTAL_RATE:
    case BEATORAJA_NUM.SCORE_RATE2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).whole : undefined;
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT:
    case BEATORAJA_NUM.TOTAL_RATE_AFTERDOT:
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).afterDot : undefined;
    default:
      return (
        judgmentNumber(id, input) ??
        (score !== undefined
          ? resolveBeatorajaComparisonNumber(id, score, score.total, { bestEXScore: score.exScore })
          : undefined)
      );
  }
}

/** The numbers of the record's best play that need its judgments; `undefined` for another id or without them. */
function judgmentNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  const { record } = input;
  if (id === BEATORAJA_NUM.POINT) return record?.score;
  const isCount =
    (id >= BEATORAJA_NUM.BEST_PERFECT && id <= BEATORAJA_NUM.POOR_RATE) ||
    (id >= BEATORAJA_NUM.PERFECT && id <= BEATORAJA_NUM.POOR) ||
    (id >= BEATORAJA_NUM.EARLY_PERFECT && id <= BEATORAJA_NUM.BAD_PLUS_POOR_PLUS_MISS);
  const score = beatorajaRecordScore(input);
  if (!isCount || score === undefined) return undefined;
  const { earlyLate } = record!;
  return resolveBeatorajaScoreNumber(id, {
    score,
    combo: 0,
    maxCombo: record!.maxCombo ?? 0,
    ...(earlyLate !== undefined ? { earlyLate } : {}),
  });
}

/** The numbers and rates that compare with the rival on select, as they do with the target on a play. */
const RIVAL_NUMBERS: ReadonlySet<number> = new Set([
  BEATORAJA_NUM.TARGET_SCORE,
  BEATORAJA_NUM.TARGET_SCORE2,
  BEATORAJA_NUM.RIVAL_SCORE,
  BEATORAJA_NUM.TARGET_SCORE_RATE,
  BEATORAJA_NUM.TARGET_SCORE_RATE_AFTERDOT,
  BEATORAJA_NUM.TARGET_TOTAL_RATE,
  BEATORAJA_NUM.TARGET_TOTAL_RATE_AFTERDOT,
  BEATORAJA_NUM.TARGET_SCORE_RATE2,
  BEATORAJA_NUM.TARGET_SCORE_RATE_AFTERDOT2,
  BEATORAJA_NUM.DIFF_EXSCORE,
  BEATORAJA_NUM.DIFF_EXSCORE2,
  BEATORAJA_NUM.DIFF_TARGETSCORE,
]);

/**
 * The focused bar's best score against the rival's; without a rival, no comparison. A bar the player never played has
 * no share of the rival's score yet, as beatoraja takes the share from the player's own notes, so the difference is 0.
 */
function rivalComparison(
  input: BeatorajaSelectInput,
): { readonly score: BeatorajaComparedScore; readonly comparison: BeatorajaComparison } | undefined {
  const rival = input.ranking?.rival;
  if (rival === undefined) return undefined;
  const score = beatorajaSelectScore(input);
  return {
    score: score ?? { exScore: 0, total: beatorajaSelectNotes(input) ?? 0 },
    comparison: { targetEXScore: rival.exScore, ...(score === undefined ? { targetPaceEXScore: 0 } : {}) },
  };
}

/** The rival's numbers of the focused chart, its clear lamp (371) included; they hide without one. */
function rivalNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  if (id === BEATORAJA_NUM.TARGET_CLEAR) {
    const lamp = input.ranking?.rival?.lamp;
    return lamp !== undefined ? BEATORAJA_CLEAR_INDICES[lamp] : undefined;
  }
  const compared = RIVAL_NUMBERS.has(id) ? rivalComparison(input) : undefined;
  if (compared === undefined) return undefined;
  return resolveBeatorajaComparisonNumber(id, compared.score, compared.score.total, compared.comparison);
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
 * volumes and the player's totals ({@link beatorajaScreenNumber}), the hi-speed, note display time and judge timing
 * (10-12, 310-313, 317) and the play time, 0 (161 / 162). On a folder bar: its chart count and lamps (300, 320-330). On
 * a chart bar: its highest EX score, played or not (72; a course says it only with a record, and reads 0 without one),
 * its `#TOTAL` (368), note kinds and densities (350-353, 360-365), BPMs, `#PLAYLEVEL` (96, 45-49; 0 without a readable
 * one), judge rank (400) and length (1163 / 1164). On a chart or course bar: its notes (74, 106), its best record
 * ({@link recordNumber}), the rival's ({@link rivalNumber}) and the internet ranking's
 * ({@link beatorajaRankingNumber}).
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
  return (
    (entry?.kind === 'chart' ? chartNumber(id, input) : undefined) ??
    beatorajaRankingNumber(id, input.ranking, 'select') ??
    rivalNumber(id, input) ??
    recordNumber(id, input)
  );
}

/** A BPM without its decimals. */
function whole(bpm: number | undefined): number | undefined {
  return bpm !== undefined ? Math.trunc(bpm) : undefined;
}

/** A chart bar's own numbers; `undefined` for another id, or for one the chart does not say. */
function chartNumber(id: number, input: BeatorajaSelectInput): number | undefined {
  if (input.focused?.kind !== 'chart') return undefined;
  const chartEntry = input.focused.chart;
  const chart = input.chart;
  const catalog = chartEntry.catalogStats;
  if (isBeatorajaLevelNumber(id)) return beatorajaPlayLevelNumber(chartEntry.playLevel) ?? 0;
  switch (id) {
    case BEATORAJA_NUM.BEST_MAXSCORE: {
      const notes = beatorajaSelectNotes(input);
      return notes !== undefined ? notes * 2 : undefined;
    }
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

/**
 * The `#PLAYLEVEL` a level bar fills at. `FloatPropertyFactory.getLevelRate` names a maximum per mode (9 for 5 and 10
 * keys, 12 for 7 and 14, 50 for 9, 10 for 24 and 48), but its cases fall through to the last one, so every mode gets
 * that one's.
 */
const MAX_LEVEL = 10;
/** The play variants the level bars know; any other leaves them empty. */
const LEVEL_BAR_VARIANTS: ReadonlySet<string> = new Set(['5', '7', '9', '10', '14', '24', '48']);

/** The level bars: 103 any difficulty, 105 BEGINNER … 109 INSANE its own only. */
function levelRate(type: number, input: BeatorajaSelectInput): number {
  if (input.focused?.kind !== 'chart') return 0;
  const difficulty = type === 103 ? undefined : type - 104;
  if (difficulty !== undefined && input.chart?.difficulty !== difficulty) return 0;
  if (!LEVEL_BAR_VARIANTS.has(input.chart?.playVariant ?? '')) return 0;
  return (beatorajaPlayLevelNumber(input.focused.chart.playLevel) ?? 0) / MAX_LEVEL;
}

/**
 * The select screen's bar graph or slider (`graph[].type`, `slider[].type`) as a rate (`FloatPropertyFactory.RateType`,
 * which both read), or `undefined` for a type the screen does not have: the place in the list (1), the volumes (17-19),
 * the level (103, 105-109), the best record's rate (110-113, 147), judgments (140-144) and combo (145), and the rival's
 * rate (114 / 115; 0 without one). A bar never played reads 1 on 110 / 111, as beatoraja rates
 * a missing score, and 0 on the others.
 */
export function resolveBeatorajaSelectGraphValue(type: number, input: BeatorajaSelectInput): number | undefined {
  if (type === 1) {
    const { index, count } = input.position ?? { index: 0, count: 0 };
    return count > 0 ? index / count : 0;
  }
  if (type === 103 || (type >= 105 && type <= 109)) return levelRate(type, input);
  if (type >= 140 && type <= 144) return beatorajaJudgeRate(type, beatorajaRecordScore(input), 0);
  if (type === 114 || type === 115) {
    const compared = rivalComparison(input);
    if (compared === undefined) return 0;
    return resolveBeatorajaScoreRateValue(type, compared.score, compared.score.total, compared.comparison);
  }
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
 * progress (6), the skin select's place (7), the place in the ranking's list (8), which starts at its top and whose rows
 * nothing lists, and the loading (101 / 102).
 */
const RESTING_SLIDERS: ReadonlySet<number> = new Set([4, 5, 6, 7, 8, 101, 102]);

/**
 * The select screen's slider positions: a graph's value of the same type ({@link resolveBeatorajaSelectGraphValue}), or
 * 0 for what another screen moves.
 */
export function resolveBeatorajaSelectSliderValue(type: number, input: BeatorajaSelectInput): number | undefined {
  return resolveBeatorajaSelectGraphValue(type, input) ?? (RESTING_SLIDERS.has(type) ? 0 : undefined);
}
