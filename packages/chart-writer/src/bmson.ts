import { resolveChart, resolveLandmineDamage, resolveLandmineDamageBase } from '@be-music/chart-model';
import { collectBmsonExtraFields, type JSONFields } from '@be-music/chart-source';
import { resolveChartLongNoteMode } from '@be-music/chart-model';
import {
  createBeatResolver,
  isLandmineChannel,
  isPlayableChannel,
  isSampleTriggerChannel,
  mapBMSLongNoteChannelToPlayable,
  parseBPMFrom03Token,
  resolveBMSLongNotes,
  resolveChartPlayVariant,
  resolveExtendedBPM,
  BMSON_MODE_HINT_LAYOUTS,
  getPlayModeLayouts,
  resolveBmsonModeHintLayout,
  resolveLNOBJLongNotes,
  sortEvents,
} from '@be-music/chart-model';
import { parseBmson } from '@be-music/chart-parser/core';
import {
  LRX_TICKS_PER_BEAT,
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BmsonBPMEventEntry,
  type BmsonBGAEvent,
  type BmsonBGASequence,
  type BmsonScrollEventEntry,
  type BmsonSoundChannelEntry,
  type BmsonStopEventEntry,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import { normalizeSortedUniqueNonNegativeIntegers } from '@be-music/shared-utils/core';
import { areBmsonChartsEquivalent } from './equivalence.ts';
import { convertBmsBGAToBmson, type ChartExportDiagnosticHandler } from './bga-export.ts';
import type { BmsonStringifyOptions } from './options.ts';
import { intrinsicWAVGains } from './wav-gain.ts';
import { DEFAULT_BMSON_RESOLUTION, resolveExactBmsonResolution } from './bmson-output-resolution.ts';

export function stringifyBmson(json: BeMusicJSON, options: BmsonStringifyOptions = {}): string {
  if (json.sourceFormat === 'bms' && json.bms.keyMode) {
    const packed = resolveChart(json).source;
    if (packed.events.length !== json.events.length)
      throw new RangeError(
        'The chart contains objects outside its declared keyboard. Export Be-Music JSON to keep them.',
      );
    json = packed;
  }
  if (intrinsicWAVGains(json).length)
    throw new RangeError('Intrinsic WAV gain cannot be represented by bmson; export Be-Music JSON.');
  const resolution = resolveBmsonResolutionForOutput(json, options);
  const sourceResolution = resolveBmsonSourceResolution(json);
  const indent = options.indent ?? 2;
  const skipValidation = options.skipPreservationValidation === true;
  const preservedDocument =
    options.resolution === undefined
      ? resolvePreservedBmsonDocumentForOutput(json, resolution, skipValidation)
      : undefined;
  if (preservedDocument) {
    return `${JSON.stringify(preservedDocument, null, indent)}\n`;
  }
  // A KaleidBeat `conditional_blocks` branch goes back out with the document's unknown fields, so its objects (the
  // `default` branches' among the chart's) and its sounds stay out of the fields written here.
  const conditional = json.sourceFormat === 'bmson' ? json.bmson.conditional : undefined;
  const sortedEvents = sortEvents(
    conditional === undefined ? json.events : json.events.filter((event) => event.bmson?.conditional === undefined),
  );
  const conditionalWAVKeys = new Set(conditional?.wavKeys);
  const beatResolver = createBeatResolver(json);
  const bmsLongNotes = resolveBMSLongNotesForBmsonOutput(json);

  const playableChannels = collectBmsonPlayableChannels(sortedEvents);
  const modeHint = resolveBmsonModeHintForOutput(json, playableChannels);
  const xMap = createBmsonXMap(playableChannels, modeHint, json.bmson.info.modeHint !== undefined);

  const objects = collectBmsonOutputObjects(sortedEvents, {
    json,
    resolution,
    sourceResolution,
    beatResolver,
    bmsLongNotes,
    xMap,
    // Honor `#BASE 62` so a chart whose `event.value` is a case-sensitive lowercase ID resolves to the right sample /
    // BPM / STOP slot when re-emitted as bmson.
    idBase: resolveBMSBase(json),
  });
  const { soundChannels, keyChannels, mineChannels } = objects;
  addFieldOnlyBmsonChannels(json, objects, conditionalWAVKeys);
  const rootFields = collectBmsonExtraFields(json.bmson.extraFields, 'root');
  const bmson: Record<string, unknown> = {
    ...(resolution === sourceResolution ? rootFields : rescaleBmsonFields(rootFields, sourceResolution, resolution)),
    version: resolveBmsonVersionForOutput(json),
    info: createBmsonInfoForOutput(json, resolution, modeHint, options.onDiagnostic),
    lines: mapBmsonLineValues(
      resolveBmsonLinesForOutput(json, resolution),
      json.bmson.lineExtraFields,
      resolution / sourceResolution,
    ),
    bpm_events: objects.bpmEvents,
    stop_events: objects.stopEvents,
    ...(objects.scrollEvents.length > 0 ? { scroll_events: objects.scrollEvents } : {}),
    sound_channels: [...soundChannels.values()],
  };
  if (keyChannels.size > 0) {
    bmson.key_channels = [...keyChannels.values()];
  }
  if (mineChannels.size > 0) {
    bmson.mine_channels = [...mineChannels.values()];
  }
  const bga = createBmsonBGAForOutput(json, resolution, options.onDiagnostic);
  if (bga) {
    bmson.bga = bga;
  }
  reportBMSOnlyDirectives(json, objects.counts, options.onDiagnostic);

  return `${JSON.stringify(bmson, null, indent)}\n`;
}

/**
 * Lanes get bmson `x` numbers from every playable channel in use, plus the lanes mines and invisible objects sit on (a
 * mine on `D3` or a hidden note on `33` sits on lane `13`), so they keep their lane even where no playable note
 * shares it.
 */
function collectBmsonPlayableChannels(sortedEvents: readonly BeMusicEvent[]): string[] {
  const playableChannelSet = new Set<string>();
  for (const event of sortedEvents) {
    const channel = normalizeChannel(event.channel);
    if (channel === '01' || !isSampleTriggerChannel(channel)) {
      continue;
    }
    const lane = laneExtensionChannelToPlayableChannel(channel) ?? mapBMSLongNoteChannelToPlayable(channel) ?? channel;
    playableChannelSet.add(lane);
  }
  return [...playableChannelSet].sort();
}

type BmsonOutputSoundNote = { x: number; y: number; l: number; c: boolean; t?: number; up?: boolean };
type BmsonOutputMineNote = { x: number; y: number; damage?: number };

/** What the canonical bmson output reads while it walks the chart's events. */
interface BmsonOutputContext {
  readonly json: BeMusicJSON;
  readonly resolution: number;
  readonly sourceResolution: number;
  readonly beatResolver: ReturnType<typeof createBeatResolver>;
  readonly bmsLongNotes: BMSLongNotesForBmsonOutput;
  readonly xMap: Map<string, number>;
  readonly idBase: 36 | 62;
}

/** The bmson channels and timing events the chart's events map to, and the BMS objects bmson has no field for. */
interface BmsonOutputObjects {
  readonly soundChannels: Map<string, { name: string; notes: BmsonOutputSoundNote[] }>;
  // beatoraja's lane extensions, grouped by sample like `sound_channels`: `key_channels` hold hidden notes (BMS
  // invisible objects) and `mine_channels` hold mines, each keeping its `damage`.
  readonly keyChannels: Map<string, { name: string; notes: Array<{ x: number; y: number }> }>;
  readonly mineChannels: Map<string, { name: string; notes: BmsonOutputMineNote[] }>;
  readonly bpmEvents: Array<{ y: number; bpm: number }>;
  readonly stopEvents: Array<{ y: number; duration: number }>;
  readonly scrollEvents: Array<{ y: number; rate: number }>;
  readonly counts: {
    speedObjects: number;
    exRankObjects: number;
    reversingBPMObjects: number;
    unsetStopObjects: number;
  };
}

/** Walk the sorted events into bmson channels and timing events, counting the objects bmson cannot hold. */
function collectBmsonOutputObjects(
  sortedEvents: readonly BeMusicEvent[],
  context: BmsonOutputContext,
): BmsonOutputObjects {
  const { json, resolution, beatResolver, bmsLongNotes } = context;
  const objects: BmsonOutputObjects = {
    soundChannels: new Map(),
    keyChannels: new Map(),
    mineChannels: new Map(),
    bpmEvents: [],
    stopEvents: [],
    scrollEvents: [],
    // BMS objects bmson has no field for, counted for `onDiagnostic`. BMS BPM and STOP objects the player plays as LR2
    // does but bmson cannot hold (`collectTempoChanges`, `collectStopChanges`): a negative or undefined `#BPMxx`, and
    // a STOP without a positive `#STOPxx`.
    counts: { speedObjects: 0, exRankObjects: 0, reversingBPMObjects: 0, unsetStopObjects: 0 },
  };
  // A bmson chart's `SP` / `A0` objects come from KaleidBeat's `speed_events` / `judge_rank_events`, which go back out
  // with the document's unknown fields.
  const rootFields = json.sourceFormat === 'bmson' ? json.bmson.extraFields : undefined;
  const keepsSpeedEvents = rootFields?.speed_events !== undefined;
  // The document's `free_zone_channels` goes back as it was, with the sounds it plays at its zones' starts.
  const keepsFreeZoneChannels = rootFields?.free_zone_channels !== undefined;
  const keepsJudgeRankEvents = rootFields?.judge_rank_events !== undefined;
  const replacedStops = collectReplacedStops(json, sortedEvents, beatResolver);
  const stackedNotes = collectStackedNotes(json, sortedEvents, beatResolver, bmsLongNotes);
  for (const event of sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const isSampleChannel = isSampleTriggerChannel(channel);
    if (keepsFreeZoneChannels && event.bmson?.freeZoneSound === true) continue;
    if (!isSampleChannel && channel !== '03' && channel !== '08' && channel !== '09' && channel !== 'SC') {
      if (channel === 'SP' && !keepsSpeedEvents) objects.counts.speedObjects += 1;
      else if (channel === 'A0' && !keepsJudgeRankEvents) objects.counts.exRankObjects += 1;
      continue;
    }
    if (replacedStops.has(event)) continue;

    const beat = beatResolver.eventToBeat(event);
    const y = Math.round(beat * resolution);
    if (isSampleChannel && isLandmineChannel(channel)) {
      pushBmsonOutputMineNote(context, objects, event, channel, y);
      continue;
    }
    if (isSampleChannel && isInvisibleChannel(channel)) {
      pushBmsonOutputKeyNote(context, objects, event, channel, y);
      continue;
    }
    if (isSampleChannel) {
      // The end of a BMS long note (`#LNOBJ` end object, `5x` / `6x` end or continuation) is part of the note that
      // starts it, which carries the length as `l`.
      if (bmsLongNotes.endEvents.has(event) || stackedNotes.silent.has(event)) {
        continue;
      }
      if (stackedNotes.background.has(event)) pushBmsonOutputSoundNote(context, objects, event, '01', beat, y);
      else if (stackedNotes.endSounds.has(event))
        pushBmsonOutputSoundNote(context, objects, { ...event, bmson: { ...event.bmson, up: true } }, channel, beat, y);
      else pushBmsonOutputSoundNote(context, objects, event, channel, beat, y);
    }

    pushBmsonOutputTimingEvent(context, objects, event, channel, y);
  }
  return objects;
}

/**
 * The STOP objects of a BMS chart that never play, because a later one at the same position replaces them (as
 * `collectStopChanges` reads them). bmson adds up the stops of one pulse, so they must not be written.
 */
function collectReplacedStops(
  json: BeMusicJSON,
  sortedEvents: readonly BeMusicEvent[],
  beatResolver: ReturnType<typeof createBeatResolver>,
): Set<BeMusicEvent> {
  const replaced = new Set<BeMusicEvent>();
  if (json.sourceFormat !== 'bms') return replaced;
  const lastByBeat = new Map<number, BeMusicEvent>();
  for (const event of sortedEvents) {
    if (normalizeChannel(event.channel) !== '09') continue;
    const beat = beatResolver.eventToBeat(event);
    const previous = lastByBeat.get(beat);
    if (previous !== undefined) replaced.add(previous);
    lastByBeat.set(beat, event);
  }
  return replaced;
}

/**
 * The objects of a BMS or LRX chart that share a lane and time with the note played there. bmson plays the first sound
 * channel's note with the sounds of the others, so they must not stay on the lane: a tap at the start of a long note only
 * sounds (`shadowedNotes`), and an object a later line replaces, with a note or an `#LNOBJ` end, does not play at all. The
 * object on a `#CNOBJ` / `#HCNOBJ` / `#HLNOBJ` end is that long note's end sound, which bmson marks with `up`.
 */
function collectStackedNotes(
  json: BeMusicJSON,
  sortedEvents: readonly BeMusicEvent[],
  beatResolver: ReturnType<typeof createBeatResolver>,
  { endEvents }: BMSLongNotesForBmsonOutput,
): Record<'background' | 'endSounds' | 'silent', ReadonlySet<BeMusicEvent>> {
  const background = new Set<BeMusicEvent>();
  const endSounds = new Set<BeMusicEvent>();
  const silent = new Set<BeMusicEvent>();
  if (json.sourceFormat === 'bmson') return { background, endSounds, silent };
  const stacks = new Map<string, BeMusicEvent[]>();
  for (const event of sortedEvents) {
    const channel = normalizeChannel(event.channel);
    const lane = mapBMSLongNoteChannelToPlayable(channel) ?? channel;
    if (!isPlayableChannel(lane)) continue;
    const place = `${lane}:${beatResolver.eventToBeat(event)}`;
    const stack = stacks.get(place);
    if (stack === undefined) stacks.set(place, [event]);
    else stack.push(event);
  }
  const stacked = [...stacks.values()].filter((stack) => stack.length > 1);
  if (stacked.length === 0) return { background, endSounds, silent };
  const { notes, shadowedNotes } = resolveChart(json);
  for (const { endSoundEvent } of notes) if (endSoundEvent !== undefined) endSounds.add(endSoundEvent);
  const played = new Set(notes.map(({ event }) => event));
  const sounded = new Set(shadowedNotes.map(({ event }) => event));
  for (const stack of stacked) {
    if (!stack.some((event) => played.has(event) || endEvents.has(event))) continue;
    for (const event of stack) {
      if (endEvents.has(event)) continue;
      if (sounded.has(event)) background.add(event);
      else if (!played.has(event) && !endSounds.has(event)) silent.add(event);
    }
  }
  return { background, endSounds, silent };
}

/** Add a mine to the `mine_channels` entry of its sample; a mine off every lane is dropped. */
function pushBmsonOutputMineNote(
  context: BmsonOutputContext,
  objects: BmsonOutputObjects,
  event: BeMusicEvent,
  channel: string,
  y: number,
): void {
  const { json, xMap, idBase } = context;
  const lane = landmineChannelToPlayableChannel(channel);
  const x = lane ? xMap.get(lane) : undefined;
  if (x === undefined) return;
  const damage = resolveMineDamageForBmsonOutput(json, event, idBase);
  // A BMS mine's value is its damage, not a WAV slot: every BMS mine explodes with `#WAV00`, so they share one
  // channel named after it (no sample when the chart has none). bmson-sourced mines keep their WAV slot.
  const key = json.sourceFormat === 'bmson' ? normalizeObjectKey(event.value, idBase, true) : BMS_MINE_SAMPLE_KEY;
  const name = json.resources.wav[key] ?? (json.sourceFormat === 'bmson' ? key : '');
  let slot = objects.mineChannels.get(key);
  if (slot === undefined) {
    slot = {
      ...collectBmsonExtraFields(json.bmson.channelExtraFields?.[key], 'channel'),
      name,
      notes: [],
    };
    objects.mineChannels.set(key, slot);
  }
  const extraFields = collectBmsonExtraFields(event.bmson?.extraFields, 'mineNote');
  const note: BmsonOutputMineNote = extraFields === undefined ? { x, y } : { ...extraFields, x, y };
  if (damage !== undefined) note.damage = damage;
  slot.notes.push(note);
}

/** Add a hidden note to the `key_channels` entry of its sample; a note off every lane is dropped. */
function pushBmsonOutputKeyNote(
  context: BmsonOutputContext,
  objects: BmsonOutputObjects,
  event: BeMusicEvent,
  channel: string,
  y: number,
): void {
  const { json, xMap, idBase } = context;
  const lane = invisibleChannelToPlayableChannel(channel);
  const x = lane ? xMap.get(lane) : undefined;
  if (x === undefined) return;
  const key = normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson');
  let slot = objects.keyChannels.get(key);
  if (slot === undefined) {
    slot = {
      ...collectBmsonExtraFields(json.bmson.channelExtraFields?.[key], 'channel'),
      name: json.resources.wav[key] ?? key,
      notes: [],
    };
    objects.keyChannels.set(key, slot);
  }
  const extraFields = collectBmsonExtraFields(event.bmson?.extraFields, 'keyNote');
  slot.notes.push(extraFields === undefined ? { x, y } : { ...extraFields, x, y });
}

/** Add a playable or BGM note, with its long-note length, to the `sound_channels` entry of its sample. */
function pushBmsonOutputSoundNote(
  context: BmsonOutputContext,
  objects: BmsonOutputObjects,
  event: BeMusicEvent,
  channel: string,
  beat: number,
  y: number,
): void {
  const { json, resolution, sourceResolution, bmsLongNotes, xMap, idBase } = context;
  const key = normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson');
  const fileName = json.resources.wav[key] ?? key;
  const lane = mapBMSLongNoteChannelToPlayable(channel) ?? channel;
  const x = channel === '01' ? 0 : (xMap.get(lane) ?? 0);
  const isLRXSource = json.sourceFormat === 'lrx';
  const sourceLength = isLRXSource ? (isPlayableChannel(channel) ? event.lrx?.length : undefined) : event.bmson?.l;
  const longNoteEndBeat =
    bmsLongNotes.startToEndBeat.get(event) ??
    (typeof sourceLength === 'number' && Number.isFinite(sourceLength) && sourceLength > 0
      ? beat + sourceLength / (isLRXSource ? LRX_TICKS_PER_BEAT : sourceResolution)
      : undefined);
  // Round both absolute endpoints, just as the separate `up` event is rounded. Scaling l alone can put the
  // tail one pulse away from its release keysound when the requested ratio is not an integer.
  const length = longNoteEndBeat === undefined ? 0 : Math.max(0, Math.round(longNoteEndBeat * resolution) - y);
  if (longNoteEndBeat !== undefined && longNoteEndBeat > beat && length === 0)
    throw new RangeError('The long note collapses at the output pulse grid; choose a higher resolution.');
  const continuation = event.bmson?.c === true;
  // beatoraja bmson extension — per-note long-note type rides along only on actual long notes.
  const longNoteType =
    length > 0 && typeof event.bmson?.t === 'number' && BMSON_LONG_NOTE_TYPES.has(event.bmson.t)
      ? event.bmson.t
      : undefined;

  let slot = objects.soundChannels.get(key);
  if (slot === undefined) {
    slot = {
      ...collectBmsonExtraFields(json.bmson.channelExtraFields?.[key], 'channel'),
      name: fileName,
      notes: [],
    };
    objects.soundChannels.set(key, slot);
  }
  // Nearly every note has no extra field: it is then one literal of one shape, with the rare `t` and `up` added
  // after it in the order the document lists them, rather than a literal assembled from spreads.
  const extraFields = collectBmsonExtraFields(event.bmson?.extraFields, 'note');
  const note: BmsonOutputSoundNote =
    extraFields === undefined
      ? { x, y, l: length, c: continuation }
      : { ...extraFields, x, y, l: length, c: continuation };
  if (longNoteType !== undefined) note.t = longNoteType;
  if (typeof event.bmson?.up === 'boolean') note.up = event.bmson.up;
  slot.notes.push(note);
}

/** Add a `03` / `08` BPM change, a `09` STOP or an `SC` scroll change to its bmson event list. */
function pushBmsonOutputTimingEvent(
  context: BmsonOutputContext,
  objects: BmsonOutputObjects,
  event: BeMusicEvent,
  channel: string,
  y: number,
): void {
  const { json, resolution, idBase } = context;
  const playsBMSTimingRules = json.sourceFormat === 'bms';
  if (channel === '03') {
    const bpm = parseBPMFrom03Token(event.value);
    if (bpm > 0) {
      objects.bpmEvents.push({ ...collectBmsonExtraFields(event.bmson?.extraFields, 'bpm'), y, bpm });
    }
    return;
  }
  if (channel === '08') {
    const bpm = resolveExtendedBPM(json, event.value, idBase);
    if (bpm === undefined) return;
    if (bpm > 0) {
      objects.bpmEvents.push({ ...collectBmsonExtraFields(event.bmson?.extraFields, 'bpm'), y, bpm });
    } else if (playsBMSTimingRules && bpm < 0) {
      // A zero `#BPMxx` is ignored in play as well, so only these change the chart.
      objects.counts.reversingBPMObjects += 1;
    }
    return;
  }
  if (channel === '09') {
    // `#STOPxx` counts 1/192 of a 4/4 measure (48 per beat); bmson `duration` counts pulses at `resolution`.
    const stopUnits = json.resources.stop[normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson')];
    if (typeof stopUnits === 'number' && stopUnits > 0) {
      objects.stopEvents.push({
        ...collectBmsonExtraFields(event.bmson?.extraFields, 'stop'),
        y,
        duration: Math.round((stopUnits * resolution) / 48),
      });
    } else if (playsBMSTimingRules) {
      objects.counts.unsetStopObjects += 1;
    }
    return;
  }
  if (channel === 'SC') {
    // beatoraja's `scroll_events` extension carries `#SCROLLxx` rates as they are.
    const rate = json.bms.scroll[normalizeObjectKey(event.value, idBase, json.sourceFormat === 'bmson')];
    if (typeof rate === 'number' && Number.isFinite(rate)) {
      objects.scrollEvents.push({ ...collectBmsonExtraFields(event.bmson?.extraFields, 'scroll'), y, rate });
    }
  }
}

/** Keep a channel that has extra fields but no notes, in the list its recorded kind names. */
function addFieldOnlyBmsonChannels(
  json: BeMusicJSON,
  objects: BmsonOutputObjects,
  conditionalWAVKeys: ReadonlySet<string>,
): void {
  const { soundChannels, keyChannels, mineChannels } = objects;
  for (const [key, fields] of Object.entries(json.bmson.channelExtraFields ?? {})) {
    if (!Object.hasOwn(json.resources.wav, key) || conditionalWAVKeys.has(key)) continue;
    const kind = json.bmson.channelKinds?.[key] ?? 'sound';
    const channels = kind === 'mine' ? mineChannels : kind === 'key' ? keyChannels : soundChannels;
    if (!soundChannels.has(key) && !keyChannels.has(key) && !mineChannels.has(key))
      channels.set(key, { ...collectBmsonExtraFields(fields, 'channel'), name: json.resources.wav[key]!, notes: [] });
  }
}

function resolvePreservedBmsonDocumentForOutput(
  json: BeMusicJSON,
  resolution: number,
  skipValidation: boolean,
): Record<string, unknown> | undefined {
  if (
    json.preservation.bmson.soundChannels.length === 0 &&
    json.preservation.bmson.bpmEvents.length === 0 &&
    json.preservation.bmson.stopEvents.length === 0 &&
    (json.preservation.bmson.scrollEvents?.length ?? 0) === 0
  ) {
    return undefined;
  }
  // The preserved arrays hold no `key_channels` / `mine_channels`, so a chart with hidden notes or mines always takes
  // the canonical path; otherwise a trusted (unvalidated) re-output would silently drop them.
  if (
    json.events.some((event) => laneExtensionChannelToPlayableChannel(normalizeChannel(event.channel)) !== undefined)
  ) {
    return undefined;
  }
  // Likewise SCROLL objects without a preserved `scroll_events` list (added after parsing, or from an older IR).
  if (
    (json.preservation.bmson.scrollEvents?.length ?? 0) === 0 &&
    json.events.some((event) => normalizeChannel(event.channel) === 'SC')
  ) {
    return undefined;
  }

  const document = createPreservedBmsonDocumentForOutput(json, resolution);
  if (skipValidation) {
    return document;
  }
  return doPreservedBmsonDocumentMatchChart(json, document) ? document : undefined;
}

function createPreservedBmsonDocumentForOutput(json: BeMusicJSON, resolution: number): Record<string, unknown> {
  const document: Record<string, unknown> = {
    ...collectBmsonExtraFields(json.bmson.extraFields, 'root'),
    info: createPreservedBmsonInfoForOutput(json, resolution),
  };
  if (typeof json.bmson.version === 'string' && json.bmson.version.length > 0) {
    document.version = json.bmson.version;
  }
  if (json.bmson.barlinesSuppressed === true) document.lines = [];
  else if (json.preservation.bmson.lines.length > 0) {
    document.lines = mapBmsonLineValues(json.preservation.bmson.lines, json.bmson.lineExtraFields);
  }
  if (json.preservation.bmson.bpmEvents.length > 0) {
    document.bpm_events = json.preservation.bmson.bpmEvents.map(mapBmsonBPMEventForOutput);
  }
  if (json.preservation.bmson.stopEvents.length > 0) {
    document.stop_events = json.preservation.bmson.stopEvents.map(mapBmsonStopEventForOutput);
  }
  const scrollEvents = json.preservation.bmson.scrollEvents ?? [];
  if (scrollEvents.length > 0) {
    document.scroll_events = scrollEvents.map(mapBmsonScrollEventForOutput);
  }
  if (json.preservation.bmson.soundChannels.length > 0) {
    document.sound_channels = json.preservation.bmson.soundChannels.map(mapBmsonSoundChannelForOutput);
  }
  const bga = createBmsonBGAForOutput(json, resolution);
  if (bga) {
    document.bga = bga;
  }
  return document;
}

function createPreservedBmsonInfoForOutput(json: BeMusicJSON, resolution: number): Record<string, unknown> {
  const info = json.bmson.info;
  const output: Record<string, unknown> = { ...collectBmsonExtraFields(info.extraFields, 'info') };

  if (typeof info.title === 'string') {
    output.title = info.title;
  }
  if (typeof info.subtitle === 'string') {
    output.subtitle = info.subtitle;
  }
  if (typeof info.artist === 'string') {
    output.artist = info.artist;
  }
  if (typeof info.genre === 'string') {
    output.genre = info.genre;
  }
  if (Array.isArray(info.subartists)) {
    output.subartists = info.subartists.filter((item) => typeof item === 'string');
  }
  if (typeof info.chartName === 'string') {
    output.chart_name = info.chartName;
  }
  if (typeof info.level === 'number') {
    output.level = info.level;
  }
  if (typeof info.initBPM === 'number') {
    output.init_bpm = info.initBPM;
  }
  if (typeof info.modeHint === 'string') {
    output.mode_hint = info.modeHint;
  }
  if (typeof info.judgeRank === 'number') {
    output.judge_rank = info.judgeRank;
  }
  if (typeof info.lnType === 'number' && BMSON_LONG_NOTE_TYPES.has(info.lnType)) {
    output.ln_type = info.lnType;
  }
  if (typeof info.total === 'number') {
    output.total = info.total;
  }
  if (typeof info.backImage === 'string') {
    output.back_image = info.backImage;
  }
  if (typeof info.eyecatchImage === 'string') {
    output.eyecatch_image = info.eyecatchImage;
  }
  if (typeof info.titleImage === 'string') {
    output.title_image = info.titleImage;
  }
  if (typeof info.bannerImage === 'string') {
    output.banner_image = info.bannerImage;
  }
  if (typeof info.previewMusic === 'string') {
    output.preview_music = info.previewMusic;
  }
  if (typeof info.resolution === 'number') {
    output.resolution = info.resolution;
  } else {
    output.resolution = resolution;
  }

  return output;
}

function doPreservedBmsonDocumentMatchChart(json: BeMusicJSON, document: Record<string, unknown>): boolean {
  const reparsed = parseBmson(JSON.stringify(document));
  return areBmsonChartsEquivalent(json, reparsed);
}

function mapBmsonBPMEventForOutput(event: BmsonBPMEventEntry): { y: number; bpm: number } {
  return {
    ...collectBmsonExtraFields(event.extraFields, 'bpm'),
    y: Math.max(0, Math.floor(event.y)),
    bpm: event.bpm,
  };
}

function mapBmsonStopEventForOutput(event: BmsonStopEventEntry): { y: number; duration: number } {
  return {
    ...collectBmsonExtraFields(event.extraFields, 'stop'),
    y: Math.max(0, Math.floor(event.y)),
    duration: event.duration,
  };
}

function mapBmsonScrollEventForOutput(event: BmsonScrollEventEntry): { y: number; rate: number } {
  return {
    ...collectBmsonExtraFields(event.extraFields, 'scroll'),
    y: Math.max(0, Math.floor(event.y)),
    rate: event.rate,
  };
}

function mapBmsonSoundChannelForOutput(channel: BmsonSoundChannelEntry): {
  name: string;
  notes: Array<{ x?: number; y: number; l?: number; c?: boolean; t?: number; up?: boolean }>;
} {
  return {
    ...collectBmsonExtraFields(channel.extraFields, 'channel'),
    name: channel.name,
    notes: channel.notes.map((note) => ({
      ...collectBmsonExtraFields(note.extraFields, 'note'),
      ...(typeof note.x === 'number' ? { x: Math.floor(note.x) } : {}),
      y: Math.max(0, Math.floor(note.y)),
      ...(typeof note.l === 'number' ? { l: Math.max(0, Math.floor(note.l)) } : {}),
      ...(typeof note.c === 'boolean' ? { c: note.c } : {}),
      ...(typeof note.up === 'boolean' ? { up: note.up } : {}),
      ...(note.t !== undefined ? { t: note.t } : {}),
    })),
  };
}

/**
 * The output pulses per beat: the caller's `resolution`, else a bmson source's own, else for a BMS chart the least
 * multiple of 240 that keeps every position exact (`resolveExactBmsonResolution`).
 */
function resolveBmsonResolutionForOutput(json: BeMusicJSON, options: BmsonStringifyOptions): number {
  if (typeof options.resolution === 'number' && Number.isFinite(options.resolution) && options.resolution >= 1) {
    return Math.floor(options.resolution);
  }
  if (hasBmsonSourceResolution(json) || json.sourceFormat === 'bmson') return resolveBmsonSourceResolution(json);
  return resolveExactBmsonResolution(json);
}

function hasBmsonSourceResolution(json: BeMusicJSON): boolean {
  const irResolution = json.bmson.info.resolution;
  return typeof irResolution === 'number' && Number.isFinite(irResolution) && irResolution >= 1;
}

/** The pulses per beat native bmson data in the IR is written at: its `info.resolution`, 240 when absent. */
function resolveBmsonSourceResolution(json: BeMusicJSON): number {
  return hasBmsonSourceResolution(json) ? Math.floor(json.bmson.info.resolution as number) : DEFAULT_BMSON_RESOLUTION;
}

function resolveBmsonVersionForOutput(json: BeMusicJSON): string {
  if (typeof json.bmson.version === 'string' && json.bmson.version.length > 0) {
    return json.bmson.version;
  }
  return '1.0.0';
}

function createBmsonInfoForOutput(
  json: BeMusicJSON,
  resolution: number,
  modeHint: string,
  report?: ChartExportDiagnosticHandler,
): Record<string, unknown> {
  const info = json.bmson.info;
  const metadataPlayLevel = resolveBmsonCompatiblePlayLevel(json.metadata.playLevel);
  const output: Record<string, unknown> = {
    ...collectBmsonExtraFields(info.extraFields, 'info'),
    title: info.title ?? json.metadata.title ?? '',
    subtitle: info.subtitle ?? json.metadata.subtitle ?? '',
    artist: info.artist ?? json.metadata.artist ?? '',
    genre: info.genre ?? json.metadata.genre ?? '',
    level: typeof info.level === 'number' ? info.level : (metadataPlayLevel ?? 0),
    init_bpm: typeof info.initBPM === 'number' ? info.initBPM : json.metadata.bpm,
    mode_hint: modeHint,
    resolution,
  };

  if (json.bms.targetHash !== undefined) output.target_hash = json.bms.targetHash;
  const displayBPM = Number(json.bms.displayBPM);
  if (Number.isFinite(displayBPM) && displayBPM > 0) output.display_bpm = displayBPM;
  const subartists = normalizeBmsonSubartistsForOutput(info.subartists);
  if (subartists !== undefined) {
    output.subartists = subartists;
  }
  if (typeof info.chartName === 'string') {
    output.chart_name = info.chartName;
  }
  const lnType = resolveBmsonLNTypeForOutput(json);
  if (lnType !== undefined) {
    output.ln_type = lnType;
  }

  const judgeRank = resolveBmsonJudgeRankForOutput(json);
  if (judgeRank !== undefined) {
    output.judge_rank = judgeRank;
  }
  const total = resolveBmsonTotalForOutput(json);
  if (total !== undefined) {
    output.total = total;
  } else if (
    typeof json.metadata.total === 'number' &&
    Number.isFinite(json.metadata.total) &&
    json.metadata.total > 0
  ) {
    report?.({
      code: 'total',
      message: `#TOTAL ${json.metadata.total} is an absolute gauge TOTAL, which bmson total (a percentage of the player's default) cannot express; no total is written and the player's default applies.`,
    });
  }

  // Another format's chart has these in `metadata` and `#PREVIEW` only; an empty header there names no file.
  const files = {
    back_image: info.backImage ?? (json.metadata.backBMP || undefined),
    eyecatch_image: info.eyecatchImage ?? (json.metadata.stageFile || undefined),
    title_image: info.titleImage ?? (json.metadata.titleImage || undefined),
    banner_image: info.bannerImage ?? (json.metadata.banner || undefined),
    preview_music: info.previewMusic ?? (json.bms.preview || undefined),
  };
  for (const [field, name] of Object.entries(files)) {
    if (typeof name === 'string') output[field] = name;
  }

  return output;
}

/**
 * BMS `#RANK 0..4` (VERY HARD / HARD / NORMAL / EASY / VERY EASY) expressed on bmson's `judge_rank` axis, which is
 * `#DEFEXRANK`'s unit (100 = NORMAL). Each entry is the `#DEFEXRANK` value that judges like that rank: LR2 places
 * `#RANK 0..3` at 25 / 50 / 75 / 100 % and beatoraja at judgerank 25 / 50 / 75 / 100, both with NORMAL at 75, so both
 * give 100/3, 200/3, 100 and 400/3. They disagree only on VERY EASY — LR2 plays it as NORMAL, beatoraja (bmson's native
 * player) at judgerank 125 — and beatoraja's value (500/3) is used. Values are rounded to whole percents, which moves
 * LR2's windows by at most 0.4 ms. beatoraja itself reads a bmson `judge_rank` as the judgerank directly instead of
 * scaling it like `#DEFEXRANK` (× 75 / 100), so under it any bmson — including one converted from `#DEFEXRANK` or one
 * leaving `judge_rank` at its default — judges 4/3 wider than the same value in a BMS. No value on this axis can undo
 * that without breaking NORMAL = 100 for every other reader, so the mapping stays on the `#DEFEXRANK` axis.
 */
const BMS_RANK_TO_BMSON_JUDGE_RANK = [33, 67, 100, 133, 167] as const;

/**
 * bmson `info.judge_rank` shares `#DEFEXRANK`'s unit (100 = NORMAL), while BMS `#RANK` — `metadata.rank` on any
 * non-bmson chart — is a 0..4 rank index, so writing it verbatim turned `#RANK 2` into a 2 % window. Resolution order:
 * `bmson.info.judge_rank` as authored; for a bmson source, `metadata.rank` (the parser mirrors `judge_rank` there);
 * otherwise a positive `#DEFEXRANK` verbatim, then an integer `#RANK 0..4` through
 * {@link BMS_RANK_TO_BMSON_JUDGE_RANK}. beatoraja judges any other `#RANK` (out of range or fractional) as NORMAL, so
 * the field is left out and the bmson default (100 = NORMAL) applies.
 */
function resolveBmsonJudgeRankForOutput(json: BeMusicJSON): number | undefined {
  const authored = json.bmson.info.judgeRank;
  if (typeof authored === 'number' && Number.isFinite(authored)) {
    return authored;
  }
  const rank = json.metadata.rank;
  if (json.sourceFormat === 'bmson') {
    return typeof rank === 'number' && Number.isFinite(rank) ? rank : undefined;
  }
  const defExRank = json.bms.defExRank;
  if (typeof defExRank === 'number' && Number.isFinite(defExRank) && defExRank > 0) {
    return defExRank;
  }
  if (typeof rank === 'number' && Number.isInteger(rank) && rank >= 0 && rank < BMS_RANK_TO_BMSON_JUDGE_RANK.length) {
    return BMS_RANK_TO_BMSON_JUDGE_RANK[rank];
  }
  return undefined;
}

/**
 * bmson `info.total` is a percentage of the player's default TOTAL (beatoraja scales it by the note-count-based
 * default), while BMS `#TOTAL` — and `metadata.total` on any non-bmson chart — is the absolute gauge TOTAL. Writing the
 * absolute value would make e.g. `#TOTAL 300` mean 300% of the default, and there is no exact conversion here: the
 * default depends on the ruleset and on how it counts long notes. So only a value already in bmson terms is written —
 * `bmson.info.total`, or `metadata.total` of a bmson source (the parser mirrors `info.total` there) — and a BMS / JSON
 * chart's absolute TOTAL is left out, letting the bmson default (100%) apply.
 */
function resolveBmsonTotalForOutput(json: BeMusicJSON): number | undefined {
  const authored = json.bmson.info.total;
  if (typeof authored === 'number' && Number.isFinite(authored)) {
    return authored;
  }
  const total = json.metadata.total;
  if (json.sourceFormat === 'bmson' && typeof total === 'number' && Number.isFinite(total)) {
    return total;
  }
  return undefined;
}

/**
 * Reports the BMS directives bmson has no field for, which the output leaves out: `#STP` stops, `#EXRANKxx` changes,
 * negative or undefined `#BPMxx` (LR2's reverse scroll) and STOPs without a positive `#STOPxx` (all four change
 * judging), and `SPEED` changes (the scroll).
 */
function reportBMSOnlyDirectives(
  json: BeMusicJSON,
  counts: { speedObjects: number; exRankObjects: number; reversingBPMObjects: number; unsetStopObjects: number },
  report: ChartExportDiagnosticHandler | undefined,
): void {
  if (report === undefined) return;
  const { speedObjects, exRankObjects, reversingBPMObjects, unsetStopObjects } = counts;
  const stops = (json.bms.stp ?? []).filter((stp) => typeof stp === 'string' && stp.length > 0).length;
  if (stops > 0)
    report({
      code: 'stp',
      message: `${stops} #STP stop(s) are left out: bmson has no field for them, so every later note comes earlier.`,
    });
  if (exRankObjects > 0)
    report({
      code: 'exrank',
      message: `${exRankObjects} #EXRANK change(s) (channel A0) are left out: bmson has no field for them, so the judgment rank stays at judge_rank.`,
    });
  if (reversingBPMObjects > 0)
    report({
      code: 'bpm',
      message: `${reversingBPMObjects} BPM change(s) to a negative or undefined #BPM (channel 08) are left out: bmson has no reverse scroll, so the chart keeps its previous BPM and never reverses.`,
    });
  if (unsetStopObjects > 0)
    report({
      code: 'stop',
      message: `${unsetStopObjects} STOP(s) without a positive #STOP (channel 09) are left out: bmson has no negative stop, so the notes after each stay where they are instead of coming 1/192 of a measure earlier.`,
    });
  if (speedObjects > 0)
    report({
      code: 'speed',
      message: `${speedObjects} SPEED change(s) (channel SP) are left out: bmson has no field for them, so the scroll speed does not change.`,
    });
}

function resolveBmsonCompatiblePlayLevel(value: BeMusicJSON['metadata']['playLevel']): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function createBmsonBGAForOutput(
  json: BeMusicJSON,
  resolution: number,
  report?: ChartExportDiagnosticHandler,
):
  | {
      bga_header: Array<{ id: number; name: string }>;
      bga_sequence?: BmsonBGASequence[];
      bga_events: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
      layer_events: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
      poor_events: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }>;
    }
  | undefined {
  const header: Array<{ id: number; name: string }> = [];
  for (const entry of json.bmson.bga.header ?? []) {
    header.push({
      ...collectBmsonExtraFields(entry.extraFields, 'bgaHeader'),
      id: Math.max(0, Math.floor(entry.id)),
      name: entry.name,
    });
  }
  const scale = resolution / resolveBmsonSourceResolution(json);
  const events = normalizeBmsonBGAEventEntries(json.bmson.bga.events ?? [], scale);
  const layerEvents = normalizeBmsonBGAEventEntries(json.bmson.bga.layerEvents ?? [], scale);
  const poorEvents = normalizeBmsonBGAEventEntries(json.bmson.bga.poorEvents ?? [], scale);
  // Ordinary BMS BGA (image resources and 04 / 07 / 06 cues) joins after the native lists, on ids of its own (#839).
  const nativeIds = [...header.map((entry) => entry.id), ...(json.bmson.bga.sequences ?? []).map((entry) => entry.id)];
  const fromBMS = convertBmsBGAToBmson(json, resolution, Math.max(0, ...nativeIds) + 1, report);
  if (fromBMS) {
    header.push(...fromBMS.header);
    const byPulse = (left: { y: number }, right: { y: number }) => left.y - right.y;
    for (const event of fromBMS.events) events.push(event);
    for (const event of fromBMS.layerEvents) layerEvents.push(event);
    for (const event of fromBMS.poorEvents) poorEvents.push(event);
    events.sort(byPulse);
    layerEvents.sort(byPulse);
    poorEvents.sort(byPulse);
  }

  if (
    header.length === 0 &&
    events.length === 0 &&
    layerEvents.length === 0 &&
    poorEvents.length === 0 &&
    json.bmson.bga.sequences === undefined &&
    !json.bmson.bga.extraFields
  ) {
    return undefined;
  }

  return {
    ...collectBmsonExtraFields(json.bmson.bga.extraFields, 'bga'),
    bga_header: header,
    ...(json.bmson.bga.sequences !== undefined
      ? {
          bga_sequence: json.bmson.bga.sequences.map((entry) => ({
            ...collectBmsonExtraFields(entry.extraFields, 'bgaSequence'),
            id: entry.id,
            sequence: entry.sequence.map((frame) => ({
              ...collectBmsonExtraFields(frame.extraFields, 'bgaFrame'),
              time: frame.time,
              ...(frame.id !== undefined ? { id: frame.id } : {}),
            })),
          })),
        }
      : {}),
    bga_events: events,
    layer_events: layerEvents,
    poor_events: poorEvents,
  };
}

function normalizeBmsonSubartistsForOutput(value: string[] | undefined): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((item) => typeof item === 'string');
}

