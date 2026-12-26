import { describe, expect, it } from 'vite-plus/test';
import { loadedLR2Skin, loadLR2SkinFromSourceFiles, readLR2SkinForState } from '../skin.ts';
import { LR2_SPECIAL_GRAPHIC } from '../special-graphic.ts';
import type { LR2Skin } from './types.ts';

const DST_TAIL = '255,255,255,255';

function load(files: Record<string, string[]>): LR2Skin {
  const encoder = new TextEncoder();
  const map = new Map(Object.entries(files).map(([path, rows]) => [path, encoder.encode(rows.join('\n'))]));
  const skin = loadLR2SkinFromSourceFiles(map);
  if (!skin) throw new Error('the skin did not load');
  return skin;
}

const loadRows = (...rows: string[]): LR2Skin => load({ 'skin/main.lr2skin': rows });

/** `#SRC_<name>` + `#DST_<name>` for index `index`, told apart by the source's y and the destination's x. */
const pair = (name: string, index: number, y: number, x: number, sourceTail = ''): string[] => [
  `#SRC_${name},${index},0,0,${y},10,10,1,1,0,0${sourceTail}`,
  `#DST_${name},${index},0,${x},0,10,10,0,${DST_TAIL}`,
];

describe('indexed commands', () => {
  it('keeps the last source of an index and joins the destination rows of that index', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      '#SRC_GROOVEGAUGE,0,0,0,1,10,10,4,1,0,0,2,0',
      `#DST_GROOVEGAUGE,0,0,5,0,10,10,0,${DST_TAIL}`,
      '#SRC_GROOVEGAUGE,0,0,0,2,10,10,4,1,0,0,3,0',
      `#DST_GROOVEGAUGE,0,100,9,0,10,10,0,${DST_TAIL}`,
    );
    expect(skin.grooveGauges).toHaveLength(1);
    expect(skin.grooveGauges[0]).toMatchObject({ index: 0, addX: 3, source: { y: 2 } });
    expect(skin.grooveGauges[0]?.keyframes.map((row) => row.x)).toEqual([5, 9]);
  });

  it('ignores an index LR2 has no slot for', () => {
    const skin = loadRows('#IMAGE,a.png', ...pair('GROOVEGAUGE', 2, 0, 0), ...pair('NOWJUDGE_1P', 6, 0, 0));
    expect(skin.grooveGauges).toEqual([]);
    expect(skin.judges).toEqual({});
  });

  it('reads noshift of a judgment', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      ...pair('NOWJUDGE_1P', 5, 0, 0),
      ...pair('NOWJUDGE_2P', 5, 0, 0, ',1'),
      ...pair('NOWJUDGE_2P', 0, 7, 0),
    );
    expect(skin.judges.perfect?.noShift).toBe(false);
    expect(skin.judges2P.perfect?.noShift).toBe(true);
    expect(skin.judges2P.emptyPoor?.source.y).toBe(7);
  });

  it('orders every kind of element by its first destination row', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
      '#SRC_NUMBER,0,0,0,0,10,10,10,1,0,0,1,0,2',
      `#DST_NUMBER,0,0,0,0,10,10,0,${DST_TAIL}`,
      `#DST_NUMBER,0,100,0,0,10,10,0,${DST_TAIL}`,
      ...pair('JUDGELINE', 0, 0, 0),
      `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL}`,
      '#SRC_BGA,0,0,0,0,0,0,0,0,0,0',
      `#DST_BGA,0,0,0,0,10,10,0,${DST_TAIL}`,
      `#DST_NOTE,0,0,0,0,10,10,0,${DST_TAIL}`,
      ...pair('GROOVEGAUGE', 0, 0, 0),
    );
    const orders = [
      skin.numbers[0]?.declarationOrder,
      skin.judgeLines[0]?.declarationOrder,
      skin.images[0]?.declarationOrder,
      skin.bgas[0]?.declarationOrder,
      skin.noteDeclarationOrder,
      skin.grooveGauges[0]?.declarationOrder,
    ];
    expect(orders).toEqual(orders.slice().sort((left, right) => (left ?? 0) - (right ?? 0)));
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('places the notes of a lane by its first row', () => {
    const skin = loadRows(
      `#DST_NOTE,1,0,40,100,20,8,0,${DST_TAIL}`,
      `#DST_NOTE,1,0,90,200,20,8,0,${DST_TAIL}`,
      `#DST_NOTE,0,0,10,100,30,8,0,${DST_TAIL}`,
    );
    expect(skin.laneRects[1]).toMatchObject({ x: 40, y: 100 });
    expect(skin.laneRects[0]).toMatchObject({ x: 10, y: 100 });
  });
});

