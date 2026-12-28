import {
  countsAsZoneHit,
  createZoneLookup,
  isJudgedZoneOpen,
  judgedZoneDueUs,
  judgedZoneJudge,
  judgedZoneLane,
  resolveZonePress,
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
}

/** What the simulator's lane keeps of the judged FREE ZONEs played on it. */
export interface SimZoneLane<N> {
  notes: N[];
  /** The zones played on the lane, by start. */
  zones?: SimZone<N>[];
  /** The first of `zones` a time lies in. */
  zoneAt?: (timeUs: number) => SimZone<N> | undefined;
  /** The first of `zones` not judged yet, or one before it ({@link firstPendingSimZone}). */
  zoneCursor?: number;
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
  createNote: (lane: L, timeUs: number, recorded: ReplayNote) => N,
): void {
  const recorded = notes.filter((note) => note.zone === true && note.type === 'freezone');
  if (recorded.length === 0) return;
  const lanes = new Map<string, L>();
  for (const zoneNote of recorded.sort((left, right) => left.timeUs - right.timeUs)) {
    const channel = judgedZoneLane(zoneNote.channel);
    const endUs = zoneNote.playedEndTimeUs ?? zoneNote.endTimeUs;
    const lane = channel === undefined ? undefined : laneFor(channel);
    if (channel === undefined || lane === undefined || endUs === undefined || !(endUs > zoneNote.timeUs)) continue;
    lanes.set(channel, lane);
    const note = createNote(lane, endUs, zoneNote);
    // A tap's miss deadline at the zone's end is the last microsecond it could be pressed.
    const closeUs = note.missDeadlineUs;
    note.missDeadlineUs = endUs;
    note.zone = { note, startUs: zoneNote.timeUs, endUs, closeUs, inner: [], pending: [], pressed: false, hits: 0 };
    (lane.zones ??= []).push(note.zone);
    lane.notes.push(note);
  }
  for (const lane of lanes.values()) lane.zoneAt = createZoneLookup(lane.zones!);
  for (const recordedInner of notes) {
    if (recordedInner.zoneInner !== true || recordedInner.type !== 'normal') continue;
    const lane = lanes.get(recordedInner.channel);
    const timeUs = recordedInner.timeUs;
    const zone = lane?.zoneAt?.(timeUs);
    if (lane === undefined || zone === undefined) continue;
    const inner = createNote(lane, timeUs, recordedInner);
    inner.innerOf = zone;
    zone.inner.push(inner);
    zone.pending.push(inner.missDeadlineUs);
    zone.note.missDeadlineUs = judgedZoneDueUs(zone.endUs, zone.closeUs, zone.pending);
  }
}

/** Whether `note` is a recorded inner note {@link buildSimZones} gave to a zone of `lane`. */
export function isSimZoneInner<N>(lane: SimZoneLane<N> | undefined, note: ReplayNote): boolean {
  if (note.zoneInner !== true || note.type !== 'normal') return false;
  return lane?.zoneAt?.(note.timeUs) !== undefined;
}

/**
 * Where to look for the zones of `lane` not judged yet: every one before it is judged, and stays so. Zones are judged
 * as they end, so a press does not pass all those the play is through with.
 */
export function firstPendingSimZone<N extends SimZoneNote<N>>(lane: SimZoneLane<N>): number {
  const { zones = [] } = lane;
  let cursor = lane.zoneCursor ?? 0;
  while (cursor < zones.length && zones[cursor]!.note.judged) cursor += 1;
  lane.zoneCursor = cursor;
  return cursor;
}

/** The zone a press on `lanes` at `timeUs` falls in: the first one, by start, that is open and not judged yet. */
export function findOpenSimZone<N extends SimZoneNote<N>>(
  lanes: readonly SimZoneLane<N>[],
  timeUs: number,
): SimZone<N> | undefined {
  let open: SimZone<N> | undefined;
  for (const lane of lanes) {
    const { zones = [] } = lane;
    for (let index = firstPendingSimZone(lane); index < zones.length; index += 1) {
      const zone = zones[index]!;
      if (zone.startUs > timeUs) break;
      if (zone.note.judged || !isJudgedZoneOpen(zone, timeUs)) continue;
      if (open === undefined || zone.startUs < open.startUs) open = zone;
      break;
    }
  }
  return open;
}

/**
 * A press in a judged FREE ZONE, as the engine's judge core handles it: the zone it falls in is marked pressed, and
 * `resolveZonePress` says whether the press hits an inner note or is silent (`true`: nothing else is judged), or is
 * judged as usual (`false`). `scored` is the note the ruleset picked, when it is in a window. `open` is the zone a press
 * that waited fell in, which may have been judged since; it is looked up otherwise.
 */
export function pressSimZones<N extends SimZoneNote<N>>(
  lanes: readonly SimZoneLane<N>[],
  timeUs: number,
  scored: { note: N; judge: RulesetJudgeIndex } | undefined,
  open: SimZone<N> | undefined = findOpenSimZone(lanes, timeUs),
): boolean {
  if (open !== undefined) open.pressed = true;
  const zone = scored?.note.innerOf;
  const action = resolveZonePress(
    open !== undefined,
    scored === undefined ? 'none' : zone !== undefined ? 'inner' : scored.note.isLong ? 'long' : 'tap',
    scored?.judge,
  );
  if (action === 'judge') return false;
  if (action === 'inner' && scored !== undefined && zone !== undefined) {
    zone.pressed = true;
    scored.note.judged = true;
    zone.pending[zone.inner.indexOf(scored.note)] = Number.NEGATIVE_INFINITY;
    if (countsAsZoneHit(scored.judge)) zone.hits += 1;
    zone.note.missDeadlineUs = judgedZoneDueUs(zone.endUs, zone.closeUs, zone.pending);
  }
  return true;
}

/** The judgment of a zone's note as it falls due: 0 PGREAT or 1 GREAT when pressed, 4 (a missed POOR) otherwise. */
export function resolveSimZoneJudge<N>(zone: SimZone<N>): 0 | 1 | 4 {
  return judgedZoneJudge(zone.pressed, zone.hits, zone.inner.length);
}