function resolveBmsonLinesForOutput(json: BeMusicJSON, resolution: number): number[] {
  if (json.bmson.barlinesSuppressed === true) return [];
  const sourceResolution = resolveBmsonSourceResolution(json);
  const { lines } = json.preservation.bmson;
  if (lines.length > 0 && doBmsonLinesMatchMeasures(lines, sourceResolution, json.measures)) {
    return normalizeBmsonLines(rescaleBmsonLines(lines, sourceResolution, resolution));
  }
  return createDefaultBmsonLines(json, resolution);
}

/** Whether preserved bar lines still give the chart's measure lengths, which an edit may have changed since. */
function doBmsonLinesMatchMeasures(
  lines: number[],
  sourceResolution: number,
  measures: BeMusicJSON['measures'],
): boolean {
  const sorted = normalizeBmsonLines(lines);
  const ticksPerMeasure = Math.max(1, Math.floor(sourceResolution * 4));
  const lengths = new Map(measures.map((measure) => [measure.index, measure.length]));
  const last = Math.max(sorted.length - 2, ...lengths.keys());
  for (let index = 0; index <= last; index += 1) {
    // Past the last line every measure is a 4/4 one, which the parser leaves out of `measures`.
    const ticks = index + 1 < sorted.length ? sorted[index + 1]! - sorted[index]! : ticksPerMeasure;
    if (Math.abs(ticks / ticksPerMeasure - (lengths.get(index) ?? 1)) > 1e-9) return false;
  }
  return true;
}

