import { describe, expect, it } from 'vite-plus/test';
import { LR2_SPECIAL_GRAPHIC } from '../special-graphic.ts';
import { loadLR2SkinFromSourceFiles, readLR2SkinForState, readLR2SkinWithConfig, type LR2SkinKind } from '../skin.ts';
import type { LR2Skin } from './types.ts';

function loadRows(rows: readonly string[], files: readonly string[] = [], kind: LR2SkinKind = 'play'): LR2Skin {
  const encoder = new TextEncoder();
  const skin = loadLR2SkinFromSourceFiles(
    new Map([
      ['skin/main.lr2skin', encoder.encode(rows.join('\n'))],
      ...files.map((path) => [path, new Uint8Array(1)] as const),
    ]),
    { kind },
  );
  if (!skin) throw new Error('the skin did not load');
  return skin;
}

const PLAY = '#INFORMATION,0,test,me,';
const IMAGES = ['#IMAGE,a.png', '#IMAGE,b.png'];
/** Any command only beatoraja knows, to make a skin one of its dialect. */
const DIALECT = '#JUDGETIMER,2';

describe('image sets', () => {
  it('collects the cells of #IMAGESET and gives the #DST_IMAGE after a #SRC_IMAGESET to the set', () => {
    const skin = loadRows([
      ...IMAGES,
      '#IMAGESET,0,0,0,0,10,10,1,1',
      '#IMAGESET,0,9,0,0,10,10,1,1',
      '#IMAGESET,0,1,10,20,30,40,2,1',
      '#SRC_IMAGE,0,0,0,0,5,5,1,1,0,0',
      '#DST_IMAGE,0,0,1,1,5,5,0,255,255,255,255',
      '#SRC_IMAGESET,100,101,501,3,0,1,7',
      '#DST_IMAGE,0,0,50,60,-20,-30,0,255,255,255,255,2,0,0,0,0,101,960,0,0,49',
      '#DST_IMAGE,0,100,50,60,20,30,0,0,255,255,255',
      '#SRC_IMAGE,0,1,0,0,5,5,1,1,0,0',
      '#DST_IMAGE,0,0,2,2,5,5,0,255,255,255,255',
    ]);
    expect(skin.dialect).toBe('beatoraja');
    // The set does not take the place of a picture, and leaves the pictures around it as they are.
    expect(skin.images.map(({ keyframes }) => keyframes.map(({ x }) => x))).toEqual([[1], [2]]);
    const [set, ...rest] = skin.dialectElements!.imageSets;
    expect(rest).toEqual([]);
    expect(set?.ref).toBe(501);
    // The row at gr 9 names no picture, so it takes no number; a number past the cells is a missing picture.
    expect(set?.sources).toEqual([
      expect.objectContaining({ imagePath: 'a.png', w: 10, cycle: 100, timer: 101 }),
      expect.objectContaining({ imagePath: 'b.png', x: 10, y: 20, w: 30, h: 40, divx: 2, cycle: 100, timer: 101 }),
      undefined,
    ]);
    expect(set?.keyframes).toHaveLength(2);
    // A negative size is turned over, as beatoraja does.
    expect(set?.keyframes[0]).toMatchObject({ x: 30, y: 30, w: 20, h: 30, blend: 2, timer: 101, ops: [960] });
    expect(set?.keyframes[1]?.offsets).toEqual([49]);
  });
});

describe('the angle of a row', () => {
  const ROWS = ['#SRC_IMAGE,0,0,0,0,5,5,1,1,0,0', '#DST_IMAGE,0,0,1,1,5,5,0,255,255,255,255,1,0,90'];

  it('turns the other way around than on LR2', () => {
    expect(loadRows([DIALECT, ...IMAGES, ...ROWS]).images[0]?.keyframes[0]?.angle).toBe(-90);
    expect(loadRows([...IMAGES, ...ROWS]).images[0]?.keyframes[0]?.angle).toBe(90);
  });
});

