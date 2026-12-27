import type { LibraryChart } from '@be-music/player-scene-model';
import type { ClearLamp } from '@be-music/player-engine/ruleset';
import { LR2_BAR_BODY_KINDS } from '../ids/index.ts';
import type { LR2BarBodySource, LR2BarLampKind, LR2BarLayout, LR2BarRivalKind } from '../skin.ts';
import { resolveLR2BarLamp } from './records.ts';

/** How long LR2 shows a chart as new: its `titleflash` setting, which starts at 24 hours. */
const NEW_CHART_SECONDS = 24 * 3600;

/**
 * Whether a bar draws its title in the look of a new chart (`#SRC_BAR_TITLE,1`) at `nowMs`, both in ms since the epoch.
 * LR2 counts in whole seconds. A chart whose date is unknown is not new.
 */
export function isLR2NewChart({ addedAtMs }: Pick<LibraryChart, 'addedAtMs'>, nowMs: number): boolean {
  return addedAtMs !== undefined && Math.floor(nowMs / 1000) - Math.floor(addedAtMs / 1000) < NEW_CHART_SECONDS;
}

/**
 * How the player's best EX score compares with the rival's (`#SRC_BAR_RIVAL`): `noplay` without a score of the
 * player's, `undefined`, which draws nothing, without one of the rival's.
 */
export function resolveLR2BarRival(
  exScore: number | undefined,
  rivalExScore: number | undefined,
): LR2BarRivalKind | undefined {
  if (rivalExScore === undefined || rivalExScore < 1) return undefined;
  const own = exScore ?? 0;
  if (own === 0) return 'noplay';
  return own > rivalExScore ? 'win' : own < rivalExScore ? 'lose' : 'draw';
}

/** The lamps a bar draws, by the command that has their pictures. */
export interface LR2BarLamps {
  /** `#SRC_BAR_LAMP`. */
  readonly lamp?: LR2BarLampKind;
  /** `#SRC_BAR_MY_LAMP`. */
  readonly myLamp?: LR2BarLampKind;
  /** `#SRC_BAR_RIVAL_LAMP`. */
  readonly rivalLamp?: LR2BarLampKind;
}

/**
 * The lamps of a bar in LR2: `#SRC_BAR_LAMP` alone, or, on a chart the rival has a score on, the player's and the
 * rival's own pictures in its place. `lamp` is the player's best, absent without a play.
 */
export function resolveLR2BarLamps(
  lamp: ClearLamp | undefined,
  rival: { readonly exScore: number; readonly lamp: ClearLamp } | undefined,
): LR2BarLamps {
  const own = resolveLR2BarLamp(lamp);
  if (rival === undefined || rival.exScore < 1) return { lamp: own };
  return { myLamp: own, rivalLamp: resolveLR2BarLamp(rival.lamp) };
}

/**
 * The pictures that can show each of beatoraja's clears, by its index (0 NO PLAY, 1 FAILED, 2 ASSIST EASY, 3 LIGHT
 * ASSIST EASY, 4 EASY, 5 NORMAL, 6 HARD, 7 EX HARD, 8 FULL COMBO, 9 PERFECT, 10 MAX), the likeliest first: a skin
 * without a picture of the assisted clears, EX HARD, PERFECT or MAX draws EASY's, HARD's or FULL COMBO's.
 */
const DIALECT_LAMP_KINDS: readonly (readonly LR2BarLampKind[])[] = [
  ['noplay'],
  ['failed'],
  ['assist', 'easy'],
  ['lightassist', 'easy'],
  ['easy'],
  ['clear'],
  ['hard'],
  ['exhard', 'hard'],
  ['fullcombo'],
  ['perfect', 'fullcombo'],
  ['max', 'fullcombo'],
];

/**
 * The lamps of a bar on a skin of beatoraja's dialect, from beatoraja's clear indices: the player's from
 * `#SRC_BAR_LAMP`, or against a rival from `#SRC_BAR_MY_LAMP`, each standing in for the other when the skin lacks it, as
 * in beatoraja 0.9.0 (`BarRenderer.getPlayerLamp`; 0.8.9 draws nothing then), and the rival's on top.
 */
export function resolveLR2DialectBarLamps(
  layout: Pick<LR2BarLayout, 'lamps' | 'myLamps' | 'rivalLamps'>,
  clear: number,
  rivalClear?: number,
): LR2BarLamps {
  const lamp = pickLampKind(layout.lamps, clear);
  const myLamp = pickLampKind(layout.myLamps, clear);
  if (rivalClear === undefined) return lamp !== undefined ? { lamp } : { myLamp };
  const rivalLamp = pickLampKind(layout.rivalLamps, rivalClear);
  return { ...(myLamp !== undefined ? { myLamp } : { lamp }), rivalLamp };
}

function pickLampKind(parts: LR2BarLayout['lamps'], clear: number): LR2BarLampKind | undefined {
  return DIALECT_LAMP_KINDS[clear]?.find((kind) => parts.some((part) => part.kind === kind));
}

/**
 * The `#SRC_BAR_BODY` of a bar on a skin of beatoraja's dialect, whose index is beatoraja's kind of bar (0 a chart, 1 a
 * folder, 2 a table, 3 a course, 4 a chart or course the library lacks, 5 a command, 6 a search). A kind the skin has no
 * picture of draws none.
 */
export function pickLR2DialectBarBody(
  bodies: readonly LR2BarBodySource[],
  value: number,
): LR2BarBodySource | undefined {
  const kind = LR2_BAR_BODY_KINDS[value];
  return bodies.find((body) => body.kind === kind);
}
