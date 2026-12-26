// Strict-typed normalization for beatoraja's `judge` element.
//
// Each entry in `skin.judge` configures the per-side judgement display: 6 graphics (PERFECT,
// GREAT, GOOD, BAD, POOR, MISS) and an optional 6-entry parallel set of "number" graphics for
// showing the early/late ms offset. Both are author-shaped as `Destination`-style objects with
// their own `id` / `timer` / `dst[]` keyframes — meaning the skin authors them as if each
// judgement kind is its own destination.
//
// We don't render judge entries through a dedicated render kind — instead we **expand** the
// per-kind sub-destinations into the normal destination list with the appropriate per-judge op
// gate (`P1_JUDGE_PERFECT = 241`, etc.) and a synthesized `id` matching the sub-entry's `id`.
// The standard image / value pipeline then handles them: the op gate makes only the active
// judge kind visible, and the existing timer / dst-keyframe sampler handles the per-judge
// fly-in / fade-out animation.
//
// `index` selects the player side (0 = 1P, 1 = 2P, 2 = the third plate of 9 KEYS). `shift` slides the word left by half
// the width of its combo number.

import { flattenBeatorajaElements } from './base.ts';
import { finiteNumber, numberArrayField, numberField } from './convert.ts';
import type { BeatorajaImageId } from './image.ts';
import {
  SYNTHETIC_NUM_JUDGE_COMBO_1P,
  SYNTHETIC_NUM_JUDGE_COMBO_2P,
  SYNTHETIC_NUM_JUDGE_COMBO_3P,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P,
  SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P,
  SYNTHETIC_OP_JUDGE_DISPLAY_HIDDEN,
} from '../runtime-ids.ts';
import type { BeatorajaValueElement } from './value.ts';

/**
 * One `judge[]` entry as authored. The renderer's expansion pass consumes this and emits 12
 * synthetic destinations (6 images + 6 numbers) targeting the standard destination pipeline.
 */
export interface BeatorajaJudgeElement {
  /** Author-given id. Not directly used by the renderer; preserved for diagnostics. */
  id: string;
  /** Player side. 0 = 1P, 1 = 2P. Drives which `_*P_JUDGE_*` op set the gates use. */
  index: number;
  /** Per-judge image destinations (PG / GR / GD / BD / PR / MS, in that order). */
  images: ReadonlyArray<Readonly<Record<string, unknown>>>;
  /** Per-judge combo number destinations. Same order as images; BAD, POOR and MISS draw none. */
  numbers: ReadonlyArray<Readonly<Record<string, unknown>>>;
  /** Slides the word left by half the width of its combo number, so the two stay centred together. */
  shift: boolean;
}

export function normalizeBeatorajaJudges(input: unknown): BeatorajaJudgeElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaJudgeElement[] = [];
  for (const entry of flattened) {
    const f = entry.fields;
    const id = typeof f.id === 'string' ? f.id : typeof f.id === 'number' ? String(f.id) : undefined;
    if (id === undefined) continue;
    out.push({
      id,
      index: numberField(f, 'index', 0),
      images: arrayField(f.images),
      numbers: arrayField(f.numbers),
      shift: typeof f.shift === 'boolean' ? f.shift : false,
    });
  }
  return out;
}

/**
 * Per-judge op codes per side (1P / 2P / 3P), in PG → MS order. From prop.lua's `_*p_*` block.
 *
 * Side 3 is the POPN-9 third judge plate (`play9.json` `id: 2012`, `index: 2`), whose ops beatoraja 0.9 names
 * `OPTION_3P_*`; `SkinJudge` itself reads the plate's latest judgment, so each plate shows its own BAD, POOR and MISS.
 */
