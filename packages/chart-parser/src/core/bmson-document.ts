import { resolveBmsonModeHintLayout } from '@be-music/chart-model';
import { readBmsonExtraFields } from './bmson-extra-fields.ts';
import {
  countBmsonExtensionValues,
  countBmsonFreeZoneSounds,
  listBmsonExtensionLaneNotes,
  pushBmsonExtensionEvents,
} from './bmson-extension-events.ts';
import { applyBmsonHeaderFields } from './bmson-header-fields.ts';
import {
  collectBmsonConditionalBranch,
  readBmsonConditionalBlocks,
  toConditionalBlocks,
  type BmsonConditionalBlockSource,
  type BmsonConditionalBranchSource,
} from './bmson-conditional.ts';
import {
  createEmptyJSON,
  type BmsonConditionalBranches,
  type BmsonMineChannelEntry,
  type BmsonSoundChannelEntry,
  type BeMusicEvent,
  type BeMusicJSON,
  type ChartDiagnostic,
} from '@be-music/chart-source';
import { countDistinctValues, createBmsonValueKeyTable, encodeBmsonKey, resolveBmsonKeyBase } from './bmson-keys.ts';
import { normalizeBmsonNoteLength, sortAndNormalizeEvents } from './event-utils.ts';
import {
  bmsPlayableChannelToInvisibleChannel,
  bmsPlayableChannelToLandmineChannel,
  buildBmsonLaneMap,
  createBmsonPositionResolver,
  createMeasureLengthsFromBmsonLines,
  type BmsonDocument,
  type BmsonInfo,
  normalizeBmsonBPMEvents,
  normalizeBmsonBGAForIR,
  normalizeBmsonInfoForIR,
  normalizeBmsonKeyChannels,
  normalizeBmsonMineChannels,
  normalizeBmsonLines,
  normalizeBmsonScrollEvents,
  normalizeBmsonSoundChannels,
  normalizeBmsonStopEvents,
  resolveBmsonResolution,
} from './bmson.ts';
import { convertLegacyBmsonDocument, isLegacyBmsonDocument } from './bmson-legacy.ts';

