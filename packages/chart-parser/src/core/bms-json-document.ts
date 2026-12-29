import { readConditionalReversalPaths } from '@be-music/chart-model';
import {
  type BMSControlFlowEntry,
  type BMSObjectLineEntry,
  type BMSSourceLineEntry,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicSourceFormat,
  createEmptyJSON,
  normalizeChannel,
  normalizeObjectKey,
} from '@be-music/chart-source';
import { buildBMSObjectLineEntry, lineOrderOf, sortAndNormalizeEvents } from './event-utils.ts';
import {
  normalizeBmsonBPMEvents,
  normalizeBmsonExtensions,
  normalizeBmsonLines,
  normalizeBmsonScrollEvents,
  normalizeBmsonSoundChannels,
  normalizeBmsonStopEvents,
} from './bmson.ts';
import { normalizeBmsonConditionalBranches, normalizeConditionalBlocks } from './conditional-blocks.ts';
import { normalizeControlFlowCommand } from './control-flow.ts';
import { normalizeExtensionHeaders } from './extension-headers.ts';
import { normalizeLRXExtensions } from './lrx-extensions.ts';

/** `json`, or no value, says that the chart came from no other file: it is written in BMS channels, so it is a BMS chart. */
function readSourceFormat(value: unknown): BeMusicSourceFormat {
  if (value === undefined || value === 'json') return 'bms';
  if (value === 'bms' || value === 'bmson' || value === 'lrx') return value;
  throw new Error(
    `Invalid Be-Music JSON: sourceFormat ${JSON.stringify(value)} is not "bms", "bmson", "lrx" or "json".`,
  );
}

export function parseJSONDocument(raw: Partial<BeMusicJSON>): BeMusicJSON {
  const json = createEmptyJSON(readSourceFormat(raw.sourceFormat));
  const structured = raw as Record<string, unknown>;
  const rawBMS = structured.bms;
  const rawBmson = structured.bmson;
  json.metadata = {
    ...json.metadata,
    ...raw.metadata,
    extras: {
      ...json.metadata.extras,
      ...(raw.metadata as { extras?: Record<string, string> } | undefined)?.extras,
    },
  };
  json.resources = {
    ...json.resources,
    ...raw.resources,
  };
  json.measures = (raw.measures ?? [])
    .map((measure) => ({
      index: Number.isFinite(measure.index) ? Number(measure.index) : 0,
      length: Number.isFinite(measure.length) && (measure.length ?? 0) > 0 ? Number(measure.length) : 1,
      ...lineOrderOf(measure.bmsLineOrder),
    }))
    .filter((measure) => measure.length > 0)
    .sort((left, right) => left.index - right.index);
  const rawEvents = Array.isArray(raw.events) ? raw.events : [];
  // When re-parsing a previously-emitted BMS-JSON, honor the chart's recorded base so case-sensitive base-62 IDs don't
  // get folded back to uppercase. The full `bms` extension is normalized a few lines below; we only need the `base`
  // hint here.
  const rawBMSBase = (rawBMS as { base?: unknown } | undefined)?.base;
  const reparseBase: 36 | 62 = rawBMSBase === 62 ? 62 : 36;
  const rawGains: unknown = raw.resources?.wavGain;
  if (rawGains !== undefined) {
    if (rawGains === null || typeof rawGains !== 'object' || Array.isArray(rawGains))
      throw new TypeError('resources.wavGain must be a slot-to-gain map');
    const gains: Record<string, number> = {};
    for (const [key, gain] of Object.entries(rawGains)) {
      if (typeof gain !== 'number' || !Number.isFinite(gain) || gain < 0)
        throw new TypeError(`resources.wavGain.${key} must be finite and nonnegative`);
      gains[normalizeObjectKey(key, reparseBase, json.sourceFormat === 'bmson')] = gain;
    }
    json.resources.wavGain = gains;
  }
  json.events = sortAndNormalizeEvents(
    rawEvents as Array<BeMusicEvent | Record<string, unknown>>,
    reparseBase,
    json.sourceFormat === 'bmson',
  );
  if (json.events.length !== rawEvents.length) {
    throw new Error('Invalid bms-json event: position [numerator, denominator] is required.');
  }
  json.bms = normalizeBMSExtensions(rawBMS, json.sourceFormat === 'bmson');
  json.bmson = normalizeBmsonExtensions(rawBmson);
  const conditional = normalizeBmsonConditionalBranches(
    (rawBmson as { conditional?: unknown } | undefined)?.conditional,
    reparseBase,
  );
  if (conditional) json.bmson.conditional = conditional;
  const lrx = normalizeLRXExtensions(structured.lrx);
  if (lrx) json.lrx = lrx;
  json.preservation = normalizePreservation(structured.preservation, rawBMS, rawBmson, reparseBase);
  return json;
}

