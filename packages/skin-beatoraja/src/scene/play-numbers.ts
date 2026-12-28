import { clamp } from '@be-music/shared-utils/core';
import type { PlayTime } from '@be-music/player-engine/replay';
import type { LaneCoverState } from '@be-music/player-scene-model';
import {
  BEATORAJA_NUM,
  SYNTHETIC_NUM_JUDGE_COMBO_1P,
  SYNTHETIC_NUM_JUDGE_COMBO_2P,
  SYNTHETIC_NUM_JUDGE_COMBO_3P,
} from '../runtime-ids.ts';
import { resolveBeatorajaComparisonNumber } from './comparison.ts';
import { playedSeconds, secondsLeft } from './play-clock.ts';
import { beatorajaNoteKindNumber } from './note-kinds.ts';
import {
  beatorajaScreenNumber,
  castScaledFloat,
  hiSpeedHundredths,
  type BeatorajaScreenNumberInput,
} from './screen-numbers.ts';
import {
  beatorajaJudgeRankNumber,
  beatorajaPlayLevelNumber,
  beatorajaSongLength,
  isBeatorajaLevelNumber,
} from './song-numbers.ts';
import { beatorajaPlayScore } from './rates.ts';
import type { BeatorajaSplitTimings } from './split-judge.ts';
import type { BeatorajaComparison, BeatorajaDensity, BeatorajaNoteBreakdown } from './inputs.ts';
import {
  beatorajaNextRankDistance,
  beatorajaNotesJudged,
  beatorajaScoreRate,
  resolveBeatorajaScoreNumber,
  type BeatorajaScoreNumberInput,
} from './score.ts';

/** One tempo change of a chart, in chart time: STOPs read as BPM 0. */
export interface BeatorajaBPMSegment {
  readonly timeMs: number;
  readonly bpm: number;
}

/** What a play skin's numbers read of the chart. */
export interface BeatorajaPlayChartFacts {
  /** The header BPM. */
  readonly bpm: number;
  /** The BPM most notes sit at (beatoraja's MAINBPM); the header BPM when 0 or absent. */
  readonly mainBPM?: number;
  /** The lowest and highest BPM of the tempo map (0 without a chart). */
  readonly minBPM: number;
  readonly maxBPM: number;
  /** The tempo changes in chart-time order, which the BPM at the playhead is read from. */
  readonly bpmSegments?: readonly BeatorajaBPMSegment[];
  /** The `#SCROLL` × `#SPEED` rate the play scrolls at, at a chart time in ms; 1 throughout when absent. */
  readonly scrollRateAt?: (timeMs: number) => number;
  /** `#PLAYLEVEL`, as a number or as written. */
  readonly playLevel?: number | string;
  /** `#RANK`, or a rank in percent. */
  readonly judgeRank?: number;
  /** The chart's note kinds (350-353); hidden when absent. */
  readonly noteBreakdown?: BeatorajaNoteBreakdown;
  /** The chart's notes per second (360-365); hidden when absent. */
  readonly density?: BeatorajaDensity;
}

/** Where the play is: the engine frame's chart time and the chart's length, and the time played. */
export interface BeatorajaPlayClock {
  /** Chart time now, in seconds: the BPM and the timing positions. */
  readonly currentSeconds: number;
  /** The chart's length in chart time: the song length, which beatoraja reads off the song data. */
  readonly totalSeconds: number;
  /**
   * The time played and the chart's length in seconds of play: the time played, the time left and the progress, which
   * beatoraja reads off `TIMER_PLAY` against a chart already set to the speed it is played at.
   */
  readonly time: PlayTime;
  /** Chart time of an LR2 negative-BPM reversal, when the chart has one. */
  readonly reversalSeconds?: number;
}

