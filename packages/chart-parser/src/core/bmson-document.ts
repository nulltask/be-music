import { resolveBmsonModeHintLayout } from '@be-music/chart-model';
import { readBmsonExtraFields } from './bmson-extra-fields.ts';
import {
  countBmsonExtensionValues,
  countBmsonFreeZoneSounds,
  listBmsonExtensionLaneNotes,
  pushBmsonExtensionEvents,
} from './bmson-extension-events.ts';
import { applyBmsonHeaderFields } from './bmson-header-fields.ts';
import { collectBmsonConditionalBranch, readBmsonConditionalBlocks, toConditionalBlocks } from './bmson-conditional.ts';
import {
  createEmptyJSON,
  type BmsonConditionalBranches,
  type BmsonMineChannelEntry,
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

// Collapse duplicate pulses within one branch only. A later BPM or scroll wins, while STOP durations add.
function lastAtPulse<T extends { y: number }>(events: readonly T[]): T[] {
  const byPulse = new Map<number, T>();
  for (const event of events) {
    byPulse.delete(event.y);
    byPulse.set(event.y, event);
  }
  return [...byPulse.values()];
}

function readTiming(
  fields: { bpm_events?: unknown; stop_events?: unknown; scroll_events?: unknown },
  resolution: number,
) {
  const bpmEvents = normalizeBmsonBPMEvents(fields.bpm_events);
  const stopEvents = normalizeBmsonStopEvents(fields.stop_events);
  const scrollEvents = normalizeBmsonScrollEvents(fields.scroll_events);
  return {
    bpmEvents,
    stopEvents,
    scrollEvents,
    bpms: lastAtPulse(bpmEvents),
    scrolls: lastAtPulse(scrollEvents),
    // BMS STOP uses 48 units per beat. bmson measures the same duration in resolution pulses per beat.
    stops: stopEvents.map((source) => ({ source, units: (source.duration * 48) / resolution })),
  };
}

export function parseBmsonDocument(source: BmsonDocument): BeMusicJSON {
  // Pre-1.0 charts are read as Bemuse reads them; the result is an ordinary 1.0.0 document.
  const legacy = isLegacyBmsonDocument(source);
  const document = legacy ? convertLegacyBmsonDocument(source) : source;
  const version = requireSupportedBmsonVersion(document);
  const json = createEmptyJSON('bmson');
  Object.assign(json.bmson, readBmsonExtraFields(document, 'root'));

  const info = document.info ?? {};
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
      timing: readTiming(branch.fields, resolution),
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
  const timing = readTiming(document, resolution);
  const groups = [timing, ...branchList.map((branch) => branch.timing)];
  const bpmValues = groups.flatMap((group) => group.bpms.map((event) => event.bpm));
  const stopUnits = groups.flatMap((group) => group.stops.map((event) => event.units));
  const scrollRates = groups.flatMap((group) => group.scrolls.map((event) => event.rate));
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
    countDistinctValues(bpmValues),
    countDistinctValues(stopUnits),
    countDistinctValues(scrollRates),
    ...extensionValueCounts,
  ]);
  if (keyBase === 62) {
    json.bms.base = 62;
  }
  const pushSoundChannel = (soundChannel: (typeof soundChannels)[number], key: string): void => {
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
  };
  soundChannels.forEach((soundChannel, index) => pushSoundChannel(soundChannel, encodeBmsonKey(index + 1, keyBase)!));

  // beatoraja's two lane extensions, read as jbms-parser's BMSONDecoder does: `key_channels` are hidden notes (keysounds
  // that are never judged → BMS invisible `3x` / `4x`) and `mine_channels` are mines (→ BMS landmine `Dx` / `Ex`, each
  // keeping its gauge `damage` on `event.bmson.damage`). Both read only `x`, `y` (and `damage` on mines), go through
  // the same `mode_hint`-aware lane map as the playable notes, and drop a note without a lane. Their WAVs are
  // registered after the sound channels in beatoraja's order — `key_channels`, then `mine_channels` — so the WAV ID
  // space stays contiguous.
  let nextWAVIndex = soundChannels.length + 1;
  const pushBmsonExtensionNotes = (
    channels: readonly BmsonMineChannelEntry[],
    toChannel: (playableChannel: string) => string | undefined,
    keepDamage: boolean,
  ): void => {
    for (const extensionChannel of channels) {
      const wavKey = encodeBmsonKey(nextWAVIndex, keyBase)!;
      nextWAVIndex += 1;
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
  };
  pushBmsonExtensionNotes(keyChannels, bmsPlayableChannelToInvisibleChannel, false);
  pushBmsonExtensionNotes(mineChannels, bmsPlayableChannelToLandmineChannel, true);

  json.preservation.bmson.bpmEvents = timing.bpmEvents;
  json.preservation.bmson.stopEvents = timing.stopEvents;
  if (timing.scrollEvents.length) json.preservation.bmson.scrollEvents = timing.scrollEvents;
  // Allocate once across the root and all branches. Each group consumes its keys in document order.
  const bpmKeys = createBmsonValueKeyTable(bpmValues, keyBase);
  const stopKeys = createBmsonValueKeyTable(stopUnits, keyBase);
  const scrollKeys = createBmsonValueKeyTable(scrollRates, keyBase);
  Object.assign(json.resources.bpm, bpmKeys.table);
  Object.assign(json.resources.stop, stopKeys.table);
  Object.assign(json.bms.scroll, scrollKeys.table);
  let nextBPM = 0,
    nextStop = 0,
    nextScroll = 0;
  const pushTiming = (group: ReturnType<typeof readTiming>) => {
    const add = (event: { y: number }, channel: string, value: string, kind: 'bpm' | 'stop' | 'scroll') => {
      const fields = readBmsonExtraFields(event, kind, true);
      json.events.push({
        ...positionResolver(event.y),
        channel,
        value,
        ...(fields.extraFields ? { bmson: fields } : {}),
      });
    };
    for (const event of group.bpms) add(event, '08', bpmKeys.keys[nextBPM++]!, 'bpm');
    for (const event of group.stops) add(event.source, '09', stopKeys.keys[nextStop++]!, 'stop');
    for (const event of group.scrolls) add(event, 'SC', scrollKeys.keys[nextScroll++]!, 'scroll');
  };
  pushTiming(timing);

  // KaleidBeat's fields for its BMS channels (`text_events`, `potion_notes`, `dummy_notes`, ...).
  pushBmsonExtensionEvents(json, document, {
    keyBase,
    laneMap,
    positionResolver,
    resolution,
    firstWAVIndex: nextWAVIndex,
  });
  nextWAVIndex += countBmsonFreeZoneSounds(document);

  if (conditionalBlocks.length > 0) {
    const conditional: BmsonConditionalBranches = {
      blocks: toConditionalBlocks(conditionalBlocks, positionResolver),
      events: [],
      wavKeys: [],
    };
    json.bmson.conditional = conditional;
    // Every branch's sounds get WAV slots after the document's own, so all of them load with the chart.
    const takeWAVKeys = (from: number): void => {
      for (let index = from; index < nextWAVIndex; index += 1)
        conditional.wavKeys.push(encodeBmsonKey(index, keyBase)!);
    };
    conditionalBranches.forEach((branches, block) =>
      branches.forEach((branch, index) =>
        collectBmsonConditionalBranch(json, { block, branch: index }, branch.default === true, () => {
          pushTiming(branch.timing);
          const firstWAVIndex = nextWAVIndex;
          for (const soundChannel of branch.sound) {
            pushSoundChannel(soundChannel, encodeBmsonKey(nextWAVIndex, keyBase)!);
            nextWAVIndex += 1;
          }
          pushBmsonExtensionNotes(branch.key, bmsPlayableChannelToInvisibleChannel, false);
          pushBmsonExtensionNotes(branch.mine, bmsPlayableChannelToLandmineChannel, true);
          pushBmsonExtensionEvents(json, branch.fields, {
            keyBase,
            laneMap,
            positionResolver,
            resolution,
            firstWAVIndex: nextWAVIndex,
          });
          nextWAVIndex += countBmsonFreeZoneSounds(branch.fields);
          takeWAVKeys(firstWAVIndex);
        }),
      ),
    );
    conditional.events = sortAndNormalizeEvents(conditional.events, keyBase, true);
  }

  json.events = sortAndNormalizeEvents(json.events, keyBase, true);
  return json;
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