const SIDE_JUDGE_OPS: Record<1 | 2 | 3, ReadonlyArray<number>> = {
  1: [
    241, // _1p_perfect
    242, // _1p_great
    243, // _1p_good
    244, // _1p_bad
    245, // _1p_poor
    246, // _1p_miss
  ],
  2: [
    261, // _2p_perfect
    262, // _2p_great
    263, // _2p_good
    264, // _2p_bad
    265, // _2p_poor
    266, // _2p_miss
  ],
  3: [
    361, // _3p_perfect
    362, // _3p_great
    363, // _3p_good
    364, // OPTION_3P_BAD
    365, // OPTION_3P_POOR
    366, // OPTION_3P_MISS
  ],
};

/**
 * Synthetic "gauge is currently at max" op codes per side (audit 1.2). Mirrors the keys
 * defined in `beatoraja-runtime-ids.ts` (`BEATORAJA_OP.GAUGE_NOW_AT_MAX_*`); kept inline as
 * literal numbers here to avoid a circular import with the broader OP registry. Side 3 (POPN-9
 * third plate) reuses 1P's gauge-max op — POPN-9 plays the single-player gauge.
 */
const SIDE_GAUGE_MAX_OPS: Record<1 | 2 | 3, number> = { 1: 90100, 2: 90101, 3: 90100 };

/**
 * Expand the parsed judge entries into raw destination-shaped records the standard destination
 * pipeline can ingest. Each sub-image / sub-number gains an `op = [...currentOp, judgeKindOp]`
 * gate so only the active judge kind paints. The existing op gate (if the author set one) is
 * preserved by appending — both must be active for visibility.
 *
 * Slot 6 replaces PERFECT's word and number while the gauge is full (`SkinJudge.prepare`); default 9K's `play9.json`
 * authors one. Every image and number is also gated on NOT `SYNTHETIC_OP_JUDGE_DISPLAY_HIDDEN`, so a play that hides
 * the judgment display (LR2's SILENT automatic judge timing) lights that op and the whole `judge[]` display goes.
 *
 * A judge's numbers come before its words, because `SkinJudge.draw` paints the combo first and the word over it.
 * {@link placeBeatorajaJudgeDestinations} puts the records where the skin's `destination[]` names the judge.
 */
