import { resolveButtonNoteHeight, resolveNoteHeight } from '@be-music/player-skin-sdk';
import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import type { PixiLongNoteContext } from '../pixi-kit/index.ts';
import { renderChromesthesiaLongNote, renderChromesthesiaMine, renderChromesthesiaNote } from './playfield.ts';

const X = 100;
const W = 40;
const FLAT = resolveNoteHeight(W);
const ROUND = resolveButtonNoteHeight(W);

/** The top and bottom of what `draw` puts down. */
function extent(draw: (graphics: Graphics) => void): { top: number; bottom: number } {
  const graphics = new Graphics();
  draw(graphics);
  const { minY, maxY } = graphics.getLocalBounds();
  return { top: minY, bottom: maxY };
}

const longNote = (note: Partial<PixiLongNoteContext>) =>
  extent((graphics) =>
    renderChromesthesiaLongNote({ graphics, kind: 'white', x: X, w: W, top: 100, bottom: 300, nowMs: 0, ...note }),
  );

describe('notes', () => {
  const note = { kind: 'white', x: X, w: W, y: 200, nowMs: 0 } as const;

  it('stand on the judgement position, and in 9 KEY are centred on it', () => {
    expect(extent((graphics) => renderChromesthesiaNote({ graphics, ...note }))).toEqual({
      top: 200 - FLAT,
      bottom: 200,
    });
    expect(extent((graphics) => renderChromesthesiaNote({ graphics, ...note, button: 'red' }))).toEqual({
      top: 200 - ROUND / 2,
      bottom: 200 + ROUND / 2,
    });
  });

  it('have mines that sit where they do', () => {
    expect(extent((graphics) => renderChromesthesiaMine({ graphics, ...note })).bottom).toBeCloseTo(200);
    const mine = extent((graphics) => renderChromesthesiaMine({ graphics, ...note, button: 'red' }));
    expect(Math.abs((mine.top + mine.bottom) / 2 - 200)).toBeLessThanOrEqual(0.5);
  });
});

describe('long notes', () => {
  it('reach from the tail cap to the head, and in 9 KEY half a cap past both', () => {
    expect(longNote({ mode: 'ln' })).toEqual({ top: 100 - FLAT, bottom: 300 });
    expect(longNote({ mode: 'ln', button: 'blue' })).toEqual({ top: 100 - ROUND / 2, bottom: 300 + ROUND / 2 });
  });

  it('carry a mark over a tail to let go of, and none over one that is not judged', () => {
    expect(longNote({ mode: 'cn', releaseTail: true }).top).toBeLessThan(100 - FLAT);
    expect(longNote({ mode: 'hcn', releaseTail: true, button: 'blue' }).top).toBeLessThan(100 - ROUND / 2);
    // The zigzag down the middle is a stroke, and its end reaches a little past the body.
    expect(longNote({ mode: 'hcn', judgedTail: false }).top).toBeGreaterThan(100 - FLAT - 2);
    expect(longNote({ mode: 'cn' }).top).toBe(100 - FLAT);
  });
});
