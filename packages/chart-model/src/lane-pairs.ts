import { compareLineOrders } from './beats.ts';

/**
 * What an object does to the long notes of its lane: a `5x` / `6x` object starts and ends them in turn, `#LNOBJ` and
 * KaleidBeat's own end objects (`#CNOBJ`, `#HCNOBJ`, `#HLNOBJ`) end the ordinary object before them.
 */
export type LaneRole = 'in-turn' | 'lnobj' | 'end' | 'note';

/** An object of a lane as {@link pairLaneObjects} reads it. */
export interface LaneSpot {
  /** The place on the lane, in any unit that grows with the chart. */
  readonly at: number;
  readonly role: LaneRole;
  /** The order of its line (`bmsLineOrder`), where the chart keeps it. */
  readonly order?: number;
}

/** The long notes of one lane. */
export interface LanePairs<T extends LaneSpot> {
  /** The start and end object of each long note, in the order they end. A pair at one place is as short as a tap. */
  readonly pairs: ReadonlyArray<{ readonly start: T; readonly end: T }>;
  /** The `5x` / `6x` object nothing ends. */
  readonly open: T | undefined;
  /** The end objects with no note to end. An `#LNOBJ` among them can start a note of {@link pairs}. */
  readonly strayEnds: readonly T[];
  /** The ordinary object KaleidBeat plays at the release of a note, by the end object it shares a place with. */
  readonly endSounds: ReadonlyMap<T, T>;
}

/**
 * Pairs the objects of one lane, given in play order, into long notes:
 *
 * - `5x` / `6x` objects start and end a note in turn, as in LR2, also two at one place. The other objects at the place of
 *   one take no part, and no end object after one ends an ordinary object before it. Under `#LNTYPE 2` (`inTurn: false`)
 *   they are not paired here.
 * - An `#LNOBJ` object also ends the note a `5x` / `6x` object started when it is the next object of the lane: LR2 and
 *   beatoraja both read it so.
 * - An `#LNOBJ` object with no note to end is an ordinary object that the next one ends, as in LR2.
 * - Any other end object ends the ordinary object before it.
 * - Of the ordinary objects at one place the lane keeps the last line's, see {@link keepLaneObjects}. An `#LNOBJ` object
 *   replaces no note: the objects there count in the order of their lines, as in LR2. After the line of a note it ends
 *   that note where it starts, which leaves a tap; before it, it ends the note before.
 */
export function pairLaneObjects<T extends LaneSpot>(
  objects: readonly T[],
  { inTurn = true }: { inTurn?: boolean } = {},
): LanePairs<T> {
  const lane = new LanePairing<T>();
  for (let from = 0, to = 0; from < objects.length; from = to) {
    const first = objects[from]!;
    to = from + 1;
    while (to < objects.length && objects[to]!.at === first.at) to += 1;
    // Nearly every place holds one object, so it is taken without a list of its place.
    if (to - from === 1) {
      if (first.role !== 'in-turn') lane.takeObject(first);
      else lane.takeTurn(first, inTurn);
      continue;
    }
    const place = objects.slice(from, to);
    const turns = place.filter(({ role }) => role === 'in-turn');
    if (turns.length > 0) for (const object of turns) lane.takeTurn(object, inTurn);
    else for (const object of keepLaneObjects(place, lane.endSounds)) lane.takeObject(object);
  }
  const { pairs, open, strayEnds, endSounds } = lane;
  return { pairs, open, strayEnds, endSounds };
}

/** The long notes of a lane while {@link pairLaneObjects} goes along it. */
class LanePairing<T extends LaneSpot> {
  readonly pairs: Array<{ start: T; end: T }> = [];
  readonly strayEnds: T[] = [];
  readonly endSounds = new Map<T, T>();
  open: T | undefined = undefined;
  /** Whether no object has come since `open`. */
  private isNext = false;
  /** The object an end object to come ends. */
  private last: T | undefined = undefined;

  /** Takes a `5x` / `6x` object. */
  takeTurn(object: T, inTurn: boolean): void {
    this.last = undefined;
    if (!inTurn) return;
    if (this.open !== undefined) this.pairs.push({ start: this.open, end: object });
    this.open = this.open === undefined ? object : undefined;
    this.isNext = true;
  }

  /** Takes an ordinary or end object that counts at its place. */
  takeObject(object: T): void {
    const { role } = object;
    const start = role === 'lnobj' && this.isNext && this.open !== undefined ? this.open : this.last;
    if (role === 'note') this.last = object;
    else if (start === undefined || (role === 'end' && start.role === 'lnobj')) {
      this.strayEnds.push(object);
      this.last = role === 'lnobj' ? object : undefined;
    } else {
      if (object.at > start.at) this.pairs.push({ start, end: object });
      else this.strayEnds.push(object);
      if (start === this.open) this.open = undefined;
      this.last = undefined;
    }
    this.isNext = false;
  }
}

/**
 * Of the ordinary objects and end objects at one place of a lane, those that count. A later line's object replaces the
 * earlier ones, as cmds and beatoraja read duplicate lines, so a replaced end object ends no note and a replaced start
 * begins none. One whose line order is known replaces those without one, such as a note added in the editor; those
 * without one replace nothing.
 *
 * Where a KaleidBeat end object and an ordinary object share a place, the end object stays the note's end whatever the
 * line order, and the ordinary one is its end sound, put into `endSounds`.
 *
 * Beside an `#LNOBJ` object all those of a known line count, in the order of the lines.
 */
function keepLaneObjects<T extends LaneSpot>(place: readonly T[], endSounds: Map<T, T>): readonly T[] {
  if (place.length === 1) return place;
  const ordered = place.filter(({ order }) => order !== undefined);
  if (ordered.some(({ role }) => role === 'lnobj') && !place.some(({ role }) => role === 'end')) {
    return ordered.sort((left, right) => left.order! - right.order!);
  }
  const winner = place.reduce((last, object) => (isOfLaterLine(object, last) ? object : last));
  const kept = winner.order === undefined ? place : [winner];
  const [end] = place.filter(({ role }) => role === 'end').slice(-1);
  const isNote = ({ role }: T): boolean => role === 'note';
  const [sound] = (kept.some(isNote) ? kept : place).filter(isNote).slice(-1);
  if (end === undefined || sound === undefined) return kept;
  endSounds.set(end, sound);
  return place.filter((object) => object === end || (object !== sound && kept.includes(object)));
}

/**
 * The object of a known line that is the lane's note at a place: the last line's, but a note rather than an `#LNOBJ`
 * object, which LR2 and beatoraja both leave it. `undefined` where no line is known.
 */
export function selectLaneNote<T extends LaneSpot>(place: readonly T[]): T | undefined {
  const ordered = place.filter(({ order }) => order !== undefined);
  const notes = place.some(({ role }) => role === 'end') ? [] : ordered.filter(({ role }) => role === 'note');
  const [first, ...rest] = notes.length > 0 ? notes : ordered;
  return first && rest.reduce((last, object) => (isOfLaterLine(object, last) ? object : last), first);
}

/** Any lane does: only the lines of mines, which are never paired, are compared in another way. */
const PLAY_LANE_CHANNEL = '11';

function isOfLaterLine(left: LaneSpot, right: LaneSpot): boolean {
  return compareLineOrders({ bmsLineOrder: left.order }, { bmsLineOrder: right.order }, PLAY_LANE_CHANNEL) > 0;
}
