import { describe, expect, it } from 'vite-plus/test';
import { ImageSource, Sprite, Texture } from 'pixi.js';
import { loadLR2SkinFromSourceFiles } from '@be-music/skin-lr2';
import { LR2_OP } from '@be-music/skin-lr2/ids';
import type { PlayfieldLongNoteLook } from '../types.ts';
import { listLR2OwnCovers } from './dialect-play.ts';
import {
  collectLR2BGAReadouts,
  collectLR2BGATargets,
  resolveBeatorajaDialectNoteCell,
  resolveLR2LaneRect,
  resolveLR2MeasureLines,
  resolveLR2NoteCell,
  type LR2PlayElementsContext,
} from './play-elements.ts';

function context(op = 0, dialectRows: string[] = []): LR2PlayElementsContext {
  const csv = [
    ...dialectRows,
    '#IMAGE,sheet.png',
    '#SRC_NOTE,0,0,0,0,1,1,1,1,0,0',
    '#DST_NOTE,0,0,75,722,90,3,0,255,255,255,255',
    '#SRC_LINE,0,0,0,0,1,1,1,1,0,0',
    `#DST_LINE,0,0,75,722,432,3,0,255,255,255,255,1,0,0,0,0,0,${op}`,
  ].join('\n');
  const skin = loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(csv)]]))!;
  return {
    skin,
    textures: new Map([['sheet.png', Texture.WHITE]]),
    timers: { isActive: () => true, elapsed: () => 0, elapsedSince: () => 0 },
    lr2State: { ops: new Set<number>() },
  } as unknown as LR2PlayElementsContext;
}

describe('LR2 measure-line geometry', () => {
  it('preserves the authored offset from the note timing origin in HD skins', () => {
    expect(resolveLR2MeasureLines(context())?.[0]).toMatchObject({ x: 75, width: 432, height: 3, yOffset: -3 });
  });
  it("does not draw a line whose destination condition is inactive on a skin of beatoraja's dialect", () => {
    expect(resolveLR2MeasureLines(context(162, ['#STRETCH,1']))).toEqual([]);
  });
  it('draws a line whatever its condition on an LR2 skin, as LR2 reads none for lines', () => {
    expect(resolveLR2MeasureLines(context(162))).toHaveLength(1);
  });
});

describe('LR2 measure-line style', () => {
  function styleOf(dialectRows: string[]) {
    const ctx = context(0, dialectRows);
    const line = ctx.skin.measureLines[0]!;
    Object.assign(line.destination, { alpha: 0.5, blend: 2, r: 10 });
    for (const keyframe of line.keyframes) Object.assign(keyframe, { alpha: 0.5, blend: 2, r: 10 });
    const sprite = new Sprite();
    resolveLR2MeasureLines(ctx)![0]!.applyToSprite!(sprite);
    return { alpha: sprite.alpha, blendMode: sprite.blendMode, red: sprite.tint >> 16 };
  }

  it('draws a line opaque and blended on an LR2 skin, whatever its destination says', () => {
    expect(styleOf([])).toEqual({ alpha: 1, blendMode: 'normal', red: 10 });
  });
  it("takes the destination's alpha and blend on a skin of beatoraja's dialect", () => {
    const style = styleOf(['#STRETCH,1']);
    expect(style.alpha).toBe(0.5);
    expect(style.blendMode).not.toBe('normal');
  });
});

describe('the notes of a lane the auto scratch plays', () => {
  const cellWidth = (lane: number, ops: number[], rows: string[] = []) => {
    const base = context(0, rows);
    const source = base.skin.notes.note?.[0];
    const at = (w: number) => ({ ...source, w });
    const lanes = (one: unknown, two: unknown) => Object.assign([], { 0: one, 10: two });
    const ctx = {
      ...base,
      skin: { ...base.skin, notes: { note: lanes(at(10), at(20)), autonote: lanes(at(30), at(40)) } },
      lr2State: { ops: new Set(ops) },
    } as unknown as LR2PlayElementsContext;
    return resolveLR2NoteCell(ctx, 'note', lane)?.width;
  };

  it('draws the lane its own #SRC_AUTO_NOTE on either side, whatever options the skin has', () => {
    expect([0, 10].map((lane) => cellWidth(lane, [LR2_OP.AUTO_SCRATCH_1P_ON, LR2_OP.AUTO_SCRATCH_2P_OFF]))).toEqual([
      30, 20,
    ]);
    expect([0, 10].map((lane) => cellWidth(lane, [LR2_OP.AUTO_SCRATCH_1P_ON, LR2_OP.AUTO_SCRATCH_2P_ON]))).toEqual([
      30, 40,
    ]);
  });
  it("keeps the regular note on a skin of beatoraja's dialect", () => {
    expect(cellWidth(0, [LR2_OP.AUTO_SCRATCH_1P_ON], ['#STRETCH,1'])).toBe(10);
  });
});

