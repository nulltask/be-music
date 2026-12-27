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
 * - Of the ordinary objects at one place the lane keeps the last line's, see {@link keepLaneObjects}.
 */
export function pairLaneObjects<T extends LaneSpot>(
  objects: readonly T[],
  { inTurn = true }: { inTurn?: boolean } = {},
): LanePairs<T> {
  const pairs: Array<{ start: T; end: T }> = [];
  const strayEnds: T[] = [];
  const endSounds = new Map<T, T>();
  let open: T | undefined;
  /** Whether no object has come since `open`. */
  let isNext = false;
  let last: T | undefined;
  for (let from = 0, to = 0; from < objects.length; from = to) {
    while (to < objects.length && objects[to]!.at === objects[from]!.at) to += 1;
    const place = to - from === 1 ? [objects[from]!] : objects.slice(from, to);
    const turns = place.filter(({ role }) => role === 'in-turn');
    if (turns.length > 0) {
      last = undefined;
      if (!inTurn) continue;
      for (const object of turns) {
        if (open !== undefined) pairs.push({ start: open, end: object });
        open = open === undefined ? object : undefined;
        isNext = true;
      }
      continue;
    }
    for (const object of keepLaneObjects(place, endSounds)) {
      const { role } = object;
      const start = role === 'lnobj' && isNext && open !== undefined ? open : last;
      if (role === 'note') last = object;
      else if (start === undefined || (role === 'end' && start.role === 'lnobj')) {
        strayEnds.push(object);
        last = role === 'lnobj' ? object : undefined;
      } else {
        if (object.at > start.at) pairs.push({ start, end: object });
        else strayEnds.push(object);
        if (start === open) open = undefined;
        last = undefined;
      }
      isNext = false;
    }
  }
  return { pairs, open, strayEnds, endSounds };
}

/**
 * Of the ordinary objects and end objects at one place of a lane, those that count. A later line's object replaces the
 * earlier ones, as cmds and beatoraja read duplicate lines, so a replaced end object ends no note and a replaced start
 * begins none. One whose line order is known replaces those without one, such as a note added in the editor; those
 * without one replace nothing.
 *
 * Where a KaleidBeat end object and an ordinary object share a place, the end object stays the note's end whatever the
 * line order, and the ordinary one is its end sound, put into `endSounds`. `#LNOBJ` follows the line order alone.
 */
function keepLaneObjects<T extends LaneSpot>(place: readonly T[], endSounds: Map<T, T>): readonly T[] {
  if (place.length === 1) return place;
  let winner: T | undefined;
  for (const object of place)
    if (object.order !== undefined && (winner === undefined || object.order > winner.order!)) winner = object;
  const kept = winner === undefined ? place : [winner];
  const [end] = place.filter(({ role }) => role === 'end').slice(-1);
  const isNote = ({ role }: T): boolean => role === 'note';
  const [sound] = (kept.some(isNote) ? kept : place).filter(isNote).slice(-1);
  if (end === undefined || sound === undefined) return kept;
  endSounds.set(end, sound);
  return place.filter((object) => object === end || (object !== sound && kept.includes(object)));
}