/** What a play skin's numbers read: the score, the view (hi-speed and covers), the chart, the clock. */
export interface BeatorajaPlayNumberInput
  extends BeatorajaScoreNumberInput, BeatorajaComparison, BeatorajaScreenNumberInput {
  readonly judgeTimingMs?: number;
  /** The hi-speed the notes scroll at. */
  readonly hiSpeed: number;
  /** The 1P lane covers as drawn; none when absent. */
  readonly cover?: LaneCoverState;
  /** The setting `cover` slides to, which 14, 314 and 1312-1327 read; `cover` when absent. */
  readonly settledCover?: LaneCoverState;
  readonly chart: BeatorajaPlayChartFacts;
  /** Absent before the engine's first frame. */
  readonly clock?: BeatorajaPlayClock;
  /**
   * The signed offset (ms, > 0 late) of each judge plate's latest timed judgment, an empty POOR's press included: 1P, 2P
   * and POPN 9 KEY's third plate. 0 before a plate has one.
   */
  readonly plateDeltasMs?: readonly [number, number, number];
  /** The same for each plate's keys and scratch alone (528-533); hidden for one not judged yet. */
  readonly splitDeltasMs?: BeatorajaSplitTimings;
  /** The combo each judge plate showed at its latest judgment: 1P, 2P and POPN 9 KEY's third plate. */
  readonly plateCombos?: readonly [number, number, number];
}

/**
 * For each BPM segment, the last positive BPM at or before it (`NaN` before the first one), so the BPM at a time is one
 * binary search away. `undefined` when the segments are not in time order, where only the walk is right.
 */
function bpmLookupFor(segments: readonly BeatorajaBPMSegment[]): Float64Array | undefined {
  if (BPM_LOOKUPS.has(segments)) return BPM_LOOKUPS.get(segments);
  let lookup: Float64Array | undefined = new Float64Array(segments.length);
  let lastPositive = Number.NaN;
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;
    if (index > 0 && segment.timeMs < segments[index - 1]!.timeMs) {
      lookup = undefined;
      break;
    }
    if (segment.bpm > 0) lastPositive = segment.bpm;
    lookup[index] = lastPositive;
  }
  BPM_LOOKUPS.set(segments, lookup);
  return lookup;
}

const BPM_LOOKUPS = new WeakMap<readonly BeatorajaBPMSegment[], Float64Array | undefined>();

/**
 * The BPM in effect at `timeMs` of chart time (beatoraja's `LaneRenderer.nbpm`): the last positive BPM of a segment at
 * or before it. A STOP (BPM 0) holds the BPM before it, as the readout does; before the first positive segment the
 * first segment's BPM, else the header BPM.
 */
export function beatorajaBPMAt(segments: readonly BeatorajaBPMSegment[], timeMs: number, headerBPM: number): number {
  if (segments.length === 0) return headerBPM;
  const initial = segments[0]!.bpm > 0 ? segments[0]!.bpm : headerBPM;
  const lookup = bpmLookupFor(segments);
  if (lookup === undefined) {
    let lastPositive = initial;
    for (const segment of segments) {
      if (segment.timeMs > timeMs) break;
      if (segment.bpm > 0) lastPositive = segment.bpm;
    }
    return lastPositive;
  }
  // The last segment at or before `timeMs` (a binary search), and the last positive BPM up to it: what walking the
  // segments in order until one starts after `timeMs` finds, for a readout asked several times a frame.
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (segments[middle]!.timeMs > timeMs) high = middle;
    else low = middle + 1;
  }
  const lastPositive = low === 0 ? Number.NaN : lookup[low - 1]!;
  return Number.isNaN(lastPositive) ? initial : lastPositive;
}

/**
 * A plate's timing number, in whole ms: beatoraja's `getRecentJudgeTiming` is the note's time minus the press's
 * (`JudgeManager` L690), positive when early, the opposite sign of the offset kept here.
 */
function plateTiming(deltaMs = 0): number {
  return Math.trunc(-deltaMs) || 0;
}

/** The chart time the lane is drawn at, in ms: the clock (0 before the first frame) moved by the judge timing. */
function playheadMs(input: BeatorajaPlayNumberInput): number {
  const offset =
    typeof input.judgeTimingMs === 'number' && Number.isFinite(input.judgeTimingMs)
      ? Math.trunc(input.judgeTimingMs)
      : 0;
  return (input.clock?.currentSeconds ?? 0) * 1000 + offset;
}

/** The BPM at the playhead: the header BPM before the first frame. */
function playheadBPM(input: BeatorajaPlayNumberInput): number {
  const { clock, chart } = input;
  if (clock === undefined) return chart.bpm;
  return beatorajaBPMAt(chart.bpmSegments ?? [], playheadMs(input), chart.bpm);
}

