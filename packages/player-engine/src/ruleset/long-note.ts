import type { JudgeWindowSetUs, RulesetConfig } from './definitions.ts';
import { classifyRulesetJudge, judgeWindowLateReachUs, RULESET_JUDGE_NONE, type RulesetJudgeIndex } from './judge.ts';

/**
 * Long-note and multi-note rules that both the live engine (`core/judge-core.ts`) and the replay simulator
 * (`replay/simulate.ts`) apply. They are pure functions of the ruleset and the notes involved, so the two judges
 * cannot drift on them.
 */

/**
 * A long note's mode: 1 LN (one deferred judgment), 2 CN, 3 HCN (charge modes judge head and tail separately), 4 HLN
 * (KaleidBeat: one judgment as an LN, with the gauge ticks of an HCN while it passes).
 *
 * The mode is the chart's, or what the player's Long Note Override made of it. A ruleset judges a note by its mode and
 * never changes the mode (ADR 0063).
 */
export type RulesetLongNoteMode = 1 | 2 | 3 | 4;

/** True for the modes with one deferred judgment and no tail judgment: LN and HLN. */
export function isSingleJudgmentLongNoteMode(mode: RulesetLongNoteMode | undefined): boolean {
  return mode === 1 || mode === 4;
}

/** True for the modes whose gauge ticks while the note passes the judge line: HCN and HLN. */
export function hasHellChargeTicks(mode: RulesetLongNoteMode | undefined): boolean {
  return mode === 3 || mode === 4;
}

/** True for the modes that score the head on the press and the tail on the release (two judgments per note). */
export function isChargeLongNoteMode(mode: RulesetLongNoteMode): boolean {
  return mode === 2 || mode === 3;
}

/** How many judgments a long note of `mode` yields: one for LN and HLN, two (head and tail) for CN and HCN. */
export function longNoteJudgmentUnits(mode: RulesetLongNoteMode): 1 | 2 {
  return isChargeLongNoteMode(mode) ? 2 : 1;
}

/**
 * True when a long note is a back-spin scratch (BSS, #940): a charge note (CN / HCN) on a
 * scratch lane. Its tail is judged on a spin the other way (`core/scratch-spin.ts`) instead of on the release, and a
 * release alone settles nothing: the tail waits for the reverse spin or is missed once its late window closes, as in
 * beatoraja (`JudgeManager`, "BSS終端処理"). It follows from the note's mode under every ruleset; LR2, which has no
 * charge notes of its own, takes beatoraja's rule for them. plugout ends a scratch charge note its own way
 * (`RulesetConfig.heldChargeTail`).
 */
export function isBackSpinScratch(mode: RulesetLongNoteMode | undefined, scratch: boolean): boolean {
  return scratch && mode !== undefined && isChargeLongNoteMode(mode);
}

/**
 * True when a long note the player never held owes a SECOND miss for its tail. Charge modes score head and tail
 * separately, so a note missed at the head owes two POORs — except under That-Which-Must-Not-Be-Named, where a broken head cancels the tail
 * outright (`headBadSkipsTail`). `mode` is the note's long-note mode, `undefined` for a tap.
 */
export function longNoteOwesTailMiss(
  ruleset: Pick<RulesetConfig, 'headBadSkipsTail'>,
  mode: RulesetLongNoteMode | undefined,
): boolean {
  return !ruleset.headBadSkipsTail && mode !== undefined && isChargeLongNoteMode(mode);
}

/**
 * LR2: a long-note head has no LATE BAD — a press that would judge an LN head as a late BAD falls through to whatever
 * else is in reach instead. `judge` is a best-to-worst judge index (3 = BAD), `late` is true when the note lies
 * before the press, and `mode` is as above. LR2 itself knows only LNs, so the rule covers the modes with an LN's single
 * judgment (LN and HLN); a CN or HCN head is judged on its own and keeps its late BAD, as beatoraja's does.
 */
export function ignoresLateLongNoteHeadBad(
  ruleset: Pick<RulesetConfig, 'ignoreLateBadOnLNHead'>,
  judge: number,
  late: boolean,
  mode: RulesetLongNoteMode | undefined,
): boolean {
  return ruleset.ignoreLateBadOnLNHead && judge === 3 && late && isSingleJudgmentLongNoteMode(mode);
}