describe('song-select bars', () => {
  it('gives each lamp, rank and rival mark its own place', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      ...pair('BAR_LAMP', 1, 1, 11),
      ...pair('BAR_LAMP', 5, 5, 15),
      ...pair('BAR_MY_LAMP', 3, 3, 23),
      ...pair('BAR_RIVAL_LAMP', 4, 4, 34),
      ...pair('BAR_RIVAL', 0, 0, 40),
      ...pair('BAR_RIVAL', 3, 0, 43),
    );
    const placesOf = (parts: readonly { kind: string; destination: { x: number } }[]) =>
      parts.map((part) => [part.kind, part.destination.x]);
    expect(placesOf(skin.barLayout.lamps)).toEqual([
      ['failed', 11],
      ['fullcombo', 15],
    ]);
    expect(placesOf(skin.barLayout.myLamps)).toEqual([['clear', 23]]);
    expect(placesOf(skin.barLayout.rivalLamps)).toEqual([['hard', 34]]);
    expect(placesOf(skin.barLayout.rivalIndicators)).toEqual([
      ['win', 40],
      ['noplay', 43],
    ]);
  });

  it('keeps the title of a new chart apart and reads the alignment', () => {
    const skin = loadRows(
      '#SRC_BAR_TITLE,0,2,0,0',
      `#DST_BAR_TITLE,0,0,8,0,100,20,0,${DST_TAIL}`,
      '#SRC_BAR_TITLE,1,3,0,2',
      `#DST_BAR_TITLE,1,0,9,0,100,20,0,${DST_TAIL}`,
    );
    expect(skin.barLayout.title).toMatchObject({ font: 2, alignment: 'left', destination: { x: 8 } });
    expect(skin.barLayout.newTitle).toMatchObject({ font: 3, alignment: 'right', destination: { x: 9 } });
  });

  it('keeps every title of a skin of beatoraja’s dialect by its index', () => {
    const title = (index: number) => [
      `#SRC_BAR_TITLE,${index},${index},0,0`,
      `#DST_BAR_TITLE,${index},0,${10 + index},0,100,20,0,${DST_TAIL}`,
    ];
    const { titles } = loadRows(...title(0), ...title(3), ...title(10)).barLayout;
    expect(titles).toHaveLength(11);
    expect([0, 1, 3, 10].map((index) => titles[index]?.destination.x)).toEqual([10, undefined, 13, 20]);
  });

  it('reads the labels, trophies and folder graph beatoraja adds', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      ...pair('BAR_LABEL', 0, 1, 11),
      ...pair('BAR_LABEL', 4, 2, 14),
      ...pair('BAR_TROPHY', 2, 3, 22),
      '#SRC_BAR_GRAPH,0,0,700,0,11,60,11,6,192,0',
      `#DST_BAR_GRAPH,0,0,33,48,640,10,0,${DST_TAIL}`,
    );
    expect(skin.dialect).toBe('beatoraja');
    const { labels, trophies, graph } = skin.barLayout;
    expect(labels.map(({ index, source, destination }) => [index, source.y, destination.x])).toEqual([
      [0, 1, 11],
      [4, 2, 14],
    ]);
    expect(trophies.map(({ index, destination }) => [index, destination.x])).toEqual([[2, 22]]);
    expect(graph).toMatchObject({
      distribution: 'lamp',
      source: { divx: 11, divy: 6, cycle: 192 },
      destination: { x: 33, y: 48, w: 640, h: 10 },
    });
  });

  it('counts the ranks for any other type of folder graph, and has none without a place', () => {
    const source = '#SRC_BAR_GRAPH,1,0,0,0,28,1,28,1,0,0';
    const placed = loadRows('#IMAGE,a.png', source, `#DST_BAR_GRAPH,0,0,0,0,10,10,0,${DST_TAIL}`);
    expect(placed.barLayout.graph?.distribution).toBe('rank');
    expect(loadRows('#IMAGE,a.png', source).barLayout.graph).toBeUndefined();
  });

  it('gives each part of a bar its own place in the drawing order', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      `#DST_BAR_BODY_OFF,0,0,8,0,100,20,0,${DST_TAIL}`,
      `#DST_BAR_BODY_ON,0,0,8,0,100,20,0,${DST_TAIL}`,
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,1,1,0,${DST_TAIL}`,
      '#SRC_BAR_TITLE,0,2,0,0',
      `#DST_BAR_TITLE,0,0,8,0,100,20,0,${DST_TAIL}`,
      ...pair('BAR_LAMP', 1, 1, 11),
    );
    const { slots, title, lamps } = skin.barLayout;
    const orders = [
      slots[0]!.off!.declarationOrder,
      slots[0]!.on!.declarationOrder,
      skin.images[0]!.declarationOrder,
      title!.declarationOrder,
      lamps[0]!.declarationOrder,
    ];
    expect(orders).toEqual([...orders].sort((left, right) => left - right));
    expect(new Set(orders).size).toBe(orders.length);
  });

  it('reads the size, the thickness and the edge of each #FONT', () => {
    const skin = loadRows('#FONT,18,0,0,System', '#FONT,26,7,1,System', '#FONT,12,3,2,System', '#FONT,14,9,3,System');
    expect(skin.systemFonts).toEqual([
      { size: 18, weight: undefined, edged: false },
      { size: 26, weight: 700, edged: true },
      { size: 12, weight: 300, edged: false },
      { size: 14, weight: 900, edged: true },
    ]);
  });
});

