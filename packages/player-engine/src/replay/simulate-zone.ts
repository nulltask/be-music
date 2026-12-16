import {
  isJudgedZoneOpen,
  judgedZoneDueUs,
  judgedZoneLane,
  recordJudgedZoneHit,
  resolveJudgedZoneJudge,
  resolveZonePress,
  type JudgedZoneRule,
} from '../ruleset/judged-zone.ts';
import type { RulesetJudgeIndex } from '../ruleset/judge.ts';
import type { ReplayNote } from './format.ts';

/**
 * The replay simulator's side of a judged FREE ZONE (`ReplayNote.zone`), kept as the engine's judge core keeps it
 * (`core/judge-core-zone.ts`): both apply the rules of `ruleset/judged-zone.ts`.
 */

/** What the simulator's note needs for a zone: `zone` on the note a zone is judged as, `innerOf` on an inner note. */
export interface SimZoneNote<N> {
  timeUs: number;
  judged: boolean;
  isLong: boolean;
  /** For a zone's note, the time the zone is judged past (`judgedZoneDueUs`): it moves as inner notes are hit. */
  missDeadlineUs: number;
  /** The note a zone is judged as: at the zone's end on its scratch lane, never a press candidate. */
  zone?: SimZone<N>;
  /** An inner note: a press candidate that is not in its lane's notes. */
  innerOf?: SimZone<N>;
}

export interface SimZone<N> {
  note: N;
  startUs: number;
  endUs: number;
  /** The last microsecond a press still falls in the zone. */
  closeUs: number;
  inner: N[];
  /** Each inner note's miss deadline, `-Infinity` once it was hit. */
  pending: number[];
  pressed: boolean;
  hits: number;
  topHits: number;
  broken: boolean;
  /** The rule the zone is judged by (`ReplayNote.zoneRule`). */
  rule?: JudgedZoneRule;
}

interface SimZoneLane<N> {
  notes: N[];
  /** The zones played on the lane, by start. */
  zones?: SimZone<N>[];
}

/**
 * Builds the zones of a recorded chart: each is one note of the scratch lane beside its column, at its end, and holds
 * the inner notes recorded inside it — the first zone by start that covers the note on its lane, as the engine links
 * them. `laneFor` returns `undefined` for a lane whose notes are not judged; `createNote` makes a tap of a lane with
 * its miss deadline.
 */
export function buildSimZones<N extends SimZoneNote<N>, L extends SimZoneLane<N>>(
  notes: readonly ReplayNote[],
  laneFor: (channel: string) => L | undefined,
  createNote: (lane: L, timeUs: number) => N,
): void {
  const recorded = notes.filter((note) => note.zone === true && note.type === 'freezone');
  if (recorded.length === 0) return;
  const lanes = new Map<string, L>();
  for (const zoneNote of recorded.sort((left, right) => left.timeUs - right.timeUs)) {
    const channel = judgedZoneLane(zoneNote.channel);
    const endUs = zoneNote.endTimeUs;
    const lane = channel === undefined ? undefined : laneFor(channel);
    if (channel === undefined || lane === undefined || endUs === undefined || !(endUs > zoneNote.timeUs)) continue;
    lanes.set(channel, lane);
    const note = createNote(lane, endUs);
    // A tap's miss deadline at the zone's end is the last microsecond it could be pressed.
    const closeUs = note.missDeadlineUs;
    note.missDeadlineUs = endUs;
    note.zone = {
      note,
      startUs: zoneNote.timeUs,
      endUs,
      closeUs,
      inner: [],
      pending: [],
      pressed: false,
      hits: 0,
      topHits: 0,
      broken: false,
      ...(zoneNote.zoneRule !== undefined ? { rule: zoneNote.zoneRule } : {}),
    };
    (lane.zones ??= []).push(note.zone);
    lane.notes.push(note);
  }
  for (const recordedInner of notes) {
    if (recordedInner.zoneInner !== true || recordedInner.type !== 'normal') continue;
    const lane = lanes.get(recordedInner.channel);
    const timeUs = recordedInner.timeUs;
    const zone = lane?.zones?.find((entry) => entry.startUs <= timeUs && timeUs <= entry.endUs);
    if (lane === undefined || zone === undefined) continue;
    const inner = createNote(lane, timeUs);
    inner.innerOf = zone;
    zone.inner.push(inner);
    zone.pending.push(inner.missDeadlineUs);
    zone.note.missDeadlineUs = judgedZoneDueUs(zone.endUs, zone.closeUs, zone.pending);
  }
}

/** Whether `note` is a recorded inner note {@link buildSimZones} gave to a zone of `lane`. */
export function isSimZoneInner<N>(lane: SimZoneLane<N> | undefined, note: ReplayNote): boolean {
  if (note.zoneInner !== true || note.type !== 'normal') return false;
  return lane?.zones?.some((zone) => zone.startUs <= note.timeUs && note.timeUs <= zone.endUs) === true;
}

/**
 * A press in a judged FREE ZONE, as the engine's judge core handles it: the first open zone of the pressed lanes is
 * marked pressed, and `resolveZonePress` says whether the press hits an inner note or is silent (`true`: nothing else
 * is judged), or is judged as usual (`false`). `scored` is the note the ruleset picked, when it is in a window.
 */
export function pressSimZones<N extends SimZoneNote<N>>(
  lanes: readonly SimZoneLane<N>[],
  timeUs: number,
  scored: { note: N; judge: RulesetJudgeIndex } | undefined,
): boolean {
  let open: SimZone<N> | undefined;
  let any = false;
  for (const lane of lanes) {
    for (const zone of lane.zones ?? []) {
      any = true;
      if (zone.note.judged || !isJudgedZoneOpen(zone, timeUs)) continue;
      if (open === undefined || zone.startUs < open.startUs) open = zone;
      break;
    }
  }
  if (!any) return false;
  if (open !== undefined) open.pressed = true;
  const zone = scored?.note.innerOf;
  const action = resolveZonePress(
    open !== undefined,
    scored === undefined ? 'none' : zone !== undefined ? 'inner' : scored.note.isLong ? 'long' : 'tap',
    scored?.judge,
  );
  if (action === 'judge') return false;
  if (action === 'inner' && scored !== undefined && zone !== undefined) {
    recordJudgedZoneHit(zone, scored.judge);
    scored.note.judged = true;
    zone.pending[zone.inner.indexOf(scored.note)] = Number.NEGATIVE_INFINITY;
    zone.note.missDeadlineUs = judgedZoneDueUs(zone.endUs, zone.closeUs, zone.pending);
  }
  return true;
}

/** The judgment of a zone's note as it falls due, by its rule: 0 PGREAT, 1 GREAT, 2 GOOD, or 4 (a missed POOR). */
export function resolveSimZoneJudge<N>(zone: SimZone<N>): 0 | 1 | 2 | 4 {
  return resolveJudgedZoneJudge(zone.rule, zone, zone.inner.length);
}
