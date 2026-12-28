import { resolveHDXLongNoteMode } from './hdx-long-note-mode.ts';
import {
  normalizeObjectKey,
  type BeMusicEvent,
  type BeMusicJSON,
  type BeMusicSourceFormat,
} from '@be-music/chart-source';

/**
 * Long-note mode: 1 = LN (no tail judgment), 2 = CN (tail judged), 3 = HCN (tail judged; the gauge ticks while the note
 * passes, up while held and down while released), 4 = HLN (KaleidBeat: the HCN gauge ticks without a tail judgment).
 */
export type LongNoteMode = 1 | 2 | 3 | 4;

/** Whether `value` is a long-note mode a chart can name (`#LNMODE`, bmson `ln_type` and `t`). */
export function isLongNoteMode(value: unknown): value is LongNoteMode {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/**
 * Long-note mode when the chart names none: LN, the LR2-aligned default for a missing BMS `#LNMODE`. beatoraja's bmson
 * extension leaves an unspecified `info.ln_type` to the player's default mode, which is the same LN here.
 */
export const DEFAULT_LONG_NOTE_MODE: LongNoteMode = 1;

/** Chart-level mode: valid #LNMODE > initial HDX LONGMODE > LN; bmson retains its own ln_type rules. */
export function resolveChartLongNoteMode(json: BeMusicJSON): LongNoteMode {
  if (json.sourceFormat === 'bms') {
    const mode = json.bms.lnMode;
    if (isLongNoteMode(mode)) return mode;
    return resolveHDXLongNoteMode(json) ?? DEFAULT_LONG_NOTE_MODE;
  }
  const lnType = json.bmson.info.lnType;
  return isLongNoteMode(lnType) ? lnType : DEFAULT_LONG_NOTE_MODE;
}

/** Gauge damage (a percentage) of a mine whose value carries no usable damage. */
export const DEFAULT_LANDMINE_DAMAGE = 4;
const BASE36_OBJECT_KEY_PATTERN = /^[0-9A-Z]{2}$/;

/**
 * The gauge damage (a percentage) a landmine object deals when hit.
 *
 * Mine damage encodes the value in base-36 regardless of the chart's `#BASE` setting (the damage encoding is a
 * chart-format constant, not an indexed-resource lookup) and ignores case: `0a` under `#BASE 62` is 10, as in beatoraja,
 * and as LR2, which has no `#BASE`, reads it. `_base`, the chart's ID base, therefore changes nothing. LR2 and beatoraja both interpret the value DIRECTLY as the gauge-damage
 * percentage (losak's LR2 mine writeup; jbms-parser passes the raw base-36 value into `MineNote`) — the nanasi-era
 * `value / 2` rule in hitkey's memo is a different lineage and is NOT what LR2 does. `ZZ` (= 1295) therefore wipes any
 * gauge: survival gauges die instantly, GROOVE / EASY hit their 2 % floor.
 *
 * bmson `mine_channels[].notes[].damage` (beatoraja extension) is an explicit per-mine gauge percentage; when present
 * it wins over the BMS value rule because the event value there is the WAV slot, not a damage encoding. `damage: 0` is
 * a valid authored value (a no-damage decoration mine), so the guard checks finiteness rather than truthiness.
 *
 * For a bmson chart (`sourceFormat: 'bmson'`) the value rule never applies: the parser numbers each `mine_channels`
 * WAV slot after the sound channels, so reading it as damage would make the damage depend on how many sound channels
 * the chart has. A bmson mine without a usable `damage` deals zero damage, matching beatoraja.
 *
 * `damageBase` 62 reads the value in base 62 instead, case kept: KaleidBeat reads a `.bmd` chart's mine damage in its
 * object-ID base, and no other player reads `.bmd` (see {@link resolveLandmineDamageBase}).
 */
export function resolveLandmineDamage(
  landmineEvent: Pick<BeMusicEvent, 'value' | 'bmson'>,
  _base: 36 | 62 = 36,
  sourceFormat: BeMusicSourceFormat = 'bms',
  damageBase: 36 | 62 = 36,
): number {
  const bmsonDamage = landmineEvent.bmson?.damage;
  if (typeof bmsonDamage === 'number' && Number.isFinite(bmsonDamage) && bmsonDamage >= 0) {
    return bmsonDamage;
  }
  if (sourceFormat === 'bmson') return 0;
  if (damageBase === 62) {
    const parsed = parseBase62Pair(landmineEvent.value);
    return parsed !== undefined && parsed > 0 ? parsed : DEFAULT_LANDMINE_DAMAGE;
  }
  const objectValue = normalizeObjectKey(landmineEvent.value, 36);
  if (!BASE36_OBJECT_KEY_PATTERN.test(objectValue)) {
    return DEFAULT_LANDMINE_DAMAGE;
  }
  const parsedDamage = Number.parseInt(objectValue, 36);
  if (!Number.isFinite(parsedDamage) || parsedDamage <= 0) {
    return DEFAULT_LANDMINE_DAMAGE;
  }
  return parsedDamage;
}

/**
 * The base a chart's mine damage values are read in: 62 for a KaleidBeat `.bmd` chart, which KaleidBeat reads in its
 * object-ID base (always 62) and no other player reads; 36 for every other chart, `#BASE 62` included, as beatoraja reads
 * them.
 */
export function resolveLandmineDamageBase(json: { readonly bms: { readonly bmd?: boolean } }): 36 | 62 {
  return json.bms.bmd === true ? 62 : 36;
}

const BASE62_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function parseBase62Pair(value: string): number | undefined {
  if (value.length !== 2) return undefined;
  const high = BASE62_DIGITS.indexOf(value[0]!);
  const low = BASE62_DIGITS.indexOf(value[1]!);
  return high < 0 || low < 0 ? undefined : high * 62 + low;
}
