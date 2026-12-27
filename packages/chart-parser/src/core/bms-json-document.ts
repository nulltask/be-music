import { readConditionalReversalPaths } from '@be-music/chart-model';
import {
  type BMSControlFlowEntry,
  type BMSObjectLineEntry,
  type BMSSourceLineEntry,
  type BeMusicEvent,
  type BeMusicJSON,
  createEmptyJSON,
  normalizeChannel,
  normalizeObjectKey,
  resolveBMSBase,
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
import { normalizeControlFlowCommand } from './control-flow.ts';
import {
  applyExtensionHeaderLine,
  hasExtensionHeaderValue,
  isExtensionHeaderCommand,
  normalizeExtensionHeaders,
} from './extension-headers.ts';
import { normalizeLRXExtensions } from './lrx-extensions.ts';

export function parseJSONDocument(raw: Partial<BeMusicJSON>): BeMusicJSON {
  const json = createEmptyJSON(raw.sourceFormat ?? 'json');
  const structured = raw as Record<string, unknown>;
  const rawBMS = structured.bms;
  const rawBmson = structured.bmson;
  json.sourceFormat = raw.sourceFormat ?? 'json';
  json.metadata = {
    ...json.metadata,
    ...raw.metadata,
    extras: {
      ...json.metadata.extras,
      ...(raw.metadata as { extras?: Record<string, string> } | undefined)?.extras,
    },
  };
  // Accept the former IR spelling on input, but emit only the canonical key.
  const metadata = raw.metadata as Record<string, unknown> | undefined;
  const backBMP = metadata?.backBMP ?? metadata?.backBmp;
  delete (json.metadata as unknown as Record<string, unknown>).backBmp;
  if (typeof backBMP === 'string') {
    json.metadata.backBMP = backBMP;
  }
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
  const lrx = normalizeLRXExtensions(structured.lrx);
  if (lrx) json.lrx = lrx;
  json.preservation = normalizePreservation(structured.preservation, rawBMS, rawBmson, reparseBase);
  migrateBMSExtensionHeadersFromExtras(json);
  return json;
}

function migrateBMSExtensionHeadersFromExtras(json: BeMusicJSON): void {
  const migratedExtras: Record<string, string> = {};
  // Honor `#BASE 62` so any indexed-header keys that landed in `metadata.extras` (typically from a re-parsed JSON
  // whose upstream parser didn't recognize the directive) get preserved in their authored case rather than folded to
  // uppercase. The common base-36 case-insensitive path keeps its existing behavior because `idBase` is 36 by default.
  const idBase = resolveBMSBase(json);

  for (const [command, value] of Object.entries(json.metadata.extras ?? {})) {
    const upper = command.toUpperCase();
    if (migrateBMSScalarExtensionHeader(json, upper, value, idBase)) continue;
    if (migrateBMSIndexedExtensionHeader(json, command, upper, value, idBase)) continue;

    // Be-Music JSON written before these headers had fields of their own kept them here.
    if (isExtensionHeaderCommand(upper)) {
      // A field the document already has wins over the leftover header.
      if (!hasExtensionHeaderValue(json, upper)) applyExtensionHeaderLine(json, upper, value, idBase);
      continue;
    }

    migratedExtras[command] = value;
  }

  json.metadata.extras = migratedExtras;
}

/** Migrate a leftover scalar BMS header (`#PREVIEW`, `#LNTYPE`, ...) from `metadata.extras`; false when `upper` is not one. */
function migrateBMSScalarExtensionHeader(json: BeMusicJSON, upper: string, value: string, idBase: 36 | 62): boolean {
  if (upper === 'PREVIEW') {
    if (typeof json.bms.preview !== 'string' && value.length > 0) {
      json.bms.preview = value;
    }
    return true;
  }
  if (upper === 'LNTYPE') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.lnType !== 'number' && typeof parsed === 'number' && parsed > 0) {
      json.bms.lnType = Math.floor(parsed);
    }
    return true;
  }
  if (upper === 'LNMODE') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.lnMode !== 'number' && typeof parsed === 'number' && parsed > 0) {
      json.bms.lnMode = Math.floor(parsed);
    }
    return true;
  }
  if (upper === 'LNOBJ') {
    if (value.length > 0) {
      // The migration's `value` is the directive payload (e.g. `AA` for `#LNOBJ AA`), so the chart-base case-rule
      // applies just like for any other indexed key.
      const normalizedValue = normalizeObjectKey(value, idBase);
      json.bms.lnObjs = [...(json.bms.lnObjs ?? []), normalizedValue];
    }
    return true;
  }
  if (upper === 'VOLWAV') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.volWAV !== 'number' && typeof parsed === 'number' && parsed >= 0) {
      json.bms.volWAV = parsed;
    }
    return true;
  }
  if (upper === 'DEFEXRANK') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.defExRank !== 'number' && typeof parsed === 'number') {
      json.bms.defExRank = parsed;
    }
    return true;
  }
  if (upper === 'PLAYER') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.player !== 'number' && typeof parsed === 'number' && parsed > 0) {
      json.bms.player = Math.floor(parsed);
    }
    return true;
  }
  if (upper === 'PATH_WAV') {
    if (typeof json.bms.pathWAV !== 'string' && value.length > 0) {
      json.bms.pathWAV = value;
    }
    return true;
  }
  if (upper === 'BASEBPM') {
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (typeof json.bms.baseBPM !== 'number' && typeof parsed === 'number' && parsed > 0) {
      json.bms.baseBPM = parsed;
    }
    return true;
  }
  if (upper === 'STP') {
    if (value.length > 0 && !json.bms.stp.includes(value)) {
      json.bms.stp.push(value);
    }
    return true;
  }
  if (upper === 'OPTION') {
    if (typeof json.bms.option !== 'string' && value.length > 0) {
      json.bms.option = value;
      json.bms.options = [value];
    }
    return true;
  }
  if (upper === 'WAVCMD') {
    if (value.length > 0) {
      // Mirror the strict-path collection so non-strict ingestion (chart roundtrips through `metadata.extras`) also
      // retains every line of `#WAVCMD pp xx vv`.
      if (!json.bms.wavCmds.includes(value)) {
        json.bms.wavCmds.push(value);
      }
      if (typeof json.bms.wavCmd !== 'string') {
        json.bms.wavCmd = value;
      }
    }
    return true;
  }
  if (upper === 'POORBGA') {
    if (typeof json.bms.poorBGA !== 'string' && value.length > 0) {
      json.bms.poorBGA = value;
    }
    return true;
  }
  if (upper === 'VIDEOFILE') {
    if (typeof json.bms.videoFile !== 'string' && value.length > 0) {
      json.bms.videoFile = value;
    }
    return true;
  }
  if (upper === 'CHARFILE') {
    if (typeof json.bms.charFile !== 'string' && value.length > 0) {
      json.bms.charFile = value;
    }
    return true;
  }
  if (upper === 'MIDIFILE') {
    if (typeof json.bms.midiFile !== 'string' && value.length > 0) {
      json.bms.midiFile = value;
    }
    return true;
  }
  if (upper === 'MATERIALS') {
    if (typeof json.bms.materials !== 'string' && value.length > 0) {
      json.bms.materials = value;
    }
    return true;
  }
  if (upper === 'DIVIDEPROP') {
    if (typeof json.bms.divideProp !== 'string' && value.length > 0) {
      json.bms.divideProp = value;
    }
    return true;
  }
  if (upper === 'CHARSET') {
    if (typeof json.bms.charset !== 'string' && value.length > 0) {
      json.bms.charset = value;
    }
    return true;
  }
  return false;
}