describe('sliders and bars that follow a number', () => {
  it('keeps a slider without a range, which LR2 does not draw', () => {
    const rows = ['#SRC_SLIDER,0,0,0,0,1,1,1,1,0,0,1,0,4,0', '#DST_SLIDER,0,0,5,6,1,1,0,255,255,255,255'];
    expect(loadRows([DIALECT, ...IMAGES, ...rows]).sliders).toEqual([expect.objectContaining({ range: 0 })]);
    expect(loadRows([...IMAGES, ...rows]).sliders).toEqual([]);
  });

  it('keeps the number and its range apart from the types of LR2', () => {
    const skin = loadRows([
      ...IMAGES,
      '#SRC_SLIDER_REFNUMBER,0,0,152,530,68,16,1,1,0,0,2,257,10,1,5,500',
      '#DST_SLIDER,0,0,1,2,68,16,0,255,255,255,255',
      '#SRC_BARGRAPH_REFNUMBER,0,1,0,0,8,8,1,1,0,0,107,1,-10,100',
      '#DST_BARGRAPH,0,0,3,4,8,80,0,255,255,255,255',
      '#SRC_SLIDER,0,0,0,0,1,1,1,1,0,0,1,30,4,0',
      '#DST_SLIDER,0,0,5,6,1,1,0,255,255,255,255',
    ]);
    expect(skin.sliders).toHaveLength(2);
    expect(skin.sliders[0]).toMatchObject({
      type: -1,
      muki: 'down',
      range: 257,
      numberRange: { num: 10, min: 5, max: 500 },
      destination: { x: 1 },
    });
    expect(skin.sliders[1]).toMatchObject({ type: 4, muki: 'right', range: 30, destination: { x: 5 } });
    expect(skin.sliders[1]).not.toHaveProperty('numberRange');
    expect(skin.bargraphs).toEqual([
      expect.objectContaining({ type: -1, muki: 'vertical', numberRange: { num: 107, min: -10, max: 100 } }),
    ]);
  });
});

describe('lane covers', () => {
  it('reads both covers with their line and the offsets they follow', () => {
    const { covers } = loadRows([
      ...IMAGES,
      '#SRC_HIDDEN,0,0,0,0,431,723,1,1,0,0,723,1',
      '#DST_HIDDEN,0,0,1414,723,431,723,0,0,255,255,255,1,0,0,0,500,0,0,983,0,0,49',
      '#DST_HIDDEN,0,500,1414,723,431,723,0,255,255,255,255',
      '#SRC_LIFT,0,1,0,0,431,723,1,1,0,0,723,0',
      '#DST_LIFT,0,0,1414,723,431,723,0,255,255,255,255',
      '#SRC_LIFT,0,1,0,0,431,723,1,1,0,0',
      '#DST_LIFT,0,0,1,1,1,1,0,255,255,255,255',
    ]).dialectElements!;
    expect(covers.map(({ kind, disappearLine, lineFollowsLift }) => [kind, disappearLine, lineFollowsLift])).toEqual([
      ['hidden', 723, true],
      ['lift', 723, false],
      // Without the two columns the cover shows whole.
      ['lift', undefined, true],
    ]);
    expect(covers[0]?.keyframes.map(({ alpha, offsets }) => [alpha, offsets])).toEqual([
      [0, [3, 5, 49]],
      [1, [3, 5, 49]],
    ]);
    expect(covers[1]?.destination.offsets).toEqual([3]);
  });
});

