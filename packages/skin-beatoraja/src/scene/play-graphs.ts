import {
  gaugePercent,
  resolveLaneCover,
  type LaneCoverState,
  type PlayHistory,
  type PlayJudgment,
} from '@be-music/player-scene-model';
import { findFirstIndexAtOrAfter } from '@be-music/shared-utils/core';
import { beatorajaGaugeModeFromString, type BeatorajaGaugeState } from '../elements/gauge.ts';
import {
  JUDGE_LANE_REF_1P_BASE,
  JUDGE_LANE_REF_2P_BASE,
  JUDGE_LANE_REF_RANGE,
  OFFSET_HIDDEN_COVER,
  OFFSET_LIFT,
  OFFSET_LANECOVER,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P,
  type BeatorajaSide,
} from '../runtime-ids.ts';
import { resolveBeatorajaScoreRateValue } from './comparison.ts';
import type { BeatorajaComparison, BeatorajaGaugeInput, BeatorajaScoreInput } from './inputs.ts';
import { playProgress } from './play-clock.ts';
import type { BeatorajaPlayClock } from './play-numbers.ts';
import type { BeatorajaVolumes } from './screen-numbers.ts';
import { beatorajaJudgeRate, beatorajaPlayScore, beatorajaVolumeRate } from './rates.ts';
import { beatorajaNotesJudged } from './score.ts';

/**
 * The gauge as a gauge element draws it (`SkinGauge`): its value, maximum and clear border, and its mode
 * (`beatorajaGaugeModeFromString`, which `main_state.gauge_type()` also reads). `undefined` without a gauge.
 */
export function resolveBeatorajaGaugeState(gauge: BeatorajaGaugeInput | undefined): BeatorajaGaugeState | undefined {
  if (gauge === undefined || gauge.max <= 0) return undefined;
  return {
    value: gauge.current,
    max: gauge.max,
    border: gauge.clearThreshold ?? 0,
    mode: beatorajaGaugeModeFromString(gauge.type),
  };
}

/** What a play skin's bar graphs and sliders read. */
export interface BeatorajaPlayGraphInput extends BeatorajaComparison {
  /** The engine's latest frame: absent before the first. */
  readonly clock?: BeatorajaPlayClock;
  /** The running counts; absent before the first frame. */
  readonly score?: BeatorajaScoreInput;
  /** The longest combo so far. */
  readonly maxCombo?: number;
  /** The 1P lane covers. */
  readonly cover?: LaneCoverState;
  readonly volumes?: BeatorajaVolumes;
}

/**
 * A play skin's bar graph (`graph[].type`) as a fill ratio, or `undefined` for a type the play does not draw. The ids
 * are the ones the sliders use too (`FloatPropertyFactory.RateType`):
 *
 * - the lane cover (4, and 5 for 2P, which reads the 1P cover), as the part of the lane it hides above the LIFT, 0
 *   while it is off;
 * - the song's progress (6 and 101; 0 before the first frame) and the loading progress (102, done: the play mounts once
 *   its assets are decoded);
 * - the volumes (17 system, 18 key, 19 BGM);
 * - the score, best and target bars (110-115, 147; {@link resolveBeatorajaScoreRateValue}; the score's own 0 before the
 *   first judgment, {@link beatorajaPlayScore}), the judgments' share of the
 *   notes (140 PERFECT … 144 POOR) and the longest combo's (145).
 */
export function resolveBeatorajaPlayGraphValue(type: number, input: BeatorajaPlayGraphInput): number | undefined {
  switch (type) {
    case 4:
    case 5:
      return input.cover !== undefined ? resolveLaneCover(input.cover).sudden : 0;
    case 6:
    case 101:
      return playProgress(input.clock);
    case 102:
      return 1;
    default: {
      const score = beatorajaPlayScore(input.score);
      if (score === undefined && (type === 110 || type === 111)) return 0;
      return (
        beatorajaVolumeRate(type, input.volumes) ??
        resolveBeatorajaScoreRateValue(
          type,
          input.score,
          score !== undefined ? beatorajaNotesJudged(score) : 0,
          input,
        ) ??
        beatorajaJudgeRate(type, score, input.maxCombo ?? 0)
      );
    }
  }
}

