import { drawLabel } from '../../../stage/draw-label.ts';
/** The long notes of the shared playfield: one long note's body and caps. */

import { resolveLongNoteAlpha } from '../../../chart/note-draw-window.ts';
import { resolveButtonColor } from '@be-music/player-skin-sdk';
import { resolvePlayLaneKind } from '../../../skin/be-music/play-lane.ts';
import { renderDefaultLongNote } from './default-playfield.ts';
import { resolveLongNoteTail } from './long-note-tail.ts';
import type { PlayfieldLaneRect } from '../../types.ts';
import type { PlayfieldContext, RuntimeNote } from './context.ts';

/**
 * Renders a long note as a vertical band: LN_BODY tiled (or stretched) between LN_START (lower) and LN_END (upper).
 * The body / caps come from the skin by channel when it draws them (`PlayfieldSkin.noteCell`); otherwise the
 * body falls back to the Be-Music Skin's long-note drawing. A long note missed at the head or let go early draws at
 * half alpha until it goes, as in LR2 ({@link resolveLongNoteAlpha}); a Be-Music Skin gets its `state` and dims it
 * itself. `cut` tells that Visual CONSTANT ends the body at `yEnd` before the note's own end: no end cap is drawn, and
 * nothing is judged there.
 */
export function renderLongNote(
  ctx: PlayfieldContext,
  laneIndex: number,
  note: RuntimeNote,
  lane: PlayfieldLaneRect,
  yStart: number,
  yEnd: number,
  drawBottom: number,
  visibilityAlpha = 1,
  cut = false,
): void {
  const channel = note.channel;
  const state = ctx.play.longNotes.stateOf(channel, note.beat, note.judged);
  // LR2 has no draining hell charge note: a note let go stays at half alpha whatever its gauge does after.
  const alpha = resolveLongNoteAlpha(ctx.play.longNotes.holdStateOf(channel, note.beat, note.judged));
  const releasedAtMs = state === 'dropped' ? ctx.play.longNotes.releasedAtMs(channel, note.beat) : undefined;
  const releasedElapsedMs = releasedAtMs === undefined ? undefined : Math.max(0, ctx.play.playClock() - releasedAtMs);
  // `yStart` / `yEnd` are the chart-time intersections with the judgement line. With the bottom-edge anchor
  // convention (matching LR2 / BMS): - LN_START's *bottom edge* sits at `yStart` (just-timing of the head) - LN_END's
  // *bottom edge* sits at `yEnd` (just-timing of the tail) The body fills the band between them; we clamp the bottom
  // to `drawBottom` — the judgement-line bottom (= `lane.bottom`) unless beatoraja's rules let a long note a negative
  // `#SCROLL` puts below the line draw there — so the body never paints over the keys area below the line, even mid-LN
  // where the head has already passed but the tail is still above.
  const top = Math.max(lane.top - ctx.noteOverscan, Math.min(yStart, yEnd));
  const bottom = Math.min(drawBottom, Math.max(yStart, yEnd));
  const look = ctx.play.resolveLongNoteLook(note);
  const bodyCell = ctx.playfieldSkin.noteCell('lnbody', channel, look);
  if (bodyCell) {
    if (bodyCell.texture) {
      const sprite = ctx.noteLayerPool.acquireSprite();
      sprite.texture = bodyCell.texture;
      sprite.label = drawLabel(ctx, 'ln-body', laneIndex, channel);
      sprite.x = lane.x + (lane.w - bodyCell.width) / 2 + (bodyCell.dx ?? 0);
      // Shift the body up by one cell-height so the body's bottom edge aligns with the LN_START's bottom edge (=
      // judgement line at the head's just-timing). Without this, the body sticks out ~half a note below the line at
      // perfect timing.
      const inset = bodyCell.headInset ?? 0;
      sprite.y = top - bodyCell.height + inset + (bodyCell.dy ?? 0);
      sprite.width = bodyCell.width;
      sprite.height = Math.max(1, bottom - top - inset);
      sprite.alpha = alpha;
    }
  } else {
    const kind = resolvePlayLaneKind(ctx.play, channel, laneIndex);
    const binding = ctx.skinBinding;
    if (binding) {
      const mode = ctx.play.resolveLongNoteMode(note);
      const button = resolveButtonColor(laneIndex, ctx.play.chartPlayVariant);
      binding.addLongNote({
        ...(visibilityAlpha !== 1 ? { alpha: visibilityAlpha } : {}),
        kind,
        ...(button !== undefined ? { button } : {}),
        x: lane.x,
        w: lane.w,
        top,
        bottom,
        mode,
        ...(cut ? { judgedTail: false } : resolveLongNoteTail(kind, look.family, ctx.play.resolveJudgeRuleset())),
        state,
        ...(releasedElapsedMs !== undefined ? { releasedElapsedMs } : {}),
        autoplay: ctx.play.isAutoplayedChannel(channel),
      });
    } else {
      const graphic = ctx.noteLayerPool.acquireGraphics();
      graphic.label = drawLabel(ctx, 'ln-body-fallback', laneIndex, channel);
      renderDefaultLongNote({
        graphics: graphic,
        kind,
        x: lane.x,
        w: lane.w,
        top,
        bottom,
        nowMs: ctx.play.playClock(),
        releasedElapsedMs,
      });
      graphic.alpha = alpha;
    }
  }
  // LN_END at the top (yEnd), LN_START at the bottom (yStart).
  const endCell = cut ? undefined : ctx.playfieldSkin.noteCell('lnend', channel, look);
  if (endCell?.texture) {
    const sprite = ctx.noteLayerPool.acquireSprite();
    sprite.texture = endCell.texture;
    sprite.label = drawLabel(ctx, 'ln-end', laneIndex, channel);
    sprite.x = lane.x + (lane.w - endCell.width) / 2 + (endCell.dx ?? 0);
    sprite.y = yEnd - endCell.height + (endCell.dy ?? 0);
    sprite.width = endCell.width;
    sprite.height = endCell.height;
    sprite.alpha = alpha;
  }
  // The head draws wherever it is above the draw bottom: on the judgement line once passed (both rule sets hold it
  // there), and under beatoraja's rules skipped while a negative `#SCROLL` has it below the stage.
  if (yStart <= drawBottom) {
    const startCell = ctx.playfieldSkin.noteCell('lnstart', channel, look);
    if (startCell?.texture) {
      const sprite = ctx.noteLayerPool.acquireSprite();
      sprite.texture = startCell.texture;
      sprite.label = drawLabel(ctx, 'ln-start', laneIndex, channel);
      sprite.x = lane.x + (lane.w - startCell.width) / 2 + (startCell.dx ?? 0);
      sprite.y = yStart - startCell.height + (startCell.dy ?? 0);
      sprite.width = startCell.width;
      sprite.height = startCell.height;
      sprite.alpha = alpha;
    }
  }
}