describe('files', () => {
  it('reads a file again when the skin includes it twice, but not from inside itself', () => {
    const skin = load({
      'skin/main.lr2skin': ['#IMAGE,a.png', '#INCLUDE,part.csv', '#INCLUDE,part.csv'],
      'skin/part.csv': [...pair('IMAGE', 0, 0, 0), '#INCLUDE,part.csv'],
    });
    expect(skin.images).toHaveLength(2);
  });

  it('puts the choice of a custom file into every path that starts with its pattern', () => {
    const skin = load({
      'skin/main.lr2skin': [
        '#CUSTOMFILE,Note,LR2files\\Theme\\S\\note\\*.png,blue',
        '#CUSTOMFOLDER,Judge,LR2files\\Theme\\S\\judge\\*,gold',
        '#IMAGE,LR2files\\Theme\\S\\note\\*.png',
        '#IMAGE,LR2files\\Theme\\S\\judge\\*\\plate.png',
        '#IMAGE,LR2files\\Theme\\S\\plain.png',
        ...[0, 1, 2].flatMap((gr) => [
          `#SRC_IMAGE,0,${gr},0,0,10,10,1,1,0,0`,
          `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL}`,
        ]),
      ],
      'LR2files/Theme/S/note/blue.png': [],
      'LR2files/Theme/S/note/red.png': [],
      'LR2files/Theme/S/judge/gold/plate.png': [],
      'LR2files/Theme/S/judge/iron/plate.png': [],
    });
    expect(skin.images.map((image) => image.source.imagePath)).toEqual([
      'LR2files/Theme/S/note/blue.png',
      'LR2files/Theme/S/judge/gold/plate.png',
      'LR2files/Theme/S/plain.png',
    ]);
  });

  it('keeps the first ten `#HELPFILE` texts in their order', () => {
    const rows = Array.from({ length: 12 }, (_, index) => `#HELPFILE,LR2files\\Help\\${index}.txt`);
    expect(loadRows(...rows).helpFiles).toEqual(
      Array.from({ length: 10 }, (_, index) => `LR2files\\Help\\${index}.txt`),
    );
    expect(loadRows('#IMAGE,a.png').helpFiles).toEqual([]);
  });

  it('lets `#IMAGEdummy` take an image slot', () => {
    const skin = loadRows(
      '#IMAGEdummy,none.png',
      '#IMAGE,a.png',
      '#SRC_IMAGE,0,1,0,0,10,10,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL}`,
    );
    expect(skin.images[0]?.source.imagePath).toBe('a.png');
  });

  it('draws a runtime picture through any kind of element', () => {
    const skin = loadRows(
      '#SRC_SLIDER,0,111,0,0,1,1,1,1,0,0,1,100,6,0',
      `#DST_SLIDER,0,0,0,0,10,10,0,${DST_TAIL}`,
      '#SRC_BARGRAPH,0,110,0,0,1,1,1,1,0,0,1,0',
      `#DST_BARGRAPH,0,0,0,0,10,10,0,${DST_TAIL}`,
    );
    expect(skin.sliders[0]?.source.imagePath).toBe(LR2_SPECIAL_GRAPHIC.WHITE);
    expect(skin.bargraphs[0]?.source.imagePath).toBe(LR2_SPECIAL_GRAPHIC.BLACK);
  });

  it('reads whether the pointer can drag a slider', () => {
    const slider = (disable: string) => [
      `#SRC_SLIDER,0,111,0,0,1,1,1,1,0,0,2,100,1${disable}`,
      `#DST_SLIDER,0,0,0,0,10,10,0,${DST_TAIL}`,
    ];
    const skin = loadRows(...slider(''), ...slider(',0'), ...slider(',1'));
    expect(skin.sliders.map((element) => element.disabled)).toEqual([false, false, true]);
  });
});