/**
 * How long a note is in sight, in ms and not rounded: a lane of four beats at `bpm`, the hi-speed and the `#SCROLL` ×
 * `#SPEED` rate, less `laneCover` ({@link beatorajaLaneCover}). beatoraja keeps the hi-speed and the uncovered part as
 * `float`s, which decides a tie: 1875 ms under a cover of 0.06 is 1762, not 1763. 0 for a BPM, hi-speed or rate that is
 * not positive.
 */
function noteDuration(bpm: number, hiSpeed: number, scrollRate: number, laneCover: number): number {
  if (!(bpm > 0) || !(hiSpeed > 0) || !(scrollRate > 0)) return 0;
  return (240_000 / bpm / Math.fround(hiSpeed) / scrollRate) * Math.fround(1 - Math.fround(laneCover));
}

/**
 * The white number at the playhead (`LaneRenderer.getCurrentDuration`), rounded: less the lane cover while it is on,
 * as drawn (a sliding one included, so the number fits what the player sees); the LIFT does not shorten it. The only
 * one that follows the `#SCROLL` and `#SPEED` in effect. A zero or negative `#SCROLL` reads 0, as there. So does a
 * `#SPEED` of 0, where beatoraja divides by it and overflows to -1, and a negative one, where it reads below 0.
 */
function currentDuration(input: BeatorajaPlayNumberInput): number {
  const { cover, chart, hiSpeed } = input;
  const laneCover = cover?.suddenOn === true ? beatorajaLaneCover(cover) : 0;
  const scrollRate = chart.scrollRateAt?.(playheadMs(input)) ?? 1;
  return Math.round(noteDuration(playheadBPM(input), hiSpeed, scrollRate, laneCover));
}

/**
 * One of 1312-1327 (`IntegerPropertyFactory.createDurationLanecoverProperty`): the white number at `bpm`, or the green
 * one, three fifths of it, rounded once at the end. `withCover` takes the lane cover off whether or not it is on, as
 * `LaneRenderer.getLanecover` is the stored one. 0 for a hi-speed or BPM that is not positive, where beatoraja divides
 * by 0 and overflows to -1.
 */
function duration(input: BeatorajaPlayNumberInput, bpm: number, withCover: boolean, green: boolean): number {
  const laneCover = withCover ? storedLaneCover(input) : 0;
  return Math.round(noteDuration(bpm, input.hiSpeed, 1, laneCover) * (green ? 0.6 : 1));
}

function clampUnit(value: number): number {
  return Number.isFinite(value) ? clamp(value, 0, 1) : 0;
}

/**
 * beatoraja's lane cover (`PlayConfig.lanecover`): the SUDDEN+ height as a fraction of the part of the lane above the
 * LIFT, kept while the cover is off. Be-Music keeps SUDDEN+ so too, except an absolute cover (the floating hi-speed's),
 * a fraction of the whole lane: the same drawn height is `sudden / (1 - lift)` there. A LIFT that is off keeps its
 * height but raises nothing.
 */
function beatorajaLaneCover(cover: LaneCoverState): number {
  const sudden = clampUnit(cover.sudden);
  if (cover.absolute !== true || cover.liftOn === false) return sudden;
  const above = 1 - clampUnit(cover.lift);
  return above > 0 ? Math.min(1, sudden / above) : 0;
}

/** The lane cover the player set (`LaneRenderer.getLanecover`), on or off, and not one still sliding to it. */
function storedLaneCover(input: BeatorajaPlayNumberInput): number {
  const cover = input.settledCover ?? input.cover;
  return cover !== undefined ? beatorajaLaneCover(cover) : 0;
}

/** The LIFT the player set (`LaneRenderer.getLiftRegion`), on or off, and not one still sliding to it. */
function storedLift(input: BeatorajaPlayNumberInput): number {
  return clampUnit((input.settledCover ?? input.cover)?.lift ?? 0);
}

