import { keepWAVDeclarations, listWAVDeclarations } from '@be-music/chart-model';
import {
  createEmptyJSON,
  normalizeObjectKey,
  resolveIdBase,
  type BeMusicJSON,
  type BMSControlFlowEntry,
  type BMSControlFlowObjectEntry,
  type BMSSourceLineEntry,
} from '@be-music/chart-source';
import { updateControlFlowCaptureStack, type ControlFlowCaptureFrameType } from './control-flow.ts';
import { applyExtensionHeaderLine, isRepeatableExtensionHeaderCommand } from './extension-headers.ts';

const INDEXED_HEADER_COMMAND =
  /^(WAV|BMP|BPM|STOP|TEXT|SONG|EXRANK|ARGB|CHANGEOPTION|EXWAV|EXBMP|BGA|SCROLL|SPEED|SWBGA)([0-9A-Za-z]{2})$/;

type IndexedHeaderDirective =
  | 'WAV'
  | 'BMP'
  | 'BPM'
  | 'STOP'
  | 'TEXT'
  | 'SONG'
  | 'EXRANK'
  | 'ARGB'
  | 'CHANGEOPTION'
  | 'EXWAV'
  | 'EXBMP'
  | 'BGA'
  | 'SCROLL'
  | 'SPEED'
  | 'SWBGA';

const EXBPM_HEADER_COMMAND = /^EXBPM([0-9A-Za-z]{2})$/;

/**
 * Maps a header alias onto its canonical command, so file order, control flow, fingerprints and output all see one
 * definition. `#EXBPMxx` is nanasi's alias of `#BPMxx`, added to dodge a BMSC bug that confused `#BPMxx` with `#BPM`
 * (https://hitkey.nekokan.dyndns.info/cmds.htm#EXBPMXX). `#GENLE` is a misspelling of `#GENRE` that uBMplay reads
 * (https://hitkey.nekokan.dyndns.info/cmds.htm#GENLE).
 */
export function resolveHeaderCommandAlias(
  command: string,
  commandRaw: string,
): { readonly command: string; readonly commandRaw: string } {
  if (command === 'GENLE') return { command: 'GENRE', commandRaw: 'GENRE' };
  const exBPM = command.match(EXBPM_HEADER_COMMAND);
  if (exBPM) {
    return { command: `BPM${exBPM[1]!}`, commandRaw: `BPM${commandRaw.slice('EXBPM'.length)}` };
  }
  return { command, commandRaw };
}

/** Header commands whose lines add up instead of replacing each other, so file order never makes one override another. */
const REPEATABLE_HEADER_COMMANDS: ReadonlySet<string> = new Set(['STP', 'WAVCMD', 'OPTION']);

/**
 * Which definition a header line sets, for the file-order rule: the command, plus the normalized object key of an
 * indexed header (`WAV01`). `undefined` for repeatable headers.
 */
export function resolveHeaderDefinitionKey(command: string, commandRaw: string, base: 36 | 62): string | undefined {
  if (REPEATABLE_HEADER_COMMANDS.has(command) || isRepeatableExtensionHeaderCommand(command)) {
    return undefined;
  }
  const indexed = command.match(INDEXED_HEADER_COMMAND);
  if (indexed) {
    const directive = indexed[1]!;
    const keyRaw = base === 62 ? commandRaw.slice(directive.length) : indexed[2]!;
    // #WAV and #EXWAV define one slot, as nanasigroove stores them in one table (#1197).
    return `${directive === 'EXWAV' ? 'WAV' : directive}${normalizeObjectKey(keyRaw, base)}`;
  }
  return command;
}

/**
 * Sets a BMS header (`VOLWAV`, `wav0a`; no `#`) of a parsed chart in place, as one more line at the end of its file would:
 * into the field the chart keeps it in, or `metadata.extras`. A value the parser would ignore changes nothing.
 */