/**
 * How far after a note a press can still judge it (µs) — past this the note is missed. An LN head under LR2 has no
 * late BAD ({@link ignoresLateLongNoteHeadBad}), so it is missed once time moves past its late GOOD leg (OpenLR2
 * `ProcLongnote`, LR2f.cpp:7542); every other note reaches as far as its windows do.
 */
export function noteLateReachUs(
  ruleset: Pick<RulesetConfig, 'ignoreLateBadOnLNHead'>,
  set: JudgeWindowSetUs,
  mode: RulesetLongNoteMode | undefined,
): number {
  if (!ruleset.ignoreLateBadOnLNHead || !isSingleJudgmentLongNoteMode(mode)) {
    return judgeWindowLateReachUs(set);
  }
  let reach = 0;
  for (const window of set.judges.slice(0, 3)) {
    if (-window[0] > reach) reach = -window[0];
  }
  return reach;
}

/** A judgment index best to worst, 0 PGREAT … 3 BAD, 4 POOR. */
export type LNJudgeIndex = 0 | 1 | 2 | 3 | 4;

/** An LN judgment and the signed timing it was made at (`dmUs = markTime - inputTime`, positive = EARLY). */
export interface LNTimedJudge {
  judge: LNJudgeIndex;
  dmUs: number;
}

/**
 * The single judgment of an LN (long-note mode 1) released before its tail: `head` is the deferred head judgment,
 * `releaseDmUs` is `tailTime - releaseTime` (positive, the release came first) and `endWindows` the ruleset's
 * long-note-end window set for the lane. See {@link RulesetConfig.lnEarlyRelease} for the two rules.
 */
export function resolveLNEarlyRelease(
  ruleset: Pick<RulesetConfig, 'lnEarlyRelease'>,
  head: LNTimedJudge,
  releaseDmUs: number,
  endWindows: JudgeWindowSetUs,
): LNTimedJudge {
  if (ruleset.lnEarlyRelease === 'head-unless-beyond-good') {
    return releaseDmUs > endWindows.judges[2][1] ? { judge: 3, dmUs: releaseDmUs } : head;
  }
  const tail = classifyRulesetJudge(releaseDmUs, endWindows);
  const tailJudge: LNJudgeIndex = tail === RULESET_JUDGE_NONE ? 4 : tail;
  const judge: LNJudgeIndex = tailJudge > head.judge ? tailJudge : head.judge;
  const dmUs = Math.abs(head.dmUs) > Math.abs(releaseDmUs) ? head.dmUs : releaseDmUs;
  return { judge: judge >= 3 && dmUs > 0 ? 3 : judge, dmUs };
}

/** beatoraja's Hell Charge tick period (`JudgeManager.hcnmduration`, 200 ms). Every ruleset ticks HCNs and HLNs at it. */
export const HCN_TICK_US = 200_000;

/**
 * What one gauge tick of a passing HCN or HLN is worth: a fraction of one of the gauge's own judgment deltas, gained while
 * the note is held and lost while it is not. Judgment indices run best to worst (0 PGREAT … 5 empty POOR).
 */
export interface LongNoteTickRule {
  heldJudge: number;
  heldRate: number;
  releasedJudge: number;
  releasedRate: number;
}

/**
 * The shared gauge tick (beatoraja `JudgeManager` L289-L340): half a GREAT while held, half a BAD while not. A ruleset
 * whose source defines no gauge change during a long note (LR2) takes it, so an HCN or HLN keeps its ticks there: a
 * supplied value, not the source's behaviour. A ruleset with values of its own names them in `RulesetConfig.hcnTick`.
 */
export const DEFAULT_LONG_NOTE_TICK: LongNoteTickRule = {
  heldJudge: 1,
  heldRate: 0.5,
  releasedJudge: 3,
  releasedRate: 0.5,
};

