import { describe, expect, it } from 'vite-plus/test';
import type { BeMusicPlayfieldParts } from '../models.ts';
import {
  paintBGA,
  paintBombs,
  paintJudgmentDisplay,
  paintJudgeLine,
  paintLaneCovers,
  paintLanes,
  paintNotes,
  paintPlayfieldParts,
  placeBGAImage,
  type BeMusicPlayfieldPaintContext,
} from './paint.ts';

/** Records every call and the style each fill was made with. */
function recorder(): BeMusicPlayfieldPaintContext & { calls: string[] } {
  const calls: string[] = [];
  const state = { fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1, font: '', textAlign: 'start' };
  const ctx = {
    ...state,
    calls,
    fillRect: (x: number, y: number, w: number, h: number) =>
      calls.push(`fillRect ${x},${y},${w},${h} ${String(ctx.fillStyle)} ${ctx.globalAlpha}`),
    fillText: (text: string, x: number, y: number) => calls.push(`fillText ${text} ${x},${y} ${String(ctx.fillStyle)}`),
    measureText: (text: string) => ({ width: text === '1' ? 4 : 10 }) as TextMetrics,
    beginPath: () => calls.push('beginPath'),
    moveTo: (x: number, y: number) => calls.push(`moveTo ${x},${y}`),
    lineTo: (x: number, y: number) => calls.push(`lineTo ${x},${y}`),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push(`fill ${String(ctx.fillStyle)} ${ctx.globalAlpha}`),
    arc: (x: number, y: number, r: number) => calls.push(`arc ${x},${y},${r} ${ctx.globalAlpha}`),
    rect: (x: number, y: number, w: number, h: number) => calls.push(`rect ${x},${y},${w},${h}`),
    stroke: () => calls.push('stroke'),
    clip: () => calls.push('clip'),
    drawImage: (image: { id: string }, x: number, y: number, w: number, h: number) =>
      calls.push(`drawImage ${image.id} ${x},${y},${w},${h}`),
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
  };
  return ctx as unknown as BeMusicPlayfieldPaintContext & { calls: string[] };
}

