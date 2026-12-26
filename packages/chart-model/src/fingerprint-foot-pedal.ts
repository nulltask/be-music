import type { ItemDelta } from './fingerprint-delta.ts';
import type { FlatItems, FootPedalChannel, NoteItem } from './fingerprint-items.ts';

/** What an outcome's lanes must be for a channel to be its foot pedal (`detectFootPedal` and the lane mode it reads). */
interface PedalLanes {
  /** Lanes that must hold no note: the 2P side and the lanes of a 24-key chart. */
  readonly without: RegExp;
  /** Lanes one of which must hold a note, for each pattern. */
  readonly needs: readonly RegExp[];
}

const PEDAL_LANES: Readonly<Record<FootPedalChannel, PedalLanes>> = {
  '17': { without: /^2|[A-Z]$/, needs: [/^17$/] },
  '26': { without: /^2[^6]|[A-Z]$/, needs: [/^26$/, /^1[1-589]$/] },
};

/** With every one of these lanes in use the chart is a 9-key one, whose `17` is a key. */
const NINE_KEY_LANES_BESIDE_17 = ['11', '12', '13', '14', '15', '16', '18', '19'] as const;

/**
 * The candidates that are the foot pedal in at least one outcome, so that a chart no outcome of which has a pedal keeps
 * the document it had before pedals (spec 3.6.6). `factors` holds each factor's leaves; `undefined` is an opaque factor,
 * which may bring anything, so nothing is ruled out beside one.
 */
export function selectReachableFootPedals(
  candidates: readonly FootPedalChannel[],
  top: FlatItems,
  factors: ReadonlyArray<readonly ItemDelta[] | undefined>,
): FootPedalChannel[] {
  if (candidates.length === 0) return [];
  const leaves = factors.filter((factor) => factor !== undefined);
  if (leaves.length < factors.length) return [...candidates];
  return candidates.filter((channel) =>
    channel === '26'
      ? canReach(PEDAL_LANES['26'], top, leaves)
      : NINE_KEY_LANES_BESIDE_17.some((unused) => canReach(PEDAL_LANES['17'], top, leaves, unused)),
  );
}

/** Whether one leaf of every factor together give an outcome with the pedal's lanes, `unused` being empty as well. */
function canReach(
  { without, needs }: PedalLanes,
  top: FlatItems,
  factors: ReadonlyArray<readonly ItemDelta[]>,
  unused?: string,
): boolean {
  const forbids = (lane: string): boolean => lane === unused || without.test(lane);
  const lanes = lanesOf(top.notes);
  const emptied = new Set(factors.flat().flatMap(emptiedLanes));
  if ([...lanes].some((lane) => forbids(lane) && !emptied.has(lane))) return false;
  // One bit for each need that is met, and one for `#PLAYER 3`, which makes a chart with notes on `17` a 9-key one.
  const player3 = unused === undefined ? 0 : 1 << needs.length;
  const met = (held: ReadonlySet<string>): number =>
    needs.reduce((bits, need, index) => ([...held].some((lane) => need.test(lane)) ? bits | (1 << index) : bits), 0);
  let states = new Set([met(lanes) | (top.header.player3 ? player3 : 0)]);
  for (const factor of factors) {
    const next = new Set<number>();
    for (const leaf of factor) {
      const added = lanesOf(leaf.add.notes.map(({ item }) => item));
      if ([...added].some(forbids)) continue;
      const bits = met(added);
      for (const state of states) {
        const declared = leaf.header.player3;
        next.add((declared === undefined ? state : (state & ~player3) | (declared ? player3 : 0)) | bits);
      }
    }
    states = next;
  }
  return states.has((1 << needs.length) - 1);
}

function lanesOf(notes: readonly NoteItem[]): Set<string> {
  return new Set(notes.map((note) => note.lane));
}

/** Lanes a leaf takes notes from without adding one: they may hold none in its outcome. */
function emptiedLanes(leaf: ItemDelta): string[] {
  const added = lanesOf(leaf.add.notes.map(({ item }) => item));
  return [...lanesOf(leaf.remove.notes.map(({ item }) => item))].filter((lane) => !added.has(lane));
}
