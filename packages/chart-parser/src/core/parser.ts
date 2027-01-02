import {
  BMS_JSON_FORMAT,
  type BMSControlFlowCommand,
  type BMSControlFlowEntry,
  type BMSControlFlowHeaderEntry,
  type BMSControlFlowObjectEntry,
  type BMSSourceLineEntry,
  type BeMusicJSON,
  type BeMusicMeasure,
  createEmptyJSON,
} from '@be-music/chart-source';
import {
  collectUndrawnControlFlow,
  drawRandomOutcomes,
  hasConditionalBlock,
  isFileOrderChannel,
  isLandmineChannel,
  keepWAVDeclarations,
  sortEventsInPlace,
  type RandomDraws,
  type WAVDeclaration,
} from '@be-music/chart-model';
import { normalizeASCIIBase36Code } from '@be-music/shared-utils/core';
import { buildBMSObjectLineEntry, upsertMeasureLength } from './event-utils.ts';
import type { BmsonDocument } from './bmson.ts';
import {
  resolveControlFlow,
  resolveControlFlowAliasDirective,
  type ControlFlowCaptureFrameType,
  updateControlFlowCaptureStack,
} from './control-flow.ts';
import { pushHeaderLine, resolveHeaderCommandAlias, resolveHeaderDefinitionKey } from './bms-headers.ts';
import { LR2FirstNoteLines } from './lr2-first-note.ts';
import { parseJSONDocument } from './bms-json-document.ts';
import { parseBmsonDocument } from './bmson-document.ts';

// A whole `#BASE 36` / `#BASE 62` line, with the leading / separating whitespace `parseBMS` trims (never a line break).
const BASE_DIRECTIVE_REGEX = /^[^\S\r\n]*#BASE[^\S\r\n]+(36|62)\b/gim;
const CONTROL_FLOW_COMMANDS: ReadonlySet<BMSControlFlowCommand> = new Set([
  'RANDOM',
  'SETRANDOM',
  'IF',
  'ELSEIF',
  'ELSE',
  'ENDIF',
  'ENDRANDOM',
  'SWITCH',
  'SETSWITCH',
  'CASE',
  'SKIP',
  'DEF',
  'ENDSW',
  'CONDITIONAL',
  'WHEN',
  'ELSEWHEN',
  'DEFAULT',
  'ENDCONDITIONAL',
]);

export interface ParseBMSOptions {
  /**
   * Reads the text as KaleidBeat's `.bmd` dialect: object ids are base 62 whether or not `#BASE 62` is written, object
   * data lines skip whitespace and everything from a `;`, and a `#WAVxx` value ends at a `;` comment. The chart is
   * marked `bms.bmd`.
   */
  bmd?: boolean;
  /**
   * Whether `preservation.bms.sourceLines` keeps the object data lines outside control flow, which only writing the
   * chart back as it was written reads. `false` leaves them out, so a listing or a play makes each event once instead
   * of twice.
   * Defaults to `true`.
   */
  preserveObjectLines?: boolean;
}

/** A line that sets the length of a measure (`02`), and whether it is inside control flow. */
interface MeasureLengthLine {
  readonly entry: BMSControlFlowObjectEntry;
  readonly captured: boolean;
  readonly order: number;
}

/**
 * Gives the lines of a measure whose length several of them set their order in the file, where one is inside control
 * flow: those are applied after the others, or during play, and the later line has to win all the same.
 */
function stampLengthLines(lines: readonly MeasureLengthLine[], measures: ReadonlyMap<number, BeMusicMeasure>): void {
  const captured = new Set(lines.flatMap((line) => (line.captured ? [line.entry.measure] : [])));
  if (captured.size === 0) return;
  const counts = new Map<number, number>();
  for (const { entry } of lines) counts.set(entry.measure, (counts.get(entry.measure) ?? 0) + 1);
  for (const line of lines) {
    const { measure } = line.entry;
    if (!captured.has(measure) || counts.get(measure) === 1) continue;
    line.entry.bmsLineOrder = line.order;
    // The last of the lines outside control flow is the one whose length the chart has.
    if (!line.captured) measures.get(measure)!.bmsLineOrder = line.order;
  }
}

/** Whether a header line gives a `#WAVxx` slot a name; one without a name does nothing. */
function isWAVLine(command: string, value: string): boolean {
  return value.length > 0 && /^WAV[0-9A-Z]{2}$/.test(command);
}