export function applyBMSHeader(json: BeMusicJSON, header: string, value: string): void {
  const { command, commandRaw } = resolveHeaderCommandAlias(header.toUpperCase(), header);
  pushHeaderLine(json, command, commandRaw, value, resolveIdBase(json));
  if (command === 'OPTION' && value.length > 0 && json.bms.optionHeadersInControlFlow) {
    const { controlFlow } = json.bms;
    // A line after a branch that is never closed would be in that branch, so the new one goes before it.
    const end = listPlacesOutsideControlFlow(controlFlow).lastIndexOf(true);
    controlFlow.splice(end, 0, { kind: 'header', command, value });
  }
}

/**
 * The object lines of `lines` outside every branch, in file order: `preservation.bms.sourceLines` lists the lines of the
 * branches too, which `resolveControlFlow` and the play take from `bms.controlFlow`.
 */
export function listObjectLinesOutsideControlFlow(lines: readonly BMSSourceLineEntry[]): BMSControlFlowObjectEntry[] {
  const outside = listPlacesOutsideControlFlow(lines);
  return lines.filter((line, index): line is BMSControlFlowObjectEntry => line.kind === 'object' && outside[index]!);
}

/**
 * Whether a line put before each entry of `controlFlow`, or after the last one, is outside every branch. A branch that is
 * never closed runs to the end.
 */
export function listPlacesOutsideControlFlow(controlFlow: readonly BMSControlFlowEntry[]): boolean[] {
  const stack: ControlFlowCaptureFrameType[] = [];
  const outside = [true];
  for (const entry of controlFlow) {
    if (entry.kind === 'directive') updateControlFlowCaptureStack(stack, entry.command);
    outside.push(stack.length === 0);
  }
  return outside;
}

/**
 * Takes a BMS header (`VOLWAV`, `wav0a`; no `#`) out of a parsed chart in place: what its line sets goes back to what a
 * chart without the line has, and a header whose lines add up loses all of them. Lines inside a branch stay, and so
 * does `#BASE 62`, without which ids that differ in case only would become one.
 */
export function removeBMSHeader(json: BeMusicJSON, header: string): void {
  const { command, commandRaw } = resolveHeaderCommandAlias(header.toUpperCase(), header);
  // The fields a line sets are read off an empty chart, so they are not listed a second time. Every header takes a `1`.
  const without = createEmptyJSON(json.sourceFormat);
  const withLine = createEmptyJSON(json.sourceFormat);
  pushHeaderLine(withLine, command, commandRaw, '1', resolveIdBase(json));
  // `#4K`, `#6K` and `#8K` share a field, which only the one that set it may clear.
  if (json.bms.keyMode !== withLine.bms.keyMode) delete withLine.bms.keyMode;

  restoreFields(json.metadata, withLine.metadata, without.metadata);
  restoreFields(json.resources, withLine.resources, without.resources);
  restoreFields(json.bms, withLine.bms, without.bms);
  // `bms-editor` stores a `#BASE` here, and earlier versions stored emptied headers here too.
  delete json.metadata.extras[command];

  if (command === 'OPTION' && json.bms.optionHeadersInControlFlow) {
    const outside = listPlacesOutsideControlFlow(json.bms.controlFlow);
    const isOption = (entry: BMSControlFlowEntry) => entry.kind === 'header' && entry.command === command;
    json.bms.controlFlow = json.bms.controlFlow.filter((entry, index) => !isOption(entry) || !outside[index]);
    if (!json.bms.controlFlow.some(isOption)) delete json.bms.optionHeadersInControlFlow;
  }

  // Without its `#WAVxx` or its `#EXWAVxx`, a slot has nothing that one of them replaces.
  const overridden = json.bms.exWAVOverridden?.filter(
    (slot) => !(slot in withLine.resources.wav) && !(slot in withLine.bms.exWAV),
  );
  if (overridden !== undefined && overridden.length > 0) json.bms.exWAVOverridden = overridden;
  else delete json.bms.exWAVOverridden;
  if (json.bms.wavLines !== undefined) keepWAVDeclarations(json, listWAVDeclarations(json));
}

