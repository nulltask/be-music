import { normalizeObjectKey, type BeMusicEvent } from '@be-music/chart-source';
import { classifyExtensionChannel } from './extension-channels.ts';
import { isLongNoteMode, resolveChartLongNoteMode, resolveObjectLongNoteMode } from './note-rules.ts';
import type { ResolvedNote, ResolvedNoteContext } from './resolved-notes.ts';

const BASE62_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * The gauge recovery (a percentage) a KaleidBeat potion object gives when it is taken: its two-character value read
 * as a number in the chart's object-id base, so base 62 in a `#BASE 62` chart and in a `.bmd` chart (`ZZ` is 1295 in
 * base 36 and 2205 in base 62). `00` and anything that is not two digits of the base give 0.
 */
export function resolvePotionRecovery(potionEvent: Pick<BeMusicEvent, 'value'>, base: 36 | 62 = 36): number {
  const value = base === 62 ? potionEvent.value : potionEvent.value.toUpperCase();
  if (value.length !== 2) return 0;
  const high = BASE62_DIGITS.indexOf(value[0]!);
  const low = BASE62_DIGITS.indexOf(value[1]!);
  if (high < 0 || low < 0 || high >= base || low >= base) return 0;
  return high * base + low;
}

/**
 * Resolves KaleidBeat's potion notes (`Fx` / `Gx`) on the lane they sit on, with their gauge recovery: a bmson
 * `potion_notes` entry's exact `recovery`, else the object value. BMS and bmson (whose parser writes these channels
 * for KaleidBeat's `potion_notes`).
 */
export function resolvePotionNotes(context: ResolvedNoteContext): ResolvedNote[] {
  const potions: ResolvedNote[] = [];
  if (!readsExtensionChannels(context)) return potions;
  for (const event of context.sortedEvents) {
    const placed = classifyExtensionChannel(event.channel);
    if (placed?.kind !== 'potion' || isRest(event)) continue;
    const beat = context.beatResolver.eventToBeat(event);
    potions.push({
      kind: 'potion',
      channel: placed.lane,
      beat,
      seconds: context.timing.beatToSeconds(beat),
      sampleKey: normalizeObjectKey(event.value, context.idBase),
      recovery: event.bmson?.recovery ?? resolvePotionRecovery(event, context.idBase),
      event,
    });
  }
  return potions;
}

/**
 * Resolves KaleidBeat's dummy notes (`Hx`-`Ox`): objects drawn like the note they copy and never judged. A dummy long
 * note (`Jx` / `Kx`) is a start and end pair on its lane, as `#LNTYPE 1` pairs `5x` / `6x` objects, and takes the
 * chart's long-note mode for its look, or the type a bmson `dummy_notes` entry gives (`t`); a start nothing ends is a
 * dummy tap. Sorted by beat. BMS and bmson.
 */
export function resolveDummyNotes(context: ResolvedNoteContext): ResolvedNote[] {
  const dummies: Array<{ -readonly [Key in keyof ResolvedNote]: ResolvedNote[Key] }> = [];
  if (!readsExtensionChannels(context)) return dummies;
  let open: Map<string, (typeof dummies)[number]> | undefined;
  for (const event of context.sortedEvents) {
    const placed = classifyExtensionChannel(event.channel);
    if (placed === undefined || isRest(event)) continue;
    if (
      placed.kind !== 'dummy-tap' &&
      placed.kind !== 'dummy-long' &&
      placed.kind !== 'dummy-mine' &&
      placed.kind !== 'dummy-potion'
    )
      continue;
    const beat = context.beatResolver.eventToBeat(event);
    const start = placed.kind === 'dummy-long' ? open?.get(placed.lane) : undefined;
    if (start !== undefined) {
      open!.delete(placed.lane);
      if (beat > start.beat) {
        start.kind = 'ln';
        start.endBeat = beat;
        start.endSeconds = context.timing.beatToSeconds(beat);
        const type = start.event.bmson?.t;
        start.lnMode = isLongNoteMode(type)
          ? type
          : resolveObjectLongNoteMode(start.event, resolveChartLongNoteMode(context.json));
      }
      continue;
    }
    const note: (typeof dummies)[number] = {
      kind: placed.kind === 'dummy-mine' ? 'mine' : placed.kind === 'dummy-potion' ? 'potion' : 'tap',
      channel: placed.lane,
      beat,
      seconds: context.timing.beatToSeconds(beat),
      sampleKey: normalizeObjectKey(event.value, context.idBase),
      dummy: true,
      event,
    };
    if (placed.kind === 'dummy-long') (open ??= new Map()).set(placed.lane, note);
    dummies.push(note);
  }
  return dummies;
}

/** BMS charts, and bmson charts, whose parser writes these channels for KaleidBeat's bmson fields. */
function readsExtensionChannels(context: ResolvedNoteContext): boolean {
  return context.json.sourceFormat === 'bms' || context.json.sourceFormat === 'bmson';
}

function isRest(event: BeMusicEvent): boolean {
  return event.value === '' || event.value === '00';
}
