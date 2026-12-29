import type { BeMusicReplay } from './format.ts';
import {
  expectFields,
  expectFiniteNumber,
  oneOf,
  parseBoolean,
  ReplayParseError,
  type FieldNames,
  type RawFields,
} from './parse.ts';

/**
 * What the player saw and how fast the play ran, apart from what was judged: the hi-speed, the lane covers (SUDDEN+,
 * HIDDEN+, LIFT) and the tempo, at the start and every change during the play. None of it changes a judgment (inputs
 * and notes are in chart time), so a re-simulation ignores it; a replay or a ghost reads it to show the play as it
 * looked, as far as its viewer asks ({@link ReplayPlaybackOptions}).
 */

/** One play side's lane cover, each part as a fraction (0 to 1) of the lane height; 0 = off. */
export interface ReplayLaneCover {
  side: '1P' | '2P';
  /** SUDDEN+: the cover over the top of the lanes. */
  sudden: number;
  /** HIDDEN+: the cover just above the judgement line. */
  hidden: number;
  /** LIFT: how far the judgement line is raised. */
  lift: number;
}

/** What the scene kept the scroll speed of: nothing, the chart's fastest, slowest, average or first BPM, or every BPM. */
export type ReplayHSFix = 'OFF' | 'MAXBPM' | 'MINBPM' | 'AVERAGE' | 'CONSTANT' | 'STARTBPM';

/** The view settings in force, or the ones that changed: every field is optional in a change. */
export interface ReplayViewState {
  /** The scroll speed multiplier the scene drew with (its own hi-speed scale, {@link hiSpeedScale}). */
  hiSpeed?: number;
  /**
   * The scale {@link hiSpeed} is on, named by the scene family that drew it (`be-music` for the built-in and LR2
   * scenes, `beatoraja`): the same hi-speed scrolls at another speed on another scale. Absent = the viewer's own.
   */
  hiSpeedScale?: string;
  /** The hi-speed fix the scene kept the scroll with. */
  hsFix?: ReplayHSFix;
  /** Whether the lanes showed where the BPM changes (beatoraja's BPM GUIDE). */
  bpmGuide?: boolean;
  /**
   * How long a note stays visible below SUDDEN+, in ms (the white number; × 0.6 is the green number), at the chart's main
   * BPM and without `#SCROLL` / `#SPEED`, so the speed compares across scenes and hi-speed scales.
   */
  visibleMs?: number;
  /** The lane covers per play side that has lanes. A change lists only the sides that changed. */
  covers?: ReplayLaneCover[];
}

/** A view change during the play, at a chart time (µs, the replay's clock). */
export interface ReplayViewChange extends ReplayViewState {
  timeUs: number;
}

/** A tempo change during the play (`PlayerOptions.speed`), at a chart time (µs). */
export interface ReplayTempoChange {
  timeUs: number;
  tempo: number;
}

/**
 * Which recorded settings a replay or ghost reproduces; the rest stay the viewer's own. Hosts offer these as options.
 * All on by default.
 */
export interface ReplayPlaybackOptions {
  tempo: boolean;
  hiSpeed: boolean;
  /** SUDDEN+ and HIDDEN+. */
  covers: boolean;
  lift: boolean;
}

export const DEFAULT_REPLAY_PLAYBACK_OPTIONS: Readonly<ReplayPlaybackOptions> = {
  tempo: true,
  hiSpeed: true,
  covers: true,
  lift: true,
};

/**
 * The view settings in force at `timeUs`: `initial` with every change at or before it applied in order (a cover change
 * replaces that side's cover).
 */
export function resolveReplayViewAt(
  initial: ReplayViewState | undefined,
  changes: readonly ReplayViewChange[] | undefined,
  timeUs: number,
): ReplayViewState {
  const state: ReplayViewState = cloneView(initial ?? {});
  for (const change of changes ?? []) {
    if (change.timeUs > timeUs) break;
    const { timeUs: _timeUs, covers, ...rest } = change;
    Object.assign(state, rest);
    if (covers !== undefined) {
      const merged = new Map((state.covers ?? []).map((cover) => [cover.side, cover]));
      for (const cover of covers) merged.set(cover.side, { ...cover });
      state.covers = [...merged.values()].sort((left, right) => left.side.localeCompare(right.side));
    }
  }
  return state;
}