/** The numbers `IntegerPropertyFactory` hides while `ScoreDataProperty` has no score: 71, 80-89, 101-103, 115, … */
const JUDGED_SCORE_NUMBERS: ReadonlySet<number> = new Set([
  BEATORAJA_NUM.BEST_SCORE,
  BEATORAJA_NUM.SCORE2,
  BEATORAJA_NUM.SCORE3,
  BEATORAJA_NUM.BEST_PERFECT,
  BEATORAJA_NUM.BEST_GREAT,
  BEATORAJA_NUM.BEST_GOOD,
  BEATORAJA_NUM.BEST_BAD,
  BEATORAJA_NUM.BEST_POOR,
  BEATORAJA_NUM.PERFECT_RATE,
  BEATORAJA_NUM.GREAT_RATE,
  BEATORAJA_NUM.GOOD_RATE,
  BEATORAJA_NUM.BAD_RATE,
  BEATORAJA_NUM.POOR_RATE,
  BEATORAJA_NUM.SCORE_RATE,
  BEATORAJA_NUM.SCORE_RATE_AFTERDOT,
  BEATORAJA_NUM.TOTAL_RATE,
  BEATORAJA_NUM.TOTAL_RATE_AFTERDOT,
  BEATORAJA_NUM.SCORE_RATE2,
  BEATORAJA_NUM.SCORE_RATE_AFTERDOT2,
]);

function mainBPM(chart: BeatorajaPlayChartFacts): number {
  return chart.mainBPM !== undefined && chart.mainBPM > 0 ? chart.mainBPM : chart.bpm;
}

/**
 * A play skin's number (`value[].ref`, `IntegerPropertyFactory`) for the play as it is, or `undefined` for an id the
 * play does not show. Besides the score numbers ({@link resolveBeatorajaScoreNumber}):
 *
 * - the score rate (102 / 103) over the notes judged so far (beatoraja's `nowrate`; 115 / 116 are over every note), and
 *   the distance to the next rank (154) over them too. The score's own numbers hide before the first judgment
 *   ({@link beatorajaPlayScore}), but for the displayed score (100), the combos and the judgment counts (110-114,
 *   410-427), which read 0;
 * - the hi-speed (310 its integer part, 311 two decimals, 10 times 100, all truncated from beatoraja's `float`),
 *   the lane cover (of the lane above the LIFT, and 316 of the whole lane) and the LIFT in per mille (14, 314), both
 *   kept while they are off. The 2P side's (11, 15, 317) are the 1P side's: Be-Music keeps one for both;
 * - the white and green numbers: 312 / 313 at the BPM, `#SCROLL` and `#SPEED` in effect, less the lane cover while it is
 *   on ({@link currentDuration}), and 1312-1327 at the current, main, lowest and highest BPM, less the lane cover
 *   (kept while it is off) and without it, which leave `#SCROLL` and `#SPEED` out as beatoraja does;
 * - the BPMs (90-92, and 160 at the playhead, held at an LR2 negative-BPM reversal), truncated, `#PLAYLEVEL` (96), and
 *   the chart's note kinds and densities (350-353, 360-365);
 * - the play, remaining and song time (161-164, 1163 / 1164), loading done (165). The remaining time runs a second
 *   ahead, as beatoraja's does, so it reads 0:00 only once the play is over;
 * - the clock (21-26), the time running (27-29), the frame rate (20), the volumes (57-59) and the player's totals
 *   (17-19, 30-37, 333) as given;
 * - the best record and the target ({@link resolveBeatorajaComparisonNumber});
 * - each judge plate's latest offset (525-527), its keys' and its scratch's (528-533), and its combo for the judge
 *   popup (the synthetic 20101-20103).
 *
 * The miss count (76) and the play counts (77-79) hide, as they do there (`MusicSelector` and `AbstractResult` only).
 */