describe("notes on a skin of beatoraja's dialect", () => {
  const COVER = ['#SRC_SLIDER,0,0,0,0,1,1,1,1,0,0,2,482,4,0', '#DST_SLIDER,0,0,75,-482,432,582,0,255,255,255,255'];
  const box = { width: 90, height: 12, dx: 0, dy: 0 };
  const skinOf = (...rows: string[]) => context(0, rows).skin;

  it('begins the lanes under the lane cover', () => {
    const stage = { width: 640, height: 480 };
    const top = (skin: LR2PlayElementsContext['skin']) => {
      const lane = resolveLR2LaneRect({ ...skin, width: 640, height: 480 }, 0, stage)!;
      return [lane.top, lane.bottom];
    };
    expect(top(skinOf('#STRETCH,1', ...COVER))).toEqual([100, 725]);
    expect(top(skinOf(...COVER))).toEqual([0, 725]);
  });

  it('takes the size of #DST_NOTE, leaving a long body and the end of a plain long note their own', () => {
    const base = context(0, ['#STRETCH,1']);
    const source = base.skin.notes.note?.[0];
    const notes = { note: [source], lnbody: [source], lnend: [source] };
    const ctx = {
      ...base,
      skin: { ...base.skin, notes },
      dialect: { noteBox: () => box },
    } as unknown as LR2PlayElementsContext;
    expect(resolveBeatorajaDialectNoteCell(ctx, 'note', 0)).toMatchObject(box);
    expect(resolveBeatorajaDialectNoteCell(ctx, 'lnbody', 0)).toMatchObject({ headInset: 12 });
    const end = (family: 'ln' | 'cn') =>
      resolveBeatorajaDialectNoteCell(ctx, 'lnend', 0, { family } as PlayfieldLongNoteLook)?.texture;
    expect(end('cn')).toBeDefined();
    expect(end('ln')).toBeUndefined();
  });

  it('counts the covers the skin has a picture for, and LIFT always', () => {
    const hidden = ['#SRC_HIDDEN,0,0,0,0,1,1,1,1,0,0,0', '#DST_HIDDEN,0,0,75,722,432,480,0,255,255,255,255'];
    expect([...listLR2OwnCovers(skinOf('#STRETCH,1'))]).toEqual(['lift']);
    expect([...listLR2OwnCovers(skinOf('#STRETCH,1', ...COVER, ...hidden))]).toEqual(['lift', 'sudden', 'hidden']);
  });
});