/** Preserved barlines use the normalized source resolution (240 when absent), just like notes and BGA cues. */
function rescaleBmsonLines(lines: number[], sourceResolution: number, resolution: number): number[] {
  if (sourceResolution === resolution) return lines;
  const scale = resolution / sourceResolution;
  return lines.map((y) => Math.round(y * scale));
}

function normalizeBmsonLines(lines: number[]): number[] {
  const sorted = normalizeSortedUniqueNonNegativeIntegers(lines);
  if (sorted.length === 0 || sorted[0] !== 0) {
    sorted.unshift(0);
  }
  return sorted;
}

function createDefaultBmsonLines(json: BeMusicJSON, resolution: number): number[] {
  const ticksPerMeasure = Math.max(1, Math.floor(resolution * 4));
  let lastEventMeasure = 0;
  for (const event of json.events) {
    if (event.measure > lastEventMeasure) {
      lastEventMeasure = event.measure;
    }
  }
  let lastMeasureLength = 0;
  const lengths = new Map<number, number>();
  for (const measure of json.measures) {
    if (measure.index > lastMeasureLength) {
      lastMeasureLength = measure.index;
    }
    lengths.set(measure.index, measure.length);
  }
  const measureCount = Math.max(1, Math.max(lastEventMeasure, lastMeasureLength) + 1);

  const lines = [0];
  let cursor = 0;
  for (let measure = 0; measure < measureCount; measure += 1) {
    const length = lengths.get(measure) ?? 1;
    const ticks = Math.max(1, Math.round(length * ticksPerMeasure));
    cursor += ticks;
    lines.push(cursor);
  }

  return lines;
}