export function parseBmsonDocument(source: BmsonDocument): BeMusicJSON {
  // Pre-1.0 charts are read as Bemuse reads them; the result is an ordinary 1.0.0 document.
  const legacy = isLegacyBmsonDocument(source);
  const document = legacy ? convertLegacyBmsonDocument(source) : source;
  const version = requireSupportedBmsonVersion(document);
  const json = createEmptyJSON('bmson');
  Object.assign(json.bmson, readBmsonExtraFields(document, 'root'));

  const info = document.info ?? {};
  const diagnostics = collectBmsonDocumentDiagnostics(legacy, info);
  if (diagnostics.length > 0) json.diagnostics = diagnostics;
  json.bmson.version = version;

  const resolution = resolveBmsonResolution(document);
  json.bmson.info = normalizeBmsonInfoForIR(info, resolution);
  // Per spec, the difference between "lines missing" and "lines: []" matters: missing → assume 4/4 and generate a
  // barline every 4 quarter notes (the renderer's default derive-from-events path); explicit empty → no barlines at all
  // (the "100 % minimoo-G effect"). Detect the explicit- empty case here so the IR carries the suppress flag, since
  // both shapes collapse to `[]` after `normalizeBmsonLines`.
  const linesAuthoredEmpty = Array.isArray(document.lines) && document.lines.length === 0;
  if (linesAuthoredEmpty) {
    json.bmson.barlinesSuppressed = true;
  }
  const lines = normalizeBmsonLines(document.lines);
  for (const line of document.lines ?? []) {
    if (!line || typeof line !== 'object' || !Number.isFinite(line.y) || line.y < 0) continue;
    const fields = readBmsonExtraFields(line, 'line').extraFields;
    if (fields) (json.bmson.lineExtraFields ??= {})[String(Math.round(line.y))] = fields;
  }
  const positionResolver = createBmsonPositionResolver(resolution, lines);
  if (lines.length > 0) {
    json.preservation.bmson.lines = lines;
  }
  json.bmson.bga = normalizeBmsonBGAForIR(document.bga);

  const measureLengths = createMeasureLengthsFromBmsonLines(lines, resolution);
  if (measureLengths.length > 0) {
    json.measures = measureLengths;
  }

  applyBmsonInfoMetadata(json);
  // KaleidBeat's fields for its BMS headers (`difficulty`, `midi_file`, `options`, `bga.poor_mode`, ...).
  applyBmsonHeaderFields(json, document.info, document.bga);

  const soundChannels = normalizeBmsonSoundChannels(document.sound_channels);
  json.preservation.bmson.soundChannels = soundChannels;
  // Lane mapping honors `mode_hint` so canonical That-Which-Must-Not-Be-Named / Pop'n bmson dialects route the right keys onto the right BMS
  // channels — the legacy positional fallback would mis-route `beat-7k` x=6/7 onto scratch (`16`) / FREE ZONE (`17`)
  // because those channel digits come next in numeric order.
  // The positional fallback numbers every lane in use, so the beatoraja lane extensions (hidden notes and mines) count
  // too: a mine on a lane no playable note uses still gets that lane instead of being dropped.
  const keyChannels = normalizeBmsonKeyChannels(document.key_channels);
  const mineChannels = normalizeBmsonMineChannels(document.mine_channels);
  // KaleidBeat's `conditional_blocks`: each branch's fields, read as the document's own are below.
  const conditionalBlocks = readBmsonConditionalBlocks(document);
  const conditionalBranches = conditionalBlocks.map((block) =>
    block.branches.map((branch) => ({
      ...branch,
      sound: normalizeBmsonSoundChannels(branch.fields.sound_channels),
      key: normalizeBmsonKeyChannels(branch.fields.key_channels),
      mine: normalizeBmsonMineChannels(branch.fields.mine_channels),
    })),
  );
  const branchList = conditionalBranches.flat();
  const laneMap = buildBmsonLaneMap(
    [
      ...soundChannels,
      ...keyChannels,
      ...mineChannels,
      ...listBmsonExtensionLaneNotes(document),
      ...branchList.flatMap((branch) => [
        ...branch.sound,
        ...branch.key,
        ...branch.mine,
        ...listBmsonExtensionLaneNotes(branch.fields),
      ]),
    ],
    json.bmson.info.modeHint,
  );
  const timing = collectBmsonTimingEvents(document, resolution);
  // BPM / STOP get one key per distinct value (a gimmick chart with thousands of changes usually repeats a handful of
  // values) and every sound / key / mine channel its own WAV slot. A resource that still needs more than the 1,295
  // base-36 keys moves the chart to base-62 keys rather than letting a key wrap round onto an earlier value.
  // The document's channels and FREE ZONE sounds, then every `conditional_blocks` branch's.
  const wavSlotCount = [
    { sound: soundChannels, key: keyChannels, mine: mineChannels, fields: document as unknown },
    ...branchList,
  ].reduce(
    (count, channels) =>
      count +
      channels.sound.length +
      channels.key.length +
      channels.mine.length +
      countBmsonFreeZoneSounds(channels.fields),
    0,
  );
  const extensionValueCounts = [document, ...branchList.map((branch) => branch.fields)]
    .map(countBmsonExtensionValues)
    .reduce((sum, counts) => sum.map((value, index) => value + counts[index]!));
  const keyBase = resolveBmsonKeyBase([
    wavSlotCount,
    countDistinctValues(timing.bpmValues),
    countDistinctValues(timing.stopUnits),
    countDistinctValues(timing.scrollRates),
    ...extensionValueCounts,
  ]);
  if (keyBase === 62) {
    json.bms.base = 62;
  }
  // The document's sound channels take WAV slots 1..n; the slots after them go out in order through `nextWAVIndex`.
  const context: BmsonChannelContext = {
    json,
    laneMap,
    positionResolver,
    keyBase,
    resolution,
    nextWAVIndex: soundChannels.length + 1,
  };
  soundChannels.forEach((soundChannel, index) =>
    pushBmsonSoundChannel(context, soundChannel, encodeBmsonKey(index + 1, keyBase)!),
  );

  // beatoraja's two lane extensions, read as jbms-parser's BMSONDecoder does: `key_channels` are hidden notes (keysounds
  // that are never judged → BMS invisible `3x` / `4x`) and `mine_channels` are mines (→ BMS landmine `Dx` / `Ex`, each
  // keeping its gauge `damage` on `event.bmson.damage`). Both read only `x`, `y` (and `damage` on mines), go through
  // the same `mode_hint`-aware lane map as the playable notes, and drop a note without a lane. Their WAVs are
  // registered after the sound channels in beatoraja's order — `key_channels`, then `mine_channels` — so the WAV ID
  // space stays contiguous.
  pushBmsonExtensionNotes(context, keyChannels, bmsPlayableChannelToInvisibleChannel, false);
  pushBmsonExtensionNotes(context, mineChannels, bmsPlayableChannelToLandmineChannel, true);

  pushBmsonTimingEvents(json, timing, keyBase, positionResolver);

  // KaleidBeat's fields for its BMS channels (`text_events`, `potion_notes`, `dummy_notes`, ...).
  pushBmsonExtensionEvents(json, document, {
    keyBase,
    laneMap,
    positionResolver,
    resolution,
    firstWAVIndex: context.nextWAVIndex,
  });
  context.nextWAVIndex += countBmsonFreeZoneSounds(document);

  if (conditionalBlocks.length > 0) {
    collectBmsonConditionalBranches(context, conditionalBlocks, conditionalBranches);
  }

  json.events = sortAndNormalizeEvents(json.events, keyBase, true);
  return json;
}