export function expandBeatorajaJudgeDestinations(
  judges: ReadonlyArray<BeatorajaJudgeElement>,
  /**
   * Mutable lookup of `value[]` declarations by id. When supplied, judge.numbers[i] children
   * receive upstream's combo-digit-specific treatment:
   *
   *   1. PRE-SHIFT: each child dst's `x` is decremented by `dst.w * value.digit / 2`. Mirrors
   *      `JsonPlaySkinObjectLoader.java:267-270` (`for ani: ani.x -= ani.w * value.digit / 2`).
   *      Effectively converts the authored child.x from "left edge of digit row" to "centre of
   *      digit row".
   *   2. PER-PLATE CLONE: each plate's combo digit gets its own value entry with a plate-suffixed
   *      id (`judgen-pg__plate1` … `__plate3`), centred (`align` 2, which `SkinJudge` hard-codes
   *      whatever the JSON authored) and reading that plate's combo. The matching destination's
   *      `id` is rewritten to the clone. The authored entry stays as it is: beatoraja builds a
   *      `SkinNumber` of its own for the judge, so another destination of the same value still
   *      shows the number its `ref` names.
   *
   * Without these, default `play5.json`'s combo digit "46" rendered far to the right of the
   * judge popup (= 4 leading-blank slot widths × 40 px = 160 px gap before the visible "46"),
   * because the value declaration has `digit:6` with no align field (defaults to RIGHT in our
   * convention) and our fold treated child.x as the left edge of the digit row.
   *
   * Omitting the lookup falls back to the previous behaviour (parent.x + child.x as-is, no
   * align override) — useful for tests that don't need the full skin context.
   */
  valuesById?: Map<BeatorajaImageId, BeatorajaValueElement>,
): Array<Readonly<Record<string, unknown>>> {
  const out: Array<Readonly<Record<string, unknown>>> = [];
  for (const judge of judges) {
    // `judge.index` is the plate index in upstream's `judge[]` array (`SkinJudge(images,
    // numbers, judge.index, judge.shift)`). 0 = 1P plate, 1 = 2P plate, 2 = POPN-9 third plate
    // (only present in `play9.json`-class skins). Map to our `BeatorajaSide` (1 / 2 / 3); any
    // unknown index falls back to side 1 defensively.
    const side: 1 | 2 | 3 = judge.index === 1 ? 2 : judge.index === 2 ? 3 : 1;
    const ops = SIDE_JUDGE_OPS[side];
    // Detect whether the skin authored the modern fullgauge-PG substitute at index 6 (audit
    // 1.2). When it has, beatoraja's `SkinJudge.prepare()` makes `judge[0]` and `judge[6]`
    // mutually exclusive: PG with full gauge → judge[6], PG without full gauge → judge[0].
    // Without this flag the previous TS impl emitted both side-by-side, so default play9's
    // `judgef-pg2` (the only sample skin that authors the slot today) double-rendered on
    // every PG, not just full-gauge PGs.
    const hasFullgaugeSubstitute = judge.images.length > 6 && judge.images[6] !== undefined;
    const gaugeMaxOp = SIDE_GAUGE_MAX_OPS[side];
    // `judge.shift = true` triggers upstream's combo-width-aware repositioning:
    // `nowJudge.region.x += -nowCount.getLength() / 2`. The judge word slides LEFT by
    // half the rendered combo's pixel width, so (word + combo) stays centred on the
    // authored anchor regardless of digit count. Implemented by appending a synthetic
    // offset id that the runtime adapter resolves to the dynamic shift value (= the
    // adapter knows the live combo and slot width).
    // Plate 3 (POPN-9 third plate) falls through to the 2P shift offset — upstream `play9.json`
    // authors `"shift": false` on every plate so this path doesn't fire in practice for POPN-9,
    // but the fallback keeps the contract well-defined if a future skin opts in. Both 1P and 2P
    // shift offsets resolve to a per-plate `-combo_width/2` value in the adapter; a 3P plate
    // would shift by the 2P plate's combo.
    const judgeWordShiftOffsetId = judge.shift
      ? side === 1
        ? SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_1P
        : SYNTHETIC_OFFSET_JUDGE_WORD_SHIFT_2P
      : undefined;
    const words: Array<Readonly<Record<string, unknown>>> = [];
    for (let i = 0; i < judge.images.length; i += 1) {
      const child = judge.images[i];
      if (child === undefined) continue;
      const gate = ops[i] ?? ops[0]!;
      let withGate = addOpGate(child, gate);
      // When a fullgauge substitute is present, gate the PG slot (i=0) on NOT-fullgauge and
      // the substitute slot (i=6) on fullgauge. All other slots (1..5, plus 7+ aliases)
      // keep their per-tier op only.
      if (hasFullgaugeSubstitute && i === 0) {
        withGate = addOpGate(withGate, -gaugeMaxOp);
      } else if (hasFullgaugeSubstitute && i === 6) {
        withGate = addOpGate(withGate, gaugeMaxOp);
      }
      // Append the judge-word-shift offset so each judgef-* destination that has a combo beside it picks up
      // the dynamic `-combo_width/2` x adjustment from the adapter. BAD, POOR and MISS have none and stay put.
      if (judgeWordShiftOffsetId !== undefined && (i < 3 || i === 6)) {
        withGate = appendOffset(withGate, judgeWordShiftOffsetId);
      }
      // `SkinJudge` draws its word and number itself, past the clip `Skin.drawObject` puts around an object.
      words.push({ ...addOpGate(withGate, -SYNTHETIC_OP_JUDGE_DISPLAY_HIDDEN), ignoresClip: true });
    }
    // judge.numbers[] (the ms / count readouts paired with each judge tier) are only emitted
    // for the top three tiers (PG / GR / GD) per beatoraja's `SkinJudge.java:96`:
    //   `nowCount = judgenow < 3 ? count[judgenow] : null;`
    // Tiers 3..5 (BD / PR / MS) get NO number — beatoraja deliberately hides the readout on
    // failed judgments so a stale combo / FAST-SLOW digit doesn't linger over a miss splash.
    //
    // A number's place is relative to its word's as the word stands each frame, offsets and motion included, and it
    // shows only with the word. So each number carries its word (`parent`), before the `shift` that moves the word alone.
    const slots: Array<{ number: number; word: number; gate: number; gaugeGate?: number }> = [];
    for (let i = 0; i < Math.min(judge.numbers.length, 3); i += 1) slots.push({ number: i, word: i, gate: ops[i]! });
    // With the gauge full, PERFECT's number stands beside whichever word shows, and slot 6 replaces it when authored.
    const hasFullgaugeNumber = judge.numbers.length > 6 && judge.numbers[6] !== undefined;
    if (slots.length > 0 && (hasFullgaugeSubstitute || hasFullgaugeNumber)) {
      slots[0]!.gaugeGate = -gaugeMaxOp;
      const [number, word] = [hasFullgaugeNumber ? 6 : 0, hasFullgaugeSubstitute ? 6 : 0];
      slots.push({ number, word, gate: ops[0]!, gaugeGate: gaugeMaxOp });
    }
    for (const slot of slots) {
      const child = judge.numbers[slot.number];
      const parent = judge.images[slot.word];
      if (child === undefined) continue;
      // Look up the matching `value[]` declaration to apply the combo-digit-specific
      // adjustments (see {@link expandBeatorajaJudgeDestinations}'s `valuesById` doc).
      const valueId = typeof child.id === 'string' || typeof child.id === 'number' ? child.id : undefined;
      const originalValue = valueId !== undefined ? valuesById?.get(valueId as BeatorajaImageId) : undefined;
      const valueDigit = originalValue !== undefined ? Math.max(1, Math.trunc(originalValue.digit)) : undefined;
      const number = valueDigit !== undefined ? centreDigits(child, valueDigit) : child;
      // Each plate reads its own latched combo (`SkinJudge.java:108`, `getNowCombo(player)`), so each gets its own clone.
      const perPlateRef =
        side === 1
          ? SYNTHETIC_NUM_JUDGE_COMBO_1P
          : side === 2
            ? SYNTHETIC_NUM_JUDGE_COMBO_2P
            : SYNTHETIC_NUM_JUDGE_COMBO_3P;
      let numberId = number.id;
      if (originalValue !== undefined && valuesById !== undefined && valueId !== undefined) {
        const clonedId = `${String(valueId)}__plate${side}` as unknown as BeatorajaImageId;
        if (!valuesById.has(clonedId)) {
          valuesById.set(clonedId, { ...originalValue, id: clonedId, align: 2, ref: perPlateRef });
        }
        numberId = clonedId;
      }
      // Stamp the (possibly-cloned) value id on the destination so the renderer's value lookup
      // picks up THIS plate's ref / align rather than the shared original's.
      let gated = addOpGate(numberId === number.id ? number : { ...number, id: numberId }, slot.gate);
      if (slot.gaugeGate !== undefined) gated = addOpGate(gated, slot.gaugeGate);
      // `setRelative(true)`: the number takes its place from the word, which already carries the shared offsets.
      out.push({
        ...addOpGate(gated, -SYNTHETIC_OP_JUDGE_DISPLAY_HIDDEN),
        ...(parent !== undefined ? { parent } : {}),
        relative: true,
        ignoresClip: true,
      });
    }
    out.push(...words);
  }
  return out;
}

