export interface JudgeCandidate {
  channel: string;
  seconds: number;
}

interface JudgeableNote extends JudgeCandidate {
  judged: boolean;
}

export interface FindClosestCandidateOptions<T extends JudgeCandidate> {
  nowSec: number;
  judgeWindowSec: number;
  candidateChannels?: ReadonlySet<string>;
  channel?: string;
  startIndex?: number;
  sortedBySeconds?: boolean;
  isConsumed?: (candidate: T) => boolean;
}

/** First index in a time-sorted note array whose `seconds` is at least `target`. */
export function lowerBoundBySeconds<T extends JudgeCandidate>(notes: ReadonlyArray<T>, target: number): number {
  let low = 0;
  let high = notes.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (notes[mid]!.seconds < target) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

export function findClosestCandidateInWindow<T extends JudgeCandidate>(
  notes: ReadonlyArray<T>,
  options: FindClosestCandidateOptions<T>,
): T | undefined {
  let best: T | undefined;
  let bestDelta = Number.POSITIVE_INFINITY;
  let startIndex = Math.max(0, Math.trunc(options.startIndex ?? 0));
  if (options.sortedBySeconds === true && options.startIndex === undefined) {
    // Skip the entire prefix before the window opens — O(log N) instead of O(N).
    startIndex = lowerBoundBySeconds(notes, options.nowSec - options.judgeWindowSec);
  }
  for (let index = startIndex; index < notes.length; index += 1) {
    const note = notes[index]!;
    const signedDelta = note.seconds - options.nowSec;
    if (options.sortedBySeconds === true && signedDelta > options.judgeWindowSec) {
      break;
    }
    if (options.channel !== undefined && note.channel !== options.channel) {
      continue;
    }
    if (options.candidateChannels !== undefined && !options.candidateChannels.has(note.channel)) {
      continue;
    }
    if (options.isConsumed?.(note) === true) {
      continue;
    }
    const delta = Math.abs(signedDelta);
    if (delta > options.judgeWindowSec) {
      continue;
    }
    if (delta < bestDelta) {
      bestDelta = delta;
      best = note;
    }
  }
  return best;
}

export function findBestCandidate<T extends JudgeableNote>(
  notes: ReadonlyArray<T>,
  candidateChannels: ReadonlySet<string>,
  nowSec: number,
  judgeWindowSec: number,
): T | undefined {
  return findClosestCandidateInWindow(notes, {
    candidateChannels,
    nowSec,
    judgeWindowSec,
    sortedBySeconds: true,
    isConsumed: noteIsJudged,
  });
}

function noteIsJudged(note: JudgeableNote): boolean {
  return note.judged;
}

/**
 * The note whose sound a press at `nowSec` with nothing to judge plays on `candidateChannels`: the last one the lane has
 * got to, or the lane's first note (never an invisible one) before that. A lane gets to a note at its time, and to a
 * visible note as early as it is judged, at most `judgeReachSec` ahead. `isOnLane` leaves notes out.
 *
 * LR2 (OpenLR2 `noteVal`, `LR2f.cpp:7434-7535`) moves the lane's sound on as a note is judged or missed and as an
 * invisible note passes, and starts it at the lane's first note; beatoraja (`JudgeManager`) looks for the last note
 * passed and falls back to the first.
 */
export function findLaneSoundCandidate<T extends JudgeableNote & { readonly invisible?: boolean }>(
  notes: ReadonlyArray<T>,
  candidateChannels: ReadonlySet<string>,
  nowSec: number,
  judgeReachSec = 0,
  isOnLane?: (note: T) => boolean,
): T | undefined {
  if (notes.length === 0 || candidateChannels.size === 0) {
    return undefined;
  }
  const isCandidate = (note: T): boolean => candidateChannels.has(note.channel) && isOnLane?.(note) !== false;
  for (let index = lowerBoundBySeconds(notes, nowSec + Math.max(0, judgeReachSec) + 1e-9); index > 0;) {
    index -= 1;
    const note = notes[index]!;
    if (isCandidate(note) && (note.seconds <= nowSec || (note.judged && note.invisible !== true))) return note;
  }
  return notes.find((note) => note.invisible !== true && isCandidate(note));
}
