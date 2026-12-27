import { parseOptionWordDeclaration, type OptionWord } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';

/** The bmson `info` fields that name a file, with the `json.bms` field of the BMS header each one stands for. */
const FILE_FIELDS = [
  ['midi_file', 'midiFile'],
  ['chara_file', 'charFile'],
  ['loading_image', 'loadingFile'],
  ['ready_image', 'readyFile'],
  ['decide_music', 'decideFile'],
  ['playstop_music', 'playStopFile'],
  ['result_music', 'resultFile'],
  ['result_clear_music', 'resultClearFile'],
  ['result_fail_music', 'resultFailFile'],
  ['result_first_music', 'resultFirstFile'],
  ['target_hash', 'targetHash'],
] as const satisfies ReadonlyArray<readonly [string, keyof BeMusicJSON['bms']]>;

/** Boolean `info` fields that turn an `#OPTION` word on. */
const OPTION_FLAG_FIELDS: ReadonlyArray<readonly [field: string, word: OptionWord]> = [
  ['enable_constant', 'CONSTANT'],
  ['enable_forecast', 'FORECAST'],
  ['display_invisible', 'DISPLAYINVISIBLE'],
];

/** The unknown fields of `info` and `bga` this module reads as BMS headers. */
export const BMSON_HEADER_FIELDS: Readonly<Record<'info' | 'bga', readonly string[]>> = {
  info: [
    'display_bpm',
    'difficulty',
    'comment',
    'song_sound_mode',
    'options',
    ...[...FILE_FIELDS, ...OPTION_FLAG_FIELDS].map(([field]) => field),
  ],
  bga: ['poor_mode'],
};

const DIFFICULTY_NAMES: Readonly<Record<string, number>> = {
  BEGINNER: 1,
  NORMAL: 2,
  HYPER: 3,
  ANOTHER: 4,
  INSANE: 5,
};

/**
 * Reads the KaleidBeat `info` and `bga` fields that stand for a BMS header into the fields the BMS header fills, so a
 * bmson chart plays them as the BMS chart does. The fields stay in the document's unknown fields too, which is how the
 * bmson writer puts them back.
 */
export function applyBmsonHeaderFields(json: BeMusicJSON, info: unknown, bga: unknown): void {
  if (isRecord(info)) {
    if (typeof info.display_bpm === 'number' && Number.isFinite(info.display_bpm) && info.display_bpm > 0)
      json.bms.displayBPM = String(info.display_bpm);
    const difficulty = parseBmsonDifficulty(info.difficulty);
    if (difficulty !== undefined) json.metadata.difficulty = difficulty;
    if (typeof info.comment === 'string' && info.comment.length > 0) json.metadata.comment = info.comment;
    for (const [field, target] of FILE_FIELDS) {
      const value = info[field];
      if (typeof value === 'string' && value.length > 0) json.bms[target] = value;
    }
    const soundMode = typeof info.song_sound_mode === 'string' ? info.song_sound_mode.trim().toUpperCase() : '';
    if (soundMode === 'EXCLUSIVE' || soundMode === 'MIX') json.bms.songSoundMode = soundMode;
    const words = parseBmsonOptionWords(info);
    if (words.length > 0) {
      const declaration = words.join(' ');
      json.bms.options = [...(json.bms.options ?? []), declaration];
      json.bms.option = declaration;
    }
  }
  if (isRecord(bga)) {
    const poorMode = bga.poor_mode;
    if (poorMode === 0 || poorMode === 1 || poorMode === 2) json.bms.poorBGA = String(poorMode);
  }
}

/**
 * `info.difficulty`: `1`–`5`, or the name of one of the five difficulties in any case. Anything else (`0`, out of
 * range, another name) gives `undefined`, and the difficulty is estimated from `chart_name` as before.
 */
export function parseBmsonDifficulty(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 5 ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toUpperCase();
  if (/^[1-5]$/.test(text)) return Number(text);
  return DIFFICULTY_NAMES[text];
}

/**
 * The `#OPTION` words a bmson chart declares, uppercased, each once: the strings of `info.options` that name one (in
 * any case, `_` and `-` ignored), then the boolean fields that turn one on. A string that holds anything else, a source
 * prefix such as `774:` included, is left out, so it never reaches the readers of other `#OPTION` declarations.
 */
export function parseBmsonOptionWords(info: Readonly<Record<string, unknown>>): OptionWord[] {
  const words: OptionWord[] = [];
  const add = (word: OptionWord): void => {
    if (!words.includes(word)) words.push(word);
  };
  if (Array.isArray(info.options)) {
    for (const entry of info.options) {
      if (typeof entry !== 'string') continue;
      const declaration = parseOptionWordDeclaration(entry);
      if (declaration === undefined || declaration.unknown.length > 0 || declaration.words.length !== 1) continue;
      add(declaration.words[0]!);
    }
  }
  for (const [field, word] of OPTION_FLAG_FIELDS) {
    if (info[field] === true) add(word);
  }
  return words;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