function mapBmsonLineValues(
  lines: ReadonlyArray<number>,
  extras?: Record<string, JSONFields>,
  scale = 1,
): Array<{ y: number }> {
  const mapped: Array<{ y: number }> = [];
  for (const y of lines) {
    mapped.push({ ...collectBmsonExtraFields(extras?.[String(Math.round(y / scale))], 'line'), y });
  }
  return mapped;
}

function normalizeBmsonBGAEventEntries(
  entries: ReadonlyArray<BmsonBGAEvent>,
  scale: number,
): Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }> {
  const normalized: Array<{ y: number; id?: number; id_set?: number[]; condition?: string; interval?: number }> = [];
  for (const entry of entries) {
    normalized.push({
      ...collectBmsonExtraFields(entry.extraFields, 'bgaEvent'),
      y: Math.max(0, Math.round(entry.y * scale)),
      ...(entry.id !== undefined ? { id: Math.max(0, Math.floor(entry.id)) } : {}),
      ...(entry.idSet !== undefined ? { id_set: [...entry.idSet] } : {}),
      ...(entry.condition !== undefined ? { condition: entry.condition } : {}),
      ...(entry.interval !== undefined ? { interval: entry.interval } : {}),
    });
  }
  return normalized;
}

/**
 * The `mode_hint` a bmson rendering of `json` declares: the chart's own hint when it has one, else the hint of the chart's
 * play-mode layout (from the play-mode table in `@be-music/chart-model`) — always for the 24 / 48 KEY keyboard layouts, whose
 * wheel and extended lanes only have a home there, and for the other layouts when every lane in use has a place in the
 * hint's table — else the spec's `generic-<lanes>keys`, a layout ordered left to right. (A made-up `beat-<lanes>k` would be
 * an unknown hint, which beatoraja, Qwilight, Bemuse and the Be-Music parser read as `beat-7k`.)
 */