/** The diagnostics a bmson document carries before parsing: a legacy conversion and an unknown `mode_hint`. */
function collectBmsonDocumentDiagnostics(legacy: boolean, info: BmsonInfo): ChartDiagnostic[] {
  const diagnostics: ChartDiagnostic[] = [];
  if (legacy) {
    diagnostics.push({
      code: 'legacy-bmson',
      message: 'Converted legacy bmson v0.21 input.',
      position: { kind: 'field', path: '$' },
    });
  }
  const rawHint: unknown = info.mode_hint;
  const hint = typeof rawHint === 'string' ? rawHint.trim() : rawHint;
  if (hint !== undefined && hint !== '' && (typeof hint !== 'string' || !resolveBmsonModeHintLayout(hint))) {
    const subject = typeof hint === 'string' ? JSON.stringify(hint) : undefined;
    diagnostics.push({
      code: 'unknown-mode-hint',
      message: subject === undefined ? 'Invalid bmson mode hint.' : `Unsupported bmson mode hint ${subject}.`,
      ...(subject === undefined ? {} : { subject }),
      position: { kind: 'field', path: 'info.mode_hint' },
    });
  }
  return diagnostics;
}

/** Mirror the normalized `bmson.info` onto the unified `metadata` slots; throws when `init_bpm` is missing. */
function applyBmsonInfoMetadata(json: BeMusicJSON): void {
  json.metadata.title = json.bmson.info.title;
  json.metadata.subtitle = json.bmson.info.subtitle;
  json.metadata.artist = json.bmson.info.artist;
  json.metadata.genre = json.bmson.info.genre;
  if (Number.isFinite(json.bmson.info.level)) {
    json.metadata.playLevel = json.bmson.info.level;
  }

  if (Number.isFinite(json.bmson.info.initBPM) && (json.bmson.info.initBPM ?? 0) > 0) {
    json.metadata.bpm = json.bmson.info.initBPM!;
  } else {
    // bmson 1.0.0 spec — "It is a fatal error if `info.init_bpm` is unspecified." A chart that omits / zeroes / negates
    // `init_bpm` has no anchor for tempo-driven timing, so every downstream calculation (note seconds, BGA cues, gauge
    // timing) silently falls back to whatever `metadata.bpm` was seeded with — typically the `DEFAULT_BPM = 130`
    // placeholder, which produces visibly wrong playback for any chart that wasn't authored at 130. Surface the
    // violation as a parse error so the loader surfaces a clear "broken chart" diagnostic rather than playing the chart
    // back at the wrong tempo.
    throw new Error('bmson: info.init_bpm is required (spec: "It is a fatal error if info.init_bpm is unspecified")');
  }
  if (Number.isFinite(json.bmson.info.judgeRank)) {
    json.metadata.rank = json.bmson.info.judgeRank;
  }
  if (Number.isFinite(json.bmson.info.total)) {
    json.metadata.total = json.bmson.info.total;
  } else {
    // bmson 1.0.0 spec — `info.total` default is 100. We pin that here (rather than letting the BMS-flavored
    // `LR2_GROOVE_GAUGE_DEFAULT_TOTAL = 160` fallback take over) so a bmson chart that omits `total` runs with the
    // gauge curve its author / the spec assumed.
    json.metadata.total = 100;
  }
  // Mirror bmson's `info.backImage` / `bannerImage` / `eyecatchImage` onto the unified `metadata` slots so consumers
  // (the select view's BACKBMP loader, rendered banner, etc.) don't need to branch on chart format.
  if (json.bmson.info.backImage) {
    json.metadata.backBMP = json.bmson.info.backImage;
  }
  if (json.bmson.info.bannerImage) {
    json.metadata.banner = json.bmson.info.bannerImage;
  }
  if (json.bmson.info.eyecatchImage && !json.metadata.stageFile) {
    json.metadata.stageFile = json.bmson.info.eyecatchImage;
  }
  if (json.bmson.info.titleImage) json.metadata.titleImage = json.bmson.info.titleImage;
}