describe('options', () => {
  it('turns an op off when `#SETOPTION` has no value and reports the ops left on', () => {
    const skin = loadRows(
      '#CUSTOMOPTION,A,900,off,on',
      '#CUSTOMOPTION,B,910,off,on',
      '#SETOPTION,900',
      '#SETOPTION,950,1',
    );
    expect(skin.customOps).toEqual([910, 950]);
  });

  it('lets the last of `#FLIPRESULT` and `#DISABLEFLIP` decide and answers `#IF` with it', () => {
    const rows = ['#IMAGE,a.png', '#IF,351', ...pair('IMAGE', 0, 0, 0), '#ENDIF'];
    expect(loadRows('#FLIPRESULT', ...rows)).toMatchObject({ scratchFlip: { flipResult: true }, images: [{}] });
    // A skin with neither leaves it to the other skin: the result keeps the play skin's.
    expect(loadRows(...rows).scratchFlip).not.toHaveProperty('flipResult');
    expect(loadRows('#FLIPRESULT', '#DISABLEFLIP', ...rows)).toMatchObject({
      scratchFlip: { flipResult: false },
      images: [],
    });
  });

  it('reads `#NOBGA`', () => {
    expect(loadRows('#NOBGA').noBGA).toBe(true);
    expect(loadRows('#IMAGE,a.png').noBGA).toBe(false);
  });
});