/** The tempo in force at `timeUs`: `initial` (1 when absent), then the last change at or before it. */
export function resolveReplayTempoAt(
  initial: number | undefined,
  changes: readonly ReplayTempoChange[] | undefined,
  timeUs: number,
): number {
  let tempo = initial ?? 1;
  for (const change of changes ?? []) {
    if (change.timeUs > timeUs) break;
    tempo = change.tempo;
  }
  return tempo;
}

/**
 * The tempo a play ran at: the one it started at, the changes during it (in chart time) and the speed the chart itself
 * sets (`#OPTION`), which multiplies them all.
 */
export interface PlayedTempo {
  /** The player's tempo at the start; 1 when absent. */
  readonly tempo?: number;
  readonly changes?: readonly ReplayTempoChange[];
  /** The chart's own speed (`chart.chartPlayOptions`); 1 when absent. */
  readonly baseSpeed?: number;
}

/**
 * Where a play is, in seconds of play. Chart time is not that: at tempo 0.5 the chart takes twice as long to play as its
 * own length says.
 */
export interface PlayTime {
  /** How long the play has run. */
  readonly playedSeconds: number;
  /** How long the whole chart takes: what was played as it was played, the rest at the tempo now in force. */
  readonly lengthSeconds: number;
}

/** The tempo the play of `replay` ran at. */
export function resolvePlayedTempo(replay: Partial<Pick<BeMusicReplay, 'play' | 'chart'>>): PlayedTempo {
  const baseSpeed = replay.chart?.chartPlayOptions?.options.baseSpeed;
  return {
    ...(replay.play?.tempo !== undefined ? { tempo: replay.play.tempo } : {}),
    ...(replay.play?.tempoChanges !== undefined ? { changes: replay.play.tempoChanges } : {}),
    ...(baseSpeed !== undefined ? { baseSpeed } : {}),
  };
}

/**
 * The seconds of play the chart takes from chart second `startSeconds` (its start; below 0 for a play that starts before
 * its chart) to `chartSeconds` at the tempo `played`; 0 before the start.
 */
export function chartToPlaySeconds(chartSeconds: number, played: PlayedTempo, startSeconds = 0): number {
  if (!(chartSeconds > startSeconds)) return 0;
  let tempo = played.tempo ?? 1;
  let from = startSeconds;
  let seconds = 0;
  for (const change of played.changes ?? []) {
    const at = Math.max(from, change.timeUs / 1e6);
    if (at >= chartSeconds) break;
    seconds += (at - from) / tempo;
    from = at;
    tempo = change.tempo;
  }
  return (seconds + (chartSeconds - from) / tempo) / (played.baseSpeed ?? 1);
}

/** The {@link PlayTime} of a play at chart second `chartSeconds` of a chart `totalSeconds` of chart time long. */
export function resolvePlayTime(chartSeconds: number, totalSeconds: number, played: PlayedTempo): PlayTime {
  return {
    playedSeconds: chartToPlaySeconds(chartSeconds, played),
    lengthSeconds: chartToPlaySeconds(totalSeconds, played),
  };
}

/** Whether a play ran at any tempo other than 1, at its start or after a change. */
export function playedAtAnotherTempo(play: { tempo?: number; tempoChanges?: readonly ReplayTempoChange[] }): boolean {
  return (play.tempo ?? 1) !== 1 || (play.tempoChanges ?? []).some((change) => change.tempo !== 1);
}

/**
 * The view a replay or ghost shows at `timeUs`: the recorded view for what `replay` reproduces, the viewer's own
 * (`own`) for the rest. The tempo is resolved apart ({@link resolveReplayTempoAt}).
 */