function normalizeBMSExtensions(input: unknown, allowLongKeys: boolean): BeMusicJSON['bms'] {
  const normalized: BeMusicJSON['bms'] = {
    controlFlow: [],
    lnObjs: [],
    exRank: {},
    argb: {},
    stp: [],
    wavCmds: [],
    changeOption: {},
    songText: {},
    exWAV: {},
    exBMP: {},
    bga: {},
    scroll: {},
    speed: {},
    swBGA: {},
  };
  if (!input || typeof input !== 'object') {
    return normalized;
  }

  const raw = input as Record<string, unknown>;
  // Honor `#BASE 62` on re-parsed JSON so the indexed maps below (`exRank`, `argb`, `wav`/`bmp`/…) preserve lowercase
  // keys instead of folding them through the default base-36 path.
  if (raw.base === 62) {
    normalized.base = 62;
  }
  const idBase: 36 | 62 = normalized.base === 62 ? 62 : 36;
  if (Array.isArray(raw.controlFlow)) {
    const entries: BMSControlFlowEntry[] = [];
    for (const item of raw.controlFlow) {
      const entry = normalizeBMSControlFlowEntry(item, idBase);
      if (entry) {
        entries.push(entry);
      }
    }
    normalized.controlFlow = entries;
  }

  Object.assign(normalized, normalizeExtensionHeaders(raw, idBase));

  if (typeof raw.preview === 'string' && raw.preview.length > 0) {
    normalized.preview = raw.preview;
  }

  const lnType = normalizeNumericBMSExtensionValue(raw.lnType);
  if (typeof lnType === 'number' && lnType > 0) {
    normalized.lnType = Math.floor(lnType);
  }

  const lnMode = normalizeNumericBMSExtensionValue(raw.lnMode ?? raw.lnmode ?? raw.ln_mode);
  if (typeof lnMode === 'number' && lnMode > 0) {
    normalized.lnMode = Math.floor(lnMode);
  }

  const lnObjs = normalizeBMSExtensionStringList(raw.lnObjs ?? raw.ln_objs);
  if (lnObjs.length > 0) {
    normalized.lnObjs = lnObjs.map((value) => normalizeObjectKey(value, idBase));
  }

  const volWAV = normalizeNumericBMSExtensionValue(raw.volWAV ?? raw.volwav ?? raw.vol_wav);
  if (typeof volWAV === 'number' && volWAV >= 0) {
    normalized.volWAV = volWAV;
  }

  const defExRank = normalizeNumericBMSExtensionValue(raw.defExRank);
  if (typeof defExRank === 'number') {
    normalized.defExRank = defExRank;
  }

  normalized.exRank = normalizeIndexedBMSExtensionMap(raw.exRank, idBase, allowLongKeys);
  normalized.argb = normalizeIndexedBMSExtensionMap(raw.argb, idBase, allowLongKeys);

  const player = normalizeNumericBMSExtensionValue(raw.player);
  if (typeof player === 'number' && player > 0) {
    normalized.player = Math.floor(player);
  }

  if (raw.keyMode === 4 || raw.keyMode === 6 || raw.keyMode === 8) normalized.keyMode = raw.keyMode;
  if (raw.channel26Role === 'scratch' || raw.channel26Role === 'pedal') normalized.channel26Role = raw.channel26Role;

  const pathWAV = raw.pathWAV ?? raw.path_wav;
  if (typeof pathWAV === 'string' && pathWAV.length > 0) {
    normalized.pathWAV = pathWAV;
  }

  const baseBPM = normalizeNumericBMSExtensionValue(raw.baseBPM ?? raw.base_bpm);
  if (typeof baseBPM === 'number' && baseBPM > 0) {
    normalized.baseBPM = baseBPM;
  }

  normalized.stp = normalizeBMSExtensionStringList(raw.stp);

  if (typeof raw.option === 'string' && raw.option.length > 0) {
    normalized.option = raw.option;
  }

  if (raw.options !== undefined) {
    if (!Array.isArray(raw.options) || raw.options.some((value) => typeof value !== 'string' || value.length === 0))
      throw new TypeError('bms.options must be an array of nonempty declaration strings');
    normalized.options = [...raw.options] as string[];
    if (normalized.options.length > 0) normalized.option = normalized.options.at(-1);
    else delete normalized.option;
  }
  if (raw.optionHeadersInControlFlow === true) normalized.optionHeadersInControlFlow = true;
  if (raw.conditionalReversals !== undefined) {
    const paths = readConditionalReversalPaths(raw.conditionalReversals);
    if (!paths) throw new TypeError('invalid bms.conditionalReversals');
    normalized.conditionalReversals = paths;
  }
  const conditionalBlocks = normalizeConditionalBlocks(raw.conditionalBlocks);
  if (conditionalBlocks !== undefined) normalized.conditionalBlocks = conditionalBlocks;

  const wavCmd = raw.wavCmd ?? raw.wavcmd ?? raw.wav_cmd;
  if (typeof wavCmd === 'string' && wavCmd.length > 0) {
    normalized.wavCmd = wavCmd;
  }
  normalized.wavCmds = normalizeBMSExtensionStringList(raw.wavCmds ?? raw.wav_cmds);

  normalized.changeOption = normalizeIndexedBMSExtensionMap(
    raw.changeOption ?? raw.change_option ?? raw.changeoption,
    idBase,
    allowLongKeys,
  );
  normalized.songText = normalizeIndexedBMSExtensionMap(raw.songText ?? raw.song_text, idBase, allowLongKeys);
  normalized.exWAV = normalizeIndexedBMSExtensionMap(raw.exWAV ?? raw.ex_wav ?? raw.exwav, idBase, allowLongKeys);
  const exWAVOverridden = normalizeBMSExtensionStringList(raw.exWAVOverridden)
    .map((key) => normalizeObjectKey(key, idBase))
    .filter((key) => key in normalized.exWAV);
  if (exWAVOverridden.length > 0) normalized.exWAVOverridden = [...new Set(exWAVOverridden)];
  normalized.exBMP = normalizeIndexedBMSExtensionMap(raw.exBMP ?? raw.ex_bmp ?? raw.exbmp, idBase, allowLongKeys);
  normalized.bga = normalizeIndexedBMSExtensionMap(raw.bga, idBase, allowLongKeys);
  normalized.scroll = normalizeIndexedBMSExtensionNumericMap(raw.scroll, idBase, allowLongKeys);
  normalized.speed = normalizeIndexedBMSExtensionNumericMap(raw.speed, idBase, allowLongKeys);
  normalized.swBGA = normalizeIndexedBMSExtensionMap(raw.swBGA ?? raw.sw_bga ?? raw.swbga, idBase, allowLongKeys);

  const poorBGA = raw.poorBGA ?? raw.poor_bga;
  if (typeof poorBGA === 'string' && poorBGA.length > 0) {
    normalized.poorBGA = poorBGA;
  }

  const videoFile = raw.videoFile ?? raw.video_file;
  if (typeof videoFile === 'string' && videoFile.length > 0) {
    normalized.videoFile = videoFile;
  }
  const videoFPS = normalizeNumericBMSExtensionValue(raw.videoFPS);
  if (typeof videoFPS === 'number' && videoFPS > 0) {
    normalized.videoFPS = videoFPS;
  }
  const videoDelay = normalizeNumericBMSExtensionValue(raw.videoDelay);
  if (typeof videoDelay === 'number' && videoDelay >= 0) {
    normalized.videoDelay = videoDelay;
  }
  const videoColors = normalizeNumericBMSExtensionValue(raw.videoColors);
  if (typeof videoColors === 'number' && videoColors > 0) {
    normalized.videoColors = Math.floor(videoColors);
  }
  if (typeof raw.movie === 'string' && raw.movie.length > 0) {
    normalized.movie = raw.movie;
  }

  if (typeof raw.charFile === 'string' && raw.charFile.length > 0) {
    normalized.charFile = raw.charFile;
  }

  const midiFile = raw.midiFile ?? raw.midi_file;
  if (typeof midiFile === 'string' && midiFile.length > 0) {
    normalized.midiFile = midiFile;
  }

  if (typeof raw.materials === 'string' && raw.materials.length > 0) {
    normalized.materials = raw.materials;
  }

  const divideProp = raw.divideProp ?? raw.divide_prop;
  if (typeof divideProp === 'string' && divideProp.length > 0) {
    normalized.divideProp = divideProp;
  }

  if (typeof raw.charset === 'string' && raw.charset.length > 0) {
    normalized.charset = raw.charset;
  }
  if (
    raw.wavNameBytePrefixes !== null &&
    typeof raw.wavNameBytePrefixes === 'object' &&
    !Array.isArray(raw.wavNameBytePrefixes)
  ) {
    normalized.wavNameBytePrefixes = Object.fromEntries(
      Object.entries(raw.wavNameBytePrefixes).flatMap(([path, prefix]) =>
        typeof prefix === 'string' && /^(?:[0-9a-f]{2}){1,2}$/i.test(prefix) ? [[path, prefix.toLowerCase()]] : [],
      ),
    );
  }

  return normalized;
}