/** The BPM, STOP and scroll events of a document, collapsed per pulse where the last one in the list wins. */
interface BmsonTimingEvents {
  readonly bpmEvents: ReturnType<typeof normalizeBmsonBPMEvents>;
  readonly bpmByPulse: Map<number, number>;
  readonly bpmFieldsByPulse: Map<number, ReturnType<typeof readBmsonExtraFields>>;
  readonly bpmValues: number[];
  readonly stopEvents: ReturnType<typeof normalizeBmsonStopEvents>;
  readonly stopUnits: number[];
  readonly scrollEvents: ReturnType<typeof normalizeBmsonScrollEvents>;
  readonly scrollRateByPulse: Map<number, number>;
  readonly scrollFieldsByPulse: Map<number, ReturnType<typeof readBmsonExtraFields>>;
  readonly scrollRates: number[];
}

/** Read the document's BPM, STOP and scroll events and the values their resource keys stand for. */
function collectBmsonTimingEvents(document: BmsonDocument, resolution: number): BmsonTimingEvents {
  const bpmEvents = normalizeBmsonBPMEvents(document.bpm_events);
  const stopEvents = normalizeBmsonStopEvents(document.stop_events);
  // Spec: `stop_events.duration` is measured in **pulses** at the chart's `resolution`. The downstream timing resolver
  // reads `resources.stop[key]` through the BMS-style `(value / 192) × (240/bpm)` formula, which expects the value in
  // "1/192-of-a-measure" units (1 measure = 4 beats = 192 BMS-spec STOP units, so 1 beat = 48 BMS units). To keep the
  // BMS / bmson paths sharing one formula, convert bmson pulses into the equivalent 1/192-measure units at parse time:
  //
  // bms_units = pulses × 48 / resolution
  //
  // Default `resolution = 240` → 1 beat (`duration = 240`) becomes `48` BMS units, which the formula evaluates to
  // `(48 / 192) × (240/bpm) = 60/bpm` seconds — exactly one beat. Without this conversion bmson stops were ~5× longer
  // than authored at the default resolution.
  const stopUnits = stopEvents.map((stopEvent) => (stopEvent.duration * 48) / resolution);
  // Of several BPM changes on one pulse the last one in the list wins (jbms-parser sets the timeline's BPM event by
  // event). Collapse them here, since `08` events on one position are ordered by key, and keys go by value.
  const bpmByPulse = new Map<number, number>();
  for (const bpmEvent of bpmEvents) {
    bpmByPulse.delete(bpmEvent.y);
    bpmByPulse.set(bpmEvent.y, bpmEvent.bpm);
  }
  const bpmFieldsByPulse = new Map(bpmEvents.map((event) => [event.y, readBmsonExtraFields(event, 'bpm', true)]));
  const bpmValues = [...bpmByPulse.values()];
  // beatoraja extension: `scroll_events` set the lane's scroll rate from `y` on, as BMS `#SCROLLxx` on channel `SC`,
  // and the rate holds until the next event, as in BMS. jbms-parser sets the rate on the timeline at `y`, so of several
  // events on one pulse the last one in the list wins; collapse them here, since `SC` events on one position are
  // ordered by key, not by the list.
  const scrollEvents = normalizeBmsonScrollEvents(document.scroll_events);
  const scrollRateByPulse = new Map<number, number>();
  for (const scrollEvent of scrollEvents) {
    scrollRateByPulse.delete(scrollEvent.y);
    scrollRateByPulse.set(scrollEvent.y, scrollEvent.rate);
  }
  const scrollFieldsByPulse = new Map(
    scrollEvents.map((event) => [event.y, readBmsonExtraFields(event, 'scroll', true)]),
  );
  const scrollRates = [...scrollRateByPulse.values()];
  return {
    bpmEvents,
    bpmByPulse,
    bpmFieldsByPulse,
    bpmValues,
    stopEvents,
    stopUnits,
    scrollEvents,
    scrollRateByPulse,
    scrollFieldsByPulse,
    scrollRates,
  };
}