/**
 * Replaces each `destination[]` entry that names a `judge[]` element with that judge's expanded records, so the judge
 * words and combo numbers are drawn at the entry's place in the skin's order (`JSONSkinLoader` adds one `SkinJudge`
 * there). A judge no destination names is never drawn: ModernChic declares five layouts and names the chosen one.
 *
 * An entry inside an `if` / `values` group stays inside it. Conditions of an entry count only when it has keyframes of
 * its own, since beatoraja sets them along with the keyframes.
 */
export function placeBeatorajaJudgeDestinations(
  destinations: unknown,
  judges: ReadonlyArray<BeatorajaJudgeElement>,
  valuesById?: Map<BeatorajaImageId, BeatorajaValueElement>,
): ReadonlyArray<unknown> {
  if (!Array.isArray(destinations)) return [];
  if (judges.length === 0) return destinations;
  const out: unknown[] = [];
  for (const entry of destinations as ReadonlyArray<unknown>) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      out.push(entry);
      continue;
    }
    const record = entry as Readonly<Record<string, unknown>>;
    if (Array.isArray(record.if)) {
      const nested = Array.isArray(record.values) ? record.values : record.value === undefined ? [] : [record.value];
      out.push({ if: record.if, values: placeBeatorajaJudgeDestinations(nested, judges, valuesById) });
      continue;
    }
    const id = typeof record.id === 'string' || typeof record.id === 'number' ? String(record.id) : undefined;
    const judge = id === undefined ? undefined : judges.find((candidate) => candidate.id === id);
    if (judge === undefined) {
      out.push(entry);
      continue;
    }
    const op = Array.isArray(record.dst) && record.dst.length > 0 && Array.isArray(record.op) ? record.op : [];
    for (const expanded of expandBeatorajaJudgeDestinations([judge], valuesById)) {
      out.push(op.reduce<Readonly<Record<string, unknown>>>((acc, code) => addOpGate(acc, code), expanded));
    }
  }
  return out;
}