/**
 * A play skin's slider (`slider[].type`) position, 0..1, or `undefined` for a type the play does not move: the same
 * value as a graph of that type ({@link resolveBeatorajaPlayGraphValue}).
 */
export function resolveBeatorajaPlaySliderValue(type: number, input: BeatorajaPlayGraphInput): number | undefined {
  return resolveBeatorajaPlayGraphValue(type, input);
}

/**
 * The height of a note graph in notes (`SkinNoteDistributionGraph.updateData`): 20, and for a busier second the next
 * ten above it, up to 100. The seconds are taken in order, as beatoraja does: one no higher than the graph already is
 * leaves it.
 */
export function beatorajaNoteGraphHeight(totals: Iterable<number>): number {
  let max = 20;
  for (const total of totals) {
    if (max < total) max = Math.min(Math.floor(total / 10) * 10 + 10, 100);
  }
  return max;
}

/** A graph over the seconds of a chart (`SkinNoteDistributionGraph`), drawn `maxCount` notes high. */
export interface BeatorajaNoteGraph {
  /** Each second's notes by kind or state, stacked from the first up. */
  readonly buckets: readonly (readonly number[])[];
  readonly maxCount: number;
  /** The end of the chart, in ms. */
  readonly totalMs: number;
  /** Whether the chart is for 9 keys, whose judge graphs have colours of their own. */
  readonly popn?: boolean;
}

/**
 * A judged note of a chart: its lane and, for a long note judged once, the time to its end. A CN's or HCN's end is
 * judged on its own and is a note of its own.
 */
export interface BeatorajaJudgeGraphNote {
  readonly channel: string;
  readonly startMs: number;
  readonly endMs: number;
  /** The head of a CN or HCN: its end is the lane's next note. */
  readonly head?: boolean;
}

/** A judgment's slot in the judge-state graph (`Note.STATE_*`): 1 PERFECT … 4 BAD, 5 POOR or MISS; 0 for none. */
export function beatorajaJudgeStateSlot(judge: string): number {
  switch (judge.toUpperCase()) {
    case 'PERFECT':
      return 1;
    case 'GREAT':
      return 2;
    case 'GOOD':
      return 3;
    case 'BAD':
      return 4;
    case 'POOR':
    case 'MISS':
      return 5;
    default:
      return 0;
  }
}

/** The slots of a second in the judge graph's type 1: unjudged, PERFECT, GREAT, GOOD, BAD and POOR. */
const JUDGE_SLOTS = 6;
/** The slots of a second in type 2: unjudged, PERFECT, the four other judgments early, and those four late. */
const EARLY_LATE_SLOTS = 10;
/** How far, in ms, a judgment may be from the note it is taken for. */
const JUDGE_NOTE_REACH_MS = 1000;
/** How far, in ms, a judgment without an offset may come before its note. */
const UNTIMED_JUDGE_LEAD_MS = 100;

interface TrackedNote extends BeatorajaJudgeGraphNote {
  judged: boolean;
}

/** The notes of a lane in time order, with what finds the waiting ones without going through all of them. */
interface TrackedLane {
  readonly notes: readonly TrackedNote[];
  /** For each note, the latest end of it and the notes before it, so none of those ends later. */
  readonly latestEndMs: readonly number[];
  /** Every note before this one is judged. */
  firstWaiting: number;
}

/**
 * The judge graphs of a play (`judgegraph[].type` 1 and 2, `SkinNoteDistributionGraph` TYPE_JUDGE and TYPE_EARLYLATE):
 * per second of the chart, how many of its notes wait for a judgment and how many got each one. Type 2 parts the
 * judgments under PERFECT into early and late.
 */
export class BeatorajaJudgeStateTracker {
  private readonly lanes = new Map<string, TrackedLane>();
  private readonly graphs: { readonly 1: BeatorajaNoteGraph; readonly 2: BeatorajaNoteGraph };
  private readonly judges: number[][];
  private readonly earlyLate: number[][];
  private followed: PlayHistory<PlayJudgment> = [];