export function parseBMS(input: string, options: ParseBMSOptions = {}): BeMusicJSON {
  const json = createEmptyJSON('bms');
  const bmd = options.bmd === true;
  if (bmd) json.bms.bmd = true;
  const preserveObjectLines = options.preserveObjectLines !== false;
  // Lines left out of `sourceLines`, which still take their place in the order of the file.
  let unlistedLines = 0;
  const controlFlowCaptureStack: ControlFlowCaptureFrameType[] = [];
  // Branch header lines by the header they define, until a later top-level line of the same header overrides them.
  const capturedHeadersByKey = new Map<string, BMSControlFlowHeaderEntry[]>();
  const measureByIndex = new Map<number, BeMusicMeasure>();
  let hasValidMainBPMHeader = false;
  // The `#WAVxx` lines outside control flow, and each one inside it with the number of those above it.
  const wavDeclarations: WAVDeclaration[] = [];
  const capturedWAVLines: Array<{ entry: BMSControlFlowHeaderEntry; above: number }> = [];
  // Resolve the chart's object-ID radix BEFORE main parsing so that every `#WAVxx` / `#BMPxx` key + every
  // channel-stream token gets normalized under the right rule. Default is base 36 (case-fold lowercase to uppercase).
  // `#BASE 62` opts into the beatoraja extension where lowercase `a-z` is a separate ID space.
  const base = bmd ? 62 : detectBMSBase(input);
  if (base === 62) {
    json.idBase = 62;
  }

  // The first object line of each measure and channel where the later line wins a position, with the events it made (its
  // preserved entry's and, outside control flow, their copies in `json.events`), so a duplicate line can stamp both with
  // their line orders.
  const firstObjectLines = new Map<
    number,
    { order: number; events: BeMusicJSON['events'] | undefined; copyStart: number | undefined }
  >();
  const lengthLines: MeasureLengthLine[] = [];
  const lr2FirstNoteLines = new LR2FirstNoteLines();
  forEachLine(input, (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith('#')) {
      return;
    }

    const second = line.charCodeAt(1);
    // `#4K` / `#6K` / `#8K` are the only headers that start with a digit.
    const startsWithMeasure = second >= 0x30 && second <= 0x39 && !isKeyModeHeaderLine(line);
    if (startsWithMeasure) {
      const bmsLineOrder = json.preservation.bms.sourceLines.length + unlistedLines;
      const parsedLine = parseObjectDataLine(line, bmd);
      if (!parsedLine) {
        return;
      }
      const { measure, channel } = parsedLine;
      const data = bmd ? stripBMDObjectData(parsedLine.data) : parsedLine.data;
      const entry = buildBMSObjectLineEntry(measure, channel, data, base);
      if (!entry) return;
      const captured = controlFlowCaptureStack.length > 0;
      const listed = captured || preserveObjectLines;
      if (listed) json.preservation.bms.sourceLines.push(entry);
      else unlistedLines += 1;
      if (entry.measureLength !== undefined) lengthLines.push({ entry, captured, order: bmsLineOrder });
      const copyStart = captured || !listed ? undefined : json.events.length;
      // Where the line decides which object of a position counts (the last one, of mines the first one), a line needs
      // its order: the lines of a branch are applied after the others.
      if (channel[0] === '1' || channel[0] === '2' || isFileOrderChannel(channel) || isLandmineChannel(channel)) {
        const key = measure * 0x10000 + channel.charCodeAt(0) * 0x100 + channel.charCodeAt(1);
        const first = firstObjectLines.get(key);
        if (first === undefined) {
          firstObjectLines.set(key, { order: bmsLineOrder, events: entry.events, copyStart });
        } else {
          if (first.events !== undefined) {
            for (let index = 0; index < first.events.length; index += 1) {
              first.events[index]!.bmsLineOrder = first.order;
              if (first.copyStart !== undefined) json.events[first.copyStart + index]!.bmsLineOrder = first.order;
            }
            first.events = undefined;
          }
          for (const event of entry.events) event.bmsLineOrder = bmsLineOrder;
        }
      }
      if (captured) {
        json.bms.controlFlow.push(entry);
      } else {
        if (entry.measureLength !== undefined) {
          upsertMeasureLength(json, { index: measure, length: entry.measureLength }, measureByIndex);
        }
        for (const event of entry.events) {
          if (!listed) {
            json.events.push(event);
            continue;
          }
          const copy: BeMusicJSON['events'][number] = {
            measure,
            channel,
            position: [event.position[0], event.position[1]],
            value: event.value,
          };
          if (event.bmsLineOrder !== undefined) copy.bmsLineOrder = event.bmsLineOrder;
          json.events.push(copy);
        }
        if (entry.events.length > 0) {
          lr2FirstNoteLines.add(json.events[json.events.length - entry.events.length]!, bmsLineOrder);
        }
      }
      return;
    }

    const headerLine = parseHeaderDirectiveLine(line);
    if (!headerLine) {
      return;
    }
    const value =
      bmd && /^WAV[0-9A-Za-z]{2}$/u.test(headerLine.command) ? stripBMDComment(headerLine.value) : headerLine.value;
    // `#EXBPMxx` is stored as `#BPMxx`, so round-tripped output is normalized like the control-flow spellings below.
    const { command, commandRaw } = resolveHeaderCommandAlias(headerLine.command, headerLine.commandRaw);

    // Spelling variants (`#END IF` / `#END` / `#ELSE IF n`) normalize onto the canonical control-flow commands —
    // captured entries store the canonical form, so round-tripped output is normalized too.
    const aliasedDirective = resolveControlFlowAliasDirective(command, value);
    if (aliasedDirective) {
      const directiveEntry: BMSSourceLineEntry = {
        kind: 'directive',
        command: aliasedDirective.command,
        value: aliasedDirective.value,
      };
      json.bms.controlFlow.push(directiveEntry);
      json.preservation.bms.sourceLines.push(directiveEntry);
      updateControlFlowCaptureStack(controlFlowCaptureStack, aliasedDirective.command);
      return;
    }

    if (isControlFlowCommand(command)) {
      const directiveEntry: BMSSourceLineEntry = {
        kind: 'directive',
        command,
        value: value.length > 0 ? value : undefined,
      };
      json.bms.controlFlow.push(directiveEntry);
      json.preservation.bms.sourceLines.push(directiveEntry);
      updateControlFlowCaptureStack(controlFlowCaptureStack, command);
      return;
    }

    // Stash the case-preserved command on captured entries when it differs from the uppercased canonical form. Only
    // base-62 charts (`#BASE 62`) put lowercase letters in indexed-header keys (e.g. `#WAV0a`), so most charts skip
    // this entirely and the JSON stays compact.
    const commandCaseDiffers = command !== commandRaw;
    if (controlFlowCaptureStack.length > 0) {
      const definitionKey = resolveHeaderDefinitionKey(command, commandRaw, base);
      const headerEntry: BMSControlFlowHeaderEntry = {
        kind: 'header',
        command,
        value,
        ...(commandCaseDiffers ? { commandRaw } : {}),
      };
      json.bms.controlFlow.push(headerEntry);
      json.preservation.bms.sourceLines.push(headerEntry);
      if (isWAVLine(command, value)) capturedWAVLines.push({ entry: headerEntry, above: wavDeclarations.length });
      if (definitionKey !== undefined) {
        const captured = capturedHeadersByKey.get(definitionKey);
        if (captured) {
          captured.push(headerEntry);
        } else {
          capturedHeadersByKey.set(definitionKey, [headerEntry]);
        }
      }
      return;
    }

    // LR2 and beatoraja apply header lines in file order: a top-level line overrides the same header in any branch
    // above it, taken or not.
    if (capturedHeadersByKey.size > 0 && value.length > 0) {
      const definitionKey = resolveHeaderDefinitionKey(command, commandRaw, base);
      // A non-positive STOP cannot replace a positive definition in a selected branch.
      const replacesDefinition = !/^STOP[0-9A-Z]{2}$/u.test(command) || Number.parseInt(value, 10) > 0;
      if (definitionKey !== undefined && replacesDefinition) {
        const captured = capturedHeadersByKey.get(definitionKey);
        if (captured !== undefined) {
          for (const entry of captured) entry.overriddenByLaterHeader = true;
          capturedHeadersByKey.delete(definitionKey);
        }
      }
    }

    json.preservation.bms.sourceLines.push({
      kind: 'header',
      command,
      value,
      ...(commandCaseDiffers ? { commandRaw } : {}),
    });
    if (command === 'BPM') {
      const parsedMainBPM = Number.parseFloat(value);
      if (Number.isFinite(parsedMainBPM) && parsedMainBPM !== 0) {
        hasValidMainBPMHeader = true;
      }
    }
    if (isWAVLine(command, value)) wavDeclarations.push({ id: command.slice('WAV'.length), path: value });
    pushHeaderLine(json, command, commandRaw, value, base);
  });
  lr2FirstNoteLines.stamp();
  if (base === 36) {
    keepWAVDeclarations(json, wavDeclarations);
    for (const { entry, above } of capturedWAVLines) {
      if (above < wavDeclarations.length) entry.wavLinesAbove = above;
    }
  }

  if (
    json.bms.controlFlow.length > 0 &&
    json.preservation.bms.sourceLines.some((entry) => entry.kind === 'header' && entry.command === 'OPTION')
  ) {
    // Unlike replacing headers, OPTION families combine. Keep unconditional declarations interleaved with
    // branch declarations so their source order remains available after choosing a RANDOM/SWITCH outcome.
    const captured = new Set(json.bms.controlFlow);
    json.bms.controlFlow = json.preservation.bms.sourceLines.filter(
      (entry) => captured.has(entry) || (entry.kind === 'header' && entry.command === 'OPTION'),
    );
    json.bms.optionHeadersInControlFlow = true;
  }
  if (!hasValidMainBPMHeader) {
    // BMS compatibility: if #BPM is not declared, treat 130 as the default base BPM.
    json.metadata.bpm = 130;
  }
  stampLengthLines(lengthLines, measureByIndex);
  json.measures.sort((left, right) => left.index - right.index);
  // Every event above was built normalized (channel and object ids folded, positions in range), so sorting is enough.
  sortEventsInPlace(json.events);
  return json;
}

