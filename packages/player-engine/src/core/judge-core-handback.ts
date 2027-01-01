import { insertPendingAutoLongNote } from './judge-rules.ts';
import type { JudgeCoreState } from './judge-core-types.ts';
import { resumeJudgedZones } from './judge-core-zone.ts';
import type { LaneHandback } from './play-takeover.ts';
import { resumePlugoutLaneSounds } from './plugout-lane-sound.ts';

/** What a field of the core is once AUTO has handed the lanes back: as a new core has it, or set from the hand-back. */
type AfterAuto = 'new' | ((core: JudgeCoreState, handback: LaneHandback) => void);

/** Every field of the core: a new one does not compile until it is said here what becomes of it. */
const AFTER_AUTO = {
  // The session's: every core of the play has the same ones.
  config: 'new',
  summary: 'new',
  scoreTracker: 'new',
  applyGaugeJudge: 'new',
  applyGaugeDelta: 'new',
  applyGaugeTick: 'new',
  drainGaugeToZero: 'new',
  onJudgment: 'new',
  combo: (core, { combo }) => {
    core.combo = combo;
  },
  // The player's keys were dropped while AUTO had the lanes. One still down has to be pressed again.
  heldChannels: 'new',
  laneHolds: 'new',
  anyKeyRoutes: 'new',
  waitingInputs: 'new',
  judgesWaitingInput: 'new',
  // AUTO took over the long notes the player held.
  activeLongNotes: 'new',
  longNoteSettleMs: 'new',
  longHoldReleaseSeconds: 'new',
  // Those AUTO was holding end by themselves, as AUTO SCRATCH's do.
  pendingAutoScratchLongNotes: (core, { longNotes }) => {
    for (const { note, endSeconds } of longNotes)
      insertPendingAutoLongNote(core.pendingAutoScratchLongNotes, note, endSeconds);
  },
  // AUTO's lanes have no gauge ticks, as AUTO SCRATCH's have none, so those of a note the player missed end with it.
  hcnPassing: 'new',
  advancedThroughSeconds: (core, { fromSeconds }) => {
    core.advancedThroughSeconds = fromSeconds;
  },
  settledThroughSeconds: (core, { fromSeconds }) => {
    core.settledThroughSeconds = fromSeconds;
  },
  // Read off the notes, whose `judged` marks AUTO and the player share. The cursors only save time.
  autoScratchNotes: 'new',
  emptyPoorNotesByChannel: 'new',
  withState: 'new',
  remainingScorableNotes: 'new',
  remainingLandmineNotes: 'new',
  remainingInvisibleNotes: 'new',
  autoScratchCursor: 'new',
  scorableMissCursor: 'new',
  landmineExpireCursor: 'new',
  invisibleExpireCursor: 'new',
  judgedZoneCursor: 'new',
  judgedZoneByNote: 'new',
  // A mine that crosses the line under AUTO finds the lane up, as it does when it is checked again.
  landminePhases: 'new',
  plugoutLaneSounds: resumePlugoutLaneSounds,
  judgedZones: (core, { zoneHits, fromSeconds }) => resumeJudgedZones(core, zoneHits, fromSeconds),
  // A new core goes on after the blocks taken (`startConditionalPlay`).
  conditionalCursor: 'new',
} satisfies Record<keyof JudgeCoreState, AfterAuto>;

/** Brings a new judge core to where AUTO hands the lanes back to the player: it judges the notes still unjudged. */
export function resumeJudgeCore(core: JudgeCoreState, handback: LaneHandback): void {
  for (const resume of Object.values<AfterAuto>(AFTER_AUTO)) if (resume !== 'new') resume(core, handback);
}
