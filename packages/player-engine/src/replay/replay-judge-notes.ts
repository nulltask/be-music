import type { LongNoteMode } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { linkJudgedZones } from '../core/judged-zones.ts';
import { orderBySeconds } from '../core/note-order.ts';
import { createNoteStateReader, type NoteWithState } from '../core/note-state.ts';
import type { TimedLandmineNote, TimedPlayableNote } from '../playable-notes.ts';
import { isReplayDefaultNote, type ReplayConditionalBlock } from './conditional-blocks.ts';
import type { ReplayChart, ReplayNote } from './format.ts';

/** The notes of a replay as the judge core takes them. */
export interface ReplayJudgeNotes {
  readonly scorableNotes: TimedPlayableNote[];
  readonly landmineNotes: TimedLandmineNote[];
  /** The judge core's note of each note of the replay but the ones no judge takes. */
  readonly noteOf: ReadonlyMap<ReplayNote, NoteWithState>;
}

/**
 * The event of a note. A replay holds what its notes are judged by and nothing they sound or look like, and the judge core
 * reads an event for its sounds, for a mine's damage, which the replay holds resolved, and for the `#CONDITIONAL` branch
 * and the place in the chart, which the time of the note stands for: that on the clock of the `#DEFAULT` branches, where the
 * replay tells it.
 */
function createEvent({ channel, conditional: tag, timeUs, defaultTimeUs }: ReplayNote): BeMusicEvent {
  return {
    measure: 0,
    channel,
    position: [defaultTimeUs ?? timeUs, 1],
    value: '00',
    ...(tag !== undefined ? { prepared: { conditional: { block: tag.block, branch: tag.branch } } } : {}),
  };
}

/** How far a tail is put behind a head of the same microsecond: a long note all the same, in a very fast tempo. */
const SAME_MICROSECOND_TAIL_SECONDS = 2e-7;

/**
 * Turns the notes of `chart` into the judge core's. Those of one instant stay in the order the replay lists them, which is
 * the one the play judged them in.
 */
export function createReplayJudgeNotes(
  chart: Pick<ReplayChart, 'notes' | 'lnMode'> & { readonly conditionalBlocks?: readonly ReplayConditionalBlock[] },
): ReplayJudgeNotes {
  const notes: TimedPlayableNote[] = [];
  const landmineNotes: TimedLandmineNote[] = [];
  const zoneChannels = new Set<string>();
  const created = new Map<ReplayNote, TimedPlayableNote | TimedLandmineNote>();
  for (const note of chart.notes) {
    if (note.type === 'invisible' || (note.type === 'freezone' && note.zone !== true)) continue;
    if (note.type === 'mine' || note.type === 'potion') {
      const mine = createLandmine(note);
      landmineNotes.push(mine);
      created.set(note, mine);
      continue;
    }
    if (note.type === 'freezone') zoneChannels.add(note.channel);
    const played = note.type === 'freezone' ? createZone(note) : createNote(note, chart.lnMode);
    // As the play starts, which tells a tap that waits for its zone from one that no zone has.
    if (chart.conditionalBlocks && !isReplayDefaultNote(note, chart.conditionalBlocks)) played.conditionalHidden = true;
    notes.push(played);
    created.set(note, played);
  }
  orderBySeconds(notes);
  orderBySeconds(landmineNotes);
  const scorableNotes = notes.filter(({ judgedZone }) => judgedZone !== true);
  linkJudgedZones({ notes, scorableNotes, activeFreeZoneChannels: zoneChannels });
  const withState = createNoteStateReader(scorableNotes);
  const noteOf = new Map(Array.from(created, ([note, own]) => [note, withState(own)] as const));
  return { scorableNotes, landmineNotes, noteOf };
}

function createPlaced(note: ReplayNote): Pick<TimedPlayableNote, 'event' | 'channel' | 'beat' | 'seconds' | 'judged'> {
  return { event: createEvent(note), channel: note.channel, beat: 0, seconds: note.timeUs / 1e6, judged: false };
}

function createNote(note: ReplayNote, chartMode: LongNoteMode): TimedPlayableNote {
  const created: TimedPlayableNote = createPlaced(note);
  if (note.zoneInner === true) created.zoneInner = true;
  const endTimeUs = note.playedEndTimeUs ?? note.endTimeUs;
  // One whose tail a branch took back to its head was played as a tap.
  if (
    note.type !== 'long' ||
    endTimeUs === undefined ||
    endTimeUs < note.timeUs ||
    note.playedEndTimeUs === note.timeUs
  )
    return created;
  created.endBeat = 0;
  created.endSeconds = endTimeUs / 1e6 + (endTimeUs === note.timeUs ? SAME_MICROSECOND_TAIL_SECONDS : 0);
  created.longNoteMode = note.lnMode ?? chartMode;
  return created;
}

function createZone(note: ReplayNote): TimedPlayableNote {
  const endTimeUs = note.playedEndTimeUs ?? note.endTimeUs;
  return {
    ...createPlaced(note),
    freeZone: true,
    judgedZone: true,
    ...(endTimeUs !== undefined ? { endBeat: 0, endSeconds: endTimeUs / 1e6 } : {}),
  };
}

function createLandmine(note: ReplayNote): TimedLandmineNote {
  const created: TimedLandmineNote = { ...createPlaced(note), mine: true, damage: note.damage ?? 0 };
  if (note.type === 'potion') {
    created.potion = true;
    created.recovery = note.recovery ?? 0;
  }
  return created;
}