export function parseBmson(input: string): BeMusicJSON {
  const document = JSON.parse(input) as BmsonDocument;
  return parseBmsonDocument(document);
}

/** What the `format` of Be-Music JSON starts with in every version. */
const BMS_JSON_FORMAT_PREFIX = 'be-music-json/';

function parseStructuredChartObject(parsed: Record<string, unknown>): BeMusicJSON {
  if (parsed.format === BMS_JSON_FORMAT) {
    return parseJSONDocument(parsed as Partial<BeMusicJSON>);
  }
  if (typeof parsed.format === 'string' && parsed.format.startsWith(BMS_JSON_FORMAT_PREFIX)) {
    throw new Error(`Unsupported Be-Music JSON format "${parsed.format}": expected "${BMS_JSON_FORMAT}".`);
  }
  return parseBmsonDocument(parsed as BmsonDocument);
}

export function parseChart(input: string, formatHint?: string): BeMusicJSON {
  if (formatHint === undefined) {
    const firstCode = input.charCodeAt(0);
    if (firstCode === 0x23) {
      return parseBMS(input);
    }
  }

  const hint = formatHint?.toLowerCase();
  if (hint === 'bmd') {
    return parseBMS(input, { bmd: true });
  }
  if (hint === 'bmson') {
    return parseBmson(input);
  }
  if (hint === 'json') {
    const parsed = JSON.parse(input.trim()) as Record<string, unknown>;
    return parseStructuredChartObject(parsed);
  }

  let startIndex = 0;
  while (startIndex < input.length) {
    const code = input.charCodeAt(startIndex);
    if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      break;
    }
    startIndex += 1;
  }
  if (input.charCodeAt(startIndex) === 0x7b) {
    const parsed = JSON.parse(input.slice(startIndex)) as Record<string, unknown>;
    return parseStructuredChartObject(parsed);
  }

  return parseBMS(input);
}