describe('#FLIPSIDE', () => {
  const skin = loadRows(
    '#IMAGE,a.png',
    '#SCRATCHSIDE,0,1',
    '#FLIPSIDE',
    ...pair('GROOVEGAUGE', 0, 1, 1),
    ...pair('NOWJUDGE_1P', 5, 2, 2),
    ...pair('NOWCOMBO_2P', 5, 3, 3),
    ...pair('NOTE', 1, 4, 4),
    '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,51',
    `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL},1,0,0,0,0,121`,
    '#SRC_NUMBER,0,0,0,0,10,10,10,1,0,0,101,0,2',
    `#DST_NUMBER,0,0,0,0,10,10,0,${DST_TAIL}`,
    '#SRC_SLIDER,0,0,0,0,10,10,1,1,0,0,2,100,4,0',
    `#DST_SLIDER,0,0,0,0,10,10,0,${DST_TAIL}`,
    '#SRC_BARGRAPH,0,0,0,0,10,10,1,1,0,0,14,0',
    `#DST_BARGRAPH,0,0,0,0,10,10,0,${DST_TAIL}`,
    '#SRC_TEXT,0,0,1,0,0,0',
    `#DST_TEXT,0,0,0,0,10,10,0,${DST_TAIL}`,
  );

  it("swaps the players' elements", () => {
    expect(skin.grooveGauges.map((gauge) => [gauge.index, gauge.source.y])).toEqual([[1, 1]]);
    expect(skin.judges).toEqual({});
    expect(skin.judges2P.perfect?.source.y).toBe(2);
    expect(skin.nowCombos.map((combo) => [combo.side, combo.source.y])).toEqual([['1P', 3]]);
    expect(skin.notes.note?.[11]?.y).toBe(4);
    expect(skin.notes.note?.[1]).toBeUndefined();
    expect(skin.laneRects[11]?.x).toBe(4);
    expect(skin.scratchFlip).toMatchObject({ scratchSide1P: 1, scratchSide2P: 0 });
  });

  it("swaps the players' ids", () => {
    expect(skin.images[0]).toMatchObject({ source: { timer: 61 }, destination: { timer: 131 } });
    expect(skin.numbers[0]?.source.num).toBe(121);
    expect(skin.sliders[0]?.type).toBe(5);
    expect(skin.bargraphs[0]?.type).toBe(10);
    expect(skin.texts[0]?.st).toBe(2);
  });

  it('leaves a skin alone whose included file alone declares it', () => {
    const encode = (...lines: string[]) => new TextEncoder().encode(lines.join('\r\n'));
    const { notes, scratchFlip } = loadLR2SkinFromSourceFiles(
      new Map([
        ['skin/test.lr2skin', encode('#INCLUDE,skin/part.csv', ...pair('NOTE', 1, 4, 4))],
        ['skin/part.csv', encode('#FLIPSIDE')],
      ]),
    )!;
    expect([Object.keys(notes.note ?? {}), scratchFlip.flipSide]).toEqual([['1'], false]);
  });

  it("leaves a skin of beatoraja's dialect alone outside a two-player BATTLE", () => {
    const flippedOn = (type: number) => {
      const { notes, scratchFlip } = loadRows(
        `#INFORMATION,${type},Skin,Maker`,
        '#STRETCH,1',
        '#FLIPSIDE',
        ...pair('NOTE', 1, 4, 4),
      );
      return [Object.keys(notes.note ?? {}), scratchFlip.flipSide];
    };
    expect(flippedOn(0)).toEqual([['1'], false]);
    expect(flippedOn(12)).toEqual([['11'], true]);
  });
});

