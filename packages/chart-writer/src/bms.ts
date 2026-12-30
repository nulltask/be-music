import {
  resolveGenericBmsonKeyCount,
  compareLineOrders,
  createBeatResolver,
  isFileOrderChannel,
  isLandmineChannel,
  isPlayableChannel,
  listWAVDeclarations,
  sortEvents,
} from '@be-music/chart-model';
import {
  EXTENSION_HEADER_COMMANDS,
  END_OBJECT_HEADER_COMMANDS,
  listObjectLinesOutsideControlFlow,
  parseBMS,
} from '@be-music/chart-parser/core';
import {
  intToBase36,
  normalizeChannel,
  normalizeObjectKey,
  resolveIdBase,
  type BMSControlFlowObjectEntry,
  type BMSSourceLineEntry,
  type BeMusicEvent,
  type BeMusicJSON,
} from '@be-music/chart-source';
import {
  gcd,
  lcm,
  normalizeFractionNumerator,
  normalizeNonNegativeInt,
  normalizePositiveInt,
} from '@be-music/shared-utils/core';
import { BMS_MINE_SAMPLE_KEY, BMSON_LONG_NOTE_TYPES, LRX_LONG_NOTE_TYPE } from './bmson.ts';
import { areBMSChartsEquivalent, areEventBmsonExtensionsEqual, areObjectsEqual } from './equivalence.ts';
import { reportLosses } from './losses.ts';
import type { BMSStringifyOptions } from './options.ts';
import { applyIntrinsicWAVGainForBMS } from './wav-gain.ts';
import { mergeStopsForBMS, placeNotesForBMS, sourceNoteLength, sourcePulsesPerBeat } from './bms-stacked-objects.ts';
import { convertBmsonBGAToBMS } from './bga-export.ts';
import { createLinePlaces, type LinePlaces } from './bms-line-places.ts';
import type { ChartExportDiagnosticHandler } from './diagnostics.ts';

export function stringifyBMS(json: BeMusicJSON, options: BMSStringifyOptions = {}): string {
  const source = json;
  json = applyIntrinsicWAVGainForBMS(json);
  if (resolveGenericBmsonKeyCount(json.bmson.info.modeHint) !== undefined)
    throw new RangeError('Generic bmson layouts cannot be represented by BMS; export bmson or Be-Music JSON.');
  assertBmsonKeysFitBMS(json);
  const eol = options.eol ?? '\n';
  const maxResolution = options.maxResolution;
  const skipValidation = options.skipPreservationValidation === true;
  const preservedSourceLines =
    maxResolution === undefined ? resolvePreservedBMSSourceLinesForOutput(json, skipValidation) : undefined;
  if (preservedSourceLines) {
    return declareCharset(preservedSourceLines, options.charset).join(eol);
  }
  json = roundStopsForBMSOutput(mergeStopsForBMS(json), options.onDiagnostic);
  const preservedObjectLines =
    maxResolution === undefined ? resolvePreservedObjectLinesForOutput(json, skipValidation) : undefined;
  if (!preservedObjectLines) {
    json = convertChartForBMSOutput(json, options.onDiagnostic);
  }
  const objectRules = resolveObjectLineRules(json);
  const ownLines = renderOwnLines(json, objectRules, maxResolution, preservedObjectLines);
  const lines: string[] = [];

  pushBMSSectionComment(lines, 'METADATA');
  pushMetadataLines(lines, json);
  pushBMSSectionComment(lines, 'EXTENDED HEADER');
  pushBMSExtensionLines(lines, json);
  pushBMSSectionComment(lines, 'RESOURCES');
  pushResourceLines(lines, json, ownLines.sounds);
  pushBMSSectionComment(lines, 'MEASURE LENGTH');
  for (const line of ownLines.measureLengths) lines.push(line);
  pushBMSSectionComment(lines, 'OBJECT DATA');
  for (const line of ownLines.objects) lines.push(line);
  pushBMSSectionComment(lines, 'CONTROL FLOW');
  pushControlFlowLines(lines, json, objectRules, ownLines);

  if (options.onDiagnostic !== undefined) {
    const output = parseBMS(lines.join('\n'), { bmd: json.bms.bmd === true });
    reportLosses({ format: 'BMS', source, output }, options.onDiagnostic);
  }
  return declareCharset(lines, options.charset).join(eol);
}