function resolveBmsonModeHintForOutput(json: BeMusicJSON, playableChannels: readonly string[]): string {
  if (json.bmson.info.modeHint !== undefined) {
    return json.bmson.info.modeHint;
  }
  const variant = resolveChartPlayVariant({ events: json.events, bms: json.bms, bmson: json.bmson });
  for (const layout of getPlayModeLayouts(variant)) {
    const hint = layout.bmsonModeHint;
    if (hint === undefined) continue;
    if (variant === '24' || variant === '48') return hint;
    const lanes = BMSON_MODE_HINT_LAYOUTS[hint].xByChannel;
    if (playableChannels.every((channel) => lanes.has(channel))) {
      return hint;
    }
  }
  return `generic-${Math.max(1, playableChannels.length)}keys`;
}

/**
 * Lane channel → bmson `x`. A hint with a lane table in the play-mode table (`@be-music/chart-model`) gives each lane the
 * fixed `x` the parser reads back from it — the keyboard layouts x = side * 26 + lane, the That-Which-Must-Not-Be-Named / Pop'n hints their
 * spec table — so a sparse chart keeps its keys; lanes outside the table follow after its last `x`. Unknown hints
 * number the lanes in use from 1.
 */
function createBmsonXMap(
  playableChannels: readonly string[],
  modeHint: string,
  authoredHint: boolean,
): Map<string, number> {
  const xMap = new Map<string, number>();
  const table = !authoredHint && modeHint.startsWith('generic-') ? undefined : resolveBmsonModeHintLayout(modeHint);
  const unmapped: string[] = [];
  for (const channel of playableChannels) {
    const x = table?.xByChannel.get(channel.toUpperCase());
    if (x !== undefined) {
      xMap.set(channel, x);
    } else {
      unmapped.push(channel);
    }
  }
  const firstUnmappedX = (table?.width ?? 0) + 1;
  unmapped.forEach((channel, index) => xMap.set(channel, firstUnmappedX + index));
  return xMap;
}