  /** `seconds` is how many seconds the chart's graphs have; `totalMs` is its end; `popn` whether it is for 9 keys. */
  public constructor(notes: readonly BeatorajaJudgeGraphNote[], seconds: number, totalMs: number, popn = false) {
    const columns = (slots: number): number[][] =>
      Array.from({ length: seconds }, () => Array.from({ length: slots }, () => 0));
    this.judges = columns(JUDGE_SLOTS);
    this.earlyLate = columns(EARLY_LATE_SLOTS);
    const byChannel = new Map<string, TrackedNote[]>();
    for (const note of notes) {
      if (this.secondOf(note) === undefined) continue;
      const lane = byChannel.get(note.channel);
      if (lane === undefined) byChannel.set(note.channel, [{ ...note, judged: false }]);
      else lane.push({ ...note, judged: false });
    }
    for (const [channel, lane] of byChannel) this.lanes.set(channel, trackLane(lane));
    this.reset();
    const maxCount = beatorajaNoteGraphHeight(this.judges.map((bucket) => bucket[0]!));
    this.graphs = {
      1: { buckets: this.judges, maxCount, totalMs, popn },
      2: { buckets: this.earlyLate, maxCount, totalMs, popn },
    };
  }

  /** The graph of a `judgegraph[].type`, updated in place; `undefined` for another type or a chart without seconds. */
  public graph(type: number): BeatorajaNoteGraph | undefined {
    if ((type !== 1 && type !== 2) || this.judges.length === 0) return undefined;
    return this.graphs[type];
  }

  /**
   * Brings the graphs to `judgments`, those of the play so far, oldest first: takes the ones added since the last call,
   * and starts over for a list that does not continue the last one (after a seek).
   */
  public follow(judgments: PlayHistory<PlayJudgment>): void {
    const { followed } = this;
    if (judgments === followed) return;
    const taken = followed.length;
    const continues = taken === 0 || judgments.at(taken - 1) === followed.at(taken - 1);
    if (!continues) this.reset();
    for (let index = continues ? taken : 0; index < judgments.length; index += 1) this.judge(judgments.at(index)!);
    this.followed = judgments;
  }

  private reset(): void {
    for (const bucket of [...this.judges, ...this.earlyLate]) bucket.fill(0);
    for (const lane of this.lanes.values()) {
      lane.firstWaiting = 0;
      for (const note of lane.notes) {
        note.judged = false;
        const second = this.secondOf(note)!;
        this.judges[second]![0]! += 1;
        this.earlyLate[second]![0]! += 1;
      }
    }
  }

  /**
   * Moves the note a judgment is for into the judgment's slot: the waiting note of its lane nearest to the judgment
   * less its offset, or, for one without an offset (AUTO PLAY), the lane's first note that is due. A judgment whose
   * lane has no such note takes one of another lane, so the graph of a chart shown with its sides swapped still counts
   * it. A CN or HCN whose head is missed is missed as a whole (`JudgeManager.update`), so its end goes with the head.
   */
  private judge(judgment: PlayJudgment): void {
    const slot = beatorajaJudgeStateSlot(judgment.judge);
    if (slot < 1) return;
    const found = this.findNote(judgment);
    if (found === undefined) return;
    const { lane, index } = found;
    const note = lane.notes[index]!;
    this.settle(note, slot, judgment.deltaMs);
    if (note.head !== true || slot !== beatorajaJudgeStateSlot('POOR')) return;
    const tail = lane.notes[index + 1];
    if (tail !== undefined && !tail.judged) this.settle(tail, slot, judgment.deltaMs);
  }

  private settle(note: TrackedNote, slot: number, deltaMs: number | undefined): void {
    note.judged = true;
    const second = this.secondOf(note)!;
    this.move(this.judges[second]!, slot);
    // `getPlayTime` counts whole ms, > 0 early: a judgment less than 1 ms late is on time, which is not late.
    const early = deltaMs !== undefined && deltaMs < 1;
    this.move(this.earlyLate[second]!, slot <= 1 || early ? slot : slot + JUDGE_SLOTS - 2);
  }

  private move(bucket: number[], slot: number): void {
    bucket[0]! -= 1;
    bucket[slot]! += 1;
  }

