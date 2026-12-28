import { isFreeZoneChannel, type ChartPlayVariant } from '@be-music/chart-model';

/**
 * The lane a note draws on: a FREE ZONE column (`17` / `27`) has no lane of its own and draws on its side's scratch
 * (`16` / `26`), whichever objects placed the zone. Every other channel draws on its own lane, the foot pedal of a nanasi
 * pedal chart (`footPedalChannel`) among them, though it can be on `17`.
 */
export function resolveNoteDrawChannel(channel: string, variant: ChartPlayVariant, footPedalChannel?: string): string {
  if (channel === footPedalChannel) return channel;
  return isFreeZoneChannel(channel, variant) ? `${channel[0]}6` : channel;
}

/** How far apart, in beats, two FREE ZONE objects of one column may be and still draw as one zone, as BM98 joins them. */
const FREE_ZONE_JOIN_SLACK_BEATS = 6 / 40;

/** What {@link isFreeZoneNote} and {@link resolveFreeZoneEndBeat} read of a note. */
export interface FreeZoneNote {
  readonly channel: string;
  readonly beat: number;
  readonly endBeat?: number;
  /** An object of `17` / `27`, which nobody judges. */
  readonly freeZone?: true;
  /** A zone of KaleidBeat's objects, judged as one note. */
  readonly judgedZone?: true;
  /** A note of a `#CONDITIONAL` branch the play is not taking. */
  readonly conditionalHidden?: true;
}

/** Whether a note is a FREE ZONE, which draws as a band and not as a long note, whether or not it is judged. */
export function isFreeZoneNote(note: Pick<FreeZoneNote, 'freeZone' | 'judgedZone'>): boolean {
  return note.freeZone === true || note.judgedZone === true;
}

/**
 * The beat the band of the FREE ZONE at `index` of `notes` (sorted by beat) ends at. Each object of `17` / `27` is a
 * note of its own, one beat long, but objects close together are one zone: a band ends where the next object of its
 * column starts, so the translucent bands neither overlap nor leave a gap. Any other note keeps its end.
 */
export function resolveFreeZoneEndBeat(notes: readonly FreeZoneNote[], index: number): number | undefined {
  const note = notes[index]!;
  if (note.freeZone !== true || note.endBeat === undefined) return note.endBeat;
  const reach = note.endBeat + FREE_ZONE_JOIN_SLACK_BEATS;
  for (let next = index + 1; next < notes.length; next += 1) {
    const other = notes[next]!;
    if (other.beat > reach) break;
    if (other.conditionalHidden === true) continue;
    if (other.freeZone === true && other.channel === note.channel && other.beat > note.beat) return other.beat;
  }
  return note.endBeat;
}
