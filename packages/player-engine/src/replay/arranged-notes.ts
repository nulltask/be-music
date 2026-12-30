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

/** What tells `arranged`, the notes as a play laid them out, from the `notes` its replay holds. */
export function diffArrangedNotes(notes: readonly ReplayNote[], arranged: readonly ReplayNote[]): ReplayArrangedNotes {
  const unmatched = new Map<string, ReplayNote[]>();
  for (const note of arranged) {
    const key = keyOf(note);
    const same = unmatched.get(key);
    if (same === undefined) unmatched.set(key, [note]);
    else same.push(note);
  }
  const removed: number[] = [];
  notes.forEach((note, index) => {
    if (unmatched.get(keyOf(note))?.pop() === undefined) removed.push(index);
  });
  return { removed, added: [...unmatched.values()].flat().sort(compareReplayNotes) };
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