  private secondOf(note: BeatorajaJudgeGraphNote): number | undefined {
    const second = Math.floor(note.startMs / 1000);
    return second >= 0 && second < this.judges.length ? second : undefined;
  }

  private findNote({ seconds, deltaMs, channel }: PlayJudgment): { lane: TrackedLane; index: number } | undefined {
    const atMs = seconds * 1000;
    const lane = channel === undefined ? undefined : this.lanes.get(channel);
    const own = lane === undefined ? undefined : findWaitingNote(lane, atMs, deltaMs);
    if (own !== undefined) return { lane: lane!, index: own };
    let nearest: { lane: TrackedLane; index: number } | undefined;
    let nearestMs = Infinity;
    for (const other of this.lanes.values()) {
      if (other === lane) continue;
      const index = findWaitingNote(other, atMs, deltaMs);
      if (index === undefined || other.notes[index]!.startMs >= nearestMs) continue;
      nearest = { lane: other, index };
      nearestMs = other.notes[index]!.startMs;
    }
    return nearest;
  }
}

function trackLane(notes: TrackedNote[]): TrackedLane {
  notes.sort((left, right) => left.startMs - right.startMs);
  let latest = -Infinity;
  const latestEndMs = notes.map((note) => (latest = Math.max(latest, note.endMs)));
  return { notes, latestEndMs, firstWaiting: 0 };
}

/** The index of a lane's waiting note that a judgment `deltaMs` off (> 0 late) at `atMs` is for. */
function findWaitingNote(lane: TrackedLane, atMs: number, deltaMs?: number): number | undefined {
  const { notes } = lane;
  if (deltaMs === undefined) {
    while (notes[lane.firstWaiting]?.judged === true) lane.firstWaiting += 1;
    const first = notes[lane.firstWaiting];
    return first !== undefined && first.startMs <= atMs + UNTIMED_JUDGE_LEAD_MS ? lane.firstWaiting : undefined;
  }
  const noteMs = atMs - deltaMs;
  let nearest: number | undefined;
  let distance = JUDGE_NOTE_REACH_MS;
  // The notes before the first that ends within reach all end out of it.
  const from = findFirstIndexAtOrAfter(lane.latestEndMs, noteMs - JUDGE_NOTE_REACH_MS, (endMs) => endMs);
  for (let index = from; index < notes.length; index += 1) {
    const note = notes[index]!;
    if (note.startMs > noteMs + distance) break;
    if (note.judged) continue;
    const off = Math.max(note.startMs - noteMs, noteMs - note.endMs, 0);
    if (off < distance) {
      nearest = index;
      distance = off;
    }
  }
  return nearest;
}

/**
 * The side and lane a lane-judgment ref (`VALUE_JUDGE_*`, 500-509 for 1P and 510-519 for 2P; lane 0 the scratch) names,
 * or `undefined` for another ref.
 */
export function beatorajaLaneJudgeRef(ref: number): { readonly side: 1 | 2; readonly lane: number } | undefined {
  if (ref >= JUDGE_LANE_REF_1P_BASE && ref < JUDGE_LANE_REF_1P_BASE + JUDGE_LANE_REF_RANGE) {
    return { side: 1, lane: ref - JUDGE_LANE_REF_1P_BASE };
  }
  if (ref >= JUDGE_LANE_REF_2P_BASE && ref < JUDGE_LANE_REF_2P_BASE + JUDGE_LANE_REF_RANGE) {
    return { side: 2, lane: ref - JUDGE_LANE_REF_2P_BASE };
  }
  return undefined;
}

/**
 * The values of a side's lanes (refs 500-509 or 510-519, by lane) as a play starts: 0, or -1 on a lane the play variant
 * lacks, which hides its images. beatoraja holds a value per key of a side and one more (`JudgeManager.java` L155) and
 * reads -1 past them (`getJudge`, L805-L811), so 5 KEYS has lanes 0-6 and 7 KEYS lanes 0-8. A variant beatoraja has no
 * mode for has every lane of the 1P refs.
 */
export function initialBeatorajaLaneJudgeValues(playVariant: string, side: BeatorajaSide): number[] {
  const variant = LANE_VALUES_BY_VARIANT[playVariant] ?? { sides: 1, lanes: JUDGE_LANE_REF_RANGE };
  const lanes = side <= variant.sides ? variant.lanes : 0;
  return Array.from({ length: JUDGE_LANE_REF_RANGE }, (_, lane) => (lane < lanes ? 0 : -1));
}