export function resolveReplayView(
  recorded: ReplayViewState,
  own: ReplayViewState,
  replay: Readonly<ReplayPlaybackOptions>,
): ReplayViewState {
  const view: ReplayViewState = cloneView(own);
  if (replay.hiSpeed) {
    if (recorded.hiSpeed !== undefined) view.hiSpeed = recorded.hiSpeed;
    // The recorded hi-speed is on the recorded scale; one recorded without a scale is taken to be on the viewer's.
    if (recorded.hiSpeedScale !== undefined) view.hiSpeedScale = recorded.hiSpeedScale;
    if (recorded.hsFix !== undefined) view.hsFix = recorded.hsFix;
    if (recorded.visibleMs !== undefined) view.visibleMs = recorded.visibleMs;
  }
  if ((replay.covers || replay.lift) && recorded.covers !== undefined) {
    const ownCovers = new Map((own.covers ?? []).map((cover) => [cover.side, cover]));
    view.covers = recorded.covers.map((cover) => {
      const mine = ownCovers.get(cover.side) ?? { side: cover.side, sudden: 0, hidden: 0, lift: 0 };
      return {
        side: cover.side,
        sudden: replay.covers ? cover.sudden : mine.sudden,
        hidden: replay.covers ? cover.hidden : mine.hidden,
        lift: replay.lift ? cover.lift : mine.lift,
      };
    });
  }
  return view;
}

/**
 * The hi-speed a scene on `scale` draws to show `view` (a {@link resolveReplayView} result): `view.hiSpeed` when it is
 * on the same scale (or names none), else the hi-speed that shows `view.visibleMs`, which `fromVisibleMs` works out
 * with the scene's own lane height and covers, else the recorded `view.hiSpeed` when nothing converts it. `undefined`
 * when the view has no speed at all.
 */
export function resolveReplayHiSpeed(
  view: ReplayViewState,
  scale: string,
  fromVisibleMs: (visibleMs: number) => number | undefined,
): number | undefined {
  const sameScale = view.hiSpeedScale === undefined || view.hiSpeedScale === scale;
  if (sameScale && view.hiSpeed !== undefined) return view.hiSpeed;
  if (view.visibleMs !== undefined && view.visibleMs > 0) {
    const converted = fromVisibleMs(view.visibleMs);
    if (converted !== undefined && Number.isFinite(converted) && converted > 0) return converted;
  }
  return sameScale ? undefined : view.hiSpeed;
}

const COVER_EPSILON = 1e-6;

function sameCover(left: ReplayLaneCover, right: ReplayLaneCover): boolean {
  return (
    Math.abs(left.sudden - right.sudden) < COVER_EPSILON &&
    Math.abs(left.hidden - right.hidden) < COVER_EPSILON &&
    Math.abs(left.lift - right.lift) < COVER_EPSILON
  );
}

/**
 * What changed from `previous` to `next`, as a {@link ReplayViewChange} without its time: each scalar field whose value
 * differs (a field `next` leaves out is not a change), and the full cover of each side whose cover differs. `undefined`
 * when nothing did.
 */
export function diffReplayView(previous: ReplayViewState, next: ReplayViewState): ReplayViewState | undefined {
  const change: ReplayViewState = {};
  let changed = false;
  if (next.hiSpeed !== undefined && next.hiSpeed !== previous.hiSpeed) {
    change.hiSpeed = next.hiSpeed;
    changed = true;
  }
  if (next.hiSpeedScale !== undefined && next.hiSpeedScale !== previous.hiSpeedScale) {
    change.hiSpeedScale = next.hiSpeedScale;
    changed = true;
  }
  if (next.hsFix !== undefined && next.hsFix !== previous.hsFix) {
    change.hsFix = next.hsFix;
    changed = true;
  }
  if (next.bpmGuide !== undefined && next.bpmGuide !== previous.bpmGuide) {
    change.bpmGuide = next.bpmGuide;
    changed = true;
  }
  if (next.visibleMs !== undefined && next.visibleMs !== previous.visibleMs) {
    change.visibleMs = next.visibleMs;
    changed = true;
  }
  if (next.covers !== undefined) {
    const before = new Map((previous.covers ?? []).map((cover) => [cover.side, cover]));
    const covers = next.covers.filter((cover) => {
      const old = before.get(cover.side);
      return old === undefined || !sameCover(old, cover);
    });
    if (covers.length > 0) {
      change.covers = covers.map((cover) => ({ ...cover }));
      changed = true;
    }
  }
  return changed ? change : undefined;
}

/**
 * `view` at the precision a replay records it, so float noise (`0.09999999999999999` for a cover of 0.1 computed as
 * `ratio × (1 - lift)`) neither lands in the log nor counts as a change: the hi-speed on the 1/1000 grid hosts step
 * it on, the visible time to whole ms, and each cover part to 4 decimals (1/10000 of the lane height). Scenes round
 * the view they record with this.
 */
