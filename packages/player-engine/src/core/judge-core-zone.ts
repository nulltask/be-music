import type { TimedPlayableNote } from '../playable-notes.ts';
import { classifyRulesetJudge, RULESET_JUDGE_NONE, type RulesetJudgeIndex } from '../ruleset/judge.ts';
import { countsAsZoneHit, isJudgedZoneOpen, judgedZoneDueUs, judgedZoneJudge } from '../ruleset/judged-zone.ts';
import type { JudgeSelectionCandidate } from '../ruleset/selection.ts';
import { awaitedConditionalBlock } from './conditional-play.ts';
import {
  applyResolvedManualJudge,
  judgeWindowsFor,
  markScorableJudged,
  maxJudgeReachSeconds,
  resolveMissDeadlineUs,
} from './judge-core-score.ts';
import type { JudgeCoreConfig, JudgeCoreEffectSink, JudgeCoreState, JudgedZoneState } from './judge-core-types.ts';
import { judgeDeltaUs } from './judge-rules.ts';
import { toMicroseconds } from '../microseconds.ts';

/**
 * The judge core's side of a judged FREE ZONE (KaleidBeat's `SF`-`SI` objects): the zones of a play, the inner notes a
 * press can hit, and the one judgment each zone gets when it ends. The rules themselves are in
 * `ruleset/judged-zone.ts`.
 */

/** The zones among `config.scorableNotes`, by start, or `undefined` for a chart without any. */
export function createJudgedZoneStates(config: JudgeCoreConfig): JudgedZoneState[] | undefined {
  let zones: JudgedZoneState[] | undefined;
  for (const note of config.scorableNotes) {
    const link = note.zone;
    if (link === undefined) continue;
    const innerDeadlinesUs = link.inner.map((inner) => resolveMissDeadlineUs(config, inner));
    (zones ??= []).push({
      note,
      inner: link.inner,
      startUs: toMicroseconds(link.column.seconds),
      endUs: toMicroseconds(note.seconds),
      // As late as a note at the zone's end could still be pressed.
      closeUs: resolveMissDeadlineUs(config, note),
      innerDeadlinesUs,
      pendingInnerDeadlinesUs: [...innerDeadlinesUs],
      pressed: false,
      hits: new Set(),
      retireCursor: 0,
    });
  }
  return zones?.sort((left, right) => left.startUs - right.startUs);
}

/**
 * Reads the times of the zones not judged yet again, after a `#CONDITIONAL` branch moved their notes, and goes back to a
 * zone the branch brought in: the cursor passes the zones that are judged, as those not in play are.
 */
export function refreshJudgedZoneTimes(state: JudgeCoreState): void {
  const { config } = state;
  const first = state.judgedZones?.findIndex(({ note }) => !note.judged) ?? -1;
  if (first >= 0) state.judgedZoneCursor = Math.min(state.judgedZoneCursor, first);
  for (const zone of state.judgedZones ?? []) {
    const link = zone.note.zone;
    if (link === undefined) continue;
    if (zone.inner !== link.inner) takeInnerNotes(config, zone, link.inner);
    if (zone.note.judged) continue;
    zone.startUs = toMicroseconds(link.column.seconds);
    zone.endUs = toMicroseconds(zone.note.seconds);
    zone.closeUs = resolveMissDeadlineUs(config, zone.note);
    zone.innerDeadlinesUs = zone.inner.map((inner) => resolveMissDeadlineUs(config, inner));
    for (const [index, deadlineUs] of zone.innerDeadlinesUs.entries()) {
      // `-Infinity` marks an inner note already hit.
      if (zone.pendingInnerDeadlinesUs[index] !== Number.NEGATIVE_INFINITY)
        zone.pendingInnerDeadlinesUs[index] = deadlineUs;
    }
  }
}

/** Gives a zone the inner notes a block linked to it (`relinkZoneInnerNotes`). Those already hit stay hit. */
function takeInnerNotes(config: JudgeCoreConfig, zone: JudgedZoneState, inner: readonly TimedPlayableNote[]): void {
  const hit = new Set(
    zone.inner.filter((_, index) => zone.pendingInnerDeadlinesUs[index] === Number.NEGATIVE_INFINITY),
  );
  zone.inner = inner;
  zone.innerDeadlinesUs = inner.map((note) => resolveMissDeadlineUs(config, note));
  zone.pendingInnerDeadlinesUs = inner.map((note, index) =>
    hit.has(note) ? Number.NEGATIVE_INFINITY : zone.innerDeadlinesUs[index]!,
  );
  // The notes off the lane are judged, and are passed over again.
  zone.retireCursor = 0;
}