/** The playable lane a landmine channel sits on (`D3` → `13`, `E5` → `25`), or `undefined` for anything else. */
function landmineChannelToPlayableChannel(channel: string): string | undefined {
  if (channel.length !== 2) return undefined;
  const side = channel[0]!.toUpperCase();
  if (side === 'D') return `1${channel[1]}`;
  if (side === 'E') return `2${channel[1]}`;
  return undefined;
}

/** `3x` / `4x` — BMS invisible objects, written as bmson `key_channels` (beatoraja's hidden notes). */
function isInvisibleChannel(channel: string): boolean {
  return channel.length === 2 && (channel[0] === '3' || channel[0] === '4');
}

function invisibleChannelToPlayableChannel(channel: string): string | undefined {
  if (!isInvisibleChannel(channel)) return undefined;
  return `${channel[0] === '3' ? '1' : '2'}${channel[1]}`;
}

/** The playable lane (`1x` / `2x`) a mine or invisible object sits on, or `undefined` for any other channel. */
function laneExtensionChannelToPlayableChannel(channel: string): string | undefined {
  if (isLandmineChannel(channel)) return landmineChannelToPlayableChannel(channel);
  return invisibleChannelToPlayableChannel(channel);
}

/** BMS mines explode with `#WAV00`; their object value is the damage. */
export const BMS_MINE_SAMPLE_KEY = '00';
export const BMSON_LONG_NOTE_TYPES: ReadonlySet<number> = new Set([1, 2, 3, 4]);
/** plugout judges an LRX long note's end as a note of its own: a CN, in `#LNMODE` as in bmson `ln_type`. */
export const LRX_LONG_NOTE_TYPE = 2;

