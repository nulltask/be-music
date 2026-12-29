import { readConditionalReversalPaths } from '@be-music/chart-model';
import {
  type BMSControlFlowEntry,
  type BMSControlFlowObjectEntry,
  type BMSSourceLineEntry,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicMetadata,
  type BeMusicRank,
  type BeMusicSourceFormat,
  type BeMusicTotal,
  type BmsWAVLine,
  cloneEditorFields,
  createEmptyJSON,
  normalizeChannel,
  normalizeObjectKey,
} from '@be-music/chart-source';
import { lineOrderOf, sortAndNormalizeEvents } from './event-utils.ts';
import {
  normalizeBmsonBPMEvents,
  normalizeBmsonExtensions,
  normalizeBmsonJudgeRank,
  normalizeBmsonScrollEvents,
  normalizeBmsonSoundChannels,
  normalizeBmsonStopEvents,
  normalizeBmsonTotal,
  normalizePositiveInteger,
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

/**
 * A value of `metadata` and the unit it is in. A bare number is an error: the same number means another judge width or
 * gauge in each format.
 */
function readUnitValue<Unit extends string>(
  field: string,
  input: unknown,
  units: readonly Unit[],
): { value: number; unit: Unit } | undefined {
  if (input === undefined || input === null) return undefined;
  const { value, unit } = Object(input) as { value?: unknown; unit?: unknown };
  if (typeof value !== 'number' || !Number.isFinite(value) || !units.includes(unit as Unit)) {
    const names = units.map((name) => `"${name}"`).join(' | ');
    throw new Error(`Invalid Be-Music JSON: metadata.${field} must be { "value": number, "unit": ${names} }.`);
  }
  return { value, unit: unit as Unit };
}

/** A bmson `judge_rank` in Be-Music JSON follows the rules of the bmson document, as `total` does. */
function readRank(input: unknown): BeMusicRank | undefined {
  const rank = readUnitValue('rank', input, ['index', 'percent']);
  return rank?.unit === 'percent' && normalizeBmsonJudgeRank(rank.value) === undefined ? undefined : rank;
}

function readTotal(input: unknown): BeMusicTotal | undefined {
  const total = readUnitValue('total', input, ['absolute', 'percent']);
  return total?.unit === 'percent' ? { ...total, value: normalizeBmsonTotal(total.value)! } : total;
}

function readMetadata(input: Partial<BeMusicMetadata> | undefined, empty: BeMusicMetadata): BeMusicMetadata {
  const { rank: rawRank, total: rawTotal, lnMode: rawLNMode, ...fields } = input ?? {};
  const metadata: BeMusicMetadata = { ...empty, ...fields, extras: { ...empty.extras, ...fields.extras } };
  const rank = readRank(rawRank);
  if (rank !== undefined) metadata.rank = rank;
  const total = readTotal(rawTotal);
  if (total !== undefined) metadata.total = total;
  const lnMode = normalizePositiveInteger(rawLNMode);
  if (lnMode !== undefined && lnMode > 0) metadata.lnMode = lnMode;
  return metadata;
}

export function parseJSONDocument(raw: Partial<BeMusicJSON>): BeMusicJSON {
  const json = createEmptyJSON(readSourceFormat(raw.sourceFormat));
  const structured = raw as Record<string, unknown>;
  const rawBMS = structured.bms;
  const rawBmson = structured.bmson;
  json.metadata = readMetadata(raw.metadata, json.metadata);
  const idBase: 36 | 62 = raw.idBase === 62 ? 62 : 36;
  if (idBase === 62) json.idBase = 62;
  const allowLongKeys = json.sourceFormat === 'bmson';
  json.resources = {
    ...json.resources,
    ...raw.resources,
    scroll: normalizeIndexedBMSExtensionNumericMap(raw.resources?.scroll, idBase, allowLongKeys),
    speed: normalizeIndexedBMSExtensionNumericMap(raw.resources?.speed, idBase, allowLongKeys),
    exRank: normalizeIndexedBMSExtensionMap(raw.resources?.exRank, idBase, allowLongKeys),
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
  const rawGains: unknown = raw.resources?.wavGain;
  if (rawGains !== undefined) {
    if (rawGains === null || typeof rawGains !== 'object' || Array.isArray(rawGains))
      throw new TypeError('resources.wavGain must be a slot-to-gain map');
    const gains: Record<string, number> = {};
    for (const [key, gain] of Object.entries(rawGains)) {
      if (typeof gain !== 'number' || !Number.isFinite(gain) || gain < 0)
        throw new TypeError(`resources.wavGain.${key} must be finite and nonnegative`);
      gains[normalizeObjectKey(key, idBase, allowLongKeys)] = gain;
    }
    json.resources.wavGain = gains;
  }
  json.events = sortAndNormalizeEvents(
    rawEvents as Array<BeMusicEvent | Record<string, unknown>>,
    idBase,
    allowLongKeys,
  );
  if (json.events.length !== rawEvents.length) {
    throw new Error('Invalid bms-json event: position [numerator, denominator] is required.');
  }
  json.bms = normalizeBMSExtensions(rawBMS, idBase, allowLongKeys);
  json.bmson = normalizeBmsonExtensions(rawBmson);
  const conditional = normalizeBmsonConditionalBranches(
    (rawBmson as { conditional?: unknown } | undefined)?.conditional,
    idBase,
  );
  if (conditional) json.bmson.conditional = conditional;
  const lrx = normalizeLRXExtensions(structured.lrx);
  if (lrx) json.lrx = lrx;
  json.preservation = normalizePreservation(structured.preservation, idBase);
  if (structured.editor !== undefined) json.editor = cloneEditorFields(structured.editor);
  return json;
}

function normalizeBMSExtensions(input: unknown, idBase: 36 | 62, allowLongKeys: boolean): BeMusicJSON['bms'] {
  const normalized: BeMusicJSON['bms'] = {
    controlFlow: [],
    lnObjs: [],
    argb: {},
    stp: [],
    wavCmds: [],
    changeOption: {},
    songText: {},
    exWAV: {},
    exBMP: {},
    bga: {},
    swBGA: {},
  };
  if (!input || typeof input !== 'object') {
    return normalized;
  }

  const raw = input as Record<string, unknown>;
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

  const lnType = normalizeNumericBMSExtensionValue(raw.lnType);
  if (typeof lnType === 'number' && lnType > 0) {
    normalized.lnType = Math.floor(lnType);
  }

  const lnObjs = normalizeBMSExtensionStringList(raw.lnObjs);
  if (lnObjs.length > 0) {
    normalized.lnObjs = lnObjs.map((value) => normalizeObjectKey(value, idBase));
  }

  const volWAV = normalizeNumericBMSExtensionValue(raw.volWAV);
  if (typeof volWAV === 'number' && volWAV >= 0) {
    normalized.volWAV = volWAV;
  }

  const defExRank = normalizeNumericBMSExtensionValue(raw.defExRank);
  if (typeof defExRank === 'number') {
    normalized.defExRank = defExRank;
  }

  normalized.argb = normalizeIndexedBMSExtensionMap(raw.argb, idBase, allowLongKeys);

  const player = normalizeNumericBMSExtensionValue(raw.player);
  if (typeof player === 'number' && player > 0) {
    normalized.player = Math.floor(player);
  }

  if (raw.keyMode === 4 || raw.keyMode === 6 || raw.keyMode === 8) normalized.keyMode = raw.keyMode;
  if (raw.channel26Role === 'scratch' || raw.channel26Role === 'pedal') normalized.channel26Role = raw.channel26Role;

  if (typeof raw.pathWAV === 'string' && raw.pathWAV.length > 0) {
    normalized.pathWAV = raw.pathWAV;
  }

  const baseBPM = normalizeNumericBMSExtensionValue(raw.baseBPM);
  if (typeof baseBPM === 'number' && baseBPM > 0) {
    normalized.baseBPM = baseBPM;
  }

  normalized.stp = normalizeBMSExtensionStringList(raw.stp);

  if (raw.options !== undefined) {
    if (!Array.isArray(raw.options) || raw.options.some((value) => typeof value !== 'string' || value.length === 0))
      throw new TypeError('bms.options must be an array of nonempty declaration strings');
    normalized.options = [...raw.options] as string[];
  }
  if (raw.optionHeadersInControlFlow === true) normalized.optionHeadersInControlFlow = true;
  if (raw.conditionalReversals !== undefined) {
    const paths = readConditionalReversalPaths(raw.conditionalReversals);
    if (!paths) throw new TypeError('invalid bms.conditionalReversals');
    normalized.conditionalReversals = paths;
  }
  const conditionalBlocks = normalizeConditionalBlocks(raw.conditionalBlocks);
  if (conditionalBlocks !== undefined) normalized.conditionalBlocks = conditionalBlocks;

  normalized.wavCmds = normalizeBMSExtensionStringList(raw.wavCmds);
  if (Array.isArray(raw.wavLines)) normalized.wavLines = normalizeWAVLines(raw.wavLines, idBase);

  normalized.changeOption = normalizeIndexedBMSExtensionMap(raw.changeOption, idBase, allowLongKeys);
  normalized.songText = normalizeIndexedBMSExtensionMap(raw.songText, idBase, allowLongKeys);
  normalized.exWAV = normalizeIndexedBMSExtensionMap(raw.exWAV, idBase, allowLongKeys);
  const exWAVOverridden = normalizeBMSExtensionStringList(raw.exWAVOverridden)
    .map((key) => normalizeObjectKey(key, idBase))
    .filter((key) => key in normalized.exWAV);
  if (exWAVOverridden.length > 0) normalized.exWAVOverridden = [...new Set(exWAVOverridden)];
  normalized.exBMP = normalizeIndexedBMSExtensionMap(raw.exBMP, idBase, allowLongKeys);
  normalized.bga = normalizeIndexedBMSExtensionMap(raw.bga, idBase, allowLongKeys);
  normalized.swBGA = normalizeIndexedBMSExtensionMap(raw.swBGA, idBase, allowLongKeys);

  if (typeof raw.poorBGA === 'string' && raw.poorBGA.length > 0) {
    normalized.poorBGA = raw.poorBGA;
  }

  if (typeof raw.videoFile === 'string' && raw.videoFile.length > 0) {
    normalized.videoFile = raw.videoFile;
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

  if (typeof raw.midiFile === 'string' && raw.midiFile.length > 0) {
    normalized.midiFile = raw.midiFile;
  }

  if (typeof raw.materials === 'string' && raw.materials.length > 0) {
    normalized.materials = raw.materials;
  }

  if (typeof raw.divideProp === 'string' && raw.divideProp.length > 0) {
    normalized.divideProp = raw.divideProp;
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

function normalizeWAVLines(input: readonly unknown[], idBase: 36 | 62): BmsWAVLine[] {
  return input.flatMap((item) => {
    const { id, path } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || id.length === 0) return [];
    return [{ id: normalizeObjectKey(id, idBase), ...(typeof path === 'string' && path.length > 0 ? { path } : {}) }];
  });
}

function normalizePreservation(input: unknown, base: 36 | 62): BeMusicJSON['preservation'] {
  const normalized = createEmptyJSON().preservation;

  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : undefined;
  const rawBMS = raw?.bms && typeof raw.bms === 'object' ? (raw.bms as Record<string, unknown>) : undefined;
  const rawBmson = raw?.bmson && typeof raw.bmson === 'object' ? (raw.bmson as Record<string, unknown>) : undefined;

  if (Array.isArray(rawBMS?.sourceLines)) {
    const entries: BMSSourceLineEntry[] = [];
    for (const item of rawBMS.sourceLines) {
      const entry = normalizeBMSControlFlowEntry(item, base);
      if (entry) {
        entries.push(entry);
      }
    }
    normalized.bms.sourceLines = entries;
  }

  normalized.bmson.bpmEvents = normalizeBmsonBPMEvents(rawBmson?.bpmEvents, true);
  normalized.bmson.stopEvents = normalizeBmsonStopEvents(rawBmson?.stopEvents, true);
  const scrollEvents = normalizeBmsonScrollEvents(rawBmson?.scrollEvents, true);
  if (scrollEvents.length > 0) {
    normalized.bmson.scrollEvents = scrollEvents;
  }
  normalized.bmson.soundChannels = normalizeBmsonSoundChannels(rawBmson?.soundChannels, true);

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
      ...(Number.isSafeInteger(raw.wavLinesAbove) && (raw.wavLinesAbove as number) >= 0
        ? { wavLinesAbove: raw.wavLinesAbove as number }
        : {}),
    };
  }
  if (kind === 'object') {
    return normalizeBMSObjectLineEntry(raw, base);
  }
  return undefined;
}

function normalizeBMSObjectLineEntry(
  raw: Record<string, unknown>,
  base: 36 | 62,
): BMSControlFlowObjectEntry | undefined {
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
    return undefined;
  }

  return {
    kind: 'object',
    measure,
    channel,
    events: normalizedEvents,
    ...(measureLength !== undefined ? { measureLength, ...lineOrderOf(raw.bmsLineOrder) } : {}),
  };
}