describe('collectLR2BGAReadouts', () => {
  function readouts(lines: string[], ops: number[] = []) {
    const csv = ['#IMAGE,sheet.png', ...lines].join('\n');
    const skin = loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(csv)]]))!;
    return collectLR2BGAReadouts({
      skin,
      timers: { isActive: (timer: number) => timer === 0, elapsedSince: () => 1000 },
      lr2State: {
        ops: new Set(ops),
        number: (num: number) => (num === 101 ? 46 : undefined),
        text: (st: number) => (st === 10 ? 'Title' : ''),
      },
    } as unknown as LR2PlayElementsContext);
  }

  it('takes the whole field of a number and the aligned width of a text', () => {
    expect(
      readouts([
        '#SRC_NUMBER,0,0,0,0,100,10,10,1,0,0,101,0,4',
        '#DST_NUMBER,0,0,300,200,12,16,0,255,255,255,255,1,0,0,0,0,0,0,0,0',
        '#SRC_TEXT,0,0,10,1,0',
        '#DST_TEXT,0,0,400,40,200,24,0,255,255,255,255,1,0,0,0,0,0,0,0,0',
      ]),
    ).toEqual([
      { x: 300, y: 200, w: 48, h: 16 },
      { x: 300, y: 40, w: 200, h: 24 },
    ]);
  });

  it('leaves out what the skin does not show: no value, an op or timer that is off, and a faded-out text', () => {
    expect(
      readouts([
        '#SRC_NUMBER,0,0,0,0,100,10,10,1,0,0,102,0,4',
        '#DST_NUMBER,0,0,300,200,12,16,0,255,255,255,255,1,0,0,0,0,0,0,0,0',
        '#SRC_NUMBER,0,0,0,0,100,10,10,1,0,0,101,0,4',
        '#DST_NUMBER,0,0,300,200,12,16,0,255,255,255,255,1,0,0,0,0,0,39,0,0',
        '#SRC_NUMBER,0,0,0,0,100,10,10,1,0,0,101,0,4',
        '#DST_NUMBER,0,0,300,200,12,16,0,255,255,255,255,1,0,0,0,0,40,0,0,0',
        '#SRC_TEXT,0,0,10,1,0',
        '#DST_TEXT,0,0,400,40,200,24,0,255,255,255,255,1,0,0,0,500,0,0,0,0',
        '#DST_TEXT,0,500,400,40,200,24,0,0,255,255,255,1,0,0,0,500,0,0,0,0',
      ]),
    ).toEqual([]);
  });
});

describe('the filter column', () => {
  function filteredContext(...head: string[]): LR2PlayElementsContext {
    const csv = [
      ...head,
      '#IMAGE,sheet.png',
      ...['NOTE', 'LN_START', 'LN_END', 'LN_BODY'].map((part) => `#SRC_${part},1,0,0,0,4,4,1,1,0,0`),
      '#DST_NOTE,1,0,75,722,90,3,0,255,255,255,255,0,1',
      '#SRC_LINE,0,0,0,0,4,4,1,1,0,0',
      '#DST_LINE,0,0,75,722,432,3,0,255,255,255,255,0,1',
      '#SRC_BGA,0,0,0,0,0,0,0,0,0,0',
      '#DST_BGA,0,0,0,0,256,256,0,255,255,255,255,0,1',
    ].join('\n');
    const skin = loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(csv)]]))!;
    const source = new ImageSource({
      resource: { width: 8, height: 8 } as unknown as ImageBitmap,
      scaleMode: 'nearest',
    });
    return {
      skin,
      textures: new Map([['sheet.png', new Texture({ source })]]),
      timers: { isActive: () => true, elapsed: () => 0, elapsedSince: () => 0 },
      lr2State: { ops: new Set<number>() },
    } as unknown as LR2PlayElementsContext;
  }
  const noteModes = (ctx: LR2PlayElementsContext) =>
    (['note', 'lnstart', 'lnend', 'lnbody'] as const).map(
      (kind) => resolveLR2NoteCell(ctx, kind, 1)?.texture?.source.scaleMode,
    );

  it('smooths the long notes of an LR2 skin, and no other note or line', () => {
    const ctx = filteredContext();
    expect(noteModes(ctx)).toEqual(['nearest', 'linear', 'linear', 'linear']);
    expect(resolveLR2MeasureLines(ctx)?.[0]?.cell.texture?.source.scaleMode).toBe('nearest');
  });

  it("smooths the line and no note on a skin of beatoraja's dialect", () => {
    const ctx = filteredContext('#STRETCH,1');
    expect(noteModes(ctx)).toEqual(['nearest', 'nearest', 'nearest', 'nearest']);
    expect(resolveLR2MeasureLines(ctx)?.[0]?.cell.texture?.source.scaleMode).toBe('linear');
  });

  it('asks for a smooth BGA', () => {
    const targets: Parameters<typeof collectLR2BGATargets>[1] = [];
    collectLR2BGATargets(filteredContext(), targets);
    expect(targets.map((target) => target.smooth)).toEqual([true]);
  });
});