describe('PMS characters', () => {
  const folder = String.raw`.\LR2files\Theme\T\chara(POMYU)\*|1P|`;

  it('reads the characters of both sides from the folder the player picked for each', () => {
    const { characters } = loadRows(
      [
        String.raw`#CUSTOMFILE,Chara 1P,${folder},A`,
        String.raw`#CUSTOMFILE,Chara 2P,${folder.replace('1P', '2P')},B`,
        `#DST_PM_CHARA_1P,300,275,250,531,1,47,${folder}`,
        `#DST_PM_CHARA_2P,1370,806,250,-531,2,0,${folder.replace('1P', '2P')}`,
      ],
      ['T/chara(POMYU)/A/a.chp', 'T/chara(POMYU)/B/b.chp'],
    ).dialectElements!;
    expect(characters).toHaveLength(2);
    expect(characters[0]).toMatchObject({ kind: 'play', side: '1P', color: 1, path: 'T/chara(POMYU)/A' });
    expect(characters[0]?.destination).toMatchObject({ x: 300, y: 275, w: 250, h: 531, alpha: 1, offsets: [47] });
    expect(characters[1]).toMatchObject({ kind: 'play', side: '2P', color: 2, path: 'T/chara(POMYU)/B' });
    expect(characters[1]?.destination).toMatchObject({ x: 1370, y: 275, h: 531 });
    expect(characters[1]?.destination).not.toHaveProperty('offsets');
  });

  it('reads a single motion with its timer and ops, and drops an unknown one', () => {
    const { characters } = loadRows([
      '#DST_PM_CHARA_ANIMATION,1,2,3,4,5,9,41,-960,32,0,40,chara/x.chp',
      '#DST_PM_CHARA_ANIMATION,1,2,3,4,1,10,0,0,0,0,0,chara/x.chp',
    ]).dialectElements!;
    expect(characters).toHaveLength(1);
    expect(characters[0]).toMatchObject({ kind: 'motion', type: 9, color: 1, path: 'chara/x.chp' });
    expect(characters[0]?.destination).toMatchObject({ timer: 41, ops: [-960, 32], offsets: [40] });
  });

  it('reads a still picture, placed as an image is', () => {
    const { characters } = loadRows([
      '#SRC_PM_CHARA_IMAGE,2,1,chara/x.chp',
      '#DST_PM_CHARA_IMAGE,0,0,10,20,30,40,0,128,255,255,255,1,1,0,0,0,0,981,0,0,47',
      '#SRC_PM_CHARA_IMAGE,2,5,chara/x.chp',
      '#DST_PM_CHARA_IMAGE,0,0,99,99,30,40,0,128,255,255,255',
    ]).dialectElements!;
    expect(characters).toHaveLength(1);
    expect(characters[0]).toMatchObject({ kind: 'still', type: 1, color: 2, destination: { x: 10, ops: [981] } });
  });
});

describe('the lines of tempo, stops and seconds', () => {
  it("reads the skin's own and makes the rest from its measure line", () => {
    const skin = loadRows([
      DIALECT,
      ...IMAGES,
      '#SRC_LINE,0,0,0,0,10,1,1,1,0,0',
      '#DST_LINE,0,0,100,700,400,3,0,128,1,2,3,1,0,0,0,0,41,0,0,0,49',
      '#SRC_LINE,2,1,0,0,10,2,1,1,0,0',
      '#DST_LINE,2,0,110,690,300,5,0,255,255,255,255',
    ]);
    expect(skin.measureLines).toHaveLength(1);
    const lines = skin.dialectElements!.guideLines;
    expect(lines.map(({ kind, index }) => [kind, index])).toEqual([
      ['bpm', 0],
      ['stop', 0],
      ['time', 0],
    ]);
    expect(lines[0]).toMatchObject({ source: { imagePath: 'b.png' }, destination: { x: 110, y: 690, h: 5 } });
    // The lines beatoraja makes stand by the side's last row: the bottom edge stays, and the stop line is twice as tall.
    expect(lines[1]).toMatchObject({
      source: { imagePath: LR2_SPECIAL_GRAPHIC.WHITE },
      destination: { x: 110, y: 685, w: 300, h: 10, r: 192, g: 192, b: 0, alpha: 1, offsets: [3] },
    });
    expect(lines[2]).toMatchObject({ destination: { y: 690, h: 5, r: 64, g: 192, b: 192 } });
  });

  it('makes none for a side without a measure line', () => {
    expect(loadRows([DIALECT]).dialectElements!.guideLines).toEqual([]);
  });

  it('leaves the lines past the two players out of a skin of LR2', () => {
    const skin = loadRows([...IMAGES, '#SRC_LINE,2,0,0,0,10,1,1,1,0,0', '#DST_LINE,2,0,1,1,1,1,0,255,255,255,255']);
    expect(skin.measureLines).toEqual([]);
    expect(skin).not.toHaveProperty('dialectElements');
  });
});

