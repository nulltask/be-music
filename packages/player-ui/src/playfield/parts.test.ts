import { describe, expect, it } from 'vite-plus/test';
import type { BeMusicGameplayFrame } from '@be-music/player-skin-sdk';
import { resolvePlayfieldParts } from './parts.ts';

type PartsInput = Parameters<typeof resolvePlayfieldParts>[0];

function frame(overrides: Partial<PartsInput> = {}): PartsInput {
  const lanes = [
    { channel: '16', kind: 'scratch', x: 20, w: 40, top: 8, bottom: 464, beam: 0 },
    { channel: '11', kind: 'white', x: 60, w: 30, top: 8, bottom: 464, beam: 0 },
    { channel: '26', kind: 'scratch', x: 300, w: 40, top: 8, bottom: 464, beam: 0 },
  ] satisfies BeMusicGameplayFrame['lanes'];
  return {
    layout: {
      stage: { width: 854, height: 480 },
      lanes: [
        { channel: '16', kind: 'scratch', side: '1P', x: 20, w: 40 },
        { channel: '11', kind: 'white', side: '1P', x: 60, w: 30 },
        { channel: '26', kind: 'scratch', side: '2P', x: 300, w: 40 },
      ],
      playfield: {
        left: 20,
        right: 340,
        centerX: 180,
        top: 8,
        judgementY: 464,
        sides: { '1P': { left: 20, right: 90 }, '2P': { left: 300, right: 340 } },
      },
      bga: { x: 724, y: 8, w: 106, h: 106 },
    },
    lanes,
    notes: [],
    longNotes: [],
    mines: [],
    measureLines: [],
    bombs: [],
    bga: undefined,
    nowMs: 0,
    runtime: {},
    ...overrides,
  };
}

