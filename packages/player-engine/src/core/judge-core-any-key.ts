import { anyKeyRouteKeys, preferAnyKeyCandidate, type AnyKeyCandidate } from './any-key.ts';
import { awaitedConditionalBlock, awaitsConditionalBlock, nextConditionalBlock } from './conditional-play.ts';
import { waitToJudge } from './judge-core-advance.ts';
import { reopenRetiredLandmines } from './judge-core-mines.ts';
import {
  awaitsBranchOnLanes,
  forEachReachableNote,
  handleLanePress,
  handleLaneRelease,
  recordLanePress,
  startWaiting,
  type LanePressInput,
} from './judge-core-press.ts';
import { resolveMissDeadlineUs, toJudgeClock } from './judge-core-score.ts';
import type { JudgeCoreEffectSink, JudgeCoreInput, JudgeCoreState } from './judge-core-types.ts';
import type { TimedPlayableNote } from '../playable-notes.ts';
import { toMicroseconds } from '../microseconds.ts';

/** Judgment-core input handling under ANY KEY (#751): the lane each press is routed to, and its release. */

type NoteCandidate = AnyKeyCandidate & { readonly note: TimedPlayableNote };

/** Where an ANY KEY press goes. */
export interface AnyKeyPressRoute {
  /** The lane of {@link note}, or the keys' own lanes when the press reaches none. */
  readonly channels: ReadonlySet<string>;
  readonly note: TimedPlayableNote | undefined;
  /**
   * A `#CONDITIONAL` block ahead decides the lane, or what the press does there: route the press again once it has
   * picked its branch. The replay says only that a press waited, so there is one way to wait.
   */
  readonly undecided: boolean;
}

function nearest(candidates: readonly NoteCandidate[]): NoteCandidate | undefined {
  let best: NoteCandidate | undefined;
  for (const candidate of candidates) {
    if (best === undefined || preferAnyKeyCandidate(best, candidate)) best = candidate;
  }
  return best;
}

/**
 * Routes an ANY KEY press on `channels` at chart second `nowSec`: to the lane of the nearest unjudged note it reaches
 * on any lane but an auto-played one or one whose long note is still held. The route is undecided while a note a
 * `#CONDITIONAL` block ahead can still bring into play may be the nearest one, or while an earlier press waits and may
 * take the note, unless the note in play would be missed by then. It is undecided too while the press would wait on the
 * lane ({@link awaitsBranchOnLanes}). Reads the state only.
 */
export function resolveAnyKeyPressRoute(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  nowSec: number,
): AnyKeyPressRoute {
  const { config, conditionalCursor } = state;
  const { conditional } = config;
  const autoChannels = config.autoScratch ? (config.autoScratchChannels ?? config.scratchChannels) : undefined;
  const reach = (awaited: boolean): NoteCandidate[] => {
    const candidates: NoteCandidate[] = [];
    forEachReachableNote(
      state,
      toJudgeClock(config, nowSec),
      (channel) => !state.activeLongNotes.has(channel) && autoChannels?.has(channel) !== true,
      (note, selection) =>
        candidates.push({ channel: note.channel, noteTimeUs: selection.noteTimeUs, dmUs: selection.dmUs, note }),
      awaited,
    );
    return candidates;
  };
  const inPlay = reach(false);
  const best = nearest(inPlay);
  const nextBlock = nextConditionalBlock(conditional, conditionalCursor);
  if (nextBlock === undefined) {
    return { channels: best === undefined ? channels : new Set([best.channel]), note: best?.note, undecided: false };
  }
  const awaited = reach(true);
  const bestAwaited = nearest(awaited);
  const waits = state.waitingInputs.some((waiting) => waiting.channels.size > 0);
  // A `#DEFAULT` note leaves with its branch, so which lane the press takes depends on the block however near it is.
  const leaves = best !== undefined && awaitsConditionalBlock(conditional, conditionalCursor, best.note);
  const undecided =
    waits || (bestAwaited !== undefined && (best === undefined || leaves || preferAnyKeyCandidate(best, bestAwaited)));
  const decidedUs = toMicroseconds(
    bestAwaited === undefined || waits
      ? nextBlock.seconds
      : conditional!.blocks[awaitedConditionalBlock(conditional, conditionalCursor, bestAwaited.note)!]!.seconds,
  );
  if (undecided && (best === undefined || resolveMissDeadlineUs(config, best.note) >= decidedUs)) {
    // The nearest note no earlier press sounded for is the one to sound now.
    const claimed = new Set(state.waitingInputs.map((waiting) => waiting.claims));
    const likely = nearest([...inPlay, ...awaited].filter(({ note }) => !claimed.has(note)));
    return {
      channels: likely === undefined ? channels : new Set([likely.channel]),
      note: likely?.note,
      undecided: true,
    };
  }
  const routed = best === undefined ? channels : new Set([best.channel]);
  return { channels: routed, note: best?.note, undecided: awaitsBranchOnLanes(state, routed, nowSec) };
}