export interface ResolveBMSControlFlowOptions {
  /** Random source for the draws, in `[0, 1)`. Defaults to `Math.random`. */
  random?: () => number;
}

/**
 * Resolves `#RANDOM` / `#SETRANDOM` / `#SWITCH` control flow with freshly drawn outcomes: shorthand for
 * `resolveBMSControlFlowWithDraws(input, drawRandomOutcomes(input, random))`. A host that needs to know which branches
 * it played (the replay, the RANDOM summary, a second scene showing the same chart) draws once with
 * `drawRandomOutcomes` (`@be-music/chart-model`) and resolves with {@link resolveBMSControlFlowWithDraws} instead.
 */
export function resolveBMSControlFlow(input: BeMusicJSON, options: ResolveBMSControlFlowOptions = {}): BeMusicJSON {
  return resolveBMSControlFlowWithDraws(input, drawRandomOutcomes(input, options.random ?? Math.random));
}

/**
 * Resolves `#RANDOM` / `#SETRANDOM` / `#SWITCH` control flow with explicit outcomes — the draws made once for a play
 * with `drawRandomOutcomes`, or the ones a replay recorded. The same chart and draws always give the same result.
 *
 * @throws RangeError when `draws` was not drawn for `input`'s control flow.
 */
export function resolveBMSControlFlowWithDraws(
  input: BeMusicJSON,
  draws: RandomDraws,
  options: { conditionalBranches?: boolean } = {},
): BeMusicJSON {
  return resolveControlFlow(input, draws, {
    ...(options.conditionalBranches === true ? { conditionalBranches: true } : {}),
    applyHeader: (json, command, commandRaw, value) => {
      // Replay path: prefer the case-preserved `commandRaw` when available so a `#WAV0a` captured inside a `#RANDOM` /
      // `#IF` block on a `#BASE 62` chart still registers under the lowercase key. Falls back to the uppercased
      // `command` for the common base-36 case-insensitive path.
      pushHeaderLine(json, command, commandRaw ?? command, value, json.idBase === 62 ? 62 : 36);
    },
  });
}