/** Gives `target` the values of `without` in the fields, and the slots of tables, where `withLine` differs from it. */
function restoreFields<Fields extends object>(target: Fields, withLine: Fields, without: Fields): void {
  for (const key of Object.keys(withLine) as Array<keyof Fields>) {
    const set = withLine[key];
    const empty = without[key];
    // A table is there without the line too, which a value of several fields (`rank`, `total`) is not.
    if (typeof empty === 'object' && empty !== null && !Array.isArray(empty)) {
      const table = target[key] as Record<string, unknown>;
      for (const slot of Object.keys(set as object)) delete table[slot];
    } else if (JSON.stringify(set) !== JSON.stringify(empty)) {
      if (empty === undefined) delete target[key];
      else target[key] = empty;
    }
  }
}

/** The headers of the video a chart starts by itself. A later line replaces an earlier one. */
function pushVideoHeader(json: BeMusicJSON, command: string, value: string, numericValue: number): void {
  if (command === 'VIDEOFILE') {
    if (value.length > 0) json.bms.videoFile = value;
  } else if (command === 'MOVIE') {
    if (value.length > 0) json.bms.movie = value;
  } else if (!Number.isFinite(numericValue)) {
    return;
  } else if (command === 'VIDEOF/S') {
    if (numericValue > 0) json.bms.videoFPS = numericValue;
  } else if (command === 'VIDEODLY') {
    if (numericValue >= 0) json.bms.videoDelay = numericValue;
  } else if (numericValue > 0) {
    json.bms.videoColors = Math.floor(numericValue);
  }
}