describe('playfield painters', () => {
  it('uses each plane origin in a skin BGA frame', () => {
    const ctx = recorder();
    const image = { id: 'crop', width: 128, height: 64 } as unknown as CanvasImageSource;
    paintBGA(
      ctx,
      {
        shown: true,
        frame: {
          base: image,
          layer: image,
          layer2: image,
          poor: image,
          poorActive: true,
          poorOverlays: true,
          origins: { base: { x: 32, y: 48 }, layer: { x: 0, y: 0 }, layer2: { x: 64, y: 64 }, poor: { x: 96, y: 96 } },
        },
      },
      { x: 100, y: 10, w: 128, h: 128 },
    );
    expect(ctx.calls.slice(1)).toEqual([
      'drawImage crop 116,34,64,32',
      'drawImage crop 100,10,64,32',
      'drawImage crop 132,42,64,32',
      'drawImage crop 148,58,64,32',
    ]);
  });
  it("draws a chart's #VIDEOFILE under the base and under a POOR, with no black canvas over it", () => {
    const ctx = recorder();
    const image = (id: string) => ({ id, width: 128, height: 64 }) as unknown as CanvasImageSource;
    const [videoFile, base, poor] = [image('own'), image('base'), image('poor')];
    paintBGA(
      ctx,
      {
        shown: true,
        frame: {
          poorActive: false,
          stacks: [
            { videoFile, base, poorActive: false, alpha: 1 },
            { videoFile, base, poor, poorActive: true, alpha: 1 },
          ],
        },
      },
      { x: 0, y: 0, w: 256, h: 256 },
    );
    expect(ctx.calls.slice(1)).toEqual([
      'fillRect 0,0,256,256 #000000 1',
      'drawImage own 64,0,128,64',
      'drawImage base 64,0,128,64',
      'fillRect 0,0,256,256 #000000 1',
      'drawImage own 64,0,128,64',
      'drawImage poor 64,0,128,64',
    ]);
  });
  it('keeps each NONSTOP base canvas black outside a small image at its stage opacity', () => {
    const ctx = recorder();
    const image = { id: 'small', width: 128, height: 64 } as unknown as CanvasImageSource;
    paintBGA(
      ctx,
      {
        shown: true,
        frame: {
          poorActive: false,
          stacks: [
            { base: image, poorActive: false, alpha: 0.5 },
            { poor: image, poorActive: true, alpha: 0.25 },
          ],
        },
      },
      { x: 0, y: 0, w: 256, h: 256 },
    );
    expect(ctx.calls).toEqual([
      'fillRect 0,0,256,256 #000000 1',
      'fillRect 0,0,256,256 #000000 0.5',
      'drawImage small 64,0,128,64',
      'fillRect 0,0,256,256 #000000 0.25',
      'drawImage small 64,0,128,64',
    ]);
  });
  it('combines skin alpha, NONSTOP crossfade and per-plane opacity without leaking alpha', () => {
    const ctx = recorder();
    ctx.globalAlpha = 0.8;
    const alphas: number[] = [];
    ctx.drawImage = (() => {
      alphas.push(ctx.globalAlpha);
    }) as typeof ctx.drawImage;
    const image = {} as CanvasImageSource;
    paintBGA(
      ctx,
      {
        shown: true,
        frame: {
          poorActive: false,
          stacks: [
            {
              base: image,
              layer: image,
              layer2: image,
              poor: image,
              poorActive: true,
              poorOverlays: true,
              alpha: 0.5,
              opacity: { base: 0.5, layer: 0.25, layer2: 0.125, poor: 0.75 },
            },
            {
              base: image,
              poor: image,
              poorActive: true,
              alpha: 0.25,
              opacity: { base: 1, layer: 1, layer2: 1, poor: 0.5 },
            },
          ],
        },
      },
      { x: 0, y: 0, w: 256, h: 256 },
    );
    expect(alphas).toEqual([0.2, 0.1, 0.05, 0.30000000000000004, 0.1]);
    expect(ctx.globalAlpha).toBe(0.8);
  });
  it('paints HIDDEN above the lifted line and opaque covers with an edge facing the notes', () => {
    const ctx = recorder();
    paintLaneCovers(ctx, {
      areas: [{ left: 10, right: 50, top: 20, bottom: 420, sudden: 0.15, hidden: 0.075, lift: 0.25 }],
    });
    expect(ctx.calls.filter((call) => call.startsWith('fillRect'))).toEqual([
      'fillRect 10,20,40,60 #0b0f17 1',
      'fillRect 10,79,40,1 #3a4d6b 1',
      'fillRect 10,290,40,30 #0b0f17 1',
      'fillRect 10,290,40,1 #3a4d6b 1',
      'fillRect 10,320,40,100 #0b0f17 1',
      'fillRect 10,320,40,1 #3a4d6b 1',
    ]);
    // Each cover's stripes are clipped to it.
    expect(ctx.calls.filter((call) => call.startsWith('rect '))).toEqual([
      'rect 10,20,40,60',
      'rect 10,290,40,30',
      'rect 10,320,40,100',
    ]);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('multiplies timeline visibility by authored opacity without leaking it to later notes', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [{ side: '1P', x: 0, w: 50, y: 40, alpha: 0.5 }],
      longNotes: [{ kind: 'white', x: 0, w: 10, top: 20, bottom: 60, state: 'dropped', alpha: 0.5 }],
      notes: [
        { kind: 'black', x: 10, w: 20, y: 60, alpha: 0.5 },
        { kind: 'black', x: 10, w: 20, y: 70 },
      ],
      mines: [{ kind: 'white', x: 30, w: 20, y: 80, alpha: 0.25 }],
    });
    expect(ctx.calls).toEqual([
      'fillRect 0,39,50,1 #e5efff 0.125',
      'fillRect 0,18,10,40 #e5efff 0.075',
      'fillRect 4,18,2,40 #ffffff 0.15',
      'fillRect 0,58,10,2 #e5efff 0.25',
      'fillRect 0,18,10,2 #e5efff 0.25',
      'fillRect 10,56,20,4 #88b9ff 0.5',
      'fillRect 10,66,20,4 #88b9ff 1',
      'fillRect 30,76,20,4 #ff5c6c 0.25',
      'fillRect 32,78,16,0 #10151f 0.25',
    ]);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('paints a KaleidBeat potion as a mine in inverted colours', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [],
      notes: [],
      mines: [
        { kind: 'white', x: 30, w: 20, y: 80 },
        { kind: 'white', x: 30, w: 20, y: 120, potion: true, alpha: 0.5 },
      ],
    });
    expect(ctx.calls).toEqual([
      'fillRect 30,76,20,4 #ff5c6c 1',
      'fillRect 32,78,16,0 #10151f 1',
      'fillRect 30,116,20,4 #00a393 0.5',
      'fillRect 32,118,16,0 #efeae0 0.5',
    ]);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('tells the long-note kinds apart by shape: an HCN zigzag, a BSS chevron and a release triangle', () => {
    const paint = (longNote: Parameters<typeof paintNotes>[1]['longNotes'][number]): string[] => {
      const ctx = recorder();
      paintNotes(ctx, { measureLines: [], notes: [], mines: [], longNotes: [longNote], nowMs: 0 });
      return ctx.calls;
    };
    const base = { kind: 'scratch' as const, x: 0, w: 40, top: 20, bottom: 100 };
    const cn = paint({ ...base, mode: 'cn' });
    const hcn = paint({ ...base, mode: 'hcn' });
    const bss = paint({ ...base, mode: 'cn', backSpinScratch: true });
    // CN: body, centre line, head and tail caps only.
    expect(cn).toHaveLength(4);
    // HCN: its centre line zigzags instead of running straight, with no rungs across the body.
    expect(cn.some((call) => call.startsWith('fillRect 19,12,2,80 '))).toBe(true);
    expect(hcn.some((call) => call.startsWith('fillRect 19,'))).toBe(false);
    expect(hcn).toContain('stroke');
    expect(hcn.filter((call) => call.startsWith('lineTo')).length).toBeGreaterThan(5);
    expect(hcn.some((call) => call.startsWith('fillRect 2,'))).toBe(false);
    // HLN: an HCN with the faint tail cap of an LN, nothing being judged there.
    const hln = paint({ ...base, mode: 'hcn', judgedTail: false });
    expect(hln.slice(0, -1)).toEqual(hcn.slice(0, -1));
    expect(hcn.at(-1)).toBe('fillRect 0,12,40,8 #ffa8b3 1');
    expect(hln.at(-1)).toBe('fillRect 0,12,40,8 #ffa8b3 0.4');
    // BSS: a filled chevron polygon after the caps.
    expect(bss.slice(0, 4)).toEqual(cn);
    expect(bss.slice(4)).toEqual(expect.arrayContaining(['beginPath', 'closePath', 'stroke', 'fill #7dff00 1']));
    expect(bss.filter((call) => call.startsWith('lineTo'))).toHaveLength(5);
    // A tail judged on the release: a filled triangle in a dark rim, pointing down, clear above the tail cap (12..20).
    const release = paint({ ...base, kind: 'white', mode: 'cn', releaseTail: true });
    expect(release.slice(4)).toEqual([
      'beginPath',
      expect.stringMatching(/^moveTo 8,0\.[34]/u),
      'lineTo 20,10',
      expect.stringMatching(/^lineTo 32,0\.[34]/u),
      'closePath',
      'stroke',
      'fill #7dff00 1',
    ]);
  });

  it('shows how a hell charge note stands by colour, glow and zigzag motion together', () => {
    const paint = (state: 'pending' | 'held' | 'draining' | 'done', nowMs = 0): string[] => {
      const ctx = recorder();
      paintNotes(ctx, {
        measureLines: [],
        notes: [],
        mines: [],
        longNotes: [{ kind: 'white', x: 0, w: 40, top: 20, bottom: 100, mode: 'hcn', state }],
        nowMs,
      });
      return ctx.calls;
    };
    const zigzag = (calls: string[]): string[] => calls.filter((call) => call.startsWith('lineTo'));
    const halo = (calls: string[]): string[] => calls.filter((call) => call.startsWith('fillRect -3,'));
    // Before it is reached: the HELL colour, a low steady glow and a still zigzag (swinging 6 px about x = 20, a corner
    // every 14 px from the tail at 12, the 40 px lane's 8 px cap above the tail's position at 20).
    const standby = paint('pending');
    expect(standby.some((call) => call.startsWith('fillRect 0,12,40,80 #a65cff 0.29'))).toBe(true);
    expect(zigzag(standby)).toContain('lineTo 26,26');
    expect(zigzag(paint('pending', 100))).toEqual(zigzag(standby));
    // Held: an orange glow, brighter than on standby, and the zigzag flowing down into the line (50 ms at 60 px/s is
    // 3 px: the corner at 12 moves down to 15).
    const held = paint('held');
    expect(held.some((call) => call.includes('#ff9a1f'))).toBe(true);
    expect(Number(halo(held)[0]!.split(' ').at(-1))).toBeGreaterThan(Number(halo(standby)[0]!.split(' ').at(-1)));
    expect(zigzag(paint('held', 50))).toContain('lineTo 14,15');
    // Let go: a dim red, dimmer than on standby, with the zigzag flowing back up the lane (the corner at 26 up to 23).
    const draining = paint('draining');
    expect(draining.some((call) => call.includes('#ff2e3e'))).toBe(true);
    expect(Number(halo(draining)[0]!.split(' ').at(-1))).toBeLessThan(Number(halo(standby)[0]!.split(' ').at(-1)));
    expect(zigzag(paint('draining', 50))).toContain('lineTo 26,23');
    // Over: the glow is gone.
    expect(halo(paint('done'))).toEqual([]);
  });

  it('draws a divider and aligns the preview line and note by their bottom edges', () => {
    const ctx = recorder();
    paintLanes(ctx, {
      dividers: true,
      lanes: [
        { channel: '11', kind: 'white', x: 0, w: 30, top: 0, bottom: 100, beam: 0 },
        { channel: '12', kind: 'black', x: 30, w: 20, top: 0, bottom: 100, beam: 0 },
      ],
    });
    paintJudgeLine(ctx, { runs: [{ left: 0, right: 50 }], y: 94, previewHeight: 6 });
    paintNotes(ctx, {
      previewHeight: 6,
      notes: [{ kind: 'black', x: 30, w: 20, y: 100 }],
      measureLines: [],
      longNotes: [],
      mines: [],
      nowMs: 0,
    });
    expect(ctx.calls.slice(-3)).toEqual([
      'fillRect 30,0,1,100 #536177 1',
      'fillRect 0,94,50,6 #ff0000 1',
      'fillRect 30,94,20,6 #88b9ff 1',
    ]);
  });

  it('anchors 9 KEY preview notes and long note caps at the middle of their stripe', () => {
    const ctx = recorder();
    const button = { kind: 'white', button: 'red', x: 0, w: 24 } as const;
    const data = {
      notes: [{ ...button, y: 100 }],
      longNotes: [{ ...button, top: 20, bottom: 80, mode: 'ln' as const }],
      mines: [],
      measureLines: [],
    };
    paintNotes(ctx, { ...data, previewHeight: 12 });
    const centered = recorder();
    paintNotes(centered, data);
    expect(ctx.calls).toEqual(centered.calls);
  });

  it('lights a pressed lane with its beam and marks a held long note', () => {
    const ctx = recorder();
    paintLanes(ctx, {
      lanes: [{ channel: '11', kind: 'white', x: 10, w: 20, top: 0, bottom: 100, beam: 0.5, holding: true }],
    });
    expect(ctx.calls).toEqual([
      'fillRect 10,0,20,100 #202d40 1',
      'fillRect 10,0,20,100 #e5efff 0.15',
      'fillRect 10,96,20,4 #abcaff 1',
    ]);
  });

  it("tints a 9 KEY lane, its beam and its hold with the colour of the lane's button", () => {
    const ctx = recorder();
    paintLanes(ctx, {
      lanes: [
        { channel: '15', kind: 'white', button: 'red', x: 10, w: 20, top: 0, bottom: 100, beam: 0.5, holding: true },
      ],
    });
    expect(ctx.calls).toEqual([
      'fillRect 10,0,20,100 #382836 1',
      'fillRect 10,0,20,100 #ff5252 0.15',
      'fillRect 10,96,20,4 #ff5252 1',
    ]);
  });

  it('draws invisible notes as green bars under the notes', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [],
      mines: [],
      notes: [{ kind: 'black', x: 10, w: 20, y: 60 }],
      invisibleNotes: [{ kind: 'black', x: 10, w: 20, y: 60, alpha: 0.5 }],
    });
    expect(ctx.calls).toEqual([
      'fillRect 10,56,20,4 #33dd66 0.175',
      'fillRect 10,56,20,1 #33dd66 0.5',
      'fillRect 10,59,20,1 #33dd66 0.5',
      'fillRect 10,56,20,4 #88b9ff 1',
    ]);
  });

  it('draws a FREE ZONE as a filled band, with no edge lines, under the scratch notes inside it', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [],
      mines: [],
      notes: [{ kind: 'scratch', x: 0, w: 30, y: 60 }],
      freeZones: [{ kind: 'scratch', x: 0, w: 30, top: 20, bottom: 100, alpha: 0.5 }],
    });
    expect(ctx.calls[0]).toBe('fillRect 0,20,30,80 #ffffff 0.11');
    // The scratch note inside it draws over the band.
    expect(ctx.calls.at(-1)).toMatch(/^fillRect 0,\d+,30,\d+ /);
    expect(ctx.calls).toHaveLength(2);
  });

  it('draws measure lines under the notes and mines unlike playable notes', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [{ side: '1P', x: 0, w: 50, y: 40 }],
      longNotes: [],
      notes: [{ kind: 'black', x: 10, w: 20, y: 60 }],
      mines: [{ kind: 'white', x: 30, w: 20, y: 80 }],
    });
    expect(ctx.calls).toEqual([
      'fillRect 0,39,50,1 #e5efff 0.25',
      'fillRect 10,56,20,4 #88b9ff 1',
      'fillRect 30,76,20,4 #ff5c6c 1',
      'fillRect 32,78,16,0 #10151f 1',
    ]);
  });

  it('draws every note as tall as a white key’s note, whatever its lane’s width', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [],
      notes: [
        { kind: 'scratch', x: 0, w: 41, y: 60 },
        { kind: 'white', x: 41, w: 24, y: 60 },
        { kind: 'black', x: 65, w: 19, y: 60 },
      ],
      mines: [],
      whiteLaneWidth: 24,
    });
    // All 5 px (0.21 of the 24 px white lane), standing on y = 60.
    expect(ctx.calls).toEqual([
      'fillRect 0,55,41,5 #ffa8b3 1',
      'fillRect 41,55,24,5 #e5efff 1',
      'fillRect 65,55,19,5 #88b9ff 1',
    ]);
  });

  it('draws the release triangle as large on every lane as on a black key', () => {
    const ctx = recorder();
    const cn = { top: 20, bottom: 60, mode: 'cn', releaseTail: true } as const;
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [
        { ...cn, kind: 'white', x: 0, w: 24 },
        { ...cn, kind: 'black', x: 24, w: 19 },
      ],
      notes: [],
      mines: [],
      whiteLaneWidth: 24,
    });
    const xs = ctx.calls
      .filter((call) => /^(?:moveTo|lineTo) /u.test(call))
      .map((call) => Number(call.split(' ')[1]!.split(',')[0]));
    expect(xs).toHaveLength(6);
    expect(xs[2]! - xs[0]!).toBeCloseTo(19 * 0.3 * 2);
    expect(xs[5]! - xs[3]!).toBeCloseTo(19 * 0.3 * 2);
  });

  it('draws 9 KEY notes as round bars in the colours of their buttons', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [{ kind: 'black', button: 'yellow', x: 24, w: 19, top: 20, bottom: 80, mode: 'ln' }],
      notes: [{ kind: 'white', button: 'red', x: 0, w: 24, y: 100, alpha: 0.5 }],
      mines: [{ kind: 'white', button: 'white', x: 60, w: 24, y: 100 }],
      invisibleNotes: [{ kind: 'white', button: 'white', x: 90, w: 24, y: 100 }],
      whiteLaneWidth: 24,
    });
    // The body fills the space between the two caps, along their round ends, in the button's colour.
    expect(ctx.calls.slice(0, 2)).toEqual(['beginPath', 'moveTo 24,20']);
    expect(ctx.calls.find((call) => call.startsWith('fill '))).toBe('fill #ffd93b 0.35');
    // Its centre line runs only between the caps.
    expect(ctx.calls).toContain('fillRect 32.5,26,2,48 #ffffff 0.6');
    // A solid note is a base, a face, a gloss and a line; a translucent one has no base. The body, the head, the unjudged
    // tail, the tap.
    const fills = ctx.calls.filter((call) => call.startsWith('fill #')).map((call) => call.split(' ')[1]);
    expect(fills.join(' ')).toBe(
      '#ffd93b #c98f10 #ffd93b #ffffff #10131c #ffd93b #ffffff #10131c #ff5252 #ffffff #10131c',
    );
    expect(ctx.calls).toContain('fill #ffd93b 0.4');
    expect(ctx.calls).toContain('fill #ff5252 0.5');
    // Both notes are as tall as each other, centred on their judgement position, and so are the flat bars beside them.
    expect(ctx.calls).toContain('arc 30,80,6 1');
    expect(ctx.calls).toContain('arc 6,100,6 0.5');
    expect(ctx.calls.some((call) => call.startsWith('fillRect 60,98,24,5 '))).toBe(true);
    expect(ctx.calls.some((call) => call.startsWith('fillRect 90,98,24,5 '))).toBe(true);
  });

  it('draws a white centre line down a long note body', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [{ kind: 'white', x: 0, w: 10, top: 20, bottom: 60, mode: 'cn' }],
      notes: [],
      mines: [],
    });
    expect(ctx.calls).toEqual([
      'fillRect 0,18,10,40 #e5efff 0.35',
      'fillRect 4,18,2,40 #ffffff 0.6',
      'fillRect 0,58,10,2 #e5efff 1',
      'fillRect 0,18,10,2 #e5efff 1',
    ]);
  });

  it('fades the centre line out after an early release', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [{ kind: 'white', x: 0, w: 10, top: 20, bottom: 60, state: 'dropped', releasedElapsedMs: 150 }],
      notes: [],
      mines: [],
    });
    expect(ctx.calls[1]).toBe('fillRect 4,18,2,40 #ffffff 0.15');
  });

  it('dims a dropped long note', () => {
    const ctx = recorder();
    paintNotes(ctx, {
      measureLines: [],
      longNotes: [{ kind: 'white', x: 0, w: 10, top: 20, bottom: 60, state: 'dropped' }],
      notes: [],
      mines: [],
    });
    expect(ctx.calls).toEqual([
      'fillRect 0,18,10,40 #e5efff 0.15',
      'fillRect 4,18,2,40 #ffffff 0.3',
      'fillRect 0,58,10,2 #e5efff 0.5',
      'fillRect 0,18,10,2 #e5efff 0.5',
    ]);
  });

  it('covers the top for SUDDEN and the bottom for HIDDEN', () => {
    const ctx = recorder();
    paintLaneCovers(ctx, { areas: [{ left: 0, right: 40, top: 0, bottom: 200, sudden: 0.5, hidden: 0.25 }] });
    expect(ctx.calls.filter((call) => call.startsWith('fillRect') && call.includes('#0b0f17'))).toEqual([
      'fillRect 0,0,40,100 #0b0f17 1',
      'fillRect 0,150,40,50 #0b0f17 1',
    ]);
    // The stripes start at each cover's inner edge: SUDDEN+'s bottom (y 100), HIDDEN+'s top (y 150).
    expect(ctx.calls).toContain('lineTo 0,100');
    expect(ctx.calls).toContain('moveTo 0,150');
  });

  it('fades and grows a bomb with its age', () => {
    const ctx = recorder();
    paintBombs(ctx, {
      bombs: [{ channel: '11', kind: 'white', x: 0, w: 20, y: 100, elapsedMs: 150, seed: 1 }],
    });
    expect(ctx.calls).toEqual(['beginPath', 'arc 10,100,15 0.5', 'stroke']);
  });

  it('paints the judgment in its colour and the combo under a word that keeps one', () => {
    const ctx = recorder();
    paintJudgmentDisplay(ctx, {
      y: 100,
      words: [
        { x: 40, text: 'GREAT', color: '#ffffff', combo: 12, mode: 'AUTO PLAY' },
        { x: 80, text: 'BAD', color: '#ff5c6c' },
      ],
    });
    expect(ctx.calls).toEqual([
      'fillText AUTO PLAY 40,72 #e5efff',
      'fillText GREAT 40,100 #ffffff',
      // "1" is narrower than the other digits; both still sit in a 10px cell, centred on x 40.
      'fillText 1 35,124 #e5efff',
      'fillText 2 45,124 #e5efff',
      'fillText BAD 80,100 #ff5c6c',
    ]);
  });

  it('clips every part to its rect on a shared surface and skips empty ones', () => {
    const ctx = recorder();
    const empty = { x: 0, y: 0, w: 0, h: 0 };
    const parts: BeMusicPlayfieldParts = {
      stage: { width: 100, height: 100 },
      bga: { rect: empty, data: { frame: undefined, shown: false } },
      lanes: { rect: empty, data: { lanes: [] } },
      notes: { rect: empty, data: { notes: [], longNotes: [], mines: [], measureLines: [] } },
      laneCovers: { rect: empty, data: { areas: [] } },
      judgeLine: { rect: { x: 0, y: 90, w: 50, h: 2 }, data: { runs: [{ left: 0, right: 50 }], y: 90 } },
      bombs: { rect: empty, data: { bombs: [] } },
      judgmentDisplay: { rect: empty, data: { words: [], y: 0 } },
    };
    paintPlayfieldParts(ctx, parts);
    expect(ctx.calls).toEqual([
      'save',
      'beginPath',
      'rect 0,90,50,2',
      'clip',
      'fillRect 0,90,50,2 #ffa8b3 1',
      'restore',
    ]);
    const line = recorder();
    paintJudgeLine(line, parts.judgeLine.data);
    expect(line.calls).toEqual(['fillRect 0,90,50,2 #ffa8b3 1']);
  });

  it('keeps a still image that fits the 256 canvas at its size, top-centered, and stretches a larger one', () => {
    const rect = { x: 100, y: 10, w: 128, h: 128 };
    expect(placeBGAImage(128, 64, false, rect)).toEqual({ x: 132, y: 10, w: 64, h: 32 });
    expect(placeBGAImage(512, 512, false, rect)).toEqual(rect);
    expect(placeBGAImage(1280, 256, false, rect)).toEqual(rect);
  });

  it('fits a video into the rect at its own aspect, centered', () => {
    const rect = { x: 100, y: 10, w: 128, h: 128 };
    expect(placeBGAImage(128, 64, true, rect)).toEqual({ x: 100, y: 42, w: 128, h: 64 });
    expect(placeBGAImage(1280, 720, true, rect)).toEqual({ x: 100, y: 38, w: 128, h: 72 });
    expect(placeBGAImage(480, 640, true, rect)).toEqual({ x: 116, y: 10, w: 96, h: 128 });
    expect(placeBGAImage(256, 256, true, rect)).toEqual(rect);
    expect(placeBGAImage(0, 0, true, rect)).toEqual(rect);
  });

  it('shows the POOR image in place of the base and layer, over black', () => {
    const rect = { x: 0, y: 0, w: 256, h: 256 };
    const image = (id: string) => ({ id, width: 256, height: 256 }) as unknown as CanvasImageSource;
    const ctx = recorder();
    paintBGA(
      ctx,
      {
        shown: true,
        frame: {
          base: image('base'),
          layer: image('layer'),
          layer2: image('second'),
          poor: image('poor'),
          poorActive: true,
        },
      },
      rect,
    );
    expect(ctx.calls).toEqual(['fillRect 0,0,256,256 #000000 1', 'drawImage poor 0,0,256,256']);
    const layered = recorder();
    paintBGA(
      layered,
      {
        shown: true,
        frame: { base: image('base'), layer: image('layer'), layer2: image('second'), poorActive: false },
      },
      rect,
    );
    expect(layered.calls.slice(1)).toEqual([
      'drawImage base 0,0,256,256',
      'drawImage layer 0,0,256,256',
      'drawImage second 0,0,256,256',
    ]);
    const overlay = recorder();
    paintBGA(
      overlay,
      {
        shown: true,
        frame: {
          base: image('base'),
          layer: image('layer'),
          layer2: image('second'),
          poor: image('poor'),
          poorActive: true,
          poorOverlays: true,
        },
      },
      rect,
    );
    expect(overlay.calls.slice(1)).toEqual([
      'drawImage base 0,0,256,256',
      'drawImage layer 0,0,256,256',
      'drawImage second 0,0,256,256',
      'drawImage poor 0,0,256,256',
    ]);
    const none = recorder();
    paintBGA(none, { shown: false, frame: undefined }, rect);
    expect(none.calls).toEqual([]);
  });
});

it('clips HDX placement in Canvas and preserves the cropped image size', () => {
  const ctx = recorder();
  const base = { id: 'wide', width: 512, height: 128 } as unknown as CanvasImageSource;
  paintBGA(ctx, { shown: true, frame: { base, bgaMode: 1, poorActive: false } }, { x: 10, y: 20, w: 256, h: 256 });
  expect(ctx.calls).toContain('clip');
  expect(ctx.calls).toContain('drawImage wide -118,20,512,128');
  expect(ctx.calls.indexOf('clip')).toBeLessThan(ctx.calls.indexOf('drawImage wide -118,20,512,128'));
});