function normalizePreservation(
  input: unknown,
  bmsInput: unknown,
  bmsonInput: unknown,
  base: 36 | 62,
): BeMusicJSON['preservation'] {
  const normalized = createEmptyJSON().preservation;

  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : undefined;
  const rawBMS =
    raw?.bms && typeof raw.bms === 'object'
      ? (raw.bms as Record<string, unknown>)
      : bmsInput && typeof bmsInput === 'object'
        ? (bmsInput as Record<string, unknown>)
        : undefined;
  const rawBmson =
    raw?.bmson && typeof raw.bmson === 'object'
      ? (raw.bmson as Record<string, unknown>)
      : bmsonInput && typeof bmsonInput === 'object'
        ? (bmsonInput as Record<string, unknown>)
        : undefined;

  const rawSourceLines = rawBMS?.sourceLines ?? rawBMS?.source_lines;
  if (Array.isArray(rawSourceLines)) {
    const entries: BMSSourceLineEntry[] = [];
    for (const item of rawSourceLines) {
      const entry = normalizeBMSControlFlowEntry(item, base);
      if (entry) {
        entries.push(entry);
      }
    }
    normalized.bms.sourceLines = entries;
  }

  const rawObjectLines = rawBMS?.objectLines ?? rawBMS?.object_lines;
  if (Array.isArray(rawObjectLines)) {
    const entries: BMSObjectLineEntry[] = [];
    for (const item of rawObjectLines) {
      const entry = normalizeBMSObjectLineEntry(item, base);
      if (entry) {
        entries.push(entry);
      }
    }
    normalized.bms.objectLines = entries;
  }

  normalized.bmson.lines = normalizeBmsonLines(rawBmson?.lines);
  normalized.bmson.bpmEvents = normalizeBmsonBPMEvents(rawBmson?.bpmEvents ?? rawBmson?.bpm_events, true);
  normalized.bmson.stopEvents = normalizeBmsonStopEvents(rawBmson?.stopEvents ?? rawBmson?.stop_events, true);
  const scrollEvents = normalizeBmsonScrollEvents(rawBmson?.scrollEvents ?? rawBmson?.scroll_events, true);
  if (scrollEvents.length > 0) {
    normalized.bmson.scrollEvents = scrollEvents;
  }
  normalized.bmson.soundChannels = normalizeBmsonSoundChannels(
    rawBmson?.soundChannels ?? rawBmson?.sound_channels,
    true,
  );

  return normalized;
}

function normalizeNumericBMSExtensionValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== 'string' || value.length === 0) {
    return undefined;
  }
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeIndexedBMSExtensionMap(
  input: unknown,
  base: 36 | 62 = 36,
  allowLongKeys = false,
): Record<string, string> {
  if (!input || typeof input !== 'object') {
    return {};
  }

  const normalized: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const key = normalizeObjectKey(rawKey, base, allowLongKeys);
    if (typeof rawValue === 'string' && rawValue.length > 0) {
      normalized[key] = rawValue;
      continue;
    }
    if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      normalized[key] = String(rawValue);
    }
  }
  return normalized;
}

function normalizeIndexedBMSExtensionNumericMap(
  input: unknown,
  base: 36 | 62 = 36,
  allowLongKeys = false,
): Record<string, number> {
  if (!input || typeof input !== 'object') {
    return {};
  }

  const normalized: Record<string, number> = {};
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const parsed = normalizeNumericBMSExtensionValue(rawValue);
    if (typeof parsed === 'number') {
      normalized[normalizeObjectKey(rawKey, base, allowLongKeys)] = parsed;
    }
  }
  return normalized;
}

function normalizeBMSExtensionStringList(input: unknown): string[] {
  if (typeof input === 'string') {
    return input.length > 0 ? [input] : [];
  }
  if (!Array.isArray(input)) {
    return [];
  }

  const normalized: string[] = [];
  for (const value of input) {
    if (typeof value === 'string' && value.length > 0) {
      normalized.push(value);
    }
  }
  return normalized;
}