describe('skins written for beatoraja', () => {
  const rows = [
    '#IMAGE,a.png',
    '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
    '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,0,0,0,3',
    ...pair('BAR_LAMP', 5, 0, 0),
    ...pair('BAR_LAMP', 10, 0, 0),
  ];

  it('reads the shared columns as LR2 does by default', () => {
    const skin = loadRows(...rows);
    expect(skin.dialect).toBe('lr2');
    expect(skin.images[0]?.destination).toMatchObject({ blend: 0, op4: 3 });
    expect(skin.barLayout.lamps.map((lamp) => lamp.kind)).toEqual(['fullcombo']);
  });

  it("follows beatoraja once a skin uses one of beatoraja's own commands", () => {
    const skin = loadRows('#STRETCH,1', ...rows);
    expect(skin.dialect).toBe('beatoraja');
    expect(skin.images[0]?.destination).toMatchObject({ blend: 1, op4: 0 });
    expect(skin.barLayout.lamps.map((lamp) => lamp.kind)).toEqual(['exhard', 'lightassist']);
  });

  const DIALECT = ['#STRETCH,1', '#IMAGE,a.png'];

  it('filters an element by its first row with a filter, where LR2 filters each row by its own', () => {
    const filtered = [
      '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
      '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255,1,0,0,0,0,0',
      '#DST_IMAGE,0,100,0,0,10,10,0,255,255,255,255,1,1,0,0,0,0',
      '#DST_IMAGE,0,200,0,0,10,10,0,255,255,255,255,1,0,0,0,0,0',
    ];
    const filters = (skin: LR2Skin) => skin.images[0]?.keyframes.map((row) => row.filter);
    expect(filters(loadRows('#IMAGE,a.png', ...filtered))).toEqual([0, 1, 0]);
    expect(filters(loadRows(...DIALECT, ...filtered))).toEqual([1, 1, 1]);
  });

  it('gates every element by its draw conditions, where LR2 gates only some kinds', () => {
    const conditioned = [
      '#SRC_BAR_LAMP,1,0,0,0,10,10,1,1,0,0',
      '#DST_BAR_LAMP,1,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,39',
      '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
      '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,39',
    ];
    const lr2 = loadRows('#IMAGE,a.png', ...conditioned);
    expect(lr2.images[0]?.destination.ops).toEqual([39]);
    expect(lr2.barLayout.lamps[0]?.destination.ops).toEqual([]);
    expect(loadRows(...DIALECT, ...conditioned).barLayout.lamps[0]?.destination.ops).toEqual([39]);
  });

  it('reads a condition written with a ! as the opposite one', () => {
    const skin = loadRows(
      '#IMAGE,a.png',
      '#SRC_IMAGE,0,0,0,0,10,10,1,1,0,0',
      '#DST_IMAGE,0,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,624,!5,0',
    );
    expect(skin.images[0]?.destination.ops).toEqual([624, -5]);
  });

  it("lays numbers and combos out by beatoraja's columns", () => {
    const rows = [
      ...pair('NUMBER', 0, 0, 0, ',71,2,3,1,4').map((row) => row.replace('10,10,1,1,0,0,71', '10,10,24,1,0,0,71')),
      ...pair('NOWCOMBO_1P', 5, 0, 0, ',0,1,4').map((row) => row.replace('10,10,1,1,0,0,0', '10,10,10,1,0,0,0')),
    ];
    const skin = loadRows(...DIALECT, ...rows);
    expect(skin.numbers[0]?.source).toMatchObject({
      num: 71,
      alignment: 'center',
      beatorajaDigits: { setSize: 24, signed: true, places: 4, zeroPadding: 1, space: 4 },
    });
    expect(skin.nowCombos[0]?.source).toMatchObject({
      alignment: 'center',
      beatorajaDigits: { setSize: 10, places: 4 },
    });
    expect(loadRows('#IMAGE,a.png', ...rows).numbers[0]?.source.beatorajaDigits).toBeUndefined();
  });

  it("splits a button's cells into the states its length column counts", () => {
    const button = (length: number) => [
      `#SRC_BUTTON,0,0,0,0,60,110,6,11,192,0,370,0,0,0,${length}`,
      `#DST_BUTTON,0,0,0,0,10,10,0,${DST_TAIL}`,
    ];
    expect(loadRows(...DIALECT, ...button(11)).buttons[0]).toMatchObject({ type: 370, states: 11 });
    expect(loadRows(...DIALECT, ...button(0)).buttons[0]?.states).toBeUndefined();
    // LR2 has no such column.
    expect(loadRows('#IMAGE,a.png', ...button(11)).buttons[0]?.states).toBeUndefined();
  });

  it('reads the third judgment place and the PERFECT of a full gauge, which LR2 does not know', () => {
    const rows = [
      ...pair('NOWJUDGE_1P', 6, 0, 1),
      ...pair('NOWJUDGE_3P', 5, 0, 3),
      ...pair('NOWCOMBO_3P', 5, 0, 4, ',0,0,4').map((row) => row.replace('10,10,1,1,0,0,0', '10,10,10,1,0,0,0')),
    ];
    const skin = loadRows(...DIALECT, ...rows);
    expect(skin.judges.maxPerfect?.destination.x).toBe(1);
    expect(skin.judges3P?.perfect?.destination.x).toBe(3);
    expect(skin.nowCombos.map(({ side, kind }) => [side, kind])).toEqual([['3P', 'perfect']]);
    // The third place alone tells a skin written for beatoraja.
    expect(loadRows('#IMAGE,a.png', ...rows).dialect).toBe('beatoraja');
    expect(loadRows('#IMAGE,a.png', ...pair('NOWJUDGE_1P', 6, 0, 1))).toMatchObject({ dialect: 'lr2', judges: {} });
  });

  it('draws every gauge a skin declares, each with the destination after it', () => {
    const rows = [
      '#SRC_GROOVEGAUGE,0,0,0,1,40,10,4,1,0,0,2,0',
      '#DST_GROOVEGAUGE,0,0,5,0,2,10,0,255,255,255,255,0,0,0,0,0,0,42',
      '#SRC_GROOVEGAUGE_EX,0,0,0,2,80,10,8,1,0,0,3,0',
      '#DST_GROOVEGAUGE,0,0,9,0,3,10,0,255,255,255,255,0,0,0,0,0,0,43',
    ];
    const skin = loadRows(...DIALECT, ...rows);
    expect(
      skin.grooveGauges.map((gauge) => [gauge.source.y, gauge.destination.x, gauge.destination.ops, gauge.addX]),
    ).toEqual([
      [1, 5, [42], 2],
      [2, 9, [43], 3],
    ]);
    expect(skin.grooveGauges.map((gauge) => gauge.beatoraja?.frameCells)).toEqual([4, 8]);
    expect(loadRows('#IMAGE,a.png', ...rows.slice(0, 2)).grooveGauges[0]?.beatoraja).toBeUndefined();
  });
});