/** Names the encoding the text is written in on the chart's own `#CHARSET` lines (`BMSStringifyOptions.charset`). */
function declareCharset(lines: string[], charset: string | undefined): string[] {
  if (charset === undefined) return lines;
  return lines.map((line) => (/^#CHARSET(?:\s|$)/i.test(line) ? `#CHARSET ${charset}` : line));
}

/** BMS object IDs are exactly two characters; truncating bmson keys would alias unrelated resources. */
function assertBmsonKeysFitBMS(json: BeMusicJSON): void {
  if (json.sourceFormat !== 'bmson') {
    return;
  }
  const fail = (key: string): never => {
    throw new RangeError(
      `Cannot export bmson resource key "${key}" to two-character BMS IDs. Keep bmson or Be-Music JSON, or reduce and remap resources before exporting BMS.`,
    );
  };
  for (const table of [
    json.resources.wav,
    json.resources.bmp,
    json.resources.bpm,
    json.resources.stop,
    json.resources.text,
    json.resources.exRank,
    json.bms.argb,
    json.bms.changeOption,
    json.bms.songText,
    json.bms.exWAV,
    json.bms.exBMP,
    json.bms.bga,
    json.resources.scroll,
    json.resources.speed,
    json.bms.swBGA,
  ]) {
    for (const key of Object.keys(table)) {
      if (key.length > 2) {
        fail(key);
      }
    }
  }
  for (const event of json.events) {
    if (event.value.length > 2) {
      fail(event.value);
    }
  }
}

function resolvePreservedBMSSourceLinesForOutput(json: BeMusicJSON, skipValidation: boolean): string[] | undefined {
  const sourceLines = json.preservation.bms.sourceLines;
  if (!Array.isArray(sourceLines) || sourceLines.length === 0) {
    return undefined;
  }

  const lines = renderPreservedBMSSourceLines(sourceLines, resolveObjectLineRules(json));
  if (lines.length === 0) {
    return undefined;
  }
  // `skipValidation` halves stringify time on large charts (the re-parse below dominates), but trusts the caller to
  // have left the JSON untouched between parse and stringify. See `BMSStringifyOptions.skipPreservationValidation`.
  if (skipValidation) {
    return lines;
  }
  return doPreservedBMSSourceLinesMatchChart(json, lines) ? lines : undefined;
}

function renderPreservedBMSSourceLines(sourceLines: BMSSourceLineEntry[], rules: ObjectLineRules): string[] {
  const lines: string[] = [];
  for (const entry of sourceLines) {
    if (entry.kind === 'directive') {
      lines.push(entry.value ? `#${entry.command} ${entry.value}` : `#${entry.command}`);
      continue;
    }
    if (entry.kind === 'header') {
      // Use the case-preserved `commandRaw` when present so e.g. `#WAV0a` survives the round-trip on a `#BASE 62`
      // chart.
      const commandText = entry.commandRaw ?? entry.command;
      lines.push(entry.value.length > 0 ? `#${commandText} ${entry.value}` : `#${commandText}`);
      continue;
    }
    if (typeof entry.measureLength === 'number' && entry.measureLength > 0) {
      lines.push(`#${toMeasure(entry.measure)}${normalizeChannel(entry.channel)}:${formatNumber(entry.measureLength)}`);
      continue;
    }
    lines.push(...serializeBMSObjectLineEvents(entry.measure, entry.channel, entry.events, rules));
  }
  return lines;
}

function doPreservedBMSSourceLinesMatchChart(json: BeMusicJSON, lines: string[]): boolean {
  // A `.bmd` chart's lines only read back alike under the `.bmd` rules (base 62 without `#BASE 62`).
  const reparsed = parseBMS(lines.join('\n'), { bmd: json.bms.bmd === true });
  return areBMSChartsEquivalent(json, reparsed);
}

function pushMetadataLines(lines: string[], json: BeMusicJSON): void {
  lines.push(`#TITLE ${json.metadata.title ?? ''}`);
  if (json.metadata.subtitle) {
    lines.push(`#SUBTITLE ${json.metadata.subtitle}`);
  }
  lines.push(`#ARTIST ${json.metadata.artist ?? ''}`);
  if (json.metadata.genre) {
    lines.push(`#GENRE ${json.metadata.genre}`);
  }
  lines.push(`#BPM ${formatNumber(json.metadata.bpm)}`);
  if (typeof json.metadata.playLevel === 'number') {
    lines.push(`#PLAYLEVEL ${formatNumber(json.metadata.playLevel)}`);
  } else if (typeof json.metadata.playLevel === 'string' && json.metadata.playLevel.length > 0) {
    lines.push(`#PLAYLEVEL ${json.metadata.playLevel}`);
  }
  const { rank, total } = json.metadata;
  if (rank?.unit === 'index') lines.push(`#RANK ${formatNumber(rank.value)}`);
  if (total?.unit === 'absolute') lines.push(`#TOTAL ${formatNumber(total.value)}`);
  if (typeof json.metadata.difficulty === 'number') {
    lines.push(`#DIFFICULTY ${formatNumber(json.metadata.difficulty)}`);
  }
  if (json.metadata.comment) {
    lines.push(`#COMMENT ${json.metadata.comment}`);
  }
  if (json.metadata.stageFile) {
    lines.push(`#STAGEFILE ${json.metadata.stageFile}`);
  }
  if (json.metadata.backBMP) {
    lines.push(`#BACKBMP ${json.metadata.backBMP}`);
  }
  if (json.metadata.banner) {
    lines.push(`#BANNER ${json.metadata.banner}`);
  }

  const extras = Object.entries(json.metadata.extras ?? {})
    .filter(([command]) => !isDedicatedBMSExtensionCommand(command))
    .sort(([left], [right]) => left.localeCompare(right));
  for (const [command, value] of extras) {
    lines.push(`#${command} ${value}`);
  }
}

function pushBMSExtensionLines(lines: string[], json: BeMusicJSON): void {
  const base = resolveJSONBase(json);
  // `#BASE 62` opts the whole chart into the beatoraja base-62 ID extension, which affects every subsequent
  // indexed-header / channel-stream token's case-sensitivity. Emit it FIRST so it takes effect before any `#WAVxx` /
  // `#BMPxx` etc. lines below.
  if (base === 62) {
    lines.push('#BASE 62');
  }
  if (json.metadata.preview) lines.push(`#PREVIEW ${json.metadata.preview}`);
  if (typeof json.bms.player === 'number') {
    lines.push(`#PLAYER ${formatNumber(json.bms.player)}`);
  }
  if (json.bms.keyMode === 4 || json.bms.keyMode === 6 || json.bms.keyMode === 8) {
    lines.push(`#${json.bms.keyMode}K`);
  }
  if (typeof json.bms.pathWAV === 'string' && json.bms.pathWAV.length > 0) {
    lines.push(`#PATH_WAV ${json.bms.pathWAV}`);
  }
  if (typeof json.bms.baseBPM === 'number') {
    lines.push(`#BASEBPM ${formatNumber(json.bms.baseBPM)}`);
  }

  for (const stp of json.bms.stp ?? []) {
    if (typeof stp === 'string' && stp.length > 0) {
      lines.push(`#STP ${stp}`);
    }
  }

  const optionDeclarations = json.bms.optionHeadersInControlFlow ? [] : (json.bms.options ?? []);
  for (const option of optionDeclarations) {
    if (option.length > 0) lines.push(`#OPTION ${option}`);
  }
  pushIndexedStringLines(lines, 'CHANGEOPTION', json.bms.changeOption, base);

  for (const wavCmd of json.bms.wavCmds) {
    if (wavCmd.length > 0) lines.push(`#WAVCMD ${wavCmd}`);
  }

  if (typeof json.bms.lnType === 'number') {
    lines.push(`#LNTYPE ${formatNumber(json.bms.lnType)}`);
  }
  if (typeof json.metadata.lnMode === 'number') {
    lines.push(`#LNMODE ${formatNumber(json.metadata.lnMode)}`);
  }
  if ((json.bms.lnObjs?.length ?? 0) > 0) {
    for (const lnObj of json.bms.lnObjs ?? []) {
      if (typeof lnObj === 'string' && lnObj.length > 0) {
        lines.push(`#LNOBJ ${normalizeObjectKey(lnObj, base)}`);
      }
    }
  }
  if (typeof json.bms.volWAV === 'number') {
    lines.push(`#VOLWAV ${formatNumber(json.bms.volWAV)}`);
  }
  if (typeof json.bms.defExRank === 'number') {
    lines.push(`#DEFEXRANK ${formatNumber(json.bms.defExRank)}`);
  }

  pushIndexedStringLines(lines, 'EXRANK', json.resources.exRank, base);
  pushIndexedStringLines(lines, 'ARGB', json.bms.argb, base);
  // #WAV and #EXWAV share a slot and the later line wins (#1197): an EXWAV goes here, before the #WAV lines, only when
  // no #WAV of its slot is written or a later #WAV redefines it; the rest follow the #WAV lines.
  pushIndexedStringLines(lines, 'EXWAV', splitExWAVByWAVOrder(json).beforeWAV, base);
  pushIndexedStringLines(lines, 'EXBMP', json.bms.exBMP, base);
  pushIndexedStringLines(lines, 'BGA', json.bms.bga, base);
  pushIndexedNumberLines(lines, 'SCROLL', json.resources.scroll, base);
  pushIndexedNumberLines(lines, 'SPEED', json.resources.speed, base);
  if (typeof json.bms.poorBGA === 'string' && json.bms.poorBGA.length > 0) {
    lines.push(`#POORBGA ${json.bms.poorBGA}`);
  }
  pushIndexedStringLines(lines, 'SWBGA', json.bms.swBGA, base);

  if (typeof json.bms.videoFile === 'string' && json.bms.videoFile.length > 0) {
    lines.push(`#VIDEOFILE ${json.bms.videoFile}`);
  }
  if (typeof json.bms.videoFPS === 'number') {
    lines.push(`#VIDEOf/s ${formatNumber(json.bms.videoFPS)}`);
  }
  if (typeof json.bms.videoDelay === 'number') {
    lines.push(`#VIDEODLY ${formatNumber(json.bms.videoDelay)}`);
  }
  if (typeof json.bms.videoColors === 'number') {
    lines.push(`#VIDEOCOLORS ${formatNumber(json.bms.videoColors)}`);
  }
  if (typeof json.bms.movie === 'string' && json.bms.movie.length > 0) {
    lines.push(`#MOVIE ${json.bms.movie}`);
  }
  if (typeof json.bms.charFile === 'string' && json.bms.charFile.length > 0) {
    lines.push(`#CHARFILE ${json.bms.charFile}`);
  }
  if (typeof json.bms.midiFile === 'string' && json.bms.midiFile.length > 0) {
    lines.push(`#MIDIFILE ${json.bms.midiFile}`);
  }
  if (typeof json.bms.materials === 'string' && json.bms.materials.length > 0) {
    lines.push(`#MATERIALS ${json.bms.materials}`);
  }
  if (typeof json.bms.divideProp === 'string' && json.bms.divideProp.length > 0) {
    lines.push(`#DIVIDEPROP ${json.bms.divideProp}`);
  }
  if (typeof json.bms.charset === 'string' && json.bms.charset.length > 0) {
    lines.push(`#CHARSET ${json.bms.charset}`);
  }
  pushExtensionHeaderLines(lines, json, base);
}

/** KaleidBeat's own headers, last among the extension headers: the `#LNOBJ` variants, then the single-value ones. */
function pushExtensionHeaderLines(lines: string[], json: BeMusicJSON, base: 36 | 62): void {
  const extensions = json.bms;
  for (const [command, field] of END_OBJECT_HEADER_COMMANDS) {
    for (const id of extensions[field] ?? []) {
      if (id.length > 0) lines.push(`#${command} ${normalizeObjectKey(id, base)}`);
    }
  }
  for (const [command, field] of EXTENSION_HEADER_COMMANDS) {
    const value = extensions[field];
    if (typeof value === 'string' && value.length > 0) lines.push(`#${command} ${value}`);
  }
}

function pushResourceLines(lines: string[], json: BeMusicJSON, sounds: readonly string[]): void {
  const base = resolveJSONBase(json);
  for (const line of sounds) lines.push(line);
  pushIndexedStringLines(lines, 'BMP', json.resources.bmp, base);
  pushIndexedNumberLines(lines, 'BPM', json.resources.bpm, base);
  pushIndexedNumberLines(lines, 'STOP', json.resources.stop, base);
  pushIndexedStringLines(lines, 'TEXT', json.resources.text, base);
  // pomu's obsolete name for `#TEXTxx`, written back as the chart had it.
  pushIndexedStringLines(lines, 'SONG', json.bms.songText, base);
}

function resolveJSONBase(json: BeMusicJSON): 36 | 62 {
  return json.idBase === 62 ? 62 : 36;
}

/** The `#EXWAVxx` declarations written before the `#WAVxx` lines and after them, so the file order keeps who wins. */
function splitExWAVByWAVOrder(json: BeMusicJSON): {
  beforeWAV: Record<string, string>;
  afterWAV: Record<string, string>;
} {
  const beforeWAV: Record<string, string> = {};
  const afterWAV: Record<string, string> = {};
  const redefined = new Set(json.bms.exWAVOverridden);
  for (const [key, value] of Object.entries(json.bms.exWAV)) {
    const wav = json.resources.wav[key];
    const exWAVWins = wav !== undefined && wav.length > 0 && !redefined.has(key);
    (exWAVWins ? afterWAV : beforeWAV)[key] = value;
  }
  return { beforeWAV, afterWAV };
}

function pushIndexedStringLines(
  lines: string[],
  command: string,
  values: Record<string, string> | undefined,
  base: 36 | 62 = 36,
): void {
  const entries = Object.entries(values ?? {}).sort(([left], [right]) => left.localeCompare(right));
  for (const [key, value] of entries) {
    if (value.length > 0) {
      lines.push(`#${command}${normalizeObjectKey(key, base)} ${value}`);
    }
  }
}

function pushIndexedNumberLines(
  lines: string[],
  command: string,
  values: Record<string, number> | undefined,
  base: 36 | 62 = 36,
): void {
  const entries = Object.entries(values ?? {}).sort(([left], [right]) => left.localeCompare(right));
  for (const [key, value] of entries) {
    if (Number.isFinite(value)) {
      lines.push(`#${command}${normalizeObjectKey(key, base)} ${formatNumber(value)}`);
    }
  }
}

/**
 * Renders the `#WAVxx` lines, and the `#EXWAVxx` lines that win over them, through `sectionAt`, which gives the section
 * of a place among the branches. Returns the place of the last line of each id.
 */
function renderSoundLines(
  json: BeMusicJSON,
  places: LinePlaces,
  sectionAt: (place: number) => string[],
): ReadonlyMap<string, number> {
  const placeOfId = new Map<string, number>();
  const base = resolveJSONBase(json);
  const { afterWAV } = splitExWAVByWAVOrder(json);
  const inIdOrder =
    json.bms.wavLines === undefined &&
    !json.bms.controlFlow.some((entry) => entry.kind === 'header' && entry.wavLinesAbove !== undefined);
  if (inIdOrder) {
    pushIndexedStringLines(sectionAt(0), 'WAV', json.resources.wav, base);
    pushIndexedStringLines(sectionAt(0), 'EXWAV', afterWAV, base);
    return placeOfId;
  }
  for (const [index, { id, path }] of listWAVDeclarations(json).entries()) {
    const place = places.ofWAVLine(index);
    placeOfId.set(id, place);
    sectionAt(place).push(`#WAV${id} ${path}`);
  }
  for (const [id, value] of Object.entries(afterWAV).sort(([left], [right]) => left.localeCompare(right)))
    pushIndexedStringLines(sectionAt(placeOfId.get(id) ?? 0), 'EXWAV', { [id]: value }, base);
  return placeOfId;
}

/** The lines outside control flow that have a place among the branches, by where they go. */
interface OwnLines {
  readonly sounds: string[];
  /** The place of the last `#WAVxx` line of an id, where one can be below a branch. */
  readonly soundPlaces: ReadonlyMap<string, number>;
  readonly measureLengths: string[];
  readonly objects: string[];
  /** The lines that only keep what they do below a branch, by their place among the entries of `bms.controlFlow`. */
  readonly belowBranches: ReadonlyMap<number, readonly string[]>;
}

/**
 * Renders the sounds, measure lengths and objects outside control flow, the last two from the lines they were read from
 * where those are kept.
 */
function renderOwnLines(
  json: BeMusicJSON,
  rules: ObjectLineRules,
  maxResolution?: number,
  preservedObjectLines?: readonly BMSControlFlowObjectEntry[],
): OwnLines {
  const places = createLinePlaces(json);
  const sounds: string[] = [];
  const measureLengths: string[] = [];
  const objects: string[] = [];
  const belowBranches = new Map<number, string[]>();
  const sectionAt = (place: number, above: string[]): string[] => {
    if (place === 0) return above;
    let section = belowBranches.get(place);
    if (section === undefined) belowBranches.set(place, (section = []));
    return section;
  };
  const pushMeasureLength = (measure: number, length: number, place: number): void => {
    sectionAt(place, measureLengths).push(`#${toMeasure(measure)}02:${formatNumber(length)}`);
  };

  const soundPlaces = renderSoundLines(json, places, (place) => sectionAt(place, sounds));
  if (preservedObjectLines) {
    for (const { measure, channel, events, measureLength, bmsLineOrder } of preservedObjectLines) {
      if (typeof measureLength === 'number' && measureLength > 0) {
        pushMeasureLength(measure, measureLength, places.ofObjectLine({ measure, channel, bmsLineOrder }));
      }
      if (events.length === 0) continue;
      // The objects of a line share its order.
      const place = places.ofObjectLine({ measure, channel, bmsLineOrder: events[0]!.bmsLineOrder });
      sectionAt(place, objects).push(...serializeBMSObjectLineEvents(measure, channel, events, rules));
    }
    return { sounds, soundPlaces, measureLengths, objects, belowBranches };
  }

  for (const { index, length, bmsLineOrder } of [...json.measures].sort((left, right) => left.index - right.index)) {
    const place = places.ofObjectLine({ measure: index, channel: '02', bmsLineOrder });
    // A length of 1 is what a measure has anyway, unless a branch above gives it another.
    if (length > 0 && (place > 0 || Math.abs(length - 1) > 1e-9)) pushMeasureLength(index, length, place);
  }
  for (const group of groupEvents(sortEvents(json.events), rules, places)) {
    sectionAt(group.place, objects).push(...renderObjectLines(group, rules, maxResolution));
  }
  return { sounds, soundPlaces, measureLengths, objects, belowBranches };
}

/** What the object lines of a chart depend on besides the objects. */
interface ObjectLineRules {
  readonly base: 36 | 62;
  /**
   * Whether the `5x` / `6x` lines keep the number of cells they were written with. `#LNTYPE 2` counts it: a long note runs
   * on to the end of its last cell, and only through the next cell of the same division. A chart without `#LNTYPE`, which
   * the player may read as type 2, and one that sets it in a branch keep it as well.
   */
  readonly keepLongNoteGrid: boolean;
  /** KaleidBeat's end objects, whose end sound is the ordinary object at the same place on another line. */
  readonly endSoundObjects: ReadonlySet<string>;
}

function resolveObjectLineRules(json: BeMusicJSON): ObjectLineRules {
  const base = resolveJSONBase(json);
  return {
    base,
    keepLongNoteGrid:
      json.bms.lnType !== 1 ||
      json.bms.controlFlow.some((entry) => entry.kind === 'header' && entry.command.toUpperCase() === 'LNTYPE'),
    endSoundObjects: new Set(
      END_OBJECT_HEADER_COMMANDS.flatMap(([, field]) => json.bms[field] ?? []).map((id) =>
        normalizeObjectKey(id, base),
      ),
    ),
  };
}

/**
 * The lines of one measure and channel. Objects on one cell take a line each, in file order, so every one of them reads
 * back. Where only the last of them counts, only that one is written: on a playable lane, and of BPM, STOP, SCROLL and
 * SPEED objects without a known order. Those that have one stay, as a negative BPM reverses the chart even where a later
 * line replaces it.
 */
function renderObjectLines(group: GroupedEventLine, rules: ObjectLineRules, maxResolution?: number): string[] {
  const { measure, channel, events, cells } = group;
  const resolution = chooseResolution(events, maxResolution, cells);
  const stacks = new Map<number, BeMusicEvent[]>();
  for (const event of events) {
    if (event.value === '00') continue;
    const index = resolveCellIndex(event, resolution);
    const stack = stacks.get(index);
    if (stack === undefined) stacks.set(index, [event]);
    else stack.push(event);
  }
  const isLane = channel[0] === '1' || channel[0] === '2';
  const isTiming = isFileOrderChannel(channel);
  const layers: BeMusicEvent[][] = [];
  for (const stack of stacks.values()) {
    if (stack.length > 1) stack.sort((left, right) => compareLineOrders(left, right, channel));
    const lastCounts =
      (isLane && !stack.some(({ value }) => rules.endSoundObjects.has(value))) ||
      (isTiming && stack.every(({ bmsLineOrder }) => bmsLineOrder === undefined));
    const written = lastCounts ? stack.slice(-1) : stack;
    written.forEach((event, depth) => (layers[depth] ??= []).push(event));
  }
  const prefix = `#${toMeasure(measure)}${channel}:`;
  if (layers.length === 0) return [`${prefix}${'00'.repeat(resolution)}`];
  return layers.map((layer) => {
    const length = layers.length === 1 ? resolution : chooseResolution(layer, maxResolution, cells);
    const line = emptyCells(length);
    for (const event of layer) line[resolveCellIndex(event, length)] = event.value;
    return `${prefix}${line.join('')}`;
  });
}

/** The cells of a line without objects. */
function emptyCells(length: number): string[] {
  const cells: string[] = [];
  for (let index = 0; index < length; index += 1) cells.push('00');
  return cells;
}

function resolveCellIndex(event: BeMusicEvent, resolution: number): number {
  const { numerator, denominator } = resolveEventFraction(event);
  return Math.min(resolution - 1, Math.max(0, Math.round((numerator * resolution) / denominator)));
}

function resolvePreservedObjectLinesForOutput(
  json: BeMusicJSON,
  skipValidation: boolean,
): BMSControlFlowObjectEntry[] | undefined {
  const objectLines = listObjectLinesOutsideControlFlow(json.preservation.bms.sourceLines);
  if (objectLines.length === 0) {
    return undefined;
  }
  if (skipValidation) {
    return objectLines;
  }
  return doPreservedObjectLinesMatchChart(json, objectLines) ? objectLines : undefined;
}

function doPreservedObjectLinesMatchChart(json: BeMusicJSON, objectLines: BMSControlFlowObjectEntry[]): boolean {
  const flattenedEvents: BeMusicEvent[] = [];
  const preservedMeasureLengths = new Map<number, number>();
  // Compare values under the chart's authored radix so a base-62 chart's lowercase IDs aren't folded to uppercase
  // before the event comparison below — that would falsely trigger a mismatch and force the stringifier to regenerate
  // object lines even when the preserved entries are still consistent.
  const idBase = resolveIdBase(json);

  for (const objectLine of objectLines) {
    if (typeof objectLine.measureLength === 'number' && objectLine.measureLength > 0) {
      preservedMeasureLengths.set(Math.max(0, Math.floor(objectLine.measure)), objectLine.measureLength);
    }
    for (const event of objectLine.events) {
      if (normalizeObjectKey(event.value, idBase) === '00') {
        continue;
      }
      flattenedEvents.push({
        measure: Math.max(0, Math.floor(objectLine.measure)),
        channel: normalizeChannel(objectLine.channel),
        position: event.position,
        value: normalizeObjectKey(event.value, idBase),
        ...(event.bmson ? { bmson: event.bmson } : {}),
      });
    }
  }

  const sortedFlattenedEvents = sortEvents(flattenedEvents);
  const sortedCurrentEvents = sortEvents(json.events);
  if (sortedFlattenedEvents.length !== sortedCurrentEvents.length) {
    return false;
  }
  for (let index = 0; index < sortedCurrentEvents.length; index += 1) {
    if (!areObjectsEqual(sortedFlattenedEvents[index]!, sortedCurrentEvents[index]!)) {
      return false;
    }
    if (!areEventBmsonExtensionsEqual(sortedFlattenedEvents[index]!.bmson, sortedCurrentEvents[index]!.bmson)) {
      return false;
    }
  }

  const currentMeasureLengths = new Map<number, number>();
  for (const measure of json.measures) {
    currentMeasureLengths.set(Math.max(0, Math.floor(measure.index)), measure.length);
  }
  if (preservedMeasureLengths.size !== currentMeasureLengths.size) {
    return false;
  }
  for (const [measure, length] of preservedMeasureLengths) {
    if (currentMeasureLengths.get(measure) !== length) {
      return false;
    }
  }

  return true;
}

/** Writes the lines of the branches, with `ownLines` at their places between them. */
function pushControlFlowLines(
  lines: string[],
  json: BeMusicJSON,
  rules: ObjectLineRules,
  { belowBranches, soundPlaces }: OwnLines,
): void {
  const pushOwnLines = (place: number): void => {
    for (const line of belowBranches.get(place) ?? []) lines.push(line);
  };
  for (const [index, entry] of json.bms.controlFlow.entries()) {
    pushOwnLines(index);
    if (entry.kind === 'directive') {
      lines.push(entry.value ? `#${entry.command} ${entry.value}` : `#${entry.command}`);
      continue;
    }
    if (entry.kind === 'header') {
      // A branch line that a later line outside overrides would win again on re-parse where that one is written above it,
      // as all headers but `#WAVxx` are. It never takes effect, so it is left out. An overridden `#WAVxx` line stays where
      // it can, as LR2 groups the sounds by it.
      const isOverriddenBelow =
        entry.wavLinesAbove !== undefined && (soundPlaces.get(entry.command.slice('WAV'.length)) ?? 0) > index;
      if (entry.overriddenByLaterHeader === true && !isOverriddenBelow) continue;
      // Use the case-preserved `commandRaw` when present so e.g. `#WAV0a` survives the round-trip on a `#BASE 62`
      // chart.
      const commandText = entry.commandRaw ?? entry.command;
      lines.push(entry.value.length > 0 ? `#${commandText} ${entry.value}` : `#${commandText}`);
      continue;
    }
    if (typeof entry.measureLength === 'number' && entry.measureLength > 0) {
      lines.push(`#${toMeasure(entry.measure)}${normalizeChannel(entry.channel)}:${formatNumber(entry.measureLength)}`);
      continue;
    }
    lines.push(...serializeBMSObjectLineEvents(entry.measure, entry.channel, entry.events, rules));
  }
  pushOwnLines(json.bms.controlFlow.length);
}

function pushBMSSectionComment(lines: string[], section: string): void {
  if (lines.length > 0 && lines[lines.length - 1] !== '') {
    lines.push('');
  }
  lines.push(`*---------------------- ${section} FIELD`);
  lines.push('');
}

/** The lines of a kept object line or a branch's: one, unless the chart was edited to stack objects on it. */
function serializeBMSObjectLineEvents(
  measure: number,
  channel: string,
  events: BeMusicEvent[],
  rules: ObjectLineRules,
): string[] {
  const normalizedChannel = normalizeChannel(channel);
  const lineEvents = events.filter(
    (event) =>
      event.measure === measure &&
      normalizeChannel(event.channel) === normalizedChannel &&
      normalizeObjectKey(event.value, rules.base) !== '00',
  );
  if (lineEvents.length === 0) return [];
  const line = renderUnstackedLine(measure, normalizedChannel, lineEvents, rules);
  if (line !== undefined) return [line];
  return groupEvents(sortEvents(lineEvents), rules).flatMap((group) => renderObjectLines(group, rules));
}

/**
 * The line `renderObjectLines` makes of objects each on a cell of its own, as those of a line that was read are.
 * `undefined` when two share a cell or were written on grids that need a line each.
 */
function renderUnstackedLine(
  measure: number,
  channel: string,
  events: readonly BeMusicEvent[],
  rules: ObjectLineRules,
): string | undefined {
  const grid = keptGrid(events[0]!, channel, rules);
  for (const event of events) if (keptGrid(event, channel, rules) !== grid) return undefined;
  const resolution = chooseResolution(events, undefined, grid);
  const cells = emptyCells(resolution);
  for (const event of events) {
    const index = resolveCellIndex(event, resolution);
    if (cells[index] !== '00') return undefined;
    cells[index] = normalizeObjectKey(event.value, rules.base);
  }
  return `#${toMeasure(Math.floor(measure))}${channel}:${cells.join('')}`;
}

/** The number of cells of the line an object was written on, where the output keeps it. */
function keptGrid(
  event: BeMusicEvent,
  channel: string,
  { keepLongNoteGrid }: Pick<ObjectLineRules, 'keepLongNoteGrid'>,
): number | undefined {
  return keepLongNoteGrid && (channel[0] === '5' || channel[0] === '6')
    ? normalizePositiveInt(event.position[1], 1)
    : undefined;
}

interface GroupedEventLine {
  measure: number;
  channel: string;
  events: BeMusicEvent[];
  /** The number of cells of the source line, where the output keeps it (`ObjectLineRules.keepLongNoteGrid`). */
  cells?: number;
  /** Where the lines go among the branches ({@link LinePlaces}). */
  place: number;
}

function groupEvents(events: BeMusicEvent[], rules: ObjectLineRules, places?: LinePlaces): GroupedEventLine[] {
  const groupedByMeasure = new Map<number, Map<string, GroupedEventLine>>();
  for (const event of events) {
    const measure = Math.max(0, Math.floor(event.measure));
    const channel = normalizeChannel(event.channel);
    const { numerator, denominator } = resolveEventFraction(event);
    const cells = keptGrid(event, channel, rules);
    const groupedByChannel = groupedByMeasure.get(measure) ?? new Map<string, GroupedEventLine>();
    if (!groupedByMeasure.has(measure)) {
      groupedByMeasure.set(measure, groupedByChannel);
    }
    const place = places?.ofObjectLine({ measure, channel, bmsLineOrder: event.bmsLineOrder }) ?? 0;
    const key = `${channel}/${cells ?? ''}/${place}`;
    let group = groupedByChannel.get(key);
    if (group === undefined) {
      group = { measure, channel, events: [], place, ...(cells === undefined ? {} : { cells }) };
      groupedByChannel.set(key, group);
    }
    group.events.push({
      measure,
      channel,
      position: [numerator, denominator],
      value: normalizeObjectKey(event.value, rules.base),
      ...(event.bmsLineOrder !== undefined ? { bmsLineOrder: event.bmsLineOrder } : {}),
    });
  }
  return [...groupedByMeasure.values()].flatMap((groupedByChannel) => [...groupedByChannel.values()]);
}

function chooseResolution(events: readonly BeMusicEvent[], maxResolution?: number, cells = 1): number {
  let resolution = cells;
  if (typeof maxResolution === 'number' && resolution >= maxResolution) {
    return maxResolution;
  }
  for (const event of events) {
    const { denominator } = resolveEventFraction(event);
    resolution = lcm(resolution, denominator);
    if (typeof maxResolution === 'number' && resolution >= maxResolution) {
      return maxResolution;
    }
  }
  return Math.max(1, resolution);
}

function resolveEventFraction(event: BeMusicEvent): { numerator: number; denominator: number } {
  const denominator = normalizePositiveInt(event.position[1], 1);
  const numerator = normalizeFractionNumerator(event.position[0], denominator, 0);
  return reduceFraction(numerator, denominator);
}

function reduceFraction(numerator: number, denominator: number): { numerator: number; denominator: number } {
  if (numerator <= 0) {
    return { numerator: 0, denominator: 1 };
  }
  const divisor = gcd(numerator, denominator);
  return {
    numerator: Math.floor(numerator / divisor),
    denominator: Math.floor(denominator / divisor),
  };
}

/** The three digits of a measure in a line. A later measure has none; cutting it to three would move it to the start. */
function toMeasure(measure: number): string {
  const digits = normalizeNonNegativeInt(measure).toString(10).padStart(3, '0');
  if (digits.length > 3)
    throw new RangeError(
      `Cannot export measure ${digits} to BMS, which has measures 000 to 999. Keep bmson or Be-Music JSON, or shorten the chart before exporting BMS.`,
    );
  return digits;
}

/** `value` in the fewest decimals that read back as the same number, without an exponent. */
function formatNumber(value: number): string {
  const text = String(value);
  const match = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (match === null) return text;
  const [, sign, first, rest = '', exponentText] = match;
  const exponent = Number(exponentText);
  return exponent < 0
    ? `${sign}0.${'0'.repeat(-exponent - 1)}${first}${rest}`
    : `${sign}${`${first}${rest}`.padEnd(exponent + 1, '0')}`;
}

const EXTENSION_DEDICATED_COMMANDS: ReadonlySet<string> = new Set(
  [...END_OBJECT_HEADER_COMMANDS, ...EXTENSION_HEADER_COMMANDS].map(([command]) => command),
);

function isDedicatedBMSExtensionCommand(command: string): boolean {
  const upper = command.toUpperCase();
  if (EXTENSION_DEDICATED_COMMANDS.has(upper)) return true;
  if (
    upper === 'PREVIEW' ||
    upper === 'LNTYPE' ||
    upper === 'LNMODE' ||
    upper === 'LNOBJ' ||
    upper === 'VOLWAV' ||
    upper === 'DEFEXRANK' ||
    upper === 'PLAYER' ||
    upper === '8K' ||
    upper === '4K' ||
    upper === '6K' ||
    upper === 'PATH_WAV' ||
    upper === 'BASEBPM' ||
    upper === 'STP' ||
    upper === 'OPTION' ||
    upper === 'WAVCMD' ||
    upper === 'POORBGA' ||
    upper === 'VIDEOFILE' ||
    upper === 'VIDEOF/S' ||
    upper === 'VIDEODLY' ||
    upper === 'VIDEOCOLORS' ||
    upper === 'MOVIE' ||
    upper === 'CHARFILE' ||
    upper === 'MIDIFILE' ||
    upper === 'MATERIALS' ||
    upper === 'DIVIDEPROP' ||
    upper === 'CHARSET'
  ) {
    return true;
  }
  if (/^EXRANK[0-9A-Z]{2}$/.test(upper) || /^ARGB[0-9A-Z]{2}$/.test(upper)) {
    return true;
  }
  if (
    /^CHANGEOPTION[0-9A-Z]{2}$/.test(upper) ||
    /^EXWAV[0-9A-Z]{2}$/.test(upper) ||
    /^EXBMP[0-9A-Z]{2}$/.test(upper) ||
    /^BGA[0-9A-Z]{2}$/.test(upper) ||
    /^SCROLL[0-9A-Z]{2}$/.test(upper) ||
    /^SPEED[0-9A-Z]{2}$/.test(upper) ||
    /^SWBGA[0-9A-Z]{2}$/.test(upper)
  ) {
    return true;
  }
  return false;
}

/** The largest damage a two-character base-36 mine value (`ZZ`) can carry. */
const MAX_BMS_MINE_DAMAGE = 36 * 36 - 1;

/**
 * `#STOPxx` is a whole number of 1/192 measures. A STOP whose length is no such number (one of a bmson or LRX chart, or
 * one set in Be-Music JSON) gets the nearest, at least 1, and is reported: every later note moves by the difference.
 */
function roundStopsForBMSOutput(json: BeMusicJSON, report?: ChartExportDiagnosticHandler): BeMusicJSON {
  const rounded = new Map<string, number>();
  for (const [key, units] of Object.entries(json.resources.stop)) {
    if (Number.isFinite(units) && !Number.isInteger(units)) {
      rounded.set(key, units > 0 ? Math.max(1, Math.round(units)) : Math.round(units));
    }
  }
  if (rounded.size === 0) return json;
  const base = resolveIdBase(json);
  const isRounded = (event: BeMusicEvent): boolean =>
    normalizeChannel(event.channel) === '09' && rounded.has(normalizeObjectKey(event.value, base));
  let stops = json.events.filter(isRounded).length;
  for (const entry of json.bms.controlFlow) if (entry.kind === 'object') stops += entry.events.filter(isRounded).length;
  if (stops > 0)
    report?.({
      code: 'stop',
      message: `${stops} STOP(s) (channel 09) have a length that is not a whole number of 1/192 measures, which BMS #STOP cannot hold: each was rounded to the nearest (at least 1), so the notes after it move by the difference.`,
    });
  return {
    ...json,
    resources: { ...json.resources, stop: { ...json.resources.stop, ...Object.fromEntries(rounded) } },
  };
}

/**
 * Rewrites the parts of a chart that BMS spells differently before the canonical BMS output — a no-op for an ordinary
 * BMS chart. Mainly for a bmson-sourced chart:
 *
 * - A long note (`bmson.l > 0` on `1x` / `2x`) becomes a `#LNTYPE 1` pair on `5x` / `6x`: a start and an end object
 *   carrying the note's own WAV. Unlike `#LNOBJ`, this needs no shared end-object slot, keeps every long note on an
 *   explicit channel of its own, and pairs only with itself, so a short note just before an end can never be taken
 *   for its start. `#LNTYPE 1` is written when the chart has no `#LNTYPE`. An LRX long note is written the same way.
 * - Notes that share a lane and time, and long notes that overlap, become what a BMS lane can hold (`placeNotesForBMS`).
 * - `#LNMODE` comes from the long notes' type (`t`, else `info.ln_type`) when they all agree, else from `info.ln_type`;
 *   per-note types that disagree with it cannot be written in BMS and are lost. An LRX long note is a CN.
 * - A mine's object value becomes its damage in base 36 (`bmson.damage`, or the default 0 for a bmson mine
 *   without one), rounded to an integer and clamped to `01`..`ZZ` — `00` is no object at all, so a 0 damage mine
 *   becomes `01`. The first mine's sample becomes `#WAV00`, the BMS explosion sound, when the chart has none.
 * - bmson `judge_rank` shares `#DEFEXRANK`'s unit, so it is written as `#DEFEXRANK` (when positive) instead of an
 *   out-of-range `#RANK`.
 * - bmson `total` is a percentage of the player's default TOTAL, which depends on the note count and the player, so it
 *   is not written as an absolute `#TOTAL`; the BMS default applies, which equals bmson's default `100`. An absolute
 *   one (`totalUnit`) is.
 */
function convertChartForBMSOutput(json: BeMusicJSON, report?: ChartExportDiagnosticHandler): BeMusicJSON {
  const isBmsonSource = json.sourceFormat === 'bmson';
  const events: BeMusicEvent[] = [];
  const longNoteTypes: Array<number | undefined> = [];
  let mineSample: string | undefined;
  const chartLNMode = json.metadata.lnMode;
  const isLRXSource = json.sourceFormat === 'lrx';
  const placement = placeNotesForBMS(json, report);
  const endPositionResolver = createBMSPositionResolver(json, sourcePulsesPerBeat(json));
  let changed = false;
  // Mines whose damage BMS cannot hold as it is: a base-36 pair is a whole number from 1 to 1295.
  let adjustedMines = 0;
  let defaultedMines = 0;
  // bmson fields BMS has no form for: `up` end keysounds and `c` sound continuations.
  let endSounds = 0;
  let continuations = 0;

  for (const event of json.events) {
    const channel = normalizeChannel(event.channel);
    if (isBmsonSource && event.bmson?.up === true && isPlayableChannel(channel)) {
      endSounds += 1;
      changed = true;
      continue;
    }
    if (placement.omitted.has(event)) {
      changed = true;
      continue;
    }
    if (isBmsonSource && event.bmson?.c === true) continuations += 1;
    if (placement.background.has(event)) {
      events.push({ measure: event.measure, position: event.position, channel: '01', value: event.value });
      changed = true;
      continue;
    }
    const length = placement.shortened.get(event) ?? sourceNoteLength(json, event);
    if (isPlayableChannel(channel) && length > 0) {
      const longNoteChannel = `${channel[0] === '1' ? '5' : '6'}${channel[1]}`;
      const { measure, position, value } = event;
      events.push(
        { measure, position, channel: longNoteChannel, value },
        { ...endPositionResolver(event, length), channel: longNoteChannel, value },
      );
      const type = isLRXSource ? LRX_LONG_NOTE_TYPE : event.bmson?.t;
      longNoteTypes.push(typeof type === 'number' && BMSON_LONG_NOTE_TYPES.has(type) ? type : chartLNMode);
      changed = true;
      continue;
    }
    if (isLandmineChannel(channel)) {
      const damage = event.bmson?.damage;
      const hasDamage = typeof damage === 'number' && Number.isFinite(damage) && damage >= 0;
      if (hasDamage || isBmsonSource) {
        mineSample ??= json.resources.wav[normalizeObjectKey(event.value, resolveIdBase(json))];
        // bmson's default damage for a mine without one is 0, which BMS cannot hold: it is written as the least, 1.
        const value = Math.min(MAX_BMS_MINE_DAMAGE, Math.max(1, Math.round(hasDamage ? damage : 0)));
        if (!hasDamage) defaultedMines += 1;
        else if (value !== damage) adjustedMines += 1;
        events.push({ measure: event.measure, position: event.position, channel, value: intToBase36(value, 2) });
        changed = true;
        continue;
      }
    }
    events.push(event);
  }

  if (!changed && !isBmsonSource) {
    return json;
  }

  if (endSounds > 0)
    report?.({
      code: 'ln-end-sound',
      message: `${endSounds} long-note end keysound(s) (up) are left out: BMS has no end sound, so a long note ends silently.`,
    });
  if (continuations > 0)
    report?.({
      code: 'sound-continuation',
      message: `${continuations} note(s) continue their sound slice (c), which BMS cannot express: each plays its sample from the start.`,
    });
  if (adjustedMines > 0)
    report?.({
      code: 'mine-damage',
      message: `${adjustedMines} mine(s) have a damage BMS cannot hold; each was rounded to a whole number from 1 to ${MAX_BMS_MINE_DAMAGE} (a damage of 0 becomes 1).`,
    });
  if (defaultedMines > 0)
    report?.({
      code: 'mine-damage',
      message: `${defaultedMines} mine(s) have no damage, which bmson reads as 0; BMS cannot hold 0, so each was written with the least damage, 1.`,
    });

  const bms = { ...json.bms };
  const metadata = { ...json.metadata };
  if (longNoteTypes.length > 0 && bms.lnType === undefined) {
    bms.lnType = 1;
  }
  if (json.sourceFormat !== 'bms' || metadata.lnMode === undefined) {
    const uniformType = longNoteTypes.length > 0 && longNoteTypes.every((type) => type === longNoteTypes[0]);
    // `#LNMODE` is one mode for the whole chart: long notes of different types all take the chart's.
    if (longNoteTypes.length > 0 && !uniformType)
      report?.({
        code: 'long-note-mode',
        message:
          'The long notes have different types (LN, CN, HCN), which BMS cannot mark per note; every long note takes the chart-wide mode.',
      });
    const lnMode = uniformType ? longNoteTypes[0] : chartLNMode;
    if (typeof lnMode === 'number' && BMSON_LONG_NOTE_TYPES.has(lnMode)) {
      metadata.lnMode = lnMode;
    }
  }
  // bmson's `judge_rank` is on `#DEFEXRANK`'s axis. `#RANK` and `#TOTAL` are written from values in their own units.
  const { rank, total } = metadata;
  if (rank?.unit === 'percent' && rank.value > 0) bms.defExRank ??= rank.value;
  // bmson's default is 100 % of the player's default TOTAL, which is what a BMS chart without `#TOTAL` gets.
  if (total?.unit === 'percent' && total.value !== 100)
    report?.({
      code: 'total',
      message: `bmson total ${total.value} is a percentage of the player's default TOTAL, which BMS #TOTAL cannot express; no #TOTAL is written and the player's default applies.`,
    });
  const wav = { ...json.resources.wav };
  if (mineSample && !wav[BMS_MINE_SAMPLE_KEY]) {
    wav[BMS_MINE_SAMPLE_KEY] = mineSample;
  }
  // Native bmson BGA becomes BMS image resources and 04 / 07 / 06 objects (#840).
  const bga = isBmsonSource ? convertBmsonBGAToBMS(json, report) : undefined;
  const bmp = bga ? { ...json.resources.bmp, ...bga.bmp } : json.resources.bmp;
  for (const event of bga?.events ?? []) events.push(event);

  return { ...json, metadata, bms, resources: { ...json.resources, wav, bmp }, events };
}

/**
 * Places the end of a bmson or LRX long note: its length in pulses (`resolution` a beat) after `event`, as a measure and
 * an exact pulse fraction of that measure, so a long note crossing measures or uneven `lines` ends where it did.
 */
function createBMSPositionResolver(
  json: BeMusicJSON,
  resolution: number,
): (event: BeMusicEvent, pulses: number) => Pick<BeMusicEvent, 'measure' | 'position'> {
  const beatResolver = createBeatResolver(json);
  const measureStartPulse = (measure: number): number => Math.round(beatResolver.measureToBeat(measure) * resolution);
  return (event, pulses) => {
    const endPulse = Math.round(beatResolver.eventToBeat(event) * resolution) + Math.round(pulses);
    let measure = Math.max(0, Math.floor(event.measure));
    while (measureStartPulse(measure + 1) <= endPulse) {
      measure += 1;
    }
    const start = measureStartPulse(measure);
    const measurePulses = Math.max(1, measureStartPulse(measure + 1) - start);
    return { measure, position: [endPulse - start, measurePulses] };
  };
}
