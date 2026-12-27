import { compareEvents, sortEvents } from '@be-music/chart-model';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import {
  BMS_JSON_FORMAT,
  DEFAULT_BPM,
  cloneJSON,
  createEmptyJSON,
  ensureMeasure,
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
  type BeMusicEvent,
  type BeMusicJSON,
  type BmsonInfoExtensions,
} from '@be-music/chart-source';
import { applyBMSHeader, parseChart, parseChartFile } from '@be-music/chart-parser';
import { stringifyBmson, stringifyBMS } from '@be-music/chart-writer';

export async function importChart(inputPath: string): Promise<BeMusicJSON> {
  return parseChartFile(resolve(inputPath));
}

export async function loadJSONFile(filePath: string): Promise<BeMusicJSON> {
  const content = await readFile(resolve(filePath), 'utf8');
  return parseChart(content, 'json');
}

export async function saveJSONFile(filePath: string, json: BeMusicJSON): Promise<void> {
  const normalized = canSerializeJSONAsIs(json) ? json : normalizeJSON(json);
  await writeFile(resolve(filePath), `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
}

export async function exportChart(filePath: string, json: BeMusicJSON): Promise<void> {
  const outputPath = resolve(filePath);
  const extension = extname(outputPath).toLowerCase();
  const content = extension === '.bmson' ? stringifyBmson(json) : stringifyBMS(json, { charset: 'UTF-8' });
  await writeFile(outputPath, content, 'utf8');
}

/**
 * The headers a bmson chart keeps in `bmson.info` too, which the bmson writer and the players read first: what each one's
 * field there becomes once the header is set.
 */
const BMSON_INFO_BY_HEADER: Readonly<Record<string, (json: BeMusicJSON) => Partial<BmsonInfoExtensions>>> = {
  title: ({ metadata }) => ({ title: metadata.title }),
  subtitle: ({ metadata }) => ({ subtitle: metadata.subtitle }),
  artist: ({ metadata }) => ({ artist: metadata.artist }),
  genre: ({ metadata }) => ({ genre: metadata.genre }),
  stagefile: ({ metadata }) => ({ eyecatchImage: metadata.stageFile }),
  backbmp: ({ metadata }) => ({ backImage: metadata.backBMP }),
  banner: ({ metadata }) => ({ bannerImage: metadata.banner }),
  preview: ({ bms }) => ({ previewMusic: bms.preview }),
  playlevel: ({ metadata }) => ({ level: finiteNumber(metadata.playLevel) }),
  rank: ({ metadata }) => ({ judgeRank: finiteNumber(metadata.rank) }),
  total: ({ metadata }) => ({ total: finiteNumber(metadata.total) }),
  bpm: ({ metadata }) => ({ initBPM: metadata.bpm }),
  lnmode: ({ bms }) => ({ lnType: bms.lnMode }),
};

/**
 * Sets a BMS header (`title`, `volwav`, …; any case) of a chart of any format. A header whose lines add up (`#STP`,
 * `#WAVCMD`, `#OPTION`, `#LNOBJ`) gets one more.
 */
export function setMetadata(json: BeMusicJSON, key: string, value: string): BeMusicJSON {
  const normalized = setHeader(json, key, value);
  const info = BMSON_INFO_BY_HEADER[key.toLowerCase()]?.(normalized);
  if (info !== undefined && normalized.sourceFormat === 'bmson') {
    normalized.bmson.info = { ...normalized.bmson.info, ...info };
  }
  return normalized;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function setHeader(json: BeMusicJSON, key: string, value: string): BeMusicJSON {
  const normalized = normalizeJSON(json);
  const property = key.toLowerCase();

  switch (property) {
    case 'title':
      normalized.metadata.title = value;
      return normalized;
    case 'subtitle':
      normalized.metadata.subtitle = value;
      return normalized;
    case 'artist':
      normalized.metadata.artist = value;
      return normalized;
    case 'genre':
      normalized.metadata.genre = value;
      return normalized;
    case 'comment':
      normalized.metadata.comment = value;
      return normalized;
    case 'stagefile':
      normalized.metadata.stageFile = value;
      return normalized;
    case 'playlevel':
      normalized.metadata.playLevel = parsePlayLevelValue(value);
      return normalized;
    case 'rank':
      normalized.metadata.rank = Number.parseFloat(value);
      return normalized;
    case 'total':
      normalized.metadata.total = Number.parseFloat(value);
      return normalized;
    case 'difficulty':
      normalized.metadata.difficulty = Number.parseFloat(value);
      return normalized;
    case 'bpm': {
      const bpm = Number.parseFloat(value);
      // A bmson chart's `init_bpm` has to be positive.
      if (isInitialBPM(bpm) && (bpm > 0 || normalized.sourceFormat !== 'bmson')) {
        normalized.metadata.bpm = bpm;
      }
      return normalized;
    }
    default:
      // The parser reads `#BASE` before the other headers, to know how their ids are written.
      if (value.length === 0 || property === 'base') {
        normalized.metadata.extras[key.toUpperCase()] = value;
      } else {
        applyBMSHeader(normalized, key, value);
      }
      return normalized;
  }
}

/** Whether a chart can start at `bpm`: a negative one runs its time backwards, and the parser takes 0 as no BPM. */
function isInitialBPM(bpm: number): boolean {
  return Number.isFinite(bpm) && bpm !== 0;
}

function parsePlayLevelValue(value: string): number | string {
  const trimmed = value.trim();
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    const parsed = Number.parseFloat(trimmed);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return trimmed;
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
  const event = createNormalizedNoteEvent(params, resolveBMSBase(normalized));
  ensureMeasure(normalized, event.measure);
  insertSortedEvent(normalized.events, event);
  return normalized;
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
  const idBase = resolveBMSBase(normalized);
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

export function listNotes(json: BeMusicJSON, measure?: number): BeMusicEvent[] {
  const target = normalizeJSON(json);
  if (measure === undefined) {
    return [...target.events];
  }
  return target.events.filter((event) => event.measure === measure);
}

export function createBlankJSON(): BeMusicJSON {
  return createEmptyJSON('json');
}

function normalizeJSON(json: BeMusicJSON): BeMusicJSON {
  const cloned = canCloneJSONFast(json) ? cloneJSON(json) : structuredClone(json);
  if (!cloned.metadata) {
    cloned.metadata = {
      bpm: DEFAULT_BPM,
      extras: {},
    };
  }
  cloned.metadata.extras = cloned.metadata.extras ?? {};
  cloned.metadata.bpm = isInitialBPM(cloned.metadata.bpm) ? cloned.metadata.bpm : DEFAULT_BPM;
  cloned.resources = cloned.resources ?? {
    wav: {},
    bmp: {},
    bpm: {},
    stop: {},
    text: {},
  };
  cloned.resources.wav = cloned.resources.wav ?? {};
  cloned.resources.bmp = cloned.resources.bmp ?? {};
  cloned.resources.bpm = cloned.resources.bpm ?? {};
  cloned.resources.stop = cloned.resources.stop ?? {};
  cloned.resources.text = cloned.resources.text ?? {};
  cloned.preservation = cloned.preservation ?? createEmptyJSON('json').preservation;
  cloned.preservation.bms = cloned.preservation.bms ?? { sourceLines: [], objectLines: [] };
  cloned.preservation.bms.sourceLines = cloned.preservation.bms.sourceLines ?? [];
  cloned.preservation.bms.objectLines = cloned.preservation.bms.objectLines ?? [];
  cloned.preservation.bmson = cloned.preservation.bmson ?? {
    lines: [],
    bpmEvents: [],
    stopEvents: [],
    soundChannels: [],
  };
  cloned.preservation.bmson.lines = cloned.preservation.bmson.lines ?? [];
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

function canCloneJSONFast(json: BeMusicJSON): boolean {
  return (
    json.metadata !== undefined &&
    json.metadata.extras !== undefined &&
    hasCompleteResources(json) &&
    Array.isArray(json.measures) &&
    Array.isArray(json.events) &&
    hasFastCloneBMSState(json) &&
    hasFastCloneBmsonState(json)
  );
}

function hasCompleteResources(json: BeMusicJSON): boolean {
  return (
    json.resources !== undefined &&
    json.resources.wav !== undefined &&
    json.resources.bmp !== undefined &&
    json.resources.bpm !== undefined &&
    json.resources.stop !== undefined &&
    json.resources.text !== undefined
  );
}

function hasCompletePreservation(json: BeMusicJSON): boolean {
  return (
    json.preservation !== undefined &&
    json.preservation.bms !== undefined &&
    json.preservation.bmson !== undefined &&
    Array.isArray(json.preservation.bms.sourceLines) &&
    Array.isArray(json.preservation.bms.objectLines) &&
    Array.isArray(json.preservation.bmson.lines) &&
    Array.isArray(json.preservation.bmson.bpmEvents) &&
    Array.isArray(json.preservation.bmson.stopEvents) &&
    Array.isArray(json.preservation.bmson.soundChannels)
  );
}

function hasFastCloneBMSState(json: BeMusicJSON): boolean {
  return (
    json.bms !== undefined &&
    hasCompletePreservation(json) &&
    Array.isArray(json.bms.controlFlow) &&
    (json.bms.lnObjs === undefined || Array.isArray(json.bms.lnObjs)) &&
    json.bms.exRank !== undefined &&
    json.bms.argb !== undefined &&
    Array.isArray(json.bms.stp) &&
    json.bms.changeOption !== undefined &&
    json.bms.songText !== undefined &&
    json.bms.exWAV !== undefined &&
    json.bms.exBMP !== undefined &&
    json.bms.bga !== undefined &&
    json.bms.scroll !== undefined &&
    json.bms.speed !== undefined &&
    json.bms.swBGA !== undefined
  );
}

function hasFastCloneBmsonState(json: BeMusicJSON): boolean {
  return (
    json.bmson !== undefined &&
    hasCompletePreservation(json) &&
    json.bmson.info !== undefined &&
    json.bmson.bga !== undefined &&
    Array.isArray(json.bmson.bga.header) &&
    Array.isArray(json.bmson.bga.events) &&
    Array.isArray(json.bmson.bga.layerEvents) &&
    Array.isArray(json.bmson.bga.poorEvents)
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
