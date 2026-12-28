/**
 * The BPM changes bmz-player lets a play skin announce ahead of time (numbers 19060-19063, ops 19064-19067, timers 19068
 * and 19069). The BPM is the one the notes move at: the chart's times its `#SCROLL`, and 0 through a STOP.
 */

/** The BPM the notes move at from a chart time on. */
export interface BMZBPMSegment {
  readonly seconds: number;
  readonly bpm: number;
}

/** A change a skin may announce. */
export interface BMZBPMChange {
  readonly seconds: number;
  readonly before: number;
  readonly after: number;
  /** A step of a gradual change, of less than 1 BPM: it counts only where the rounded BPM changes. */
  readonly gradual?: true;
}

/** The changes on both sides of a chart time. */
export interface BMZBPMChangesAround {
  readonly previous?: BMZBPMChange;
  readonly next?: BMZBPMChange;
}

/** A skin's `bmzBpmChangePreview.leadMs` when it leaves it out, and the longest one. */
const DEFAULT_LEAD_MS = 2000;
const MAX_LEAD_MS = 10_000;

/** Sums of small steps miss a whole BPM by rounding errors alone. */
const EPSILON = 1e-6;

/** How long before a change the skin announces it; `undefined` for a skin that does not. */
export function resolveBMZBPMLeadMs(preview: unknown): number | undefined {
  if (typeof preview !== 'object' || preview === null) return undefined;
  const { leadMs } = preview as { readonly leadMs?: unknown };
  if (typeof leadMs !== 'number' || !Number.isFinite(leadMs)) return DEFAULT_LEAD_MS;
  return Math.min(MAX_LEAD_MS, Math.max(0, leadMs));
}

/**
 * The changes among `segments`, which are in time order. Those at one time are one change, so a STOP that another
 * follows at once never shows the BPM between them. A change of 1 BPM or more counts by itself. Smaller ones count when
 * a run of them in one direction adds up to 1 BPM; a run ends at a step the other way, a larger change or a STOP.
 */
export function planBMZBPMChanges(segments: readonly BMZBPMSegment[]): readonly BMZBPMChange[] {
  const changes: BMZBPMChange[] = [];
  let run: BMZBPMChange[] = [];
  const endRun = (): void => {
    const drift = run.reduce((sum, { before, after }) => sum + after - before, 0);
    if (Math.abs(drift) >= 1 - EPSILON) changes.push(...run);
    run = [];
  };
  let before: number | undefined;
  for (let index = 0; index < segments.length; index += 1) {
    const { seconds, bpm: after } = segments[index]!;
    if (!Number.isFinite(seconds) || !Number.isFinite(after)) continue;
    const following = segments[index + 1];
    if (following !== undefined && following.seconds <= seconds && Number.isFinite(following.bpm)) continue;
    if (before === undefined || before === after) {
      before = after;
      continue;
    }
    const step = after - before;
    if (Math.abs(step) >= 1 - EPSILON) {
      endRun();
      changes.push({ seconds, before, after });
    } else if (before === 0 || after === 0) {
      endRun();
    } else {
      const last = run.at(-1);
      if (last !== undefined && Math.sign(last.after - last.before) !== Math.sign(step)) endRun();
      run.push({ seconds, before, after, gradual: true });
    }
    before = after;
  }
  endRun();
  return changes;
}

function isShown({ before, after, gradual }: BMZBPMChange, speed: number): boolean {
  return gradual !== true || Math.round(before * speed) !== Math.round(after * speed);
}

/** The changes around chart time `seconds`, one at `seconds` being past, at the playback speed `speed`. */
export function findBMZBPMChanges(
  changes: readonly BMZBPMChange[],
  seconds: number,
  speed: number,
): BMZBPMChangesAround {
  let low = 0;
  let high = changes.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (changes[middle]!.seconds <= seconds) low = middle + 1;
    else high = middle;
  }
  let previous = low - 1;
  while (previous >= 0 && !isShown(changes[previous]!, speed)) previous -= 1;
  let next = low;
  while (next < changes.length && !isShown(changes[next]!, speed)) next += 1;
  return {
    ...(previous >= 0 ? { previous: changes[previous]! } : {}),
    ...(next < changes.length ? { next: changes[next]! } : {}),
  };
}
