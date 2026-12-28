/**
 * When a lane's key went down and came up, kept for a short while so the judge can ask whether the lane was down at
 * an instant that has already passed — the moment a mine crossed the judge line, say — however late the question
 * comes and in whatever order the driver delivered the inputs around it.
 *
 * Every time is a whole chart microsecond, the clock a replay records its inputs in, so a key that moves at the very
 * instant of a mine reads the same live and re-judged.
 *
 * A lane counts as down while any physical input holding it is: a second key on the same lane (two scratch keys) going
 * down or up while the first stays down changes nothing.
 */
export interface LaneHoldHistory {
  /** The key tokens holding the lane now (`''` stands for an input that came without tokens). */
  readonly activeTokens: Set<string>;
  /** The lane's down spans, oldest first; the last one's `upUs` is `undefined` while the lane is down. */
  readonly spans: Array<{ downUs: number; upUs: number | undefined }>;
}

/** How long (µs) spans are kept after they end. */
export const LANE_HOLD_HISTORY_US = 2_000_000;

/** The token an input without tokens is tracked under. */
const UNNAMED_TOKEN = '';

export function createLaneHoldHistory(): LaneHoldHistory {
  return { activeTokens: new Set(), spans: [] };
}

function prune(history: LaneHoldHistory, atUs: number): void {
  const horizonUs = atUs - LANE_HOLD_HISTORY_US;
  let spanCount = 0;
  while (spanCount < history.spans.length) {
    const upUs = history.spans[spanCount]!.upUs;
    if (upUs === undefined || upUs >= horizonUs) break;
    spanCount += 1;
  }
  if (spanCount > 0) {
    // Shift in place: `splice` would allocate an array of the removed spans on every press.
    const spans = history.spans;
    for (let index = spanCount; index < spans.length; index += 1) spans[index - spanCount] = spans[index]!;
    spans.length -= spanCount;
  }
}

/** A press at `atUs` by `tokens` (none: an unnamed input). */
export function recordLaneDown(history: LaneHoldHistory, tokens: readonly string[], atUs: number): void {
  prune(history, atUs);
  const wasDown = history.activeTokens.size > 0;
  if (tokens.length === 0) {
    history.activeTokens.add(UNNAMED_TOKEN);
  } else {
    for (const token of tokens) history.activeTokens.add(token);
  }
  if (!wasDown) history.spans.push({ downUs: atUs, upUs: undefined });
}

/** A release at `atUs` of `tokens` (none: every input holding the lane). */
export function recordLaneUp(history: LaneHoldHistory, tokens: readonly string[], atUs: number): void {
  if (history.activeTokens.size === 0) return;
  if (tokens.length === 0) {
    history.activeTokens.clear();
  } else {
    for (const token of tokens) history.activeTokens.delete(token);
    // An unnamed press is released by any release of the lane.
    history.activeTokens.delete(UNNAMED_TOKEN);
  }
  if (history.activeTokens.size > 0) return;
  const open = history.spans[history.spans.length - 1];
  if (open !== undefined && open.upUs === undefined) open.upUs = Math.max(open.downUs, atUs);
}

/**
 * Whether the lane was down at `atUs`. At an instant shared by an input and the question, the input comes first: a key
 * that goes down at `atUs` is down, one that comes up at `atUs` is not.
 */
export function wasLaneDownAt(history: LaneHoldHistory, atUs: number): boolean {
  for (let index = history.spans.length - 1; index >= 0; index -= 1) {
    const span = history.spans[index]!;
    if (span.downUs > atUs) continue;
    return span.upUs === undefined || span.upUs > atUs;
  }
  return false;
}