export function resolveBeatorajaPlayNumber(id: number, input: BeatorajaPlayNumberInput): number | undefined {
  const { chart, clock, hiSpeed } = input;
  if (beatorajaPlayScore(input.score) === undefined) {
    if (JUDGED_SCORE_NUMBERS.has(id)) return undefined;
    if (id === BEATORAJA_NUM.BEST_MAXSCORE) return 0;
  }
  if (isBeatorajaLevelNumber(id)) return beatorajaPlayLevelNumber(chart.playLevel) ?? 0;
  if (id >= BEATORAJA_NUM.JUDGE_1P_KEYS_OFFSET_MS && id <= BEATORAJA_NUM.JUDGE_3P_SCRATCH_OFFSET_MS) {
    const deltaMs = input.splitDeltasMs?.[id - BEATORAJA_NUM.JUDGE_1P_KEYS_OFFSET_MS];
    return deltaMs !== undefined ? plateTiming(deltaMs) : undefined;
  }
  switch (id) {
    case BEATORAJA_NUM.SCORE_RATE:
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT: {
      if (input.score === undefined) return 0;
      const rate = beatorajaScoreRate(input.score.exScore, beatorajaNotesJudged(input.score));
      return id === BEATORAJA_NUM.SCORE_RATE ? rate.whole : rate.afterDot;
    }
    case BEATORAJA_NUM.HISPEED:
      return castScaledFloat(hiSpeed, 1);
    case BEATORAJA_NUM.HISPEED_LR2:
    case BEATORAJA_NUM.HISPEED_LR2_2P:
      return hiSpeedHundredths(hiSpeed);
    case BEATORAJA_NUM.HISPEED_AFTERDOT:
      return hiSpeedHundredths(hiSpeed) % 100;
    case BEATORAJA_NUM.LANECOVER1:
    case BEATORAJA_NUM.LANECOVER2:
      return castScaledFloat(storedLaneCover(input), 1000);
    case BEATORAJA_NUM.LANECOVER_OF_LANE:
      return Math.trunc((1 - Math.fround(storedLift(input))) * Math.fround(storedLaneCover(input)) * 1000);
    case BEATORAJA_NUM.LIFT1:
      return castScaledFloat(storedLift(input), 1000);
    case BEATORAJA_NUM.JUDGETIMING:
      return typeof input.judgeTimingMs === 'number' && Number.isFinite(input.judgeTimingMs)
        ? Math.trunc(input.judgeTimingMs)
        : 0;
    case BEATORAJA_NUM.HIDDEN1:
      return input.cover !== undefined ? castScaledFloat(clampUnit(input.cover.hidden), 1000) : 0;

    case BEATORAJA_NUM.DURATION:
    case BEATORAJA_NUM.DURATION_2P:
      return currentDuration(input);
    case BEATORAJA_NUM.DURATION_GREEN:
      // `getCurrentDuration() * 3 / 5` on ints, which drops the fraction.
      return Math.trunc((currentDuration(input) * 3) / 5);
    case BEATORAJA_NUM.DURATION_LANECOVER_ON:
      return duration(input, playheadBPM(input), true, false);
    case BEATORAJA_NUM.DURATION_GREEN_LANECOVER_ON:
      return duration(input, playheadBPM(input), true, true);
    case BEATORAJA_NUM.DURATION_LANECOVER_OFF:
      return duration(input, playheadBPM(input), false, false);
    case BEATORAJA_NUM.DURATION_GREEN_LANECOVER_OFF:
      return duration(input, playheadBPM(input), false, true);
    case BEATORAJA_NUM.MAINBPM_DURATION_LANECOVER_ON:
      return duration(input, mainBPM(chart), true, false);
    case BEATORAJA_NUM.MAINBPM_DURATION_GREEN_LANECOVER_ON:
      return duration(input, mainBPM(chart), true, true);
    case BEATORAJA_NUM.MAINBPM_DURATION_LANECOVER_OFF:
      return duration(input, mainBPM(chart), false, false);
    case BEATORAJA_NUM.MAINBPM_DURATION_GREEN_LANECOVER_OFF:
      return duration(input, mainBPM(chart), false, true);
    case BEATORAJA_NUM.MINBPM_DURATION_LANECOVER_ON:
      return duration(input, chart.minBPM, true, false);
    case BEATORAJA_NUM.MINBPM_DURATION_GREEN_LANECOVER_ON:
      return duration(input, chart.minBPM, true, true);
    case BEATORAJA_NUM.MINBPM_DURATION_LANECOVER_OFF:
      return duration(input, chart.minBPM, false, false);
    case BEATORAJA_NUM.MINBPM_DURATION_GREEN_LANECOVER_OFF:
      return duration(input, chart.minBPM, false, true);
    case BEATORAJA_NUM.MAXBPM_DURATION_LANECOVER_ON:
      return duration(input, chart.maxBPM, true, false);
    case BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_ON:
      return duration(input, chart.maxBPM, true, true);
    case BEATORAJA_NUM.MAXBPM_DURATION_LANECOVER_OFF:
      return duration(input, chart.maxBPM, false, false);
    case BEATORAJA_NUM.MAXBPM_DURATION_GREEN_LANECOVER_OFF:
      return duration(input, chart.maxBPM, false, true);

    case BEATORAJA_NUM.OPERATING_TIME_HOUR:
    case BEATORAJA_NUM.OPERATING_TIME_MINUTE:
    case BEATORAJA_NUM.OPERATING_TIME_SECOND:
    case BEATORAJA_NUM.CURRENT_FPS:
    case BEATORAJA_NUM.TOTALPLAYTIME_HOUR:
    case BEATORAJA_NUM.TOTALPLAYTIME_MINUTE:
    case BEATORAJA_NUM.TOTALPLAYTIME_SECOND:
      return beatorajaScreenNumber(id, input) ?? 0;

    case BEATORAJA_NUM.DIFF_NEXTRANK:
      return input.score !== undefined
        ? beatorajaNextRankDistance(input.score.exScore, input.score.total, beatorajaNotesJudged(input.score))
        : 0;
    case BEATORAJA_NUM.BEST_MISSCOUNT:
    case BEATORAJA_NUM.PLAYCOUNT:
    case BEATORAJA_NUM.CLEARCOUNT:
    case BEATORAJA_NUM.FAILCOUNT:
      return undefined;

    case BEATORAJA_NUM.MAXBPM:
      return Math.trunc(chart.maxBPM);
    case BEATORAJA_NUM.MINBPM:
      return Math.trunc(chart.minBPM);
    case BEATORAJA_NUM.MAINBPM:
      return Math.trunc(mainBPM(chart));
    case BEATORAJA_NUM.JUDGERANK:
      return beatorajaJudgeRankNumber(chart.judgeRank);

    case SYNTHETIC_NUM_JUDGE_COMBO_1P:
      return input.plateCombos?.[0] ?? 0;
    case SYNTHETIC_NUM_JUDGE_COMBO_2P:
      return input.plateCombos?.[1] ?? 0;
    case SYNTHETIC_NUM_JUDGE_COMBO_3P:
      return input.plateCombos?.[2] ?? 0;
    case BEATORAJA_NUM.JUDGE_1P_OFFSET_MS:
      return plateTiming(input.plateDeltasMs?.[0]);
    case BEATORAJA_NUM.JUDGE_2P_OFFSET_MS:
      return plateTiming(input.plateDeltasMs?.[1]);
    case BEATORAJA_NUM.JUDGE_3P_OFFSET_MS:
      return plateTiming(input.plateDeltasMs?.[2]);

    // Past an LR2 negative-BPM reversal the readout holds the value at the reversal: LR2's event pump is frozen there
    // and never applies a later BPM event (the reverse scroll itself keeps following the tempo map).
    case BEATORAJA_NUM.NOWBPM:
      return Math.trunc(
        clock !== undefined && clock.reversalSeconds !== undefined
          ? beatorajaBPMAt(
              chart.bpmSegments ?? [],
              Math.min(clock.currentSeconds, clock.reversalSeconds) * 1000,
              chart.bpm,
            )
          : playheadBPM(input),
      );
    case BEATORAJA_NUM.PLAYTIME_MINUTE:
      return Math.floor(playedSeconds(clock) / 60);
    case BEATORAJA_NUM.PLAYTIME_SECOND:
      return Math.floor(playedSeconds(clock) % 60);
    case BEATORAJA_NUM.TIMELEFT_MINUTE:
      return Math.floor(secondsLeft(clock) / 60);
    case BEATORAJA_NUM.TIMELEFT_SECOND:
      return Math.floor(secondsLeft(clock) % 60);
    case BEATORAJA_NUM.SONGLENGTH_MINUTE:
    case BEATORAJA_NUM.SONGLENGTH_SECOND:
      return beatorajaSongLength(id, clock?.totalSeconds) ?? 0;
    // The play scene mounts once its assets are decoded, so loading is done.
    case BEATORAJA_NUM.LOADING_PROGRESS:
      return 100;
    default:
      return (
        resolveBeatorajaScoreNumber(id, input) ??
        resolveBeatorajaComparisonNumber(
          id,
          input.score,
          input.score !== undefined ? beatorajaNotesJudged(input.score) : 0,
          input,
        ) ??
        beatorajaNoteKindNumber(id, chart) ??
        beatorajaScreenNumber(id, input)
      );
  }
}