export function pushHeaderLine(
  json: BeMusicJSON,
  command: string,
  commandRaw: string,
  value: string,
  base: 36 | 62,
): void {
  const objectCommand = command.match(INDEXED_HEADER_COMMAND);
  if (objectCommand) {
    const directive = objectCommand[1] as IndexedHeaderDirective;
    // For base-62 charts, lift the key from the case-preserved `commandRaw`; the trailing 2 chars hold the
    // lowercase-aware ID. `commandRaw[directive.length...]` falls back to the uppercased form for base-36 (where case
    // folding is intended).
    const keyRaw = base === 62 ? commandRaw.slice(directive.length) : objectCommand[2]!;
    const key = normalizeObjectKey(keyRaw, base);
    applyIndexedHeaderLine(json, directive, key, value);
    return;
  }

  const numericValue = Number.parseFloat(value);
  switch (command) {
    case 'TITLE':
      json.metadata.title = value;
      return;
    case 'SUBTITLE':
      json.metadata.subtitle = value;
      return;
    case 'ARTIST':
      json.metadata.artist = value;
      return;
    case 'GENRE':
      json.metadata.genre = value;
      return;
    case 'COMMENT':
      json.metadata.comment = value;
      return;
    case 'STAGEFILE':
      json.metadata.stageFile = value;
      return;
    case 'BACKBMP':
      json.metadata.backBMP = value;
      return;
    case 'BANNER':
      json.metadata.banner = value;
      return;
    case 'PREVIEW':
      if (value.length > 0) {
        json.metadata.preview = value;
      }
      return;
    case 'PLAYLEVEL':
      {
        const playLevelValue = parsePlayLevelValue(value);
        if (playLevelValue !== undefined) {
          json.metadata.playLevel = playLevelValue;
        }
      }
      return;
    case 'RANK':
      if (Number.isFinite(numericValue)) {
        json.metadata.rank = { value: numericValue, unit: 'index' };
      }
      return;
    case 'TOTAL':
      if (Number.isFinite(numericValue)) {
        json.metadata.total = { value: numericValue, unit: 'absolute' };
      }
      return;
    case 'DIFFICULTY':
      if (Number.isFinite(numericValue)) {
        json.metadata.difficulty = numericValue;
      }
      return;
    case 'BPM':
      if (Number.isFinite(numericValue) && numericValue !== 0) {
        json.metadata.bpm = numericValue;
      }
      return;
    case 'LNTYPE':
      if (Number.isFinite(numericValue) && numericValue > 0) {
        json.bms.lnType = Math.floor(numericValue);
      }
      return;
    case 'LNMODE':
      if (Number.isFinite(numericValue) && numericValue > 0) {
        json.metadata.lnMode = Math.floor(numericValue);
      }
      return;
    case 'LNOBJ':
      if (value.length > 0) {
        // `#LNOBJ` carries an object-ID payload — preserve case for `#BASE 62` charts so the LN-end marker matches its
        // case-sensitive `#WAVxx` counterpart.
        const normalizedValue = normalizeObjectKey(value, base);
        json.bms.lnObjs = [...(json.bms.lnObjs ?? []), normalizedValue];
      }
      return;
    case 'VOLWAV':
      if (Number.isFinite(numericValue) && numericValue >= 0) {
        json.bms.volWAV = numericValue;
      }
      return;
    case 'DEFEXRANK':
      if (Number.isFinite(numericValue)) {
        json.bms.defExRank = numericValue;
      }
      return;
    case '8K':
      json.bms.keyMode = 8;
      return;
    case '4K':
    case '6K':
      // Qwilight's key-mode headers take no value.
      if (json.bms.keyMode !== 4) json.bms.keyMode = command === '4K' ? 4 : 6;
      return;
    case 'PLAYER':
      if (Number.isFinite(numericValue) && numericValue > 0) {
        json.bms.player = Math.floor(numericValue);
      }
      return;
    case 'PATH_WAV':
      if (value.length > 0) {
        json.bms.pathWAV = value;
      }
      return;
    case 'BASEBPM':
      if (Number.isFinite(numericValue) && numericValue > 0) {
        json.bms.baseBPM = numericValue;
      }
      return;
    case 'STP':
      if (value.length > 0) {
        json.bms.stp.push(value);
      }
      return;
    case 'OPTION':
      if (value.length > 0) {
        (json.bms.options ??= []).push(value);
      }
      return;
    case 'WAVCMD':
      if (value.length > 0) {
        // BMS spec — `#WAVCMD pp xx vv` declares per-slot WAV playback overrides (pitch / volume / duration). Real charts
        // emit ONE line per `(parameter, slot)` pair, so we collect every line.
        json.bms.wavCmds.push(value);
      }
      return;
    case 'POORBGA':
      if (value.length > 0) {
        json.bms.poorBGA = value;
      }
      return;
    case 'VIDEOFILE':
    case 'VIDEOF/S':
    case 'VIDEODLY':
    case 'VIDEOCOLORS':
    case 'MOVIE':
      pushVideoHeader(json, command, value, numericValue);
      return;
    case 'CHARFILE':
      if (value.length > 0) {
        json.bms.charFile = value;
      }
      return;
    case 'MIDIFILE':
      if (value.length > 0) {
        json.bms.midiFile = value;
      }
      return;
    case 'MATERIALS':
      if (value.length > 0) {
        json.bms.materials = value;
      }
      return;
    case 'DIVIDEPROP':
      if (value.length > 0) {
        json.bms.divideProp = value;
      }
      return;
    case 'CHARSET':
      if (value.length > 0) {
        json.bms.charset = value;
      }
      return;
    case 'BASE':
      // `#BASE 62` is the beatoraja base-62 ID extension. The base was already resolved during pre-scan
      // (`detectBMSBase`) and stamped onto `json.idBase` before this header reaches us; swallow the directive here so
      // it doesn't leak into `metadata.extras`.
      return;
    default:
      if (applyExtensionHeaderLine(json, command, value, base)) {
        return;
      }
      if (value.length > 0) {
        json.metadata.extras[command] = value;
      }
  }
}