function normalizeBMSControlFlowEntry(input: unknown, base: 36 | 62): BMSControlFlowEntry | undefined {
  if (!input || typeof input !== 'object') {
    return undefined;
  }
  const raw = input as Record<string, unknown>;
  const kind = raw.kind;
  if (kind === 'directive') {
    const command = normalizeControlFlowCommand(raw.command);
    if (!command) {
      return undefined;
    }
    const value =
      typeof raw.value === 'string' && raw.value.length > 0
        ? raw.value
        : typeof raw.value === 'number' && Number.isFinite(raw.value)
          ? String(Math.floor(raw.value))
          : undefined;
    return {
      kind: 'directive',
      command,
      value,
    };
  }
  if (kind === 'header') {
    if (typeof raw.command !== 'string') {
      return undefined;
    }
    const command = raw.command.toUpperCase();
    // Honor `commandRaw` when present and actually case-different — that's the base-62 marker. Otherwise drop it to
    // keep the round-tripped JSON minimal.
    const rawCommandValue = typeof raw.commandRaw === 'string' ? raw.commandRaw : undefined;
    const commandRaw = rawCommandValue && rawCommandValue !== command ? rawCommandValue : undefined;
    return {
      kind: 'header',
      command,
      value: typeof raw.value === 'string' ? raw.value : '',
      ...(commandRaw ? { commandRaw } : {}),
      ...(raw.overriddenByLaterHeader === true ? { overriddenByLaterHeader: true as const } : {}),
    };
  }
  if (kind === 'object') {
    const objectLine = normalizeBMSObjectLineEntry(raw, base);
    if (!objectLine) {
      return undefined;
    }
    return {
      kind: 'object',
      ...objectLine,
      ...(objectLine.measureLength !== undefined ? lineOrderOf(raw.bmsLineOrder) : {}),
    };
  }
  return undefined;
}

function normalizeBMSObjectLineEntry(input: unknown, base: 36 | 62): BMSObjectLineEntry | undefined {
  if (!input || typeof input !== 'object') {
    return undefined;
  }
  const raw = input as Record<string, unknown>;
  if (typeof raw.measure !== 'number' || !Number.isFinite(raw.measure) || typeof raw.channel !== 'string') {
    return undefined;
  }
  const measure = Math.max(0, Math.floor(raw.measure));
  const channel = normalizeChannel(raw.channel);

  const rawEvents = Array.isArray(raw.events) ? raw.events : [];
  const normalizedEvents = sortAndNormalizeEvents(
    rawEvents as Array<BeMusicEvent | Record<string, unknown>>,
    base,
  ).filter(
    (event) => event.measure === measure && event.channel === channel && normalizeObjectKey(event.value, base) !== '00',
  );

  const measureLength =
    typeof raw.measureLength === 'number' && Number.isFinite(raw.measureLength) && raw.measureLength > 0
      ? raw.measureLength
      : undefined;

  if (normalizedEvents.length === 0 && measureLength === undefined) {
    const fallbackData = typeof raw.data === 'string' ? raw.data.trim() : '';
    return buildBMSObjectLineEntry(measure, channel, fallbackData, base);
  }

  return {
    measure,
    channel,
    events: normalizedEvents,
    measureLength,
  };
}