/**
 * beatoraja's Hell Charge gauge ticks (`JudgeManager` L289-L340), shared by the engine and the replay simulator.
 *
 * While an HCN passes the judge line (from its head, once the head is judged, until its tail) a signed counter runs:
 * up while the lane gains (a key on it is down, or the tail was released at GOOD or better), down otherwise. Each time
 * it passes +{@link HCN_TICK_US} the gauge gains one tick and the counter drops back by a period; each time it passes
 * −{@link HCN_TICK_US} the gauge loses one. Whatever is left is dropped when the tail passes.
 *
 * Time is whole microseconds; a tick falls on the first microsecond the counter is beyond the period, and like every
 * timed judgment it is reported once time has moved past it.
 */
export class HCNTickCounter {
  private counterUs = 0;
  private atUs: number;
  private gaining = false;

  constructor(startUs: number) {
    this.atUs = startUs;
  }

  /**
   * Reports each tick before `untilUs`: `gain` up or down, and its microsecond. The counter itself stays at the last
   * tick or switch, so a switch stamped before `untilUs` (a key event delivered late) still counts from its own instant.
   */
  advance(untilUs: number, onTick: (gain: boolean, atUs: number) => void): void {
    for (let tickAtUs = this.nextTickUs(); tickAtUs < untilUs; tickAtUs = this.nextTickUs()) {
      this.counterUs = this.gaining ? 1 : -1;
      this.atUs = tickAtUs;
      onTick(this.gaining, tickAtUs);
    }
  }

  /** Switches between gaining and losing at `atUs`, after running the counter up to it. */
  setGaining(gaining: boolean, atUs: number, onTick: (gain: boolean, atUs: number) => void): void {
    this.advance(atUs, onTick);
    if (atUs > this.atUs) {
      this.counterUs += (this.gaining ? 1 : -1) * (atUs - this.atUs);
      this.atUs = atUs;
    }
    this.gaining = gaining;
  }

  /** The microsecond of the next tick if nothing changes. */
  nextTickUs(): number {
    return this.gaining
      ? this.atUs + (HCN_TICK_US - this.counterUs) + 1
      : this.atUs + (this.counterUs + HCN_TICK_US) + 1;
  }
}

/** A Hell Charge note passing the judge line, chained to the lane's next one judged before this one has passed. */
export interface HCNPassingLink<T> {
  /** The tail's microsecond: the ticks stop there. */
  endUs: number;
  next?: T;
}

/**
 * Adds a Hell Charge passing that ticks from `startUs` to a lane's chain (ordered by tail) and returns the chain's new
 * head. beatoraja ticks the HCN that is crossing the judge line (`JudgeManager` L235-L242, L307), so a note judged
 * early queues behind the one still passing, and a head judged only after its tail passed (missed late) never ticks:
 * then the chain comes back unchanged.
 */
export function addHCNPassing<T extends HCNPassingLink<T>>(
  head: T | undefined,
  passing: T,
  startUs: number,
): T | undefined {
  if (startUs >= passing.endUs) {
    return head;
  }
  if (head === undefined || passing.endUs < head.endUs) {
    passing.next = head;
    return passing;
  }
  head.next = addHCNPassing(head.next, passing, startUs);
  return head;
}

/** The note a press consumed, as the multi-BAD collector sees it. Times are in any one unit, compared only. */
export interface MultiBadConsumedNote {
  time: number;
  isLong: boolean;
  judge: RulesetJudgeIndex;
}

/** Another unjudged note inside the BAD window but outside the GOOD window of the same press. */
export interface MultiBadCandidateNote {
  time: number;
  isLong: boolean;
}

/**
 * @deprecated Legacy lr2oraja predicate; LR2 gameplay uses a forward re-judge chain.
 * lr2oraja `MultiBadCollector` pruning: once a press consumed `consumed`, a note sitting in the BAD-but-not-GOOD band
 * on the pressed lanes also resolves as a BAD — except that notes AFTER the consumed one only fall when the consumed
 * note was itself a BAD and not a long note, and long notes BEFORE the consumed one are always spared.
 */
export function isMultiBadCollectorTarget(consumed: MultiBadConsumedNote, note: MultiBadCandidateNote): boolean {
  if ((consumed.judge !== 3 || consumed.isLong) && note.time > consumed.time) {
    return false;
  }
  return !(note.isLong && note.time < consumed.time);
}
