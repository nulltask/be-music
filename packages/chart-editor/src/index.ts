import { compareEvents, isLandmineChannel, sortEvents } from '@be-music/chart-model';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import {
  BMS_JSON_FORMAT,
  DEFAULT_BPM,
  cloneEvents,
  cloneJSON,
  createEmptyJSON,
  ensureMeasure,
  isPreparedChart,
  normalizeChannel,
  normalizeObjectKey,
  resolveIdBase,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import { applyBMSHeader, parseChart, parseChartFile, removeBMSHeader } from '@be-music/chart-parser';
import { stringifyBmson, stringifyBMS, type ChartExportDiagnosticHandler } from '@be-music/chart-writer';

export async function importChart(inputPath: string): Promise<BeMusicJSON> {
  return parseChartFile(resolve(inputPath));
}

export async function loadJSONFile(filePath: string): Promise<BeMusicJSON> {
  const content = await readFile(resolve(filePath), 'utf8');
  return parseChart(content, 'json');
}

/** Writes a chart as Be-Music JSON. Throws for one prepared for play, which has to be saved as it was before. */
export async function saveJSONFile(filePath: string, json: BeMusicJSON): Promise<void> {
  if (isPreparedChart(json))
    throw new TypeError('A chart prepared for play cannot be saved as Be-Music JSON: save the chart it was made from.');
  const normalized = canSerializeJSONAsIs(json) ? json : normalizeJSON(json);
  await writeFile(resolve(filePath), `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
}

export interface ExportChartOptions {
  /** Receives what the written file does not hold as the chart does. */
  onDiagnostic?: ChartExportDiagnosticHandler;
}

export async function exportChart(
  filePath: string,
  json: BeMusicJSON,
  { onDiagnostic }: ExportChartOptions = {},
): Promise<void> {
  const outputPath = resolve(filePath);
  const extension = extname(outputPath).toLowerCase();
  const content =
    extension === '.bmson'
      ? stringifyBmson(json, { onDiagnostic })
      : stringifyBMS(json, { charset: 'UTF-8', onDiagnostic });
  await writeFile(outputPath, content, 'utf8');
}

/**
 * Sets a BMS header (`title`, `volwav`, …; any case) of a chart of any format. A header whose lines add up (`#STP`,
 * `#WAVCMD`, `#OPTION`, `#LNOBJ`) gets one more. An empty value takes the header out, and one that the parser would ignore
 * changes nothing. `rank` and `total` of a bmson chart are its `judge_rank` and `total`, in their units.
 */
export function setMetadata(json: BeMusicJSON, key: string, value: string): BeMusicJSON {
  const normalized = normalizeJSON(json);
  const { metadata } = normalized;
  const { rank, total } = metadata;
  setHeader(normalized, key, value);
  if (normalized.sourceFormat !== 'bmson') return normalized;
  // The parser reads the value as that of a BMS header. One it ignored has left the chart's own in place.
  if (metadata.rank !== undefined && metadata.rank !== rank)
    metadata.rank = { value: metadata.rank.value, unit: 'percent' };
  // The `total` of a v0.21 chart is absolute, and stays so until it is taken out.
  if (metadata.total !== undefined && metadata.total !== total)
    metadata.total = { value: metadata.total.value, unit: total?.unit ?? 'percent' };
  return normalized;
}

function setHeader(normalized: BeMusicJSON, key: string, value: string): void {
  const header = key.toUpperCase();
  if (value.trim().length === 0) {
    removeBMSHeader(normalized, key);
  } else if (header === 'BASE') {
    // The parser reads `#BASE` before the other headers, to know how their ids are written.
    normalized.metadata.extras[header] = value;
  } else if (header !== 'BPM' || normalized.sourceFormat !== 'bmson' || Number.parseFloat(value) > 0) {
    // A bmson chart's `init_bpm` has to be positive.
    applyBMSHeader(normalized, key, value);
  }
}

/** Whether a chart can start at `bpm`: a negative one runs its time backwards, and the parser takes 0 as no BPM. */
function isInitialBPM(bpm: number): boolean {
  return Number.isFinite(bpm) && bpm !== 0;
}

export function addNote(
  json: BeMusicJSON,
  params: {
    measure: number;
    channel: string;
    positionNumerator: number;
    positionDenominator: number;
    value: string;
  },
): BeMusicJSON {
  const normalized = normalizeJSON(json);
  const event = createNormalizedNoteEvent(params, resolveIdBase(normalized));
  const bmsLineOrder = nextLineOrder(normalized, event);
  if (bmsLineOrder !== undefined) event.bmsLineOrder = bmsLineOrder;
  ensureMeasure(normalized, event.measure);
  insertSortedEvent(normalized.events, event);
  return normalized;
}

/**
 * The order of a line that adds `event` at the end of the file. The later line counts where a chart keeps the order of
 * its lines or a branch sets the same place, so an object without an order would be lost there. `undefined` where nothing
 * tells the order of the lines.
 */
function nextLineOrder(json: BeMusicJSON, event: BeMusicEvent): number | undefined {
  // Of mines, the first line counts.
  if (isLandmineChannel(event.channel)) return undefined;
  let last: number | undefined;
  for (const { measure, channel, bmsLineOrder } of json.events)
    if (bmsLineOrder !== undefined && measure === event.measure && normalizeChannel(channel) === event.channel)
      last = Math.max(bmsLineOrder, last ?? 0);
  for (const entry of json.bms.controlFlow)
    if (entry.kind === 'object' && entry.measure === event.measure && normalizeChannel(entry.channel) === event.channel)
      for (const { bmsLineOrder = 0 } of entry.events) last = Math.max(bmsLineOrder, last ?? 0);
  return last === undefined ? undefined : last + 1;
}

export function deleteNote(
  json: BeMusicJSON,
  params: {
    measure: number;
    channel: string;
    positionNumerator: number;
    positionDenominator: number;
    value?: string;
  },
): BeMusicJSON {
  const normalized = normalizeJSON(json);
  // Honor `#BASE 62` so a delete keyed on `value: '0a'` doesn't accidentally match a `'0A'` event (or vice versa) by
  // way of an implicit case-fold during target / event comparison.
  const idBase = resolveIdBase(normalized);
  const target = createNormalizedNoteTarget(params, idBase);

  normalized.events = normalized.events.filter((event) => {
    if (event.measure !== target.measure) {
      return true;
    }
    if (normalizeChannel(event.channel) !== target.channel) {
      return true;
    }
    if (!isSamePosition(event, target.position)) {
      return true;
    }
    if (target.value !== undefined && normalizeObjectKey(event.value, idBase) !== target.value) {
      return true;
    }
    return false;
  });

  return normalized;
}

/**
 * The events of a chart, or of one of its measures, in the order they play. They are copies, so changing one does not
 * change the chart.
 */
export function listNotes(json: BeMusicJSON, measure?: number): BeMusicEvent[] {
  const events = sortEvents(json.events ?? []);
  return cloneEvents(measure === undefined ? events : events.filter((event) => event.measure === measure));
}

export function createBlankJSON(): BeMusicJSON {
  return createEmptyJSON();
}

function normalizeJSON(json: BeMusicJSON): BeMusicJSON {
  const cloned = cloneJSON(json);
  if (!cloned.metadata) {
    cloned.metadata = {
      bpm: DEFAULT_BPM,
      extras: {},
    };
  }
  cloned.metadata.extras = cloned.metadata.extras ?? {};
  cloned.metadata.bpm = isInitialBPM(cloned.metadata.bpm) ? cloned.metadata.bpm : DEFAULT_BPM;
  cloned.resources = { ...createEmptyJSON().resources, ...cloned.resources };
  cloned.preservation = cloned.preservation ?? createEmptyJSON().preservation;
  cloned.preservation.bms = cloned.preservation.bms ?? { sourceLines: [] };
  cloned.preservation.bms.sourceLines = cloned.preservation.bms.sourceLines ?? [];
  cloned.preservation.bmson = cloned.preservation.bmson ?? {
    bpmEvents: [],
    stopEvents: [],
    soundChannels: [],
  };
  cloned.preservation.bmson.bpmEvents = cloned.preservation.bmson.bpmEvents ?? [];
  cloned.preservation.bmson.stopEvents = cloned.preservation.bmson.stopEvents ?? [];
  cloned.preservation.bmson.soundChannels = cloned.preservation.bmson.soundChannels ?? [];
  if (!hasOnlyFiniteMeasures(cloned.measures)) {
    cloned.measures = (cloned.measures ?? []).filter(
      (measure) => Number.isFinite(measure.index) && Number.isFinite(measure.length),
    );
  }
  if (!areEventsSorted(cloned.events)) {
    cloned.events = sortEvents(cloned.events ?? []);
  }
  return cloned;
}

function canSerializeJSONAsIs(json: BeMusicJSON): boolean {
  return (
    json.format === BMS_JSON_FORMAT &&
    json.metadata !== undefined &&
    isInitialBPM(json.metadata.bpm) &&
    json.metadata.extras !== undefined &&
    hasCompleteResources(json) &&
    hasCompletePreservation(json) &&
    Array.isArray(json.measures) &&
    hasOnlyFiniteMeasures(json.measures) &&
    Array.isArray(json.events) &&
    areEventsSorted(json.events)
  );
}

function hasCompleteResources(json: BeMusicJSON): boolean {
  const { resources } = json;
  return (
    resources !== undefined &&
    [
      resources.wav,
      resources.bmp,
      resources.bpm,
      resources.stop,
      resources.scroll,
      resources.speed,
      resources.exRank,
      resources.text,
    ].every((table) => table !== undefined)
  );
}

function hasCompletePreservation(json: BeMusicJSON): boolean {
  return (
    json.preservation !== undefined &&
    json.preservation.bms !== undefined &&
    json.preservation.bmson !== undefined &&
    Array.isArray(json.preservation.bms.sourceLines) &&
    Array.isArray(json.preservation.bmson.bpmEvents) &&
    Array.isArray(json.preservation.bmson.stopEvents) &&
    Array.isArray(json.preservation.bmson.soundChannels)
  );
}

function hasOnlyFiniteMeasures(measures: BeMusicJSON['measures'] | undefined): boolean {
  if (!Array.isArray(measures)) {
    return false;
  }
  for (let index = 0; index < measures.length; index += 1) {
    const measure = measures[index]!;
    if (!Number.isFinite(measure.index) || !Number.isFinite(measure.length)) {
      return false;
    }
  }
  return true;
}

function areEventsSorted(events: BeMusicJSON['events'] | undefined): boolean {
  if (!Array.isArray(events)) {
    return false;
  }
  for (let index = 1; index < events.length; index += 1) {
    if (compareEvents(events[index - 1]!, events[index]!) > 0) {
      return false;
    }
  }
  return true;
}

function normalizePositionFraction(numerator: number, denominator: number): { numerator: number; denominator: number } {
  const safeDenominator = Number.isFinite(denominator) && denominator > 0 ? Math.max(1, Math.floor(denominator)) : 1;
  if (!Number.isFinite(numerator)) {
    return { numerator: 0, denominator: safeDenominator };
  }
  const safeNumerator = Math.floor(numerator);
  return {
    numerator: Math.max(0, Math.min(safeDenominator - 1, safeNumerator)),
    denominator: safeDenominator,
  };
}

function createNormalizedNoteTarget(
  params: {
    measure: number;
    channel: string;
    positionNumerator: number;
    positionDenominator: number;
    value?: string;
  },
  base: 36 | 62 = 36,
): {
  measure: number;
  channel: string;
  position: { numerator: number; denominator: number };
  value?: string;
} {
  return {
    measure: Math.max(0, Math.floor(params.measure)),
    channel: normalizeChannel(params.channel),
    position: normalizePositionFraction(params.positionNumerator, params.positionDenominator),
    value: params.value === undefined ? undefined : normalizeObjectKey(params.value, base),
  };
}

function createNormalizedNoteEvent(
  params: {
    measure: number;
    channel: string;
    positionNumerator: number;
    positionDenominator: number;
    value: string;
  },
  base: 36 | 62 = 36,
): BeMusicEvent {
  const target = createNormalizedNoteTarget(params, base);
  return {
    measure: target.measure,
    channel: target.channel,
    position: [target.position.numerator, target.position.denominator],
    value: target.value!,
  };
}

function isSamePosition(event: BeMusicEvent, target: { numerator: number; denominator: number }): boolean {
  const left = BigInt(event.position[0]) * BigInt(target.denominator);
  const right = BigInt(target.numerator) * BigInt(event.position[1]);
  if (left !== right) {
    return false;
  }
  return true;
}

function insertSortedEvent(events: BeMusicEvent[], event: BeMusicEvent): void {
  if (events.length === 0) {
    events.push(event);
    return;
  }
  let low = 0;
  let high = events.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (compareEvents(events[mid]!, event) <= 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  events.splice(low, 0, event);
}