/** Migrate a leftover indexed BMS header (`#EXBPMxx`, `#ARGBxx`, ...) from `metadata.extras`; false when `command` is not one. */
function migrateBMSIndexedExtensionHeader(
  json: BeMusicJSON,
  command: string,
  upper: string,
  value: string,
  idBase: 36 | 62,
): boolean {
  // Be-Music JSON written before `#EXBPMxx` became a `#BPMxx` alias kept it here; a `#BPMxx` definition still wins.
  const exBPMMatch = command.match(/^EXBPM([0-9A-Za-z]{2})$/i);
  if (exBPMMatch) {
    const key = normalizeObjectKey(exBPMMatch[1]!, idBase);
    const parsed = Number.parseFloat(value);
    if (!(key in json.resources.bpm) && Number.isFinite(parsed)) {
      json.resources.bpm[key] = parsed;
    }
    return true;
  }

  const exRankMatch = upper.match(/^EXRANK([0-9A-Z]{2})$/);
  if (exRankMatch) {
    const key = normalizeObjectKey(exRankMatch[1]);
    if (!(key in json.bms.exRank) && value.length > 0) {
      json.bms.exRank[key] = value;
    }
    return true;
  }

  const argbMatch = upper.match(/^ARGB([0-9A-Z]{2})$/);
  if (argbMatch) {
    const key = normalizeObjectKey(argbMatch[1]);
    if (!(key in json.bms.argb) && value.length > 0) {
      json.bms.argb[key] = value;
    }
    return true;
  }

  const songMatch = command.match(/^SONG([0-9A-Za-z]{2})$/i);
  if (songMatch) {
    const key = normalizeObjectKey(songMatch[1]!, idBase);
    if (!(key in json.bms.songText) && value.length > 0) {
      json.bms.songText[key] = value;
    }
    return true;
  }

  const changeOptionMatch = upper.match(/^CHANGEOPTION([0-9A-Z]{2})$/);
  if (changeOptionMatch) {
    const key = normalizeObjectKey(changeOptionMatch[1]);
    if (!(key in json.bms.changeOption) && value.length > 0) {
      json.bms.changeOption[key] = value;
    }
    return true;
  }

  const exWAVMatch = upper.match(/^EXWAV([0-9A-Z]{2})$/);
  if (exWAVMatch) {
    const key = normalizeObjectKey(exWAVMatch[1]);
    if (!(key in json.bms.exWAV) && value.length > 0) {
      json.bms.exWAV[key] = value;
    }
    return true;
  }

  const exBMPMatch = upper.match(/^EXBMP([0-9A-Z]{2})$/);
  if (exBMPMatch) {
    const key = normalizeObjectKey(exBMPMatch[1]);
    if (!(key in json.bms.exBMP) && value.length > 0) {
      json.bms.exBMP[key] = value;
    }
    return true;
  }

  const bgaMatch = upper.match(/^BGA([0-9A-Z]{2})$/);
  if (bgaMatch) {
    const key = normalizeObjectKey(bgaMatch[1]);
    if (!(key in json.bms.bga) && value.length > 0) {
      json.bms.bga[key] = value;
    }
    return true;
  }

  const scrollMatch = upper.match(/^SCROLL([0-9A-Z]{2})$/);
  if (scrollMatch) {
    const key = normalizeObjectKey(scrollMatch[1]);
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (!(key in json.bms.scroll) && typeof parsed === 'number') {
      json.bms.scroll[key] = parsed;
    }
    return true;
  }

  const speedMatch = upper.match(/^SPEED([0-9A-Z]{2})$/);
  if (speedMatch) {
    const key = normalizeObjectKey(speedMatch[1]);
    const parsed = normalizeNumericBMSExtensionValue(value);
    if (!(key in json.bms.speed) && typeof parsed === 'number') {
      json.bms.speed[key] = parsed;
    }
    return true;
  }

  const swBGAMatch = upper.match(/^SWBGA([0-9A-Z]{2})$/);
  if (swBGAMatch) {
    const key = normalizeObjectKey(swBGAMatch[1]);
    if (!(key in json.bms.swBGA) && value.length > 0) {
      json.bms.swBGA[key] = value;
    }
    return true;
  }
  return false;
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

  const volWAV = normalizeNumericBMSExtensionValue(raw.volWAV ?? raw.volWav ?? raw.volwav ?? raw.vol_wav);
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

  const pathWAV = raw.pathWAV ?? raw.pathWav ?? raw.path_wav;
  if (typeof pathWAV === 'string' && pathWAV.length > 0) {
    normalized.pathWAV = pathWAV;
  }

  const baseBPM = normalizeNumericBMSExtensionValue(raw.baseBPM ?? raw.baseBpm ?? raw.base_bpm);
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
  // Spec-faithful per-line list. Falls back to the legacy single string when only `wavCmd` was preserved (older
  // roundtripped JSON), so older fixtures keep round-tripping.
  normalized.wavCmds = normalizeBMSExtensionStringList(raw.wavCmds ?? raw.wav_cmds);
  if (normalized.wavCmds.length === 0 && typeof normalized.wavCmd === 'string') {
    normalized.wavCmds.push(normalized.wavCmd);
  }

  normalized.changeOption = normalizeIndexedBMSExtensionMap(
    raw.changeOption ?? raw.change_option ?? raw.changeoption,
    idBase,
    allowLongKeys,
  );
  normalized.songText = normalizeIndexedBMSExtensionMap(raw.songText ?? raw.song_text, idBase, allowLongKeys);
  normalized.exWAV = normalizeIndexedBMSExtensionMap(
    raw.exWAV ?? raw.exWav ?? raw.ex_wav ?? raw.exwav,
    idBase,
    allowLongKeys,
  );
  const exWAVOverridden = normalizeBMSExtensionStringList(raw.exWAVOverridden)
    .map((key) => normalizeObjectKey(key, idBase))
    .filter((key) => key in normalized.exWAV);
  if (exWAVOverridden.length > 0) normalized.exWAVOverridden = [...new Set(exWAVOverridden)];
  normalized.exBMP = normalizeIndexedBMSExtensionMap(
    raw.exBMP ?? raw.exBmp ?? raw.ex_bmp ?? raw.exbmp,
    idBase,
    allowLongKeys,
  );
  normalized.bga = normalizeIndexedBMSExtensionMap(raw.bga, idBase, allowLongKeys);
  normalized.scroll = normalizeIndexedBMSExtensionNumericMap(raw.scroll, idBase, allowLongKeys);
  normalized.speed = normalizeIndexedBMSExtensionNumericMap(raw.speed, idBase, allowLongKeys);
  normalized.swBGA = normalizeIndexedBMSExtensionMap(
    raw.swBGA ?? raw.swBga ?? raw.sw_bga ?? raw.swbga,
    idBase,
    allowLongKeys,
  );

  const poorBGA = raw.poorBGA ?? raw.poorBga ?? raw.poor_bga;
  if (typeof poorBGA === 'string' && poorBGA.length > 0) {
    normalized.poorBGA = poorBGA;
  }

  const videoFile = raw.videoFile ?? raw.video_file;
  if (typeof videoFile === 'string' && videoFile.length > 0) {
    normalized.videoFile = videoFile;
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
  const normalized = createEmptyJSON('json').preservation;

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
  const normalizedEvents = sortAndNormalizeEvents(rawEvents as Array<BeMusicEvent | Record<string, unknown>>, base)
    .filter(
      (event) =>
        event.measure === measure &&
        normalizeChannel(event.channel) === channel &&
        normalizeObjectKey(event.value, base) !== '00',
    )
    .map((event) => {
      // Optional fields are assigned, not spread, to keep the hidden classes of parsed events.
      const copy: BeMusicEvent = { measure, channel, position: event.position, value: event.value };
      if (event.bmsLineOrder !== undefined) copy.bmsLineOrder = event.bmsLineOrder;
      if (event.bmson) copy.bmson = event.bmson;
      return copy;
    });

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

/** `bms.conditionalBlocks` as written; a block or branch of another shape is left out. */
function normalizeConditionalBlocks(raw: unknown): BeMusicJSON['bms']['conditionalBlocks'] {
  if (!Array.isArray(raw)) return undefined;
  const blocks: NonNullable<BeMusicJSON['bms']['conditionalBlocks']> = [];
  for (const block of raw) {
    if (typeof block !== 'object' || block === null) continue;
    const { measure, branches, measureLengths } = block as Record<string, unknown>;
    if (typeof measure !== 'number' || !Number.isFinite(measure) || measure < 0 || !Array.isArray(branches)) continue;
    const parent = (block as { parent?: { block: number; branch: number } }).parent;
    const owner = parent && Number.isInteger(parent.block) ? blocks[parent.block] : undefined;
    const nested =
      owner && parent && Number.isInteger(parent.branch) && owner.branches[parent.branch] && owner.measure <= measure;
    const lengths = Array.isArray(measureLengths)
      ? measureLengths.flatMap((entry) => {
          if (!entry || typeof entry !== 'object') return [];
          const { branch, index, length, bmsLineOrder } = entry;
          return Number.isInteger(branch) &&
            branch >= 0 &&
            branch < branches.length &&
            Number.isInteger(index) &&
            index >= 0 &&
            index <= 999 &&
            Number.isFinite(length) &&
            length > 0
            ? [{ branch, index, length, ...lineOrderOf(bmsLineOrder) }]
            : [];
        })
      : [];
    blocks.push({
      ...(lengths.length ? { measureLengths: lengths } : {}),
      ...(nested ? { parent: { block: parent.block, branch: parent.branch } } : {}),
      measure,
      branches: branches.flatMap((branch): Array<{ when?: string; default?: true }> => {
        if (typeof branch !== 'object' || branch === null) return [];
        const { when, default: isDefault } = branch as Record<string, unknown>;
        if (isDefault === true) return [{ default: true as const }];
        return typeof when === 'string' ? [{ when }] : [];
      }),
    });
  }
  return blocks.length > 0 ? blocks : undefined;
}