/**
 * The chart a list shows before any draw is made: `input`'s unconditional content plus the `#DEFAULT` branches of the
 * `#CONDITIONAL` blocks that no `#RANDOM` / `#SWITCH` draw decides, which every play starts from. Lines that depend on a
 * draw stay in the result's `bms.controlFlow`, so the result still reads as unresolved where a play draws; without such
 * a draw the list is empty.
 *
 * A chart without `#CONDITIONAL` is returned as it is. The result is for facts such as the note count and the length:
 * hash, store and play `input`, never the result.
 */
export function resolveUndrawnControlFlow(input: BeMusicJSON): BeMusicJSON {
  if (!hasConditionalBlock(input)) return input;
  const { lines, draws } = collectUndrawnControlFlow(input);
  // Without directives, every line is active and no draw is asked for.
  const resolved = resolveBMSControlFlowWithDraws({ ...input, bms: { ...input.bms, controlFlow: lines } }, []);
  if (draws) {
    const applied = new Set<BMSControlFlowEntry>(lines);
    resolved.bms.controlFlow = input.bms.controlFlow.filter((entry) => !applied.has(entry));
  }
  return resolved;
}

export { decodeBMSText, decodeUTF8Text, type DecodedBMSText } from './bms-text-decode.ts';
export { canonicalizeBMSCharset, extractDeclaredBMSCharset } from './bms-charset.ts';

/** `.bmd` object data: everything from a `;` is a comment, and whitespace between objects takes no space. */
function stripBMDObjectData(data: string): string {
  const comment = data.indexOf(';');
  return (comment < 0 ? data : data.slice(0, comment)).replace(/\s+/gu, '');
}

/** A `.bmd` `#WAVxx` value ends at a `;` comment: at the start of the value, or after whitespace. */
function stripBMDComment(value: string): string {
  const comment = value.search(/(?:^|\s);/u);
  return comment < 0 ? value : value.slice(0, comment).trimEnd();
}

interface ParsedObjectDataLine {
  measure: number;
  channel: string;
  data: string;
}

/**
 * Splits `#mmmcc:data`. LR2 never looks at the character after the channel, so `#00111 0102` is an object line too, and
 * `#001110102` is one that loses its first digit. beatoraja reads a line without a colon from its `#` on, which makes
 * notes of the measure and channel numbers; that is not followed. How KaleidBeat reads such a line is not documented, so
 * a `.bmd` line needs the colon.
 */
