import { resolveLandmineDamage, resolveLandmineDamageBase, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicEvent } from '@be-music/chart-source';
import { resolveReplaySourceChannel, type ReplayNote } from '@be-music/player-engine/replay';

/** The source object of a prepared note: its lane in the chart and the `#CONDITIONAL` branch it is in. */
type SourceEvent = Pick<BeMusicEvent, 'channel' | 'prepared'> & Partial<Pick<BeMusicEvent, 'value' | 'bmson'>>;

/** What a replay records of an object besides its lane and its times. */
type RecordedDetails = Pick<
  ReplayNote,
  'lnMode' | 'generatedLongNote' | 'tailRemoved' | 'doubled' | 'damage' | 'silent'
> &
  Pick<NonNullable<ReplayNote['conditional']>, 'alternate'>;

/**
 * Re-applies a recorded replay's note arrangement onto a freshly prepared chart for replay playback.
 *
 * A replay stores the RESOLVED chart the player saw — post lane-shuffle (RANDOM / MIRROR / S-RANDOM) and post
 * DP-flip. A fresh chart prepare (with those options off) yields the same notes at the same times but with the
 * ORIGINAL channels, so replaying against it would judge the inputs on the wrong lanes. Lane transforms never move
 * a note in time, only across channels, so the recorded arrangement can be re-applied by matching notes on
 * `(kind, timeUs, endTimeUs, original lane)` and assigning the recorded channels back — no shuffle seed needed.
 * Notes of different `#CONDITIONAL` branches can share all four, and a shuffle can part them: the branch tells them apart.
 * So can a note and a copy of NOTES DBLCOPY, or the chart's mine and an ADDMINE one: the notes' marks, the long note's
 * mode and the mine's damage tell those apart. Notes that still share a place are numbered: those that only several blocks
 * together decide, a sound LR2's EXTRA MODE put where a note is, and rows that a very fast tempo put in one microsecond.
 *
 * `replayNotes` are the notes as the play laid them out (`resolveReplayArrangedNotes`), before its branches moved any.
 *
 * Mutates the `channel` field of the given note objects in place (they are the same instances the prepared-chart
 * bundle and the engine share). Returns an error string when the chart does not match the replay — a different
 * `#RANDOM` control-flow roll, a different chart file, or an edited chart — in which case the notes are left
 * untouched (channels are only written after every bucket matched).
 */