/** Register the BPM, STOP and scroll values as resources and push their `08`, `09` and `SC` events. */
function pushBmsonTimingEvents(
  json: BeMusicJSON,
  timing: BmsonTimingEvents,
  keyBase: 36 | 62,
  positionResolver: BmsonPositionResolver,
): void {
  const { bpmByPulse, bpmFieldsByPulse, stopEvents, scrollEvents, scrollRateByPulse, scrollFieldsByPulse } = timing;
  json.preservation.bmson.bpmEvents = timing.bpmEvents;
  const bpmKeys = createBmsonValueKeyTable(timing.bpmValues, keyBase);
  Object.assign(json.resources.bpm, bpmKeys.table);
  [...bpmByPulse.keys()].forEach((y, index) => {
    const { measure, position } = positionResolver(y);
    json.events.push({
      measure,
      position,
      channel: '08',
      value: bpmKeys.keys[index]!,
      ...(bpmFieldsByPulse.get(y)?.extraFields ? { bmson: { ...bpmFieldsByPulse.get(y) } } : {}),
    });
  });

  // STOPs on one pulse add up (bmson spec), so their order on the pulse does not matter.
  json.preservation.bmson.stopEvents = stopEvents;
  const stopKeys = createBmsonValueKeyTable(timing.stopUnits, keyBase);
  Object.assign(json.resources.stop, stopKeys.table);
  stopEvents.forEach((stopEvent, index) => {
    const { measure, position } = positionResolver(stopEvent.y);
    json.events.push({
      measure,
      position,
      channel: '09',
      value: stopKeys.keys[index]!,
      ...(stopEvent.extraFields ? { bmson: { ...readBmsonExtraFields(stopEvent, 'stop', true) } } : {}),
    });
  });

  if (scrollEvents.length > 0) {
    json.preservation.bmson.scrollEvents = scrollEvents;
  }
  const scrollKeys = createBmsonValueKeyTable(timing.scrollRates, keyBase);
  Object.assign(json.bms.scroll, scrollKeys.table);
  [...scrollRateByPulse.keys()].forEach((y, index) => {
    const { measure, position } = positionResolver(y);
    json.events.push({
      measure,
      position,
      channel: 'SC',
      value: scrollKeys.keys[index]!,
      ...(scrollFieldsByPulse.get(y)?.extraFields ? { bmson: { ...scrollFieldsByPulse.get(y) } } : {}),
    });
  });
}

type BmsonPositionResolver = ReturnType<typeof createBmsonPositionResolver>;

/** What the channel steps share: the chart being built, its lane map and key base, and the next free WAV slot. */
interface BmsonChannelContext {
  readonly json: BeMusicJSON;
  readonly laneMap: Map<number, string>;
  readonly positionResolver: BmsonPositionResolver;
  readonly keyBase: 36 | 62;
  readonly resolution: number;
  nextWAVIndex: number;
}