function parseObjectDataLine(line: string, needsColon: boolean): ParsedObjectDataLine | undefined {
  if (line.length < 8 || line.charCodeAt(0) !== 0x23) {
    return undefined;
  }

  const digit0 = line.charCodeAt(1);
  const digit1 = line.charCodeAt(2);
  const digit2 = line.charCodeAt(3);
  if (digit0 < 0x30 || digit0 > 0x39 || digit1 < 0x30 || digit1 > 0x39 || digit2 < 0x30 || digit2 > 0x39) {
    return undefined;
  }

  const channel0 = normalizeASCIIBase36Code(line.charCodeAt(4));
  const channel1 = normalizeASCIIBase36Code(line.charCodeAt(5));
  if (channel0 < 0 || channel1 < 0) {
    return undefined;
  }

  let cursor = 6;
  while (cursor < line.length && isASCIIWhitespace(line.charCodeAt(cursor))) {
    cursor += 1;
  }
  const hasColon = line.charCodeAt(cursor) === 0x3a;
  if (!hasColon && needsColon) {
    return undefined;
  }

  // The slots start right after the separator: LR2 and beatoraja count whitespace there as part of the data.
  const data = line.slice(hasColon ? cursor + 1 : 7);
  if (data.length === 0) {
    return undefined;
  }

  return {
    measure: (digit0 - 0x30) * 100 + (digit1 - 0x30) * 10 + (digit2 - 0x30),
    channel: String.fromCharCode(channel0, channel1),
    data,
  };
}

interface ParsedHeaderDirectiveLine {
  /** Uppercased command — used for keyword matching (case-insensitive). */
  command: string;
  /**
   * Case-preserved command. For base-62 indexed-header keys, the trailing 2 characters of `commandRaw` hold the
   * lowercase-aware ID — uppercasing here would collapse `#WAV0a` and `#WAV0A` back into the same slot.
   */
  commandRaw: string;
  value: string;
}

/** Whether `line` is a `#4K` / `#6K` / `#8K` header (Qwilight), the only headers whose name starts with a digit. */
function isKeyModeHeaderLine(line: string): boolean {
  return KEY_MODE_HEADER_LINE.test(line);
}

const KEY_MODE_HEADER_LINE = /^#[468]K(?:\s|$)/iu;

/**
 * An indexed header whose value LR2 and beatoraja (`SCROLL` / `SPEED`: beatoraja) read from a fixed column, one character
 * after the slot, whatever that character is: `#BMP01:movie.wmv`. `#WAVCMD` is a header of its own.
 */
const FIXED_COLUMN_HEADER = /^#((?!WAVCMD(?:\s|$))(?:WAV|BMP|BPM|STOP|SCROLL|SPEED)[0-9A-Z]{2})\S(.+)$/isu;

/**
 * Control-flow lines read by their first letters. Nothing after `#ENDIF` / `#ENDRANDOM` counts (`#ENDIF;`), and one
 * character of any kind separates `#RANDOM` / `#IF` from its number (`#IF:1`).
 */
const PREFIXED_CONTROL_FLOW = /^#(?:(ENDIF|ENDRANDOM)\S.*|(RANDOM|IF)[^\s\w](.*))$/isu;

/**
 * Headers beatoraja reads with any one character after the name (`#SUBTITLE<SP ANOTHER>`). LR2 does the same or has no
 * such header. `#RANK`, `#TOTAL` and `#LNOBJ` are left out, since LR2 reads them only with a space. A letter, a digit or
 * an underscore after the name makes another header name.
 */
const ANY_SEPARATOR_HEADER =
  /^#(TITLE|SUBTITLE|ARTIST|SUBARTIST|GENRE|PLAYLEVEL|DIFFICULTY|STAGEFILE|BANNER|BACKBMP|PLAYER|VOLWAV|PREVIEW|LNMODE|DEFEXRANK)[^\s\w](.*)$/isu;

/** bemaniaDX's `#VIDEOf/s`, the only header with a slash in its name. */
const VIDEO_FRAME_RATE_HEADER = /^#(VIDEOf\/s)(?:\s+(.*))?$/isu;

/** Reads a header line whose name is not followed by whitespace, as far as LR2 and beatoraja read it. */
function parseUnseparatedHeaderLine(line: string): ParsedHeaderDirectiveLine | undefined {
  const header = (commandRaw: string, value: string) => ({
    command: commandRaw.toUpperCase(),
    commandRaw,
    value: value.trim(),
  });
  const indexed = FIXED_COLUMN_HEADER.exec(line);
  if (indexed) return header(indexed[1]!, indexed[2]!);
  const controlFlow = PREFIXED_CONTROL_FLOW.exec(line);
  if (controlFlow) return header(controlFlow[1] ?? controlFlow[2]!, controlFlow[3] ?? '');
  const videoFrameRate = VIDEO_FRAME_RATE_HEADER.exec(line);
  if (videoFrameRate) return header(videoFrameRate[1]!, videoFrameRate[2] ?? '');
  const named = ANY_SEPARATOR_HEADER.exec(line);
  return named ? header(named[1]!, named[2]!) : undefined;
}