export function applyReplayArrangement(
  replayNotes: readonly ReplayNote[],
  target: {
    /** Playable notes (freezone included) — `PreparedPlaybackChartData.notes`. */
    notes: Array<{
      channel: string;
      seconds: number;
      event?: SourceEvent;
      endSeconds?: number;
      longNoteMode?: ReplayNote['lnMode'];
      generatedLongNote?: boolean;
      tailRemoved?: boolean;
      doubled?: boolean;
      alternate?: number;
    }>;
    landmineNotes: Array<{
      channel: string;
      seconds: number;
      event?: SourceEvent;
      potion?: true;
      dummy?: true;
      silent?: true;
      alternate?: number;
    }>;
    invisibleNotes: Array<{
      channel: string;
      seconds: number;
      event?: SourceEvent;
      doubled?: boolean;
      alternate?: number;
    }>;
    /** The FREE ZONE columns with notes, rewritten where a recorded DP FLIP moved them. */
    activeFreeZoneChannels: ReadonlySet<string>;
    /** The chart the notes are of, for the mode of its long notes and the damage of its mines. */
    resolvedChart?: Pick<ResolvedChart, 'lnMode' | 'idBase' | 'sourceFormat' | 'source'>;
  },
): { ok: true } | { ok: false; reason: string } {
  const buckets = new Map<string, ReplayNote[]>();
  for (const note of replayNotes) {
    const key = `${note.type}:${note.timeUs}:${note.endTimeUs ?? ''}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(note);
    } else {
      buckets.set(key, [note]);
    }
  }

  interface Assignment {
    note: { channel: string };
    channel: string;
    freeZone?: boolean;
  }
  const assignments: Assignment[] = [];
  const takeChannel = (
    key: string,
    note: { channel: string; event?: SourceEvent },
    details: RecordedDetails = {},
  ): string | undefined => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.length === 0) {
      return undefined;
    }
    const lane = resolveReplaySourceChannel(note);
    const onLane = (entry: ReplayNote): boolean => (entry.sourceChannel ?? entry.channel) === lane;
    const tag = note.event?.prepared?.conditional;
    const isTagged = (entry: ReplayNote): boolean =>
      onLane(entry) && entry.conditional?.block === tag?.block && entry.conditional?.branch === tag?.branch;
    const hasAll = (entry: ReplayNote): boolean => isTagged(entry) && hasDetails(entry, details);
    const isSameCopy = (entry: ReplayNote): boolean => hasAll(entry) && entry.doubled === details.doubled;
    let index = bucket.findIndex(
      (entry) => isSameCopy(entry) && (entry.conditional ?? entry).alternate === details.alternate,
    );
    // A replay recorded before does not number the notes of one tag, nor say which notes NOTES DOUBLE made.
    if (index < 0) index = bucket.findIndex(isSameCopy);
    if (index < 0) index = bucket.findIndex(hasAll);
    if (index < 0) index = bucket.findIndex(isTagged);
    if (index < 0) index = bucket.findIndex(onLane);
    return index < 0 ? undefined : bucket.splice(index, 1)[0]!.channel;
  };

  for (const note of target.notes) {
    const timeUs = secondsToMicroseconds(note.seconds);
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    const endTimeUs = hasTail ? secondsToMicroseconds(note.endSeconds!) : undefined;
    const kind = target.activeFreeZoneChannels.has(note.channel) ? 'freezone' : hasTail ? 'long' : 'normal';
    const channel = takeChannel(`${kind}:${timeUs}:${endTimeUs ?? ''}`, note, {
      lnMode: kind === 'long' ? (note.longNoteMode ?? target.resolvedChart?.lnMode) : undefined,
      generatedLongNote: kind === 'long' && note.generatedLongNote === true ? true : undefined,
      tailRemoved: note.tailRemoved === true ? true : undefined,
      doubled: note.doubled === true ? true : undefined,
      alternate: note.alternate,
    });
    if (channel === undefined) {
      return { ok: false, reason: `no recorded ${kind} note at ${timeUs}µs` };
    }
    assignments.push({ note, channel, freeZone: kind === 'freezone' });
  }
  for (const mine of target.landmineNotes) {
    // A KaleidBeat dummy is not recorded and keeps its lane; a potion is recorded as one.
    if (mine.dummy === true) continue;
    const kind = mine.potion === true ? 'potion' : 'mine';
    const channel = takeChannel(
      `${kind}:${secondsToMicroseconds(mine.seconds)}:`,
      mine,
      kind === 'mine'
        ? {
            damage: resolveMineDamage(mine.event, target.resolvedChart),
            silent: mine.silent,
            alternate: mine.alternate,
          }
        : { alternate: mine.alternate },
    );
    if (channel === undefined) {
      return { ok: false, reason: `no recorded ${kind} at ${secondsToMicroseconds(mine.seconds)}µs` };
    }
    assignments.push({ note: mine, channel });
  }
  for (const invisible of target.invisibleNotes) {
    const channel = takeChannel(`invisible:${secondsToMicroseconds(invisible.seconds)}:`, invisible, {
      doubled: invisible.doubled === true ? true : undefined,
      alternate: invisible.alternate,
    });
    if (channel === undefined) {
      return { ok: false, reason: `no recorded invisible note at ${secondsToMicroseconds(invisible.seconds)}µs` };
    }
    assignments.push({ note: invisible, channel });
  }
  for (const [key, bucket] of buckets) {
    if (bucket.length > 0) {
      return { ok: false, reason: `recorded chart has ${bucket.length} unmatched note(s) at ${key}` };
    }
  }

  const freeZoneChannels = new Set<string>();
  for (const { note, channel, freeZone } of assignments) {
    note.channel = channel;
    if (freeZone) freeZoneChannels.add(channel);
  }
  target.activeFreeZoneChannels = freeZoneChannels;
  return { ok: true };
}

function hasDetails(entry: ReplayNote, details: RecordedDetails): boolean {
  return (
    entry.lnMode === details.lnMode &&
    entry.generatedLongNote === details.generatedLongNote &&
    entry.tailRemoved === details.tailRemoved &&
    entry.damage === details.damage &&
    entry.silent === details.silent
  );
}

/** The damage the recorder writes for a mine of `chart`. */
function resolveMineDamage(
  event: SourceEvent | undefined,
  chart: Pick<ResolvedChart, 'idBase' | 'sourceFormat' | 'source'> | undefined,
): number | undefined {
  if (event?.value === undefined || chart === undefined) return undefined;
  const { value, bmson } = event;
  return resolveLandmineDamage(
    { value, bmson },
    chart.idBase,
    chart.sourceFormat,
    resolveLandmineDamageBase(chart.source),
  );
}

function secondsToMicroseconds(seconds: number): number {
  return Math.round(seconds * 1_000_000);
}