/** The microsecond a zone's note is judged once time has moved past (`judgedZoneDueUs`). */
export function resolveJudgedZoneDueUs(zone: JudgedZoneState): number {
  const pending = zone.inner.some(isHidden)
    ? zone.pendingInnerDeadlinesUs.filter((_, index) => !isHidden(zone.inner[index]!))
    : zone.pendingInnerDeadlinesUs;
  return judgedZoneDueUs(zone.endUs, zone.closeUs, pending);
}

/** Whether a note is off the lane, in a `#CONDITIONAL` branch not taken. */
function isHidden(note: TimedPlayableNote): boolean {
  return note.conditionalHidden === true;
}

/**
 * Visits each inner note a press at `nowSec` reaches on a lane `accepts` takes, with the judgment it would get against
 * the windows of its lane, in zone order and then time order. `awaited` visits the notes a `#CONDITIONAL` block ahead
 * decides, by the note or by its zone, instead of the ones in play.
 */
export function forEachReachableZoneInnerNote(
  state: JudgeCoreState,
  nowSec: number,
  accepts: (channel: string) => boolean,
  visit: (note: TimedPlayableNote, zone: JudgedZoneState, selection: JudgeSelectionCandidate) => void,
  awaited = false,
): void {
  const zones = state.judgedZones;
  if (zones === undefined) return;
  const { config } = state;
  const nowUs = toMicroseconds(nowSec);
  const reachUs = toMicroseconds(maxJudgeReachSeconds(config, nowSec)) + 1;
  for (let index = state.judgedZoneCursor; index < zones.length; index += 1) {
    const zone = zones[index]!;
    if (zone.startUs - nowUs > reachUs) break;
    if (zone.note.judged && !awaited) continue;
    for (let at = 0; at < zone.inner.length; at += 1) {
      const note = zone.inner[at]!;
      if (zone.pendingInnerDeadlinesUs[at] === Number.NEGATIVE_INFINITY || !accepts(note.channel)) continue;
      if (awaited ? awaitedZoneBlock(state, zone, note) === undefined : isHidden(note)) continue;
      const windows = judgeWindowsFor(config, note.channel, nowSec);
      const dmUs = judgeDeltaUs(note.seconds, nowSec);
      const judge = classifyRulesetJudge(dmUs, windows);
      if (judge === RULESET_JUDGE_NONE) continue;
      visit(note, zone, { noteTimeUs: toMicroseconds(note.seconds), dmUs, judge, windows });
    }
  }
}

/**
 * The `#CONDITIONAL` block ahead that decides whether an inner note is in play, whatever it is now: the note's own, or
 * its zone's. `undefined` when none does.
 */
export function awaitedZoneBlock(
  state: JudgeCoreState,
  zone: JudgedZoneState,
  note: TimedPlayableNote,
): number | undefined {
  const { conditional } = state.config;
  if (conditional === undefined) return undefined;
  return (
    awaitedConditionalBlock(conditional, state.conditionalCursor, note) ??
    awaitedConditionalBlock(conditional, state.conditionalCursor, zone.note)
  );
}

/** The zone a press on `channels` at `judgeSec` falls in: the first one, by start, that is open and not judged yet. */
export function findOpenJudgedZone(
  state: JudgeCoreState,
  channels: ReadonlySet<string>,
  judgeSec: number,
): JudgedZoneState | undefined {
  const zones = state.judgedZones;
  if (zones === undefined) return undefined;
  const atUs = toMicroseconds(judgeSec);
  for (let index = state.judgedZoneCursor; index < zones.length; index += 1) {
    const zone = zones[index]!;
    if (zone.startUs > atUs) break;
    if (!zone.note.judged && channels.has(zone.note.channel) && isJudgedZoneOpen(zone, atUs)) return zone;
  }
  return undefined;
}

/**
 * A press hit an inner note: it sounds and leaves the lane, the zone is pressed, and a GOOD or better counts towards
 * the zone. Nothing is judged here. `waited` is what a press that waited for a `#CONDITIONAL` block did when it happened:
 * it flashed its lane, and may have sounded the note.
 */
export function hitZoneInnerNote(
  zone: JudgedZoneState,
  note: TimedPlayableNote,
  judge: RulesetJudgeIndex,
  nowSec: number,
  emit: JudgeCoreEffectSink,
  waited?: { readonly sounded: TimedPlayableNote | undefined },
): void {
  zone.pressed = true;
  zone.pendingInnerDeadlinesUs[zone.inner.indexOf(note)] = Number.NEGATIVE_INFINITY;
  if (countsAsZoneHit(judge)) zone.hits.add(note);
  note.judged = true;
  const channel = note.channel;
  if (waited === undefined) emit({ kind: 'ui', command: { kind: 'flash-lane', channel } });
  if (waited?.sounded === note) return;
  for (const event of note.soundEvents ?? [note.event])
    emit({ kind: 'sound', source: 'manual-note', event, seconds: nowSec, channel });
  if (note.chainSounds) emit({ kind: 'chain-sounds', sounds: note.chainSounds, seconds: nowSec, channel });
}

