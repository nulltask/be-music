import {
  normalizeChannel,
  normalizeObjectKey,
  resolveIdBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import {
  collectLNOBJEndEvents,
  isLandmineChannel,
  isSampleTriggerChannel,
  resolveBMSLongNotes,
  type BeatResolver,
} from './index.ts';
import { isPlayableNormalizedChannel, mapBMSLongNoteNormalizedChannelToPlayable } from './channels.ts';
import { resolveJudgedNotes, type ResolvedNoteLists } from './resolved-notes.ts';
import { resolveChartPlayVariant } from './play-variant.ts';
import { resolveBmsWAVResources } from './wav-directives.ts';
import { resolveLRXSamplePlayback } from './lrx-playback.ts';
import {
  createTimingBuildContext,
  createTimingResolver,
  type TimingBuildContext,
  type TimingResolver,
} from './timing.ts';

export interface TimedSampleTrigger {
  event: BeMusicEvent;
  beat: number;
  seconds: number;
  channel: string;
  sampleKey: string;
  samplePath?: string;
  sampleOffsetSeconds: number;
  sampleDurationSeconds?: number;
  sampleSliceId?: string;
  /** This trigger's own linear gain (an LRX `vol`), on top of the slot's; 1 when absent. */
  sampleGain?: number;
  /** Stereo balance from −1 (left) to 1 (right) (an LRX `pan`); centre when absent. */
  samplePan?: number;
  /** Rate the sample plays at, on top of any other (an LRX `frq`); 1 when absent. */
  samplePlaybackRate?: number;
  /** Fade-in from the start of the window, in seconds of the sample (an LRX `atk`). */
  sampleAttackSeconds?: number;
  /** Fade-out past the end of `sampleDurationSeconds`, in seconds of the sample (an LRX `rls`). */
  sampleReleaseSeconds?: number;
}

export interface CollectSampleTriggersOptions {
  inferBmsLNTypeWhenMissing?: boolean;
}

const EMPTY_EVENT_SET = new Set<BeMusicEvent>();

/**
 * The chart's effective WAV resources ({@link resolveBmsWAVResources}) that some sample event names: a BGM, note,
 * invisible note or long-note object, whatever becomes of it in play. Slots only declared, or named only by landmines
 * (whose value is damage) or by `#WAVCMD` / `#EXWAV` tweaks, are left out, so a player need not decode them.
 */
export function resolveReferencedBmsWAVResources(json: BeMusicJSON): Record<string, string> {
  const base = resolveIdBase(json);
  const longKeys = json.sourceFormat === 'bmson';
  const referenced = new Set<string>();
  for (const event of json.events) {
    const channel = normalizeChannel(event.channel);
    if (!isSampleTriggerChannel(channel) || isLandmineChannel(channel)) continue;
    referenced.add(normalizeObjectKey(event.value, base, longKeys));
  }
  const resources: Record<string, string> = {};
  for (const [key, path] of Object.entries(resolveBmsWAVResources(json))) {
    if (referenced.has(normalizeObjectKey(key, base, longKeys))) resources[key] = path;
  }
  return resources;
}

export function collectSampleTriggers(
  json: BeMusicJSON,
  resolver: TimingResolver = createTimingResolver(json),
  options: CollectSampleTriggersOptions = {},
): TimedSampleTrigger[] {
  return collectSampleTriggersWithContext(json, resolver, createTimingBuildContext(json), options);
}

export function collectSampleTriggersWithContext(
  json: BeMusicJSON,
  resolver: TimingResolver,
  context: TimingBuildContext,
  options: CollectSampleTriggersOptions = {},
): TimedSampleTrigger[] {
  return collectSampleTriggersOfNotes(json, resolver, context, options, () =>
    resolveJudgedNotes({
      json,
      timing: resolver,
      beatResolver: context.beatResolver,
      sortedEvents: context.sortedEvents,
      idBase: resolveIdBase(json),
      resolvePlayVariant: () => resolveChartPlayVariant(json),
      inferBmsLNTypeWhenMissing: options.inferBmsLNTypeWhenMissing === true,
    }),
  );
}

/**
 * {@link collectSampleTriggersWithContext} for a caller that keeps the chart's judged notes, so the notes left out with
 * their sound are the ones its player leaves out. Not part of the package API.
 */
export function collectSampleTriggersOfNotes(
  json: BeMusicJSON,
  resolver: TimingResolver,
  context: TimingBuildContext,
  options: CollectSampleTriggersOptions,
  resolveNotes: () => ResolvedNoteLists,
): TimedSampleTrigger[] {
  const { sortedEvents, beatResolver } = context;
  const isBMSChart = json.sourceFormat === 'bms';
  const longNoteOptions = { inferLNTypeWhenMissing: options.inferBmsLNTypeWhenMissing === true };
  const lnobjEndEvents = isBMSChart ? collectLNOBJEndEvents(json, longNoteOptions) : EMPTY_EVENT_SET;
  const suppressedBMSLongNoteEvents = isBMSChart
    ? resolveBMSLongNotes(json, longNoteOptions).suppressedTriggerEvents
    : EMPTY_EVENT_SET;
  const soundEvents: Array<{ event: BeMusicEvent; normalizedChannel: string }> = [];
  for (const event of sortedEvents) {
    const normalizedChannel = normalizeChannel(event.channel);
    if (!isSampleTriggerChannel(normalizedChannel) || isLandmineChannel(normalizedChannel)) {
      continue;
    }
    soundEvents.push({ event, normalizedChannel });
  }
  const selectedEvents = soundEvents.filter(
    ({ event }) => !lnobjEndEvents.has(event) && !suppressedBMSLongNoteEvents.has(event),
  );
  const events = selectedEvents.map((item) => item.event);
  const bmsonPlaybackMap =
    json.sourceFormat === 'bmson' ? createBmsonSamplePlaybackMap(json, resolver, events, beatResolver) : undefined;

  const idBase = resolveIdBase(json);
  const wavResources = resolveBmsWAVResources(json);
  // Keep every up entry in the slicing pass, but only an attached LN-end sample is audible on a playable lane. The notes
  // the player leaves out with their sound are not audible either: a bmson note of another length than the one at its
  // place, a BMS object a later line replaced, and a BMS note a long note covers. A covered bmson note is a background
  // sound.
  const hasUp = json.sourceFormat === 'bmson' && events.some((event) => event.bmson?.up === true);
  const judged =
    hasUp || ((json.sourceFormat === 'bmson' || isBMSChart) && hasStackedLaneEvents(soundEvents, beatResolver))
      ? resolveNotes()
      : undefined;
  const endSounds = hasUp
    ? new Set(judged!.notes.flatMap((note) => (note.endSoundEvent ? [note.endSoundEvent] : [])))
    : undefined;
  const layeredEvents = new Set(judged?.notes.flatMap((note) => note.soundEvents ?? []));
  const droppedEvents =
    judged === undefined
      ? EMPTY_EVENT_SET
      : isBMSChart
        ? collectSilentBMSObjects(selectedEvents, judged)
        : new Set(judged.shadowedNotes.map((note) => note.event).filter((event) => !layeredEvents.has(event)));
  const coveredEvents = judged?.coveredBmsonEvents ?? EMPTY_EVENT_SET;
  const triggers: TimedSampleTrigger[] = [];
  for (const item of selectedEvents) {
    const event = item.event;
    if (endSounds && item.normalizedChannel !== '01' && event.bmson?.up === true && !endSounds.has(event)) continue;
    if (droppedEvents.has(event)) continue;
    const sampleKey = normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson');
    const playback = bmsonPlaybackMap?.get(event);
    const lrx = json.sourceFormat === 'lrx' ? resolveLRXSamplePlayback(event.lrx) : undefined;
    const beat = beatResolver.eventToBeat(event);
    triggers.push({
      event,
      beat,
      seconds: resolver.beatToSeconds(beat),
      channel: coveredEvents.has(event) ? '01' : item.normalizedChannel,
      sampleKey,
      samplePath: wavResources[sampleKey],
      sampleOffsetSeconds: playback?.offsetSeconds ?? lrx?.offsetSeconds ?? 0,
      sampleDurationSeconds: playback?.durationSeconds ?? lrx?.durationSeconds,
      sampleSliceId: playback?.sliceId,
      ...(lrx?.gain !== undefined ? { sampleGain: lrx.gain } : {}),
      ...(lrx?.pan !== undefined ? { samplePan: lrx.pan } : {}),
      ...(lrx?.playbackRate !== undefined ? { samplePlaybackRate: lrx.playbackRate } : {}),
      ...(lrx?.attackSeconds !== undefined ? { sampleAttackSeconds: lrx.attackSeconds } : {}),
      ...(lrx?.releaseSeconds !== undefined ? { sampleReleaseSeconds: lrx.releaseSeconds } : {}),
    } satisfies TimedSampleTrigger);
  }
  return triggers;
}

/** The lane objects of a BMS chart that the player neither judges nor sounds in the background or at a note's end. */
function collectSilentBMSObjects(
  items: ReadonlyArray<{ event: BeMusicEvent; normalizedChannel: string }>,
  judged: ResolvedNoteLists,
): Set<BeMusicEvent> {
  const heard = new Set(judged.shadowedNotes.map((note) => note.event));
  for (const note of judged.notes) {
    heard.add(note.event);
    if (note.endSoundEvent !== undefined) heard.add(note.endSoundEvent);
  }
  const silent = new Set<BeMusicEvent>();
  for (const { event, normalizedChannel } of items) {
    if (toLane(normalizedChannel) !== undefined && !heard.has(event)) silent.add(event);
  }
  return silent;
}

function toLane(normalizedChannel: string): string | undefined {
  return isPlayableNormalizedChannel(normalizedChannel)
    ? normalizedChannel
    : mapBMSLongNoteNormalizedChannelToPlayable(normalizedChannel);
}

/**
 * Whether two objects share a lane and beat, or a lane has a long note besides other notes: the only cases where a lane
 * object can be dropped. The end of a long note counts: it can replace an object, though it has no sound of its own. A
 * `#LNOBJ` long note has no other object inside it, so only those of `5x` / `6x` and of bmson matter.
 */
function hasStackedLaneEvents(
  items: ReadonlyArray<{ event: BeMusicEvent; normalizedChannel: string }>,
  beatResolver: BeatResolver,
): boolean {
  const seen = new Set<string>();
  const holding = new Set<string>();
  const others = new Set<string>();
  for (const { event, normalizedChannel } of items) {
    const lane = toLane(normalizedChannel);
    if (lane === undefined) continue;
    if (event.bmson?.l) {
      if (holding.has(lane) || others.has(lane)) return true;
      holding.add(lane);
    } else {
      (lane === normalizedChannel ? others : holding).add(lane);
      if (holding.has(lane) && others.has(lane)) return true;
    }
    const key = `${lane}:${beatResolver.eventToBeat(event)}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export function createBmsonSamplePlaybackMap(
  json: BeMusicJSON,
  resolver: TimingResolver,
  sampleEvents: BeMusicEvent[],
  beatResolver: BeatResolver,
): Map<BeMusicEvent, { offsetSeconds: number; durationSeconds?: number; sliceId: string }> {
  const perSampleKey = new Map<
    string,
    Array<{ event: BeMusicEvent; beat: number; seconds: number; sampleKey: string }>
  >();
  const idBase = resolveIdBase(json);
  for (const event of sampleEvents) {
    const sampleKey = normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson');
    let entries = perSampleKey.get(sampleKey);
    if (!entries) {
      entries = [];
      perSampleKey.set(sampleKey, entries);
    }
    const beat = beatResolver.eventToBeat(event);
    entries.push({
      event,
      beat,
      seconds: resolver.beatToSeconds(beat),
      sampleKey,
    });
  }

  const playbackMap = new Map<BeMusicEvent, { offsetSeconds: number; durationSeconds?: number; sliceId: string }>();
  for (const entries of perSampleKey.values()) {
    // Hosts can concatenate playable and BGM lists; source order must not change slice boundaries.
    entries.sort((left, right) => left.beat - right.beat);
    let anchorSeconds = 0;
    let hasAnchor = false;
    let sliceIndex = 0;

    for (let index = 0; index < entries.length;) {
      const firstEntry = entries[index]!;
      const currentBeat = firstEntry.beat;
      let end = index + 1;
      let shouldRestart = firstEntry.event.bmson?.c !== true;
      while (end < entries.length && Math.abs(entries[end]!.beat - currentBeat) < 1e-9) {
        if (entries[end]!.event.bmson?.c !== true) {
          shouldRestart = true;
        }
        end += 1;
      }

      if (!hasAnchor || shouldRestart) {
        anchorSeconds = firstEntry.seconds;
        hasAnchor = true;
      }

      const offsetSeconds = Math.max(0, firstEntry.seconds - anchorSeconds);
      // Every distinct pulse cuts the stem. `c` chooses the source offset, not whether the next note needs a trigger.
      const boundary = entries[end];
      const durationSeconds = boundary ? Math.max(0, boundary.seconds - firstEntry.seconds) : undefined;
      const sliceId = `${firstEntry.sampleKey}:${sliceIndex}`;
      sliceIndex += 1;
      const playback = {
        offsetSeconds: firstEntry.event.prepared?.sampleOffsetSeconds ?? offsetSeconds,
        durationSeconds:
          firstEntry.event.prepared?.sampleOffsetSeconds !== undefined
            ? firstEntry.event.prepared.sampleDurationSeconds
            : durationSeconds,
        sliceId,
      };

      for (let cursor = index; cursor < end; cursor += 1) {
        playbackMap.set(entries[cursor]!.event, playback);
      }
      index = end;
    }
  }

  return playbackMap;
}
