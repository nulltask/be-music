import { resolveReplaySourceChannel, type ReplayNote } from '@be-music/player-engine/replay';

/** The source object of a prepared note: its lane in the chart and the `#CONDITIONAL` branch it is in. */
interface SourceEvent {
  channel: string;
  conditional?: { block: number; branch: number };
}

/**
 * Re-applies a recorded replay's note arrangement onto a freshly prepared chart for replay playback.
 *
 * A replay stores the RESOLVED chart the player saw — post lane-shuffle (RANDOM / MIRROR / S-RANDOM) and post
 * DP-flip. A fresh chart prepare (with those options off) yields the same notes at the same times but with the
 * ORIGINAL channels, so replaying against it would judge the inputs on the wrong lanes. Lane transforms never move
 * a note in time, only across channels, so the recorded arrangement can be re-applied by matching notes on
 * `(kind, timeUs, endTimeUs, original lane)` (legacy replays omit the last key) and assigning the recorded channels back — no shuffle seed needed.
 * Notes of different `#CONDITIONAL` branches can share all four, and a shuffle can part them: the branch tells them apart.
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
    notes: Array<{ channel: string; seconds: number; event?: SourceEvent; endSeconds?: number }>;
    landmineNotes: Array<{
      channel: string;
      seconds: number;
      event?: SourceEvent;
      potion?: true;
      dummy?: true;
    }>;
    invisibleNotes: Array<{ channel: string; seconds: number; event?: SourceEvent }>;
    /** The FREE ZONE columns with notes, rewritten where a recorded DP FLIP moved them. */
    activeFreeZoneChannels: ReadonlySet<string>;
  },
): { ok: true } | { ok: false; reason: string } {
  const buckets = new Map<string, ReplayNote[]>();
  const sourceAware = new Set<string>();
  for (const note of replayNotes) {
    const key = `${note.type}:${note.timeUs}:${note.endTimeUs ?? ''}`;
    if (note.sourceChannel !== undefined) sourceAware.add(key);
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
  const takeChannel = (key: string, note: { channel: string; event?: SourceEvent }): string | undefined => {
    const bucket = buckets.get(key);
    if (!bucket || bucket.length === 0) {
      return undefined;
    }
    const lane = sourceAware.has(key) ? resolveReplaySourceChannel(note) : undefined;
    const onLane = (entry: ReplayNote): boolean =>
      lane === undefined || (entry.sourceChannel ?? entry.channel) === lane;
    const tag = note.event?.conditional;
    let index = bucket.findIndex(
      (entry) => onLane(entry) && entry.conditional?.block === tag?.block && entry.conditional?.branch === tag?.branch,
    );
    if (index < 0) index = bucket.findIndex(onLane);
    return index < 0 ? undefined : bucket.splice(index, 1)[0]!.channel;
  };

  for (const note of target.notes) {
    const timeUs = secondsToMicroseconds(note.seconds);
    const hasTail =
      typeof note.endSeconds === 'number' && Number.isFinite(note.endSeconds) && note.endSeconds > note.seconds;
    const endTimeUs = hasTail ? secondsToMicroseconds(note.endSeconds!) : undefined;
    const kind = target.activeFreeZoneChannels.has(note.channel) ? 'freezone' : hasTail ? 'long' : 'normal';
    const channel = takeChannel(`${kind}:${timeUs}:${endTimeUs ?? ''}`, note);
    if (channel === undefined) {
      return { ok: false, reason: `no recorded ${kind} note at ${timeUs}µs` };
    }
    assignments.push({ note, channel, freeZone: kind === 'freezone' });
  }
  for (const mine of target.landmineNotes) {
    // A KaleidBeat dummy is not recorded and keeps its lane; a potion is recorded as one.
    if (mine.dummy === true) continue;
    const kind = mine.potion === true ? 'potion' : 'mine';
    const channel = takeChannel(`${kind}:${secondsToMicroseconds(mine.seconds)}:`, mine);
    if (channel === undefined) {
      return { ok: false, reason: `no recorded ${kind} at ${secondsToMicroseconds(mine.seconds)}µs` };
    }
    assignments.push({ note: mine, channel });
  }
  for (const invisible of target.invisibleNotes) {
    const channel = takeChannel(`invisible:${secondsToMicroseconds(invisible.seconds)}:`, invisible);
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

function secondsToMicroseconds(seconds: number): number {
  return Math.round(seconds * 1_000_000);
}
