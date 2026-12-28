/** The missed notes of a skin that lets them fall below the judgement line (`PlayfieldSkin.missedNotes`). */

import { findFirstIndexAtOrAfter } from '@be-music/shared-utils/core';
import { drawLabel } from '../../../stage/draw-label.ts';
import type { PlayfieldLaneRect, PlayfieldMissedNotes } from '../../types.ts';
import type { PlayfieldContext, RuntimeNote } from './context.ts';
import { resolveDummyNoteAlpha } from './dummy-note.ts';

/** Whether the scrolling notes leave `note` out: one judged and not missed goes at once where the missed ones fall. */
export function isHitNoteGone(note: RuntimeNote, missed: Pick<PlayfieldMissedNotes, 'has'>): boolean {
  return note.endBeat === undefined && note.judged && !missed.has(note);
}

export interface FallingNote {
  readonly note: RuntimeNote;
  readonly lane: PlayfieldLaneRect;
  /** How far below the judgement line it is. */
  readonly fall: number;
}

/**
 * The missed tap notes on their way down at `nowSeconds`, the latest first. `keepsUnjudged`: a note no judgment has
 * come for is on its way too, for drawing rules that do not hold it on the line themselves.
 */
export function listFallingNotes(input: {
  readonly notes: readonly RuntimeNote[];
  readonly missed: PlayfieldMissedNotes;
  readonly nowSeconds: number;
  readonly keepsUnjudged: boolean;
  laneOf(channel: string): PlayfieldLaneRect | undefined;
}): FallingNote[] {
  const { notes, missed, nowSeconds } = input;
  const falling: FallingNote[] = [];
  for (let index = findFirstIndexAtOrAfter(notes, nowSeconds, (note) => note.seconds) - 1; index >= 0; index -= 1) {
    const note = notes[index]!;
    const lane = input.laneOf(note.channel);
    if (lane === undefined) continue;
    const fall = missed.fallOf(note.seconds, nowSeconds, lane);
    if (fall === undefined) break;
    if (note.endBeat !== undefined || note.conditionalHidden === true) continue;
    if (note.judged ? missed.has(note) : input.keepsUnjudged) falling.push({ note, lane, fall });
  }
  return falling;
}

/** Draws the missed notes over everything on the lanes. */
export function renderMissedNotes(
  ctx: PlayfieldContext,
  missed: PlayfieldMissedNotes,
  nowSeconds: number,
  options: { readonly keepsUnjudged: boolean; laneOf(channel: string): PlayfieldLaneRect | undefined },
): void {
  for (const { note, lane, fall } of listFallingNotes({ notes: ctx.play.notes, missed, nowSeconds, ...options })) {
    const cell = missed.cell(note.channel);
    if (cell?.texture === undefined) continue;
    const sprite = ctx.noteLayerPool.acquireSprite();
    sprite.texture = cell.texture;
    sprite.label = drawLabel(ctx, 'missed-note', note.channel);
    sprite.alpha = resolveDummyNoteAlpha(note);
    sprite.x = lane.x + (lane.w - cell.width) / 2 + (cell.dx ?? 0);
    sprite.y = lane.bottom + fall - cell.height + (cell.dy ?? 0);
    sprite.width = cell.width;
    sprite.height = cell.height;
  }
}