export function roundReplayView(view: ReplayViewState): ReplayViewState {
  const rounded: ReplayViewState = { ...view };
  if (view.hiSpeed !== undefined) rounded.hiSpeed = roundTo(view.hiSpeed, 1000);
  if (view.visibleMs !== undefined) rounded.visibleMs = Math.round(view.visibleMs);
  if (view.covers !== undefined) {
    rounded.covers = view.covers.map((cover) => ({
      side: cover.side,
      sudden: roundTo(cover.sudden, 10_000),
      hidden: roundTo(cover.hidden, 10_000),
      lift: roundTo(cover.lift, 10_000),
    }));
  }
  return rounded;
}

function roundTo(value: number, steps: number): number {
  return Math.round(value * steps) / steps;
}

/** Folds a live view into the view changes a replay records: {@link createReplayViewCoalescer}. */
export interface ReplayViewCoalescer {
  /**
   * Takes the view in force at `nowMs` (any monotonic clock, e.g. the host's frame time) and returns the change to
   * record now, if any: everything that changed since the last change it returned, at most one every `minIntervalMs`.
   * A change held back is returned on a later call once the interval has passed, merged with what changed meanwhile.
   */
  observe(view: ReplayViewState, nowMs: number): ReplayViewState | undefined;
  /**
   * Returns what changed since the last change it returned, whatever the interval: called once as the play ends, so a
   * change still held back is not lost.
   */
  flush(view: ReplayViewState): ReplayViewState | undefined;
}

/**
 * Coalesces a scene's live view (sampled each frame) into the changes its replay records, so a wheel spin or a held
 * key records a handful of changes instead of one per frame: `initial` is the view recorded at the start
 * (`play.view`), and a change is returned at most every `minIntervalMs` (default 100 ms) — the first one at once.
 */
export function createReplayViewCoalescer(
  initial: ReplayViewState,
  options: { minIntervalMs?: number } = {},
): ReplayViewCoalescer {
  const minIntervalMs = options.minIntervalMs ?? 100;
  let recorded = cloneView(initial);
  let lastAtMs = -Infinity;
  return {
    observe: (view, nowMs) => {
      if (nowMs - lastAtMs < minIntervalMs) return undefined;
      const change = diffReplayView(recorded, view);
      if (change === undefined) return undefined;
      recorded = resolveReplayViewAt(recorded, [{ timeUs: 0, ...change }], 0);
      lastAtMs = nowMs;
      return change;
    },
    flush: (view) => {
      const change = diffReplayView(recorded, view);
      if (change === undefined) return undefined;
      recorded = resolveReplayViewAt(recorded, [{ timeUs: 0, ...change }], 0);
      return change;
    },
  };
}

function cloneView(view: ReplayViewState): ReplayViewState {
  const copy: ReplayViewState = { ...view };
  if (view.covers !== undefined) copy.covers = view.covers.map((cover) => ({ ...cover }));
  return copy;
}

const SIDES: ReadonlySet<string> = new Set(['1P', '2P']);

function parseFraction(value: unknown, path: string): number {
  const fraction = expectFiniteNumber(value, path);
  if (fraction < 0 || fraction > 1) throw new ReplayParseError(`${path}: expected a fraction from 0 to 1`);
  return fraction;
}

const parseHSFix = oneOf<ReplayHSFix>({
  OFF: true,
  MAXBPM: true,
  MINBPM: true,
  AVERAGE: true,
  CONSTANT: true,
  STARTBPM: true,
});

const LANE_COVER_FIELDS: FieldNames<ReplayLaneCover> = { side: true, sudden: true, hidden: true, lift: true };
const VIEW_FIELDS: FieldNames<ReplayViewState> = {
  hiSpeed: true,
  hiSpeedScale: true,
  hsFix: true,
  bpmGuide: true,
  visibleMs: true,
  covers: true,
};
const VIEW_CHANGE_FIELDS: FieldNames<ReplayViewChange> = { ...VIEW_FIELDS, timeUs: true };
const TEMPO_CHANGE_FIELDS: FieldNames<ReplayTempoChange> = { timeUs: true, tempo: true };