/**
 * An ANY KEY press (#751): routed by {@link resolveAnyKeyPressRoute} to a lane, which its keys then hold down until
 * they come up. The press holds the routed lane itself, and the keys' own `hold` holds none: one that arrives before the
 * press (a replay) would find the lane of the keys' last press, where a long note let go since would be picked up again.
 * The replay records the keys' own lanes, so a simulation routes the press again.
 */
export function pressAnyKey(state: JudgeCoreState, input: LanePressInput, emit: JudgeCoreEffectSink): void {
  const own = input.recordedChannels;
  const keys = anyKeyRouteKeys(input.tokens, own);
  const route = resolveAnyKeyPressRoute(state, own, input.nowSec);
  if (route.undecided) {
    let { waited } = input;
    if (waited === undefined) {
      recordLanePress(state, input, emit);
      // The keys hold no lane until the press is routed.
      state.anyKeyRoutes.release(keys, []);
      const judgeSec = toJudgeClock(state.config, input.nowSec);
      waited = startWaiting(state, route.channels, { judgeSec, nowSec: input.nowSec }, emit, own);
    }
    // The driver may reuse the set it handed over.
    const channels = new Set(own);
    const resumed = { ...input, channels, recordedChannels: channels, waited };
    waitToJudge(state, input.nowSec, {
      channels,
      keys,
      ...(route.note !== undefined ? { claims: route.note } : {}),
      judge: (sink) => {
        // The press held no lane while it waited: the mines crossed since are checked again on the lane it goes to.
        reopenRetiredLandmines(state, input.nowSec);
        pressAnyKey(state, resumed, sink);
      },
    });
    return;
  }
  state.anyKeyRoutes.route(keys, route.channels);
  for (const channel of route.channels) {
    state.heldChannels.add(channel);
    emit({ kind: 'ui', command: { kind: 'press-lane', channel } });
  }
  handleLanePress(state, { ...input, channels: route.channels }, emit);
}

/** The release of keys an ANY KEY press may have routed: it waits with a press that has no lane yet. */
export function releaseAnyKey(
  state: JudgeCoreState,
  input: Extract<JudgeCoreInput, { kind: 'release' }> & { readonly tokens: readonly string[] },
  emit: JudgeCoreEffectSink,
  recorded = false,
): void {
  const keys = anyKeyRouteKeys(input.tokens, input.channels);
  const waits = state.waitingInputs.some((waiting) => waiting.keys?.some((key) => keys.includes(key)) === true);
  if (!waits) {
    const channels = state.anyKeyRoutes.release(keys, input.channels);
    handleLaneRelease(state, { ...input, channels }, emit, recorded ? new Set() : input.channels);
    return;
  }
  if (!recorded) handleLaneRelease(state, { ...input, channels: new Set() }, emit, input.channels);
  const channels = new Set(input.channels);
  const release = { ...input, channels, tokens: [...input.tokens] };
  waitToJudge(state, input.nowSec, {
    channels,
    keys,
    judge: (sink) => releaseAnyKey(state, release, sink, true),
  });
}