/** Register a sound channel's WAV under `key` and push its notes; a BGM note on a pulse a playable note uses is dropped. */
function pushBmsonSoundChannel(context: BmsonChannelContext, soundChannel: BmsonSoundChannelEntry, key: string): void {
  const { json, laneMap, positionResolver } = context;
  json.resources.wav[key] = soundChannel.name;
  const channelFields = readBmsonExtraFields(soundChannel, 'channel', true).extraFields;
  if (channelFields) {
    (json.bmson.channelExtraFields ??= {})[key] = channelFields;
    (json.bmson.channelKinds ??= {})[key] = 'sound';
  }
  const notes = soundChannel.notes ?? [];
  const playableTicks = new Set<number>();
  const bgmCandidates: Array<{ pulse: number; event: BeMusicEvent }> = [];

  for (const note of notes) {
    if (!Number.isFinite(note.y)) {
      continue;
    }
    const pulse = Math.round(note.y);
    const lane = Number.isFinite(note.x) ? Math.floor(note.x!) : 0;
    // An `x` the lane map has no lane for (x <= 0, missing, or outside the hint's table) is a BGM note: the spec makes
    // x = 0 BGM, and beatoraja plays any x outside the hint's key table in the background too.
    const playableChannel = lane > 0 ? laneMap.get(lane) : undefined;
    const isBGMNote = playableChannel === undefined;
    if (!isBGMNote) {
      playableTicks.add(pulse);
    }

    const { measure, position } = positionResolver(note.y);
    const channel = playableChannel ?? '01';
    const event: BeMusicEvent = {
      measure,
      position,
      channel,
      value: key,
    };
    const noteLength = normalizeBmsonNoteLength(note.l);
    const noteContinue = typeof note.c === 'boolean' ? note.c : undefined;
    // beatoraja bmson extension — per-note long-note type, only meaningful on actual long notes (`l > 0`); KaleidBeat
    // adds `4` (HLN).
    const noteLongNoteType =
      (note.t === 1 || note.t === 2 || note.t === 3 || note.t === 4) && noteLength !== undefined && noteLength > 0
        ? note.t
        : undefined;
    if (
      noteLength !== undefined ||
      noteContinue !== undefined ||
      noteLongNoteType !== undefined ||
      typeof note.up === 'boolean' ||
      note.extraFields !== undefined
    ) {
      event.bmson = { ...readBmsonExtraFields(note, 'note', true) };
      if (typeof note.up === 'boolean') event.bmson.up = note.up;
      if (noteLength !== undefined) {
        event.bmson.l = noteLength;
      }
      if (noteContinue !== undefined) {
        event.bmson.c = noteContinue;
      }
      if (noteLongNoteType !== undefined) {
        event.bmson.t = noteLongNoteType;
      }
    }
    if (isBGMNote) {
      bgmCandidates.push({ pulse, event });
      continue;
    }
    json.events.push(event);
  }

  for (const candidate of bgmCandidates) {
    if (playableTicks.has(candidate.pulse)) {
      continue;
    }
    json.events.push(candidate.event);
  }
}

/** Register each hidden-note or mine channel's WAV in the next slot and push its notes that land on a lane. */
function pushBmsonExtensionNotes(
  context: BmsonChannelContext,
  channels: readonly BmsonMineChannelEntry[],
  toChannel: (playableChannel: string) => string | undefined,
  keepDamage: boolean,
): void {
  const { json, laneMap, positionResolver, keyBase } = context;
  for (const extensionChannel of channels) {
    const wavKey = encodeBmsonKey(context.nextWAVIndex, keyBase)!;
    context.nextWAVIndex += 1;
    json.resources.wav[wavKey] = extensionChannel.name;
    const channelFields = readBmsonExtraFields(extensionChannel, 'channel', true).extraFields;
    if (channelFields) {
      (json.bmson.channelExtraFields ??= {})[wavKey] = channelFields;
      (json.bmson.channelKinds ??= {})[wavKey] = keepDamage ? 'mine' : 'key';
    }
    for (const note of extensionChannel.notes) {
      const lane = Number.isFinite(note.x) ? Math.floor(note.x!) : 0;
      const playableChannel = lane > 0 ? laneMap.get(lane) : undefined;
      const channel = playableChannel ? toChannel(playableChannel) : undefined;
      if (!channel) {
        continue;
      }
      const { measure, position } = positionResolver(note.y);
      const event: BeMusicEvent = { measure, position, channel, value: wavKey };
      if (note.extraFields) event.bmson = { ...readBmsonExtraFields(note, 'note', true) };
      if (keepDamage && note.damage !== undefined) {
        event.bmson = { ...event.bmson, damage: note.damage };
      }
      json.events.push(event);
    }
  }
}