describe('the settings of a play skin', () => {
  it('reads the falling note, the growing note, the margin and the judge timer', () => {
    expect(
      loadRows(['#DST_NOTE2,919', '#DST_NOTE_EXPANSION_RATE,115,112', '#FINISHMARGIN,5000', '#JUDGETIMER,2'])
        .dialectElements,
    ).toMatchObject({ missedNoteY: 919, noteExpansion: { w: 115, h: 112 }, finishMargin: 5000, judgeTimer: 2 });
  });

  it("offers beatoraja's own offsets on a play skin, then the skin's", () => {
    const skin = loadRows([PLAY, '#CUSTOMOFFSET,Lane,40,0,0,0,0,0,1', '#CUSTOMOFFSET,Lane2,41']);
    expect(skin.customOffsets.map(({ id, name }) => [id, name])).toEqual([
      [10, 'All offset(%)'],
      [30, 'Notes offset'],
      [32, 'Judge offset'],
      [33, 'Judge Detail offset'],
      [40, 'Lane'],
      [41, 'Lane2'],
    ]);
    expect(skin.customOffsets[4]).toEqual({ id: 40, name: 'Lane', axes: ['a'] });
    expect(
      loadRows(['#INFORMATION,7,test,me,', '#CUSTOMOFFSET,Graph,43,0,0,0,0,0,1'], [], 'result').customOffsets,
    ).toHaveLength(1);
    expect(loadRows([PLAY]).customOffsets).toEqual([]);
  });

  it('offers the judge detail as an option unless the skin takes it away', () => {
    const labels = ['Off', 'EARLY/LATE', '+-ms'];
    expect(loadRows([PLAY, DIALECT]).customOptions).toEqual([
      { name: 'Judge Detail', defaultOp: 1997, numChoices: 3, labels, op: 1997 },
    ]);
    const without = loadRows([PLAY, '#CUSTOMOPTION_ADDITION_SETTING,1,1,1,0', '#CUSTOMOPTION,Mine,900,A,B']);
    expect(without.customOptions.map(({ name }) => name)).toEqual(['Mine']);
    expect(without.dialectElements?.builtInOptions).toEqual(['bgaSize', 'ghost', 'scoreGraph']);
  });

  it('reads a play skin with the judge detail the player picked', () => {
    const rows = [PLAY, DIALECT, ...IMAGES];
    for (const op of [1997, 1998, 1999]) {
      rows.push(
        `#IF,${op}`,
        `#SRC_IMAGE,0,0,0,0,${op},5,1,1,0,0`,
        '#DST_IMAGE,0,0,1,1,5,5,0,255,255,255,255',
        '#ENDIF',
      );
    }
    const read = (op: number, extra: readonly string[] = []) => {
      const skin = readLR2SkinWithConfig(loadRows([...extra, ...rows]), { options: { 'Judge Detail': op } });
      return [skin.customOptions[0]?.op, ...skin.images.map(({ source }) => source.w)];
    };
    expect(read(1998)).toEqual([1998, 1998]);
    // Not one of its choices: the first.
    expect(read(2000)).toEqual([1997, 1997]);
    // A skin without the option has none of its ops.
    expect(read(1998, [PLAY, '#CUSTOMOPTION_ADDITION_SETTING,1,1,1,0'])).toEqual([undefined]);
  });

  it('keeps what the player picked when the skin is read again for a scene', () => {
    const skin = loadRows([PLAY, '#CUSTOMOFFSET,Lane,40', '#IF,42', '#FINISHMARGIN,1', '#ENDIF']);
    skin.config = { offsets: { 40: { a: -100 } } };
    const read = readLR2SkinForState(skin, new Set([42]));
    expect(read.dialectElements?.finishMargin).toBe(1);
    expect(read.config).toEqual({ offsets: { 40: { a: -100 } } });
  });
});