describe('readLR2SkinForState', () => {
  const image = (name: string, gr = 0) => [
    `#IMAGE,${name}.png`,
    `#SRC_IMAGE,0,${gr},0,0,10,10,1,1,0,0`,
    `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL}`,
  ];
  const paths = (skin: LR2Skin) => skin.images.map((element) => element.source.imagePath?.split('/').at(-1));
  const load90 = (...rows: string[]) =>
    loadRows('#IF,90', ...image('clear'), '#ELSE', ...image('failed'), '#ENDIF', ...rows);

  it('evaluates the conditions on the state the scene starts in', () => {
    // Loaded before any scene, a skin reads as a cleared result does.
    const loaded = load90();
    expect(paths(loaded)).toEqual(['clear.png']);
    const failed = readLR2SkinForState(loaded, new Set([91]));
    expect(paths(failed)).toEqual(['failed.png']);
    // The next scene goes back to the skin as it was loaded.
    expect(readLR2SkinForState(failed, new Set([90]))).toBe(loaded);
  });

  it('keeps the loaded skin while every condition it read holds the same', () => {
    const loaded = load90();
    expect(readLR2SkinForState(loaded, new Set([90, 32]))).toBe(loaded);
    expect(loadedLR2Skin(loaded)).toBe(loaded);
    expect(loadedLR2Skin(readLR2SkinForState(loaded, new Set([91])))).toBe(loaded);
  });

  it("leaves the skin's own options and the ops it sets alone", () => {
    const loaded = loadRows(
      '#CUSTOMOPTION,LAYOUT,900,A,B',
      '#ENDOFHEADER',
      '#IF,900',
      ...image('a'),
      '#ENDIF',
      '#SETOPTION,950,1',
      '#IF,950',
      ...image('set', 1),
      '#ENDIF',
    );
    expect(paths(loaded)).toEqual(['a.png', 'set.png']);
    expect(readLR2SkinForState(loaded, new Set())).toBe(loaded);
    expect(paths(readLR2SkinForState(load90(...image('after', 1)), new Set([901])))).toEqual([
      'failed.png',
      'after.png',
    ]);
  });
});