describe('resolvePlayfieldParts', () => {
  it('keeps automation captions above each side even between judgments', () => {
    const input = frame({ runtime: { autoplay: true, ghostSide: '2P' } });
    input.layout.playfield.sides['2P']!.judgementY = 350;
    const parts = resolvePlayfieldParts(input);
    expect(parts.judgmentDisplay.data.words).toMatchObject([
      { x: 55, y: 374, text: '', mode: 'AUTO PLAY' },
      { x: 320, y: 260, text: '', mode: 'GHOST PLAY' },
    ]);
    expect(parts.judgmentDisplay.rect.y).toBeLessThanOrEqual(260 - 28 - 10);
  });
  it('places each side on its own raised line and leaves room for the cover below it', () => {
    const input = frame();
    input.layout.playfield.sides['1P'] = { left: 20, right: 90, judgementY: 350 };
    input.layout.playfield.sides['2P'] = { left: 300, right: 340, judgementY: 236 };
    const parts = resolvePlayfieldParts({
      ...input,
      lanes: input.lanes.map((lane) => ({ ...lane, bottom: lane.channel.startsWith('2') ? 236 : 350 })),
      runtime: {
        laneCovers: [{ side: '1P', sudden: 0.15, hidden: 0.075, lift: 0.25 }],
        judgeSides: [
          { side: '1P', judge: 'GREAT', combo: 5 },
          { side: '2P', judge: 'GOOD', combo: 3 },
        ],
      },
    });
    expect(parts.judgeLine.data.runs).toEqual([
      { left: 20, right: 90, y: 350 },
      { left: 300, right: 340, y: 236 },
    ]);
    expect(parts.judgmentDisplay.data.words.map((word) => word.y)).toEqual([260, 146]);
    expect(parts.laneCovers.rect).toEqual({ x: 20, y: 8, w: 320, h: 456 });
    expect(parts.laneCovers.data.areas[0]).toMatchObject({
      top: 8,
      bottom: 464,
      sudden: 0.15,
      hidden: 0.075,
      lift: 0.25,
    });
    expect(parts.bga.rect).toEqual({ x: 724, y: 8, w: 106, h: 106 });
  });

  it('moves the judgment, its combo and its rect by the layout’s judgment offset', () => {
    const input = frame({ runtime: { judgeSides: [{ side: '1P', judge: 'GREAT', combo: 5 }] } });
    const base = resolvePlayfieldParts(input);
    input.layout.playfield.judgeOffsetY = -40;
    const moved = resolvePlayfieldParts(input);
    expect(base.judgmentDisplay.data.y).toBe(374);
    expect(moved.judgmentDisplay.data.y).toBe(334);
    expect(moved.judgmentDisplay.data.words).toMatchObject([{ x: 55, text: 'GREAT', combo: 5 }]);
    expect(moved.judgmentDisplay.rect).toEqual({
      ...base.judgmentDisplay.rect,
      y: base.judgmentDisplay.rect.y - 40,
    });
    expect(moved.judgeLine).toEqual(base.judgeLine);
  });

  it('gives each part only the stage rect it draws in', () => {
    const parts = resolvePlayfieldParts(frame());
    expect(parts.stage).toEqual({ width: 854, height: 480 });
    expect(parts.bga.rect).toEqual({ x: 724, y: 8, w: 106, h: 106 });
    expect(parts.lanes.rect).toEqual({ x: 20, y: 8, w: 320, h: 456 });
    expect(parts.notes.rect).toEqual({ x: 20, y: 8, w: 320, h: 472 });
    expect(parts.laneCovers.rect).toEqual(parts.lanes.rect);
    expect(parts.judgeLine.rect).toEqual({ x: 20, y: 464, w: 320, h: 2 });
    expect(parts.bombs.rect).toEqual({ x: 20, y: 438, w: 320, h: 52 });
    expect(parts.judgmentDisplay.rect).toEqual({ x: 20, y: 308, w: 320, h: 96 });
  });

  it('fits the preview line above each judgment position at the white key note height', () => {
    const input = frame();
    input.layout.playfield.sides['2P']!.judgementY = 350;
    const parts = resolvePlayfieldParts(input, true);
    expect(parts.judgeLine.rect).toEqual({ x: 20, y: 344, w: 320, h: 120 });
    expect(parts.judgeLine.data.y).toBe(458);
    expect(parts.judgeLine.data.runs[1]?.y).toBe(344);
    expect(parts.judgeLine.data.previewHeight).toBe(6);
    expect(parts.notes.data.previewHeight).toBe(6);
    expect(parts.lanes.data.dividers).toBe(true);
  });

  it('centers the 9 KEY preview line on the note stripe without clipping either half', () => {
    const lanes = [
      { channel: '11', kind: 'white', button: 'white', x: 20, w: 24, top: 8, bottom: 464, beam: 0 },
    ] satisfies PartsInput['lanes'];
    const { judgeLine } = resolvePlayfieldParts(frame({ lanes }), true);
    expect(judgeLine.rect).toEqual({ x: 20, y: 458, w: 24, h: 12 });
    expect(judgeLine.data).toMatchObject({ y: 458, previewHeight: 12 });
  });

  it('draws the judge line once per lane run', () => {
    expect(resolvePlayfieldParts(frame()).judgeLine.data).toEqual({
      runs: [
        { left: 20, right: 90 },
        { left: 300, right: 340 },
      ],
      y: 464,
    });
  });

  it('centers each side’s judgment word, flashes a PGREAT’s GREAT, and shows a combo the judgment keeps', () => {
    const parts = resolvePlayfieldParts(
      frame({
        nowMs: 0,
        runtime: {
          judgeSides: [
            { side: '1P', judge: 'PERFECT', combo: 12 },
            { side: '2P', judge: 'BAD', combo: 4 },
            { side: '1P' },
          ],
        },
      }),
    );
    expect(parts.judgmentDisplay.data).toEqual({
      words: [
        { x: 55, text: 'GREAT', color: '#ffffff', combo: 12 },
        { x: 320, text: 'BAD', color: '#ff5c6c' },
      ],
      y: 374,
    });
    const stepped = resolvePlayfieldParts(
      frame({ nowMs: 50, runtime: { judgeSides: [{ side: '1P', judge: 'PERFECT', combo: 1 }] } }),
    );
    expect(stepped.judgmentDisplay.data.words[0]).toMatchObject({ text: 'GREAT', color: '#5b8cff', combo: 1 });
    const steady = resolvePlayfieldParts(
      frame({ nowMs: 50, runtime: { judgeSides: [{ side: '1P', judge: 'GREAT', combo: 3 }] } }),
    );
    expect(steady.judgmentDisplay.data.words[0]).toEqual({ x: 55, text: 'GREAT', color: '#e5efff', combo: 3 });
  });

  it('covers each side over that side’s lanes and skips sides without a cover', () => {
    const parts = resolvePlayfieldParts(
      frame({
        runtime: {
          laneCovers: [
            { side: '1P', sudden: 0.25, hidden: 0.1, lift: 0 },
            { side: '2P', sudden: 0, hidden: 0, lift: 0 },
          ],
        },
      }),
    );
    expect(parts.laneCovers.data.areas).toEqual([
      { left: 20, right: 90, top: 8, bottom: 464, sudden: 0.25, hidden: 0.1 },
    ]);
  });

  it('shows the BGA only for a chart that has one', () => {
    const image = {} as CanvasImageSource;
    const bga = { base: image, poorActive: false };
    expect(resolvePlayfieldParts(frame({ bga, runtime: { hasBGA: true } })).bga.data).toEqual({
      frame: bga,
      shown: true,
    });
    expect(resolvePlayfieldParts(frame()).bga.data.shown).toBe(false);
  });

  it('keeps empty rects when the chart has no lanes yet', () => {
    const parts = resolvePlayfieldParts(frame({ lanes: [] }));
    expect(parts.lanes.rect).toEqual({ x: 20, y: 8, w: 0, h: 0 });
    expect(parts.judgeLine.data.runs).toEqual([]);
  });
});