/** Reads the recorded view a play started with (`play.view`). */
export function parseReplayViewState(raw: unknown, path: string): ReplayViewState {
  return parseViewFields(expectFields<ReplayViewState>(raw, path, VIEW_FIELDS), path);
}

function parseViewFields(raw: RawFields<ReplayViewState>, path: string): ReplayViewState {
  const view: ReplayViewState = {};
  if (raw.hiSpeed !== undefined) {
    const hiSpeed = expectFiniteNumber(raw.hiSpeed, `${path}.hiSpeed`);
    if (!(hiSpeed > 0)) throw new ReplayParseError(`${path}.hiSpeed: expected a positive number`);
    view.hiSpeed = hiSpeed;
  }
  if (raw.hiSpeedScale !== undefined) {
    if (typeof raw.hiSpeedScale !== 'string') throw new ReplayParseError(`${path}.hiSpeedScale: expected a string`);
    view.hiSpeedScale = raw.hiSpeedScale;
  }
  if (raw.hsFix !== undefined) {
    view.hsFix = parseHSFix(raw.hsFix, `${path}.hsFix`);
  }
  if (raw.bpmGuide !== undefined) view.bpmGuide = parseBoolean(raw.bpmGuide, `${path}.bpmGuide`);
  if (raw.visibleMs !== undefined) {
    const visibleMs = expectFiniteNumber(raw.visibleMs, `${path}.visibleMs`);
    if (visibleMs < 0) throw new ReplayParseError(`${path}.visibleMs: expected a non-negative number`);
    view.visibleMs = visibleMs;
  }
  if (raw.covers !== undefined) {
    if (!Array.isArray(raw.covers)) throw new ReplayParseError(`${path}.covers: expected an array`);
    view.covers = raw.covers.map((entry, index) => {
      const coverPath = `${path}.covers[${index}]`;
      const cover = expectFields<ReplayLaneCover>(entry, coverPath, LANE_COVER_FIELDS);
      if (typeof cover.side !== 'string' || !SIDES.has(cover.side)) {
        throw new ReplayParseError(`${coverPath}.side: expected '1P' | '2P'`);
      }
      return {
        side: cover.side as '1P' | '2P',
        sudden: parseFraction(cover.sudden, `${coverPath}.sudden`),
        hidden: parseFraction(cover.hidden, `${coverPath}.hidden`),
        lift: parseFraction(cover.lift, `${coverPath}.lift`),
      };
    });
  }
  return view;
}

/** Reads `play.viewChanges`: changes in chart-time order. */
export function parseReplayViewChanges(raw: unknown, path: string): ReplayViewChange[] {
  if (!Array.isArray(raw)) throw new ReplayParseError(`${path}: expected an array`);
  let last = -Infinity;
  return raw.map((entry, index) => {
    const changePath = `${path}[${index}]`;
    const record = expectFields<ReplayViewChange>(entry, changePath, VIEW_CHANGE_FIELDS);
    const timeUs = expectFiniteNumber(record.timeUs, `${changePath}.timeUs`);
    if (timeUs < last) throw new ReplayParseError(`${changePath}.timeUs: expected changes in time order`);
    last = timeUs;
    return { timeUs, ...parseViewFields(record, changePath) };
  });
}

/** Reads `play.tempoChanges`: positive tempos in chart-time order. */
export function parseReplayTempoChanges(raw: unknown, path: string): ReplayTempoChange[] {
  if (!Array.isArray(raw)) throw new ReplayParseError(`${path}: expected an array`);
  let last = -Infinity;
  return raw.map((entry, index) => {
    const changePath = `${path}[${index}]`;
    const record = expectFields<ReplayTempoChange>(entry, changePath, TEMPO_CHANGE_FIELDS);
    const timeUs = expectFiniteNumber(record.timeUs, `${changePath}.timeUs`);
    if (timeUs < last) throw new ReplayParseError(`${changePath}.timeUs: expected changes in time order`);
    last = timeUs;
    const tempo = expectFiniteNumber(record.tempo, `${changePath}.tempo`);
    if (!(tempo > 0)) throw new ReplayParseError(`${changePath}.tempo: expected a positive number`);
    return { timeUs, tempo };
  });
}
