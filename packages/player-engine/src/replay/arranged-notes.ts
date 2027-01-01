import type { ReplayArrangedNotes, ReplayChart, ReplayNote } from './format.ts';

/** The order the replay of a play with `#CONDITIONAL` blocks lists its notes in: by time, then lane, then type. */
export function compareReplayNotes(left: ReplayNote, right: ReplayNote): number {
  return comparePlaces(left, right) || compareTypes(left.type, right.type);
}

/**
 * The order the replay of any other play lists its notes in. A tap and a long note of one lane at one time compare equal,
 * so a stable sort keeps them as the judge had them, which is how re-judging takes them. LR2's EXTRA MODE can put two
 * notes there, and a generator that runs after it can make either of them a long note.
 */
export function comparePlayedNotes(left: ReplayNote, right: ReplayNote): number {
  const typeOf = ({ type }: ReplayNote): ReplayNote['type'] => (type === 'normal' ? 'long' : type);
  return comparePlaces(left, right) || compareTypes(typeOf(left), typeOf(right));
}

function comparePlaces(left: ReplayNote, right: ReplayNote): number {
  if (left.timeUs !== right.timeUs) return left.timeUs - right.timeUs;
  if (left.channel !== right.channel) return left.channel < right.channel ? -1 : 1;
  return 0;
}

function compareTypes(left: ReplayNote['type'], right: ReplayNote['type']): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * What tells `arranged`, the notes as a play laid them out, from the `notes` its replay holds. The judge takes notes that
 * {@link compareReplayNotes} does not order, such as two judged FREE ZONEs of different branches that start together, as
 * they are listed, so {@link resolveReplayArrangedNotes} gives them back in the order of `arranged`.
 */
export function diffArrangedNotes(notes: readonly ReplayNote[], arranged: readonly ReplayNote[]): ReplayArrangedNotes {
  const unmatched = new Map<string, ReplayNote[]>();
  for (const note of arranged) {
    const key = keyOf(note);
    const same = unmatched.get(key);
    if (same === undefined) unmatched.set(key, [note]);
    else same.push(note);
  }
  /** The note of `arranged` that each of `notes` is. */
  const kept = notes.map((note) => unmatched.get(keyOf(note))?.shift());
  const added = new Set([...unmatched.values()].flat());
  const listed = [...arranged].sort(compareReplayNotes);
  const restored = [...kept.filter((note) => note !== undefined), ...added].sort(compareReplayNotes);
  // Added notes come back after the kept ones of their place. Where that is not their order, the whole place is added.
  const placeOf = ({ timeUs, channel, type }: ReplayNote): string => `${timeUs}/${channel}/${type}`;
  const reordered = new Set(listed.filter((note, index) => note !== restored[index]).map(placeOf));
  if (reordered.size > 0) for (const note of listed) if (reordered.has(placeOf(note))) added.add(note);
  const removed: number[] = [];
  kept.forEach((note, index) => {
    if (note === undefined || added.has(note)) removed.push(index);
  });
  return { removed, added: listed.filter((note) => added.has(note)) };
}

/** `chart` with only the notes that `keeps` keeps, as played and as laid out. */
export function keepReplayNotes(chart: ReplayChart, keeps: (note: ReplayNote) => boolean): ReplayChart {
  const notes = chart.notes.filter(keeps);
  if (chart.arrangedNotes === undefined) return { ...chart, notes };
  const { changesRecorded } = chart.arrangedNotes;
  return {
    ...chart,
    notes,
    arrangedNotes: {
      ...diffArrangedNotes(notes, resolveReplayArrangedNotes(chart).filter(keeps)),
      ...(changesRecorded === true ? { changesRecorded } : {}),
    },
  };
}

/** Everything a replay holds of a note, whatever order its fields were set in. */
function keyOf(note: ReplayNote): string {
  return JSON.stringify(Object.entries(note).sort(([left], [right]) => (left < right ? -1 : 1)));
}

/** The notes of a recorded chart as its play laid them out: those a freshly prepared chart is matched with. */
export function resolveReplayArrangedNotes({
  arrangedNotes: change,
  notes,
}: Pick<ReplayChart, 'notes' | 'arrangedNotes'>): ReplayNote[] {
  if (change === undefined) return notes;
  const removed = new Set(change.removed);
  return [...notes.filter((_note, index) => !removed.has(index)), ...change.added].sort(compareReplayNotes);
}