/** The sides of a play variant and the lane values of each, as beatoraja's `Mode` gives them. */
const LANE_VALUES_BY_VARIANT: Readonly<Record<string, { readonly sides: 1 | 2; readonly lanes: number }>> = {
  '5': { sides: 1, lanes: 7 },
  '7': { sides: 1, lanes: 9 },
  '10': { sides: 2, lanes: 7 },
  '14': { sides: 2, lanes: 9 },
  '48': { sides: 2, lanes: JUDGE_LANE_REF_RANGE },
};

/** The width a judge popup's combo digits take: the digit cell and the space after it. */
export interface BeatorajaComboDigitMetric {
  readonly width: number;
  readonly space: number;
}

/** What a play skin's live offsets read. */
export interface BeatorajaPlayOffsetInput {
  /** The 1P lane covers. */
  readonly cover?: LaneCoverState;
  /** The lane's height in skin pixels: a cover moves across it. */
  readonly laneHeight: number;
  /** The combo each judge plate shows, which shifts its word left by half the digits' width. */
  readonly plateCombos?: readonly [number, number, number];
  /** The judge popup's combo digits, per side. */
  readonly comboDigits: { readonly 1: BeatorajaComboDigitMetric; readonly 2: BeatorajaComboDigitMetric };
}

/** The parts of an offset (`BeatorajaSkinOffsetValue`) the play sets. */
export interface BeatorajaLiveOffset {
  x: number;
  y: number;
  a: number;
}

function setOffset(out: BeatorajaLiveOffset, x: number, y: number, a: number): true {
  out.x = x;
  out.y = y;
  out.a = a;
  return true;
}

/**
 * Writes the offset the play sets on one of a play skin's live offset ids into `out` (x, y and alpha; the rest left as
 * they are) and returns `true`, or returns `false` for an id the play does not set:
 *
 * - `OFFSET_LIFT` (3): the LIFT raises the lane by its fraction of the lane height (positive in skin Y-up coordinates); not set while
 *   there is no LIFT, so a skin's own offset applies.
 * - `OFFSET_HIDDEN_COVER` (5): HIDDEN+ hides the cover (alpha -255) while off, and raises its edge by its fraction of
 *   the lane above the LIFT (`LaneRenderer`).
 * - The judge popup's word shift (20001 / 20002, a judge with `shift`): left by half the combo digits' width
 *   (`SkinJudge`).
 */
export function writeBeatorajaPlayOffset(
  id: number,
  input: BeatorajaPlayOffsetInput,
  out: BeatorajaLiveOffset,
): boolean {
  if (id === SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P || id === SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P) {
    const side = id === SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P ? 1 : 2;
    const combo = input.plateCombos?.[side - 1] ?? 0;
    const digits = combo <= 0 ? 1 : Math.floor(Math.log10(combo)) + 1;
    const { width, space } = input.comboDigits[side];
    return setOffset(out, -((width + space) * digits) / 2, 0, 0);
  }
  if (id === OFFSET_LIFT) {
    const lift = input.cover ? resolveLaneCover(input.cover).lift : 0;
    return lift !== 0 ? setOffset(out, 0, lift * input.laneHeight, 0) : false;
  }
  if (id === OFFSET_LANECOVER) {
    return setOffset(out, 0, input.cover ? -resolveLaneCover(input.cover).sudden * input.laneHeight || 0 : 0, 0);
  }
  if (id === OFFSET_HIDDEN_COVER) {
    if (input.cover === undefined || !input.cover.hiddenOn) return setOffset(out, 0, 0, -255);
    return setOffset(out, 0, resolveLaneCover(input.cover).hidden * input.laneHeight, 0);
  }
  return false;
}

/** The gauge as a percentage of its maximum (the gauge element's fill); 0 without a gauge. */
export function beatorajaGaugePercent(gauge: BeatorajaGaugeInput | undefined): number {
  return gauge !== undefined ? gaugePercent(gauge) : 0;
}