/** A `conditional_blocks` branch with its sound, hidden-note and mine channels normalized. */
type BmsonConditionalBranchChannels = BmsonConditionalBranchSource & {
  readonly sound: BmsonSoundChannelEntry[];
  readonly key: BmsonMineChannelEntry[];
  readonly mine: BmsonMineChannelEntry[];
};

/** Collect every `conditional_blocks` branch's events onto `json.bmson.conditional`, its WAVs after the document's own. */
function collectBmsonConditionalBranches(
  context: BmsonChannelContext,
  conditionalBlocks: BmsonConditionalBlockSource[],
  conditionalBranches: BmsonConditionalBranchChannels[][],
): void {
  const { json, laneMap, positionResolver, keyBase, resolution } = context;
  const conditional: BmsonConditionalBranches = {
    blocks: toConditionalBlocks(conditionalBlocks, positionResolver),
    events: [],
    wavKeys: [],
  };
  json.bmson.conditional = conditional;
  // Every branch's sounds get WAV slots after the document's own, so all of them load with the chart.
  const takeWAVKeys = (from: number): void => {
    for (let index = from; index < context.nextWAVIndex; index += 1)
      conditional.wavKeys.push(encodeBmsonKey(index, keyBase)!);
  };
  conditionalBranches.forEach((branches, block) =>
    branches.forEach((branch, index) =>
      collectBmsonConditionalBranch(json, { block, branch: index }, branch.default === true, () => {
        const firstWAVIndex = context.nextWAVIndex;
        for (const soundChannel of branch.sound) {
          pushBmsonSoundChannel(context, soundChannel, encodeBmsonKey(context.nextWAVIndex, keyBase)!);
          context.nextWAVIndex += 1;
        }
        pushBmsonExtensionNotes(context, branch.key, bmsPlayableChannelToInvisibleChannel, false);
        pushBmsonExtensionNotes(context, branch.mine, bmsPlayableChannelToLandmineChannel, true);
        pushBmsonExtensionEvents(json, branch.fields, {
          keyBase,
          laneMap,
          positionResolver,
          resolution,
          firstWAVIndex: context.nextWAVIndex,
        });
        context.nextWAVIndex += countBmsonFreeZoneSounds(branch.fields);
        takeWAVKeys(firstWAVIndex);
      }),
    ),
  );
  conditional.events = sortAndNormalizeEvents(conditional.events, keyBase, true);
}

/** Only the stable 1.0.0 format is implemented; build metadata has no SemVer precedence. */
function requireSupportedBmsonVersion(document: BmsonDocument): string {
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    throw new TypeError('Invalid bmson document: expected a JSON object with version "1.0.0".');
  }
  if (!Object.hasOwn(document, 'version')) {
    throw new Error(
      'Invalid bmson: version is missing, but the chart uses bmson 1.0.0 fields rather than the legacy v0.21 ones. Add "version": "1.0.0".',
    );
  }
  const version: unknown = document.version;
  if (version === null) {
    throw new TypeError("Invalid bmson version: null is not allowed. Supply the chart's actual format version.");
  }
  if (typeof version !== 'string') {
    throw new TypeError('Invalid bmson version: expected a Semantic Versioning 2.0.0 string such as "1.0.0".');
  }
  // Validate SemVer syntax before checking support; compare decimal components as strings to avoid precision loss.
  const match =
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(
      version,
    );
  if (!match || match[4]?.split('.').some((part) => /^0[0-9]+$/.test(part))) {
    throw new TypeError('Invalid bmson version: expected a Semantic Versioning 2.0.0 string such as "1.0.0".');
  }
  if (match[1] !== '1' || match[2] !== '0' || match[3] !== '0' || match[4] !== undefined) {
    throw new Error(
      `Unsupported bmson version "${version}". This reader supports stable 1.0.0 (with optional build metadata); convert the chart to that format or use a reader for its declared version.`,
    );
  }
  return version;
}
