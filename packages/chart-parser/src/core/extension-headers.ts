import { normalizeObjectKey, type BeMusicJSON } from '@be-music/chart-source';

type StringField =
  | 'loadingFile'
  | 'readyFile'
  | 'decideFile'
  | 'playStopFile'
  | 'resultFile'
  | 'resultClearFile'
  | 'resultFailFile'
  | 'resultFirstFile'
  | 'songSoundMode'
  | 'bgaOverflow'
  | 'displayBPM'
  | 'targetHash'
  | 'soundFont';
type ObjectListField = 'cnObjs' | 'hcnObjs' | 'hlnObjs';

/** KaleidBeat headers that hold one value; a later line replaces an earlier one, as for any other header. */
const STRING_HEADER_FIELDS: Readonly<Record<string, StringField>> = {
  LOADINGFILE: 'loadingFile',
  READYFILE: 'readyFile',
  DECIDEFILE: 'decideFile',
  PLAYSTOPFILE: 'playStopFile',
  RESULTFILE: 'resultFile',
  RESULTCLEARFILE: 'resultClearFile',
  RESULTFAILFILE: 'resultFailFile',
  RESULTFIRSTFILE: 'resultFirstFile',
  SONGSOUNDMODE: 'songSoundMode',
  BGAOVERFLOW: 'bgaOverflow',
  DISPLAYBPM: 'displayBPM',
  TARGETHASH: 'targetHash',
  SOUNDFONT: 'soundFont',
};

/** The `#LNOBJ` variants: every line adds an end-object id, as `#LNOBJ` lines do. */
const OBJECT_LIST_HEADER_FIELDS: Readonly<Record<string, ObjectListField>> = {
  CNOBJ: 'cnObjs',
  HCNOBJ: 'hcnObjs',
  HLNOBJ: 'hlnObjs',
};

const STRING_FIELDS: readonly StringField[] = Object.values(STRING_HEADER_FIELDS);
const OBJECT_LIST_FIELDS: readonly ObjectListField[] = Object.values(OBJECT_LIST_HEADER_FIELDS);

/** Header commands, in output order, with the field each one is kept in. */
export const EXTENSION_HEADER_COMMANDS: ReadonlyArray<readonly [command: string, field: StringField]> =
  Object.entries(STRING_HEADER_FIELDS);

/** The `#LNOBJ` variants, in output order, with the field each one is kept in. */
export const END_OBJECT_HEADER_COMMANDS: ReadonlyArray<readonly [command: string, field: ObjectListField]> =
  Object.entries(OBJECT_LIST_HEADER_FIELDS);

/** Whether `command` (uppercased) is a header only KaleidBeat defines. */
export function isExtensionHeaderCommand(command: string): boolean {
  return command in STRING_HEADER_FIELDS || command in OBJECT_LIST_HEADER_FIELDS;
}

/** Whether `command` adds up over several lines instead of replacing the earlier line. */
export function isRepeatableExtensionHeaderCommand(command: string): boolean {
  return command in OBJECT_LIST_HEADER_FIELDS;
}

/** Whether `json` already holds a value for the KaleidBeat header `command` (uppercased). */
export function hasExtensionHeaderValue(json: BeMusicJSON, command: string): boolean {
  const field = STRING_HEADER_FIELDS[command] ?? OBJECT_LIST_HEADER_FIELDS[command];
  return field !== undefined && json.bms[field] !== undefined;
}

/**
 * Stores a KaleidBeat header line in its `json.bms` field. Returns `false` when `command` is not one of them, so the
 * caller falls through to its own handling. An empty value is ignored, as for the other extension headers.
 */
export function applyExtensionHeaderLine(json: BeMusicJSON, command: string, value: string, base: 36 | 62): boolean {
  const stringField = STRING_HEADER_FIELDS[command];
  if (stringField !== undefined) {
    if (value.length > 0) json.bms[stringField] = value;
    return true;
  }
  const listField = OBJECT_LIST_HEADER_FIELDS[command];
  if (listField !== undefined) {
    if (value.length > 0) {
      json.bms[listField] = [...(json.bms[listField] ?? []), normalizeObjectKey(value, base)];
    }
    return true;
  }
  return false;
}

/** The fields of this module a Be-Music JSON document's `bms` object holds, without anything malformed. */
export type ExtensionHeaderFields = Partial<Pick<BeMusicJSON['bms'], 'bmd' | ObjectListField | StringField>>;

/** Reads the fields of this module from the `bms` object of a Be-Music JSON document, dropping malformed values. */
export function normalizeExtensionHeaders(input: unknown, base: 36 | 62): ExtensionHeaderFields {
  const normalized: ExtensionHeaderFields = {};
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return normalized;
  const raw = input as Record<string, unknown>;
  if (raw.bmd === true) normalized.bmd = true;
  for (const field of OBJECT_LIST_FIELDS) {
    const list = raw[field];
    if (!Array.isArray(list)) continue;
    const ids = list.filter((value): value is string => typeof value === 'string' && value.length > 0);
    if (ids.length > 0) normalized[field] = ids.map((value) => normalizeObjectKey(value, base));
  }
  for (const field of STRING_FIELDS) {
    const value = raw[field];
    if (typeof value === 'string' && value.length > 0) normalized[field] = value;
  }
  return normalized;
}
