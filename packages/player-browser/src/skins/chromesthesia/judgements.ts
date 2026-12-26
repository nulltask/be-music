import {
  effectProfile,
  flashingGreatColor,
  isFlashingGreat,
  judgeDisplayWord,
  resolveLanePlayLabel,
  type BeMusicGameplayLayout,
  type BeMusicJudgmentState,
  type BeMusicSide,
} from '@be-music/player-skin-sdk';
import { figure, formatCount, label, type HUDDraw, type Runtime } from './hud.ts';
import { popScale } from './spring.ts';
import { AQUA, FAST_COLOR, STAR, GOLD, JUDGE_COLORS, PRISM, RED, SLOW_COLOR, VOID } from './style.ts';

/** Early, late, and on the note's time. */
const DETAIL_COLORS = { fast: FAST_COLOR, slow: SLOW_COLOR, just: STAR } as const;
const DETAIL_LANES = { keys: 'KEY', scratch: 'SCR' } as const;
/** Between the keys' and the scratch's timings when both are shown, and between the timing and the target's row. */
const DETAIL_SPREAD = 84;
const DETAIL_ROW = 13;
/** The dark round the word and the combo, which keeps them readable over a note. */
const SHADE = { color: VOID, alpha: 1, blur: 4, distance: 0 } as const;
/** Ahead of the target, behind it, and level. */
const DIFF_COLORS = { ahead: AQUA, behind: RED, even: STAR } as const;

/**
 * The judgement word and the combo under it, in the middle of each side's lanes at `wordY`, with the timing and the
 * target's difference above. A new judgement lands like a drop: a little large, a touch small, still.
 */
export function drawJudgements(draw: HUDDraw, runtime: Runtime, layout: BeMusicGameplayLayout, wordY: number): void {
  const { playfield } = layout;
  const liftOf = (side: BeMusicSide): number =>
    (playfield.sides[side]?.judgementY ?? playfield.judgementY) - playfield.judgementY;
  for (const side of ['1P', '2P'] as const) {
    const bounds = playfield.sides[side];
    const mode = resolveLanePlayLabel(runtime, side);
    if (!bounds || !mode) continue;
    label(draw, mode, (bounds.left + bounds.right) / 2, wordY + liftOf(side) - 28, {
      fill: STAR,
      letterSpacing: 2,
      anchorX: 0.5,
      maxWidth: bounds.right - bounds.left - 12,
    });
  }
  const maxWidth = playfield.sides['2P'] ? 122 : 180;
  for (const state of shownJudgements(runtime)) {
    const bounds = playfield.sides[state.side];
    drawJudgement(draw, runtime, state, {
      x: bounds ? (bounds.left + bounds.right) / 2 : playfield.centerX,
      y: wordY + liftOf(state.side),
      maxWidth,
    });
  }
}

/** Each side's judgement, or the last one alone when the host does not tell the sides apart. */
function shownJudgements(runtime: Runtime): BeMusicJudgmentState[] {
  const sides = runtime.judgeSides?.filter(({ judge }) => typeof judge === 'string' && judge.length > 0) ?? [];
  if (sides.length > 0 || !runtime.lastJudge) return sides;
  return [{ side: '1P', judge: runtime.lastJudge, combo: runtime.combo } as BeMusicJudgmentState];
}

function drawJudgement(
  draw: HUDDraw,
  runtime: Runtime,
  { side, judge = '', combo, details = [], targetDiff }: BeMusicJudgmentState,
  { x, y, maxWidth }: { x: number; y: number; maxWidth: number },
): void {
  const { nowMs } = draw;
  const { amount } = effectProfile(runtime.effects);
  const landed = nowMs - (runtime.judgeAtMs ?? Number.NEGATIVE_INFINITY);
  const flashing = isFlashingGreat(judge);
  const color = flashing ? flashingGreatColor(nowMs, PRISM) : (JUDGE_COLORS[judge] ?? STAR);
  label(draw, judgeDisplayWord(judge), x, y, {
    size: 16,
    fill: color,
    letterSpacing: 4,
    anchorX: 0.5,
    maxWidth,
    scale: popScale(landed, 0.24 * amount),
    dropShadow: SHADE,
  });

  // A play label (AUTO PLAY, REPLAY) takes the first row over the word.
  const detailY = y - (resolveLanePlayLabel(runtime, side) === undefined ? 22 : 44);
  details.forEach(({ lane, text, tone }, index) => {
    const offset = details.length > 1 ? (index - (details.length - 1) / 2) * DETAIL_SPREAD : 0;
    figure(draw, lane === undefined ? text : `${DETAIL_LANES[lane]} ${text}`, x + offset, detailY, 9, {
      fill: DETAIL_COLORS[tone],
      letterSpacing: 1,
      anchorX: 0.5,
      maxWidth: details.length > 1 ? DETAIL_SPREAD - 6 : maxWidth,
    });
  });
  if (targetDiff) {
    figure(draw, targetDiff.text, x, detailY - (details.length > 0 ? DETAIL_ROW : 0), 9, {
      fill: DIFF_COLORS[targetDiff.tone],
      letterSpacing: 1,
      anchorX: 0.5,
      maxWidth,
    });
  }

  const count = countsCombo(judge) ? Math.max(0, Math.floor(combo ?? 0)) : 0;
  if (count <= 0) return;
  const zone = count >= 200;
  figure(draw, formatCount(count), x, y + 28, 22, {
    fill: zone ? GOLD : STAR,
    anchorX: 0.5,
    maxWidth: Math.max(60, maxWidth - 40),
    scale: popScale(landed, (count % 100 === 0 ? 0.42 : 0.13) * amount),
    dropShadow: SHADE,
  });
}

function countsCombo(judge: string): boolean {
  return judge === 'PERFECT' || judge === 'GREAT' || judge === 'GOOD';
}
