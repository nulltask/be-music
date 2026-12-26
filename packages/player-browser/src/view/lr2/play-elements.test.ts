import { describe, expect, it } from 'vite-plus/test';
import { Texture } from 'pixi.js';
import { loadLR2SkinFromSourceFiles } from '@be-music/skin-lr2';
import { collectLR2BGAReadouts, resolveLR2MeasureLines, type LR2PlayElementsContext } from './play-elements.ts';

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
