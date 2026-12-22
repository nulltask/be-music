import {
  audioDrive,
  backSpinChevron,
  comboTier,
  effectProfile,
  hellChargeZigzag,
  longNoteCentreLineAlpha,
  resolveHellChargeLook,
  resolveLaneRuns,
  resolveLongNoteMarks,
  resolveNoteHeight,
  type BeMusicLaneKind,
} from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import {
  keyBeamGradient,
  wheelArrowPoints,
  type PixiLanesContext,
  type PixiLongNoteContext,
  type PixiNoteContext,
} from '../../pixi-kit/index.ts';
import { haloPalette, MINT_GOLD, PEARL, CORAL } from './palette.ts';

const { base: BASE, secondary: GOLD } = MINT_GOLD;
const DISC = { note: GOLD, light: 'secondary', bed: 0x171822 } as const;
export const LANE_INK: Record<
  BeMusicLaneKind,
  { note: number; light: 'primary' | 'secondary' | 'accent'; bed: number }
> = {
  white: { note: PEARL, light: 'primary', bed: 0x102436 },
  black: { note: 0x638cff, light: 'accent', bed: BASE },
  scratch: DISC,
  'wheel-up': DISC,
  'wheel-down': DISC,
};

export function renderLanes({
  graphics: g,
  lanes,
  beatPhase,
  combo,
  audio,
  effects,
  settings,
}: PixiLanesContext): void {
  const colors = haloPalette(settings);
  const profile = effectProfile(effects);
  const drive = audioDrive(audio, effects);
  const pulse = profile.amount * (1 - beatPhase) ** 2;
  const wash = 0.04 + 0.15 * pulse + 0.12 * drive.bass + 0.025 * comboTier(combo ?? 0) * profile.amount;
  for (const { x, w, kind, top, bottom, beam } of lanes) {
    const { bed } = LANE_INK[kind];
    const light = colors[LANE_INK[kind].light];
    const h = Math.max(1, bottom - top);
    g.rect(x, top, w, h).fill(bed);
    if (beam > 0) {
      const reach = Math.min(h, 250);
      g.rect(x, bottom - reach, w, reach).fill({ fill: keyBeamGradient(light), alpha: 0.78 * beam });
    }
    g.rect(x, top, 0.7, h).fill({ color: colors.accent, alpha: 0.24 });
    // A short key under each line keeps input visible in touch play and above a lifted keyboard.
    g.roundRect(x + 1, bottom + 3, w - 2, 9, 2).fill({ color: light, alpha: 0.14 + 0.76 * beam });
    const arrow = wheelArrowPoints(kind, x + w / 2, bottom + 7.5, Math.min(3, (w - 2) / 3));
    if (arrow) g.poly(arrow).fill(beam > 0.6 ? BASE : light);
  }
  // Side-specific LIFT: neither the line nor its reflection should cross the gap between banks.
  for (const { left, right } of resolveLaneRuns(lanes)) {
    const lane = lanes.find(({ x }) => x === left)!;
    const { bottom, top } = lane;
    const reach = Math.min(bottom - top, 48 + pulse * 52);
    g.rect(right - 0.7, top, 0.7, bottom - top).fill({ color: colors.accent, alpha: 0.24 });
    g.rect(left, bottom - reach, right - left, reach).fill({ fill: keyBeamGradient(colors.primary), alpha: wash });
    g.rect(left, bottom - 3, right - left, 3).fill(colors.primary);
    g.rect(left, bottom - 2, right - left, 1).fill(PEARL);
  }
}

/** The bottom edge marks the exact hit time. Keep an uninterrupted lip even on the narrow keyboard lanes. */
function cap(g: Graphics, x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
  const r = Math.min(2, h / 3);
  g.roundRect(x, y - h - 1, w, h + 2, r + 1).fill({ color: 0x020611, alpha });
  g.roundRect(x + 0.6, y - h, w - 1.2, h, r).fill({ color, alpha });
  g.roundRect(x + 1.5, y - h, w - 3, 1, 0.5).fill({ color: 0xffffff, alpha: alpha * 0.8 });
  g.rect(x + 1.5, y - 1, w - 3, 1).fill({ color: BASE, alpha: alpha * 0.2 });
}

export function renderNote({ graphics, x, y, w, kind, whiteLaneWidth }: PixiNoteContext): void {
  cap(graphics, x, y, w, resolveNoteHeight(w, whiteLaneWidth), LANE_INK[kind].note);
}

export function renderMine({ graphics: g, x, y, w, whiteLaneWidth }: PixiNoteContext): void {
  const h = resolveNoteHeight(w, whiteLaneWidth);
  cap(g, x, y, w, h, CORAL);
  // Fixed diagonal notches distinguish a mine even without colour or motion.
  const step = Math.min(6, w / 3);
  for (let i = x + step; i < x + w - 1; i += step) {
    g.moveTo(i - step * 0.45, y - 0.5).lineTo(i, y - h + 0.5);
  }
  g.stroke({ width: 1.8, color: 0x711535 });
}

export function renderLongNote(context: PixiLongNoteContext): void {
  const { graphics: g, x, w, kind, top, bottom, whiteLaneWidth, state, nowMs, releasedElapsedMs } = context;
  const { note, light } = LANE_INK[kind];
  const h = resolveNoteHeight(w, whiteLaneWidth);
  const marks = resolveLongNoteMarks(context);
  const look = marks.hellCharge ? resolveHellChargeLook(state, nowMs) : undefined;
  const glow = look?.glow ?? (state === 'held' ? 1 : 0);
  const color = look?.color ?? MINT_GOLD[light];
  const height = Math.max(1, bottom - top);
  g.rect(x + 1, top - h, w - 2, height).fill({ color, alpha: 0.21 + 0.18 * glow });
  g.rect(x + 1, top - h, 1, height)
    .rect(x + w - 2, top - h, 1, height)
    .fill({ color, alpha: 0.65 });
  const alpha = longNoteCentreLineAlpha(releasedElapsedMs);
  if (alpha > 0 && look) {
    const zigzag = hellChargeZigzag(x, w, top - h, bottom - h, { nowMs, flow: look.flow });
    if (zigzag.length >= 4) g.poly(zigzag, false).stroke({ color: look.lineColor, width: 2, alpha });
  } else if (alpha > 0) {
    g.rect(x + w / 2 - 0.75, top - h, 1.5, height).fill({ color: PEARL, alpha: alpha * 0.68 });
  }
  cap(g, x, bottom, w, h, note);
  cap(g, x, top, w, h, note, marks.judgedTail ? 1 : 0.4);
  if (marks.backSpin) {
    g.poly(backSpinChevron(x, w, top, h))
      .fill(BASE)
      .stroke({ color: PEARL, width: 0.8 });
  }
}