/**
 * A combo number with each keyframe's `x` moved left by half its digits' width, so the authored `x` is their middle
 * (`JsonPlaySkinObjectLoader`: `ani.x -= ani.w * value.digit / 2`). A keyframe without an `x` carries the one before it.
 */
function centreDigits(number: Readonly<Record<string, unknown>>, digit: number): Readonly<Record<string, unknown>> {
  if (!Array.isArray(number.dst)) return number;
  const centre = (keyframe: unknown): unknown => {
    if (Array.isArray(keyframe)) return keyframe.map(centre);
    if (!isRecord(keyframe)) return keyframe;
    if (isRecord(keyframe.value)) return { ...keyframe, value: centre(keyframe.value) };
    if (Array.isArray(keyframe.values)) return { ...keyframe, values: keyframe.values.map(centre) };
    const x = finiteNumber(keyframe.x);
    return x === undefined ? keyframe : { ...keyframe, x: x - Math.trunc((numberField(keyframe, 'w', 0) * digit) / 2) };
  };
  return { ...number, dst: number.dst.map(centre) };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Append an offset id to the destination's `offsets[]` array. Used to plumb the
 * synthetic judge-word-shift id through the standard offset-summing path so the runtime
 * adapter's `resolveOffset` can supply the dynamic `-combo_width/2` x offset.
 */
function appendOffset(child: Readonly<Record<string, unknown>>, offsetId: number): Readonly<Record<string, unknown>> {
  return { ...child, offsets: [...numberArrayField(child, 'offsets'), offsetId] };
}

/**
 * Produce a copy of the destination record with `op` extended to AND-include `gateOp`. If the
 * source already has an `op` array, the new code is appended; otherwise a fresh single-element
 * array is set. Other fields pass through unchanged — this is a lightweight clone that doesn't
 * deep-copy the `dst[]` keyframes (those are read-only at this point).
 */
function addOpGate(child: Readonly<Record<string, unknown>>, gateOp: unknown): Readonly<Record<string, unknown>> {
  return { ...child, op: [...(Array.isArray(child.op) ? (child.op as readonly unknown[]) : []), gateOp] };
}

function arrayField(value: unknown): ReadonlyArray<Readonly<Record<string, unknown>>> {
  if (!Array.isArray(value)) return [];
  const out: Array<Readonly<Record<string, unknown>>> = [];
  for (const v of value) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      out.push(v as Readonly<Record<string, unknown>>);
    }
  }
  return out;
}