interface BMSLongNotesForBmsonOutput {
  /** Start event → beat of its end. */
  startToEndBeat: Map<BeMusicEvent, number>;
  /** End objects and `#LNTYPE 2` continuations, which belong to the note that starts them. */
  endEvents: Set<BeMusicEvent>;
}

/**
 * The long notes of a BMS chart as Be-Music plays them — `#LNOBJ` pairs and `5x` / `6x` long notes (`#LNTYPE 1` /
 * `2`, inferred like the web player when `#LNTYPE` is missing) — so bmson can write each as one note with `l`.
 */
function resolveBMSLongNotesForBmsonOutput(json: BeMusicJSON): BMSLongNotesForBmsonOutput {
  const lnobj = resolveLNOBJLongNotes(json);
  const startToEndBeat = new Map(lnobj.startToEndBeat);
  const endEvents = new Set(lnobj.endEvents);
  const legacy = resolveBMSLongNotes(json);
  for (const note of legacy.notes) {
    if (note.endBeat !== undefined) {
      startToEndBeat.set(note.event, note.endBeat);
    }
  }
  for (const event of legacy.suppressedTriggerEvents) {
    endEvents.add(event);
  }
  return { startToEndBeat, endEvents };
}

/**
 * Preserve explicit damage and materialize the BMS fallback when converting to bmson.
 */