/** Where `#ENDIF`, the shortest name that a further letter may follow, ends. */
const SHORTEST_UNSEPARATED_NAME = '#ENDIF'.length;

function parseHeaderDirectiveLine(line: string): ParsedHeaderDirectiveLine | undefined {
  if (line.length < 2 || line.charCodeAt(0) !== 0x23) {
    return undefined;
  }
  const commandStart = line.charCodeAt(1);
  if (!isASCIILetter(commandStart) && !isKeyModeHeaderLine(line)) {
    return undefined;
  }

  let cursor = 2;
  while (cursor < line.length && isHeaderCommandChar(line.charCodeAt(cursor))) {
    cursor += 1;
  }
  const separated = cursor >= line.length || isASCIIWhitespace(line.charCodeAt(cursor));
  // A name longer than a slot allows (`#WAV01a.wav`) or a character that no name has (`#ENDIF;`).
  if (!separated || cursor > SHORTEST_UNSEPARATED_NAME) {
    const unseparated = parseUnseparatedHeaderLine(line);
    if (unseparated) return unseparated;
  }
  if (!separated) return undefined;

  const commandRaw = line.slice(1, cursor);
  const command = commandRaw.toUpperCase();
  while (cursor < line.length && isASCIIWhitespace(line.charCodeAt(cursor))) {
    cursor += 1;
  }

  const value = cursor < line.length ? line.slice(cursor).trim() : '';
  return { command, commandRaw, value };
}

function isASCIIWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0b || code === 0x0c;
}

function isASCIILetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isHeaderCommandChar(code: number): boolean {
  if (isASCIILetter(code)) {
    return true;
  }
  return (code >= 0x30 && code <= 0x39) || code === 0x5f;
}

function isControlFlowCommand(command: string): command is BMSControlFlowCommand {
  return CONTROL_FLOW_COMMANDS.has(command as BMSControlFlowCommand);
}

/** Visits the lines of `input`, which end at LF, CR or CRLF, without their line ends. */
function forEachLine(input: string, visitor: (line: string) => void): void {
  let lineStart = 0;
  let lineFeed = input.indexOf('\n');
  let carriageReturn = input.indexOf('\r');
  while (lineFeed !== -1 || carriageReturn !== -1) {
    const endsAtReturn = carriageReturn !== -1 && (lineFeed === -1 || carriageReturn < lineFeed);
    const lineEnd = endsAtReturn ? carriageReturn : lineFeed;
    visitor(input.slice(lineStart, lineEnd));
    lineStart = endsAtReturn && lineFeed === lineEnd + 1 ? lineEnd + 2 : lineEnd + 1;
    // Each search starts past the last hit, so the text is read once for each of the two characters.
    if (lineFeed !== -1 && lineFeed < lineStart) lineFeed = input.indexOf('\n', lineStart);
    if (endsAtReturn) carriageReturn = input.indexOf('\r', lineStart);
  }
  visitor(input.slice(lineStart));
}

/**
 * Pre-scans the BMS source for the `#BASE` directive (the beatoraja base-62 extension switch). Returns 62 when the last
 * `#BASE 36` / `#BASE 62` line in the file is `#BASE 62`, otherwise 36.
 *
 * Like beatoraja's BMSDecoder, the scan covers the whole file before anything is decoded, so the directive's position
 * does not matter (it may follow object data) and control-flow blocks are not evaluated. Other values are ignored.
 */
function detectBMSBase(input: string): 36 | 62 {
  let resolved: 36 | 62 = 36;
  // A failed exec resets the global regexp for the next chart.
  for (let match = BASE_DIRECTIVE_REGEX.exec(input); match !== null; match = BASE_DIRECTIVE_REGEX.exec(input)) {
    resolved = match[1] === '62' ? 62 : 36;
  }
  return resolved;
}