function parsePlayLevelValue(value: string): number | string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    const parsed = Number.parseFloat(trimmed);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return trimmed;
}

function applyIndexedHeaderLine(
  json: BeMusicJSON,
  directive: IndexedHeaderDirective,
  key: string,
  value: string,
): void {
  switch (directive) {
    case 'WAV':
      applyIndexedStringValue(json.resources.wav, key, value);
      // nanasigroove keeps #WAV and #EXWAV in one table, so a later #WAV replaces the slot's EXWAV (#1197).
      if (value.length > 0 && key in json.bms.exWAV && !json.bms.exWAVOverridden?.includes(key))
        (json.bms.exWAVOverridden ??= []).push(key);
      return;
    case 'BMP':
      applyIndexedStringValue(json.resources.bmp, key, value);
      return;
    case 'TEXT':
      applyIndexedStringValue(json.resources.text, key, value);
      return;
    case 'SONG':
      applyIndexedStringValue(json.bms.songText, key, value);
      return;
    case 'EXRANK':
      applyIndexedStringValue(json.resources.exRank, key, value);
      return;
    case 'ARGB':
      applyIndexedStringValue(json.bms.argb, key, value);
      return;
    case 'CHANGEOPTION':
      applyIndexedStringValue(json.bms.changeOption, key, value);
      return;
    case 'EXWAV':
      applyIndexedStringValue(json.bms.exWAV, key, value);
      if (value.length > 0 && json.bms.exWAVOverridden !== undefined) {
        json.bms.exWAVOverridden = json.bms.exWAVOverridden.filter((slot) => slot !== key);
        if (json.bms.exWAVOverridden.length === 0) delete json.bms.exWAVOverridden;
      }
      return;
    case 'EXBMP':
      applyIndexedStringValue(json.bms.exBMP, key, value);
      return;
    case 'BGA':
      applyIndexedStringValue(json.bms.bga, key, value);
      return;
    case 'SCROLL': {
      applyIndexedNumberValue(json.resources.scroll, key, value);
      return;
    }
    case 'SPEED': {
      applyIndexedNumberValue(json.resources.speed, key, value);
      return;
    }
    case 'SWBGA':
      applyIndexedStringValue(json.bms.swBGA, key, value);
      return;
    case 'BPM':
    case 'STOP': {
      if (directive === 'BPM') {
        json.resources.bpm[key] = parseExtendedBPM(value);
      } else {
        applyStopValue(json.resources.stop, key, value);
      }
      return;
    }
  }
}

function applyIndexedStringValue(values: Record<string, string>, key: string, value: string): void {
  if (value.length > 0) {
    values[key] = value;
  }
}

/**
 * `#BPMxx`. LR2 reads 0 where there is no number, so such a line defines the slot, and replaces an earlier definition of
 * it, with a BPM that keeps the tempo.
 */
function parseExtendedBPM(value: string): number {
  const bpm = Number.parseFloat(value);
  return Number.isFinite(bpm) ? bpm : 0;
}

/**
 * `#STOPxx`. LR2 stores only a value above 0 (OpenLR2 L26324-26331), so a zero or negative definition never replaces
 * a positive one made earlier: `#STOP01 96` then `#STOP01 -5` keeps 96.
 */
function applyStopValue(values: Record<string, number>, key: string, value: string): void {
  // LR2 reads a decimal integer (atol) before deciding whether to replace the slot.
  const numericValue = Math.max(-0x80000000, Math.min(0x7fffffff, Number.parseInt(value, 10) || 0));
  if (!Number.isFinite(numericValue) || (numericValue <= 0 && (values[key] ?? 0) > 0)) {
    return;
  }
  values[key] = numericValue;
}

function applyIndexedNumberValue(values: Record<string, number>, key: string, value: string): void {
  const numericValue = Number.parseFloat(value);
  if (Number.isFinite(numericValue)) {
    values[key] = numericValue;
  }
}