function resolveMineDamageForBmsonOutput(json: BeMusicJSON, event: BeMusicEvent, idBase: 36 | 62): number | undefined {
  if (json.sourceFormat === 'bmson') return event.bmson?.damage;
  return resolveLandmineDamage(event, idBase, json.sourceFormat, resolveLandmineDamageBase(json));
}

/**
 * bmson `info.ln_type`: the authored `bmson.info.lnType`, else the effective BMS mode (`#LNMODE` or HDX LONGMODE) — both use 1 = LN, 2 = CN, 3 = HCN, 4 = HLN. The long notes of an LRX chart are CN.
 */
function resolveBmsonLNTypeForOutput(json: BeMusicJSON): number | undefined {
  const authored = json.bmson.info.lnType;
  if (typeof authored === 'number' && BMSON_LONG_NOTE_TYPES.has(authored)) {
    return authored;
  }
  if (json.sourceFormat === 'lrx' && json.events.some((event) => (event.lrx?.length ?? 0) > 0)) {
    return LRX_LONG_NOTE_TYPE;
  }
  const effective = json.sourceFormat === 'bms' ? resolveChartLongNoteMode(json) : undefined;
  const lnMode = effective === 2 || effective === 3 || effective === 4 ? effective : json.bms.lnMode;
  return typeof lnMode === 'number' && BMSON_LONG_NOTE_TYPES.has(lnMode) ? lnMode : undefined;
}

/**
 * The fields of a bmson document, or of a `conditional_blocks` branch, on another pulse grid. Only visits the fields whose
 * units are pulses: unknown vendor objects can also contain a y.
 */
function rescaleBmsonFields(
  fields: Record<string, unknown> | undefined,
  source: number,
  target: number,
): Record<string, unknown> {
  const pulse = (value: number) => Math.round((value * target) / source);
  type Fields = Record<string, unknown>;
  function mapFields(value: unknown, convert: (item: Fields) => Fields): unknown {
    if (!Array.isArray(value)) return value;
    return value.map((item: unknown) =>
      item && typeof item === 'object' && !Array.isArray(item) ? convert({ ...item }) : item,
    );
  }
  function position(item: Fields): Fields {
    if (typeof item.y === 'number') item.y = pulse(item.y);
    return item;
  }
  function note(item: Fields): Fields {
    if (typeof item.y === 'number' && typeof item.l === 'number' && item.l > 0) {
      item.l = pulse(item.y + item.l) - pulse(item.y);
      if (item.l === 0) throw new RangeError('The output resolution collapses a long note to a tap.');
    }
    return position(item);
  }
  function objects(item: Fields): Fields {
    for (const key of ['bpm_events', 'scroll_events', 'speed_events', 'judge_rank_events', 'text_events']) {
      if (key in item) item[key] = mapFields(item[key], position);
    }
    for (const key of ['dummy_notes', 'dummy_mine_notes', 'potion_notes', 'dummy_potion_notes']) {
      if (key in item) item[key] = mapFields(item[key], note);
    }
    if ('stop_events' in item)
      item.stop_events = mapFields(item.stop_events, (event) => {
        if (typeof event.duration === 'number') event.duration = pulse(event.duration);
        return position(event);
      });
    for (const key of ['sound_channels', 'key_channels', 'mine_channels', 'free_zone_channels']) {
      if (key in item)
        item[key] = mapFields(item[key], (channel) => {
          if ('notes' in channel) channel.notes = mapFields(channel.notes, note);
          return channel;
        });
    }
    return item;
  }
  const rescaled = objects({ ...fields });
  if ('conditional_blocks' in rescaled)
    rescaled.conditional_blocks = mapFields(rescaled.conditional_blocks, (block) => {
      if ('branches' in block) block.branches = mapFields(block.branches, objects);
      return position(block);
    });
  return rescaled;
}