/**
 * Judges a zone that was pressed, when its note falls due: a PGREAT with every inner note hit, a GREAT otherwise.
 * Returns `false` for a zone nobody pressed (or a note that is no zone), which is missed like any note.
 */
export function settlePressedJudgedZone(
  state: JudgeCoreState,
  note: TimedPlayableNote,
  atSeconds: number,
  emit: JudgeCoreEffectSink,
): boolean {
  const zone = state.judgedZoneByNote?.get(note);
  if (zone === undefined) return false;
  const judge = judgedZoneJudge(zone.pressed, zone.hits.size, zone.inner.filter((inner) => !isHidden(inner)).length);
  if (judge === 4 || !markScorableJudged(state, note)) return false;
  applyResolvedManualJudge(
    state,
    note.channel,
    { kind: judge === 0 ? 'PERFECT' : 'GREAT', signedDeltaMs: 0 },
    atSeconds,
    emit,
    { note },
  );
  return true;
}

/**
 * Takes the inner notes before a start partway (`JudgeCoreConfig.practiceFromSeconds`) off their lane, as every other
 * note before it: no press hits them, and AUTO SCRATCH does not play them.
 */
export function skipZoneInnerNotes(state: JudgeCoreState, fromSeconds: number): void {
  for (const zone of state.judgedZones ?? []) {
    for (const [index, note] of zone.inner.entries()) {
      if (note.seconds >= fromSeconds) continue;
      note.judged = true;
      zone.pendingInnerDeadlinesUs[index] = Number.NEGATIVE_INFINITY;
    }
  }
}

/** The inner notes of the zones hit GOOD or better so far. */
export function collectZoneHits(state: JudgeCoreState): Set<TimedPlayableNote> {
  const hits = new Set<TimedPlayableNote>();
  for (const zone of state.judgedZones ?? []) for (const note of zone.hits) hits.add(note);
  return hits;
}

/**
 * Takes up the zones where AUTO leaves them at chart second `fromSeconds`. The inner notes judged by then are off the
 * lane, and those in `hits` count towards their zone. AUTO turned the scratch in a zone that has started, as it holds a
 * long note, so that zone is not missed any more.
 */
export function resumeJudgedZones(
  state: JudgeCoreState,
  hits: ReadonlySet<TimedPlayableNote>,
  fromSeconds: number,
): void {
  const fromUs = toMicroseconds(fromSeconds);
  for (const zone of state.judgedZones ?? []) {
    if (zone.note.judged) continue;
    if (zone.startUs <= fromUs) zone.pressed = true;
    for (const [index, note] of zone.inner.entries()) {
      if (!note.judged || isHidden(note)) continue;
      zone.pressed = true;
      zone.pendingInnerDeadlinesUs[index] = Number.NEGATIVE_INFINITY;
      if (hits.has(note)) zone.hits.add(note);
    }
  }
}

/**
 * Takes the inner notes the play has passed off their lane: one nobody hit, once it can no longer be pressed (it is
 * not a miss of its own), and on an AUTO SCRATCH lane each one as it reaches the judgment line, with its keysound.
 */
export function retireZoneInnerNotes(state: JudgeCoreState, nowSec: number, emit: JudgeCoreEffectSink): void {
  const zones = state.judgedZones;
  if (zones === undefined) return;
  const { config } = state;
  const nowUs = toMicroseconds(nowSec);
  const autoChannels = config.autoScratch ? (config.autoScratchChannels ?? config.scratchChannels) : undefined;
  for (let index = state.judgedZoneCursor; index < zones.length; index += 1) {
    const zone = zones[index]!;
    if (zone.startUs >= nowUs) break;
    while (zone.retireCursor < zone.inner.length) {
      const note = zone.inner[zone.retireCursor]!;
      const auto = autoChannels?.has(note.channel) === true;
      const atUs = auto ? toMicroseconds(note.seconds) : zone.innerDeadlinesUs[zone.retireCursor]!;
      if (atUs >= nowUs) break;
      zone.retireCursor += 1;
      if (note.judged || isHidden(note)) continue;
      note.judged = true;
      if (!auto) continue;
      emit({ kind: 'ui', command: { kind: 'flash-lane', channel: note.channel } });
      for (const event of note.soundEvents ?? [note.event])
        emit({ kind: 'sound', source: 'auto-scratch', event, seconds: note.seconds, channel: note.channel });
      if (note.chainSounds)
        emit({ kind: 'chain-sounds', sounds: note.chainSounds, seconds: note.seconds, channel: note.channel });
    }
  }
  while (state.judgedZoneCursor < zones.length) {
    const zone = zones[state.judgedZoneCursor]!;
    if (!zone.note.judged || zone.retireCursor < zone.inner.length) break;
    state.judgedZoneCursor += 1;
  }
}
