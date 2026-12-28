/**
 * The spans of time a lane holds something in, both ends included: whether a new span meets one of them. Adding a span
 * and asking about one take logarithmic time, so filling a lane with copies does not compare each copy with every
 * object on it.
 */
export class OccupiedSpans {
  private readonly ranks = new Map<number, number>();
  /** How many spans start, and how many end, at each time: Fenwick trees over the times' ranks. */
  private readonly starts: Int32Array;
  private readonly ends: Int32Array;

  /** `times` names every time a span added or asked about starts or ends at, in any order; repeats are fine. */
  constructor(times: Iterable<number>) {
    for (const time of Float64Array.from(new Set(times)).sort()) this.ranks.set(time, this.ranks.size);
    this.starts = new Int32Array(this.ranks.size + 1);
    this.ends = new Int32Array(this.ranks.size + 1);
  }

  /** Holds `start` to `end`; `end` is not before `start`. */
  add(start: number, end: number): void {
    increment(this.starts, this.rankOf(start));
    increment(this.ends, this.rankOf(end));
  }

  /** Whether a span added meets `start` to `end`: it starts by `end` and does not end before `start`. */
  meets(start: number, end: number): boolean {
    return countBelow(this.starts, this.rankOf(end) + 1) > countBelow(this.ends, this.rankOf(start));
  }

  private rankOf(time: number): number {
    const rank = this.ranks.get(time);
    if (rank === undefined) throw new RangeError('A span starts or ends at a time that was not named.');
    return rank;
  }
}

function increment(tree: Int32Array, rank: number): void {
  for (let node = rank + 1; node < tree.length; node += node & -node) tree[node]! += 1;
}

/** The sum of the first `count` ranks. */
function countBelow(tree: Int32Array, count: number): number {
  let sum = 0;
  for (let node = count; node > 0; node -= node & -node) sum += tree[node]!;
  return sum;
}
