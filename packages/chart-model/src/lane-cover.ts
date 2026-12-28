/** A note as the place it takes on its lane: where it starts and, for a long note, where it ends. */
export interface LanePlace<Place> {
  readonly lane: string;
  readonly start: Place;
  readonly end?: Place;
}

/**
 * Tells whether the notes of a chart take a place on a lane: the place one starts on, and every place from the start of
 * a long note through its end, both included. LR2 and beatoraja leave out a mine there: LR2's loader gives a lane its
 * next object only when it starts after the one before it has ended (`LR2body.exe` 0x4b4f1a), and jbms-parser refuses a
 * mine on a note or inside a long note (`Section.java`, `BMSONDecoder.java`). `compare` orders two places, exactly.
 */
export function createLaneCover<Place>(
  notes: Iterable<LanePlace<Place>>,
  compare: (left: Place, right: Place) => number,
): (lane: string, place: Place) => boolean {
  const lanes = new Map<string, Array<{ start: Place; reach: Place }>>();
  for (const { lane, start, end } of notes) {
    const taken = { start, reach: end !== undefined && compare(end, start) > 0 ? end : start };
    const list = lanes.get(lane);
    if (list === undefined) lanes.set(lane, [taken]);
    else list.push(taken);
  }
  for (const list of lanes.values()) {
    list.sort((left, right) => compare(left.start, right.start));
    // `reach` becomes the furthest place any note up to here takes.
    for (let index = 1; index < list.length; index += 1) {
      const before = list[index - 1]!.reach;
      if (compare(before, list[index]!.reach) > 0) list[index]!.reach = before;
    }
  }
  return (lane, place) => {
    const list = lanes.get(lane);
    if (list === undefined) return false;
    let low = 0;
    let high = list.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare(list[middle]!.start, place) <= 0) low = middle + 1;
      else high = middle;
    }
    return low > 0 && compare(list[low - 1]!.reach, place) >= 0;
  };
}
