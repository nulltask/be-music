import { describe, expect, test } from 'vite-plus/test';
import {
  compilePomyuChara,
  parsePomyuChara,
  POMYU_CHARA_TYPE,
  resolvePomyuCharaChartSources,
  resolvePomyuCharaPlayBinding,
  resolvePomyuCharaStill,
  resolvePomyuCharaTypeMotion,
  samplePomyuCharaSegment,
  type PomyuCharaImageSlot,
} from './pomyu-chara.ts';
import { BEATORAJA_OP, TIMER_MUSIC_END } from './runtime-ids.ts';

const chp = (...lines: string[]) => lines.join('\r\n');
const row = (...cells: (string | number)[]) => cells.join('\t');
const available = (...slots: PomyuCharaImageSlot[]) => new Set<PomyuCharaImageSlot>(slots);

const BASIC = chp(
  row('#CharBMP', 'chara\\body.bmp', '// the first colour'),
  row('#CharBMP2P', 'body2.bmp'),
  row('#Size', 100, 200),
  row('#Anime', 50),
  row('#Flame', 7, 20),
  row('#00', 0, 0, 80, 16),
  row('#01', 0, 16, 100, 200),
  row('#02', 100, 0, 10, 20),
  row('#03', 110, 0, 10, 20),
  row('#0A', 0, 0, 100, 200),
  row('#0B', 40, 80, 100, 200),
  row('#Patern', 1, '0203'),
  row('#Patern', 7, '020302', '0A0B0A'),
);

describe('parsePomyuChara', () => {
  test('reads images, the canvas, frame times and the coordinate table', () => {
    const file = parsePomyuChara(BASIC);
    expect(file.images).toEqual({ charBMP: 'chara/body.bmp', charBMP2P: 'body2.bmp' });
    expect(file.size).toEqual({ w: 100, h: 200 });
    expect(file.animeMs).toBe(50);
    expect(file.frameMs.get(7)).toBe(20);
    expect(file.rects.get(2)).toEqual({ x: 100, y: 0, w: 10, h: 20 });
    expect(file.rects.get(10)).toEqual({ x: 0, y: 0, w: 100, h: 200 });
    expect(file.patterns).toEqual([
      { layer: 'pattern', motion: 1, columns: ['0203', '', '', ''] },
      { layer: 'pattern', motion: 7, columns: ['020302', '0A0B0A', '', ''] },
    ]);
  });

  test('ignores trailing spaces in image paths and preserves spaces within them', () => {
    const file = parsePomyuChara(row('#CharTex', 'my pack/body.bmp '));
    expect(file.images.charTex).toBe('my pack/body.bmp');
  });

  test('reads directives in any case and both spellings of #Patern and #Flame', () => {
    const file = parsePomyuChara(
      chp(row('#charbmp', 'a.bmp'), row('#PATTERN', 1, '00'), row('#Frame', 1, 30), row('#LOOP', 1, 0)),
    );
    expect(file.images.charBMP).toBe('a.bmp');
    expect(file.patterns).toHaveLength(1);
    expect(file.frameMs.get(1)).toBe(30);
    expect(file.loops.get(1)).toBe(0);
  });

  test('skips lines it cannot read and ones that are not directives', () => {
    const file = parsePomyuChara(
      chp('comment', '#CharBMP a.bmp', row('#Size', 'x', 'y'), row('#Patern', '', ''), row('#0Z', 1, 2, 3)),
    );
    expect(file.images).toEqual({});
    expect(file.size).toEqual({ w: 0, h: 0 });
    expect(file.patterns).toEqual([]);
    expect(file.rects.size).toBe(0);
  });

  test('defaults the face rectangles and reads their overrides', () => {
    expect(parsePomyuChara('').charFaceUpper).toEqual({ x: 0, y: 0, w: 256, h: 256 });
    expect(parsePomyuChara('').charFaceAll).toEqual({ x: 320, y: 0, w: 320, h: 480 });
    expect(parsePomyuChara(row('#CharFaceUpperSize', 1, 2, 3, 4)).charFaceUpper).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });
});

describe('compilePomyuChara', () => {
  test('cannot draw without the body image, a canvas, or the texture image its lines need', () => {
    const file = parsePomyuChara(BASIC);
    expect(compilePomyuChara(file, { color: 1, available: available() })).toBeUndefined();
    expect(
      compilePomyuChara(parsePomyuChara(row('#Patern', 1, '00')), { color: 1, available: available('charBMP') }),
    ).toBeUndefined();
    const textured = parsePomyuChara(chp(row('#Size', 1, 1), row('#Texture', 1, '00')));
    expect(compilePomyuChara(textured, { color: 1, available: available('charBMP') })).toBeUndefined();
    expect(compilePomyuChara(textured, { color: 1, available: available('charBMP', 'charTex') })?.parts[0].image).toBe(
      'charTex',
    );
  });

  test('draws the second colour only when its images are there', () => {
    const file = parsePomyuChara(BASIC);
    expect(compilePomyuChara(file, { color: 2, available: available('charBMP') })?.color).toBe(1);
    const second = compilePomyuChara(file, { color: 2, available: available('charBMP', 'charBMP2P') });
    expect(second?.color).toBe(2);
    expect(second?.parts[0].image).toBe('charBMP2P');
    const textured = parsePomyuChara(chp(row('#Size', 1, 1), row('#Texture', 1, '00')));
    expect(
      compilePomyuChara(textured, { color: 2, available: available('charBMP', 'charBMP2P', 'charTex') })?.color,
    ).toBe(1);
  });

  test('expands a motion into one looping segment over the whole canvas', () => {
    const motions = compilePomyuChara(parsePomyuChara(BASIC), { color: 1, available: available('charBMP') });
    const neutral = motions?.parts.find((part) => part.motion === 1);
    expect(neutral?.segments).toEqual([
      {
        frames: [
          { x: 100, y: 0, w: 10, h: 20 },
          { x: 110, y: 0, w: 10, h: 20 },
        ],
        frameCycleMs: 100,
        loopMs: 0,
        keyframes: [
          { timeMs: 0, x: 0, y: 0, w: 100, h: 200, alpha: 255, angle: 0 },
          { timeMs: 50, x: 0, y: 0, w: 100, h: 200, alpha: 255, angle: 0 },
          { timeMs: 100, x: 0, y: 0, w: 100, h: 200, alpha: 255, angle: 0 },
        ],
      },
    ]);
  });

  test('reports the lengths of the motions the play timers run', () => {
    const motions = compilePomyuChara(parsePomyuChara(BASIC), { color: 1, available: available('charBMP') });
    // Neutral: 2 frames of 50 ms on both sides. Great: 3 frames of 20 ms on both sides.
    expect(motions?.motionDurationsMs).toEqual([100, undefined, 60, undefined, undefined, 100, 60, undefined]);
  });

  test('places each keyframe from the placement column', () => {
    const motions = compilePomyuChara(parsePomyuChara(BASIC), { color: 1, available: available('charBMP') });
    const great = motions?.parts.find((part) => part.motion === 7);
    expect(great?.segments[0].keyframes.map(({ timeMs, x, y }) => [timeMs, x, y])).toEqual([
      [0, 0, 0],
      [20, 40, 80],
      [40, 0, 0],
      [60, 0, 0],
    ]);
  });

  test('steps evenly through a run of --, subdividing a slow motion down to a 60 fps frame', () => {
    const file = parsePomyuChara(
      chp(
        row('#Size', 100, 100),
        row('#Flame', 1, 30),
        row('#0A', 0, 0, 100, 100),
        row('#0B', 60, 0, 100, 100),
        row('#Patern', 1, '0A0A0A', '0A--0B', 'FF--00', '00--80'),
      ),
    );
    const part = compilePomyuChara(file, { color: 1, available: available('charBMP') })?.parts[0];
    // 30 ms frames become two 15 ms keyframes each: 0A 0A -- -- 0B 0B.
    expect(part?.segments[0].keyframes.map(({ timeMs, x, alpha, angle }) => [timeMs, x, alpha, angle])).toEqual([
      [0, 0, 255, 0],
      [15, 0, 255, 0],
      [30, 20, 170, 60],
      [45, 40, 85, 120],
      [60, 60, 0, 180],
      [75, 60, 0, 180],
      [90, 60, 0, 180],
    ]);
  });

  test('splits a motion at its loop point into a part played once and a part that repeats', () => {
    const file = parsePomyuChara(
      chp(
        row('#Size', 10, 10),
        row('#Anime', 10),
        row('#Loop', 1, 0),
        row('#00', 0, 0, 1, 1),
        row('#Patern', 1, '000000'),
      ),
    );
    const segments = compilePomyuChara(file, { color: 1, available: available('charBMP') })?.parts[0].segments;
    expect(segments?.map((segment) => [segment.frames.length, segment.frameCycleMs, segment.loopMs])).toEqual([
      [1, 10, undefined],
      [2, 20, 10],
    ]);
    expect(segments?.[0].keyframes.map((keyframe) => keyframe.timeMs)).toEqual([0, 9]);
    expect(segments?.[1].keyframes.map((keyframe) => keyframe.timeMs)).toEqual([10, 20, 30]);
  });

  test('keeps a loop point inside the motion', () => {
    const file = parsePomyuChara(
      chp(
        row('#Size', 10, 10),
        row('#Anime', 10),
        row('#Loop', 1, 9),
        row('#00', 0, 0, 1, 1),
        row('#Patern', 1, '000000'),
      ),
    );
    const segments = compilePomyuChara(file, { color: 1, available: available('charBMP') })?.parts[0].segments;
    expect(segments?.map((segment) => segment.frames.length)).toEqual([2, 1]);
  });

  test('draws the layers in order: pattern, texture, layer', () => {
    const file = parsePomyuChara(
      chp(row('#Size', 1, 1), row('#Layer', 1, '00'), row('#Texture', 1, '00'), row('#Patern', 1, '00')),
    );
    const motions = compilePomyuChara(file, { color: 1, available: available('charBMP', 'charTex') });
    expect(motions?.parts.map((part) => [part.layer, part.image])).toEqual([
      ['pattern', 'charBMP'],
      ['texture', 'charTex'],
      ['layer', 'charBMP'],
    ]);
  });

  test('leaves out a line whose columns do not line up', () => {
    const file = parsePomyuChara(
      chp(row('#Size', 1, 1), row('#Patern', 1, '000'), row('#Patern', 1, '0000', '00'), row('#Patern', 30, '00')),
    );
    expect(compilePomyuChara(file, { color: 1, available: available('charBMP') })?.parts).toEqual([]);
  });
});

describe('samplePomyuCharaSegment', () => {
  const segments = (text: string) =>
    compilePomyuChara(parsePomyuChara(text), { color: 1, available: available('charBMP') })?.parts[0].segments ?? [];

  test('holds each keyframe until the next and repeats a looping segment', () => {
    const [segment] = segments(
      chp(
        row('#Size', 100, 200),
        row('#Anime', 50),
        row('#02', 1, 0, 1, 1),
        row('#03', 2, 0, 1, 1),
        row('#Patern', 1, '0203'),
      ),
    );
    expect(samplePomyuCharaSegment(segment, 0)?.source?.x).toBe(1);
    expect(samplePomyuCharaSegment(segment, 49)?.source?.x).toBe(1);
    expect(samplePomyuCharaSegment(segment, 50)?.source?.x).toBe(2);
    expect(samplePomyuCharaSegment(segment, 100)?.source?.x).toBe(1);
    expect(samplePomyuCharaSegment(segment, 1050)?.source?.x).toBe(2);
    expect(samplePomyuCharaSegment(segment, -1)).toBeUndefined();
  });

  test('draws nothing for a frame whose cell is empty', () => {
    const [segment] = segments(chp(row('#Size', 1, 1), row('#Patern', 1, 'ZZ')));
    expect(samplePomyuCharaSegment(segment, 0)).toMatchObject({ source: undefined, alpha: 255 });
  });

  test('ends the part before the loop point and starts the part after it there', () => {
    const [once, repeat] = segments(
      chp(
        row('#Size', 10, 10),
        row('#Anime', 10),
        row('#Loop', 1, 0),
        row('#00', 0, 0, 1, 1),
        row('#Patern', 1, '000000'),
      ),
    );
    expect(samplePomyuCharaSegment(once, 9)).toBeDefined();
    expect(samplePomyuCharaSegment(once, 10)).toBeUndefined();
    expect(samplePomyuCharaSegment(repeat, 9)).toBeUndefined();
    expect(samplePomyuCharaSegment(repeat, 10)).toBeDefined();
    expect(samplePomyuCharaSegment(repeat, 1000)).toBeDefined();
  });
});

describe('POMYU character destinations', () => {
  test('binds the play motions of each side to its timers', () => {
    expect(resolvePomyuCharaPlayBinding(1, 1)).toEqual({ timer: 900, ops: [] });
    expect(resolvePomyuCharaPlayBinding(6, 1)).toEqual({ timer: 901, ops: [] });
    expect(resolvePomyuCharaPlayBinding(10, 1)).toEqual({ timer: 904, ops: [] });
    expect(resolvePomyuCharaPlayBinding(1, 2)).toEqual({ timer: 905, ops: [] });
    expect(resolvePomyuCharaPlayBinding(7, 2)).toEqual({ timer: 906, ops: [] });
    expect(resolvePomyuCharaPlayBinding(6, 2)).toBeUndefined();
    expect(resolvePomyuCharaPlayBinding(3, 1)).toBeUndefined();
  });

  test('shows win and lose at the end of the song by the gauge, reversed for the 2P side', () => {
    const clear = BEATORAJA_OP.P1_BAND_BORDER_OR_MORE;
    const full = BEATORAJA_OP.P1_BAND_100;
    expect(resolvePomyuCharaPlayBinding(15, 1)).toEqual({ timer: TIMER_MUSIC_END, ops: [clear, -full] });
    expect(resolvePomyuCharaPlayBinding(16, 1)).toEqual({ timer: TIMER_MUSIC_END, ops: [-clear] });
    expect(resolvePomyuCharaPlayBinding(17, 1)).toEqual({ timer: TIMER_MUSIC_END, ops: [full] });
    expect(resolvePomyuCharaPlayBinding(15, 2)).toEqual({ timer: TIMER_MUSIC_END, ops: [-clear] });
    expect(resolvePomyuCharaPlayBinding(16, 2)).toEqual({ timer: TIMER_MUSIC_END, ops: [clear] });
    expect(resolvePomyuCharaPlayBinding(17, 2)).toBeUndefined();
  });

  test('maps a single-motion destination type to its motion', () => {
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.NEUTRAL)).toBe(1);
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.OJAMA)).toBe(3);
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.DANCE)).toBe(14);
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.FEVER_WIN)).toBe(17);
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.PLAY)).toBeUndefined();
    expect(resolvePomyuCharaTypeMotion(POMYU_CHARA_TYPE.BACKGROUND)).toBeUndefined();
  });

  test('picks the still image of a background, name, face and select icon', () => {
    const file = parsePomyuChara(BASIC);
    const all = available('charBMP', 'charBMP2P', 'charFace', 'selectCG');
    expect(resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.BACKGROUND, { color: 1, available: all })).toEqual({
      image: 'charBMP',
      rect: { x: 0, y: 16, w: 100, h: 200 },
    });
    expect(resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.NAME, { color: 2, available: all })).toEqual({
      image: 'charBMP2P',
      rect: { x: 0, y: 0, w: 80, h: 16 },
    });
    expect(resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.FACE_ALL, { color: 2, available: all })).toEqual({
      image: 'charFace',
      rect: { x: 320, y: 0, w: 320, h: 480 },
    });
    expect(resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.SELECT_CG, { color: 1, available: all })).toEqual({
      image: 'selectCG',
    });
    expect(
      resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.FACE_UPPER, { color: 1, available: available('charBMP') }),
    ).toBeUndefined();
    expect(resolvePomyuCharaStill(file, POMYU_CHARA_TYPE.PLAY, { color: 1, available: all })).toBeUndefined();
  });
});

describe('resolvePomyuCharaChartSources', () => {
  test('picks the sources of the 2P play character', () => {
    const sources = resolvePomyuCharaChartSources([
      { src: 'p1', type: 0, side: 1 },
      { src: 'p2', type: 0, side: 2 },
      { src: 'p1', type: 1, side: 1 },
      { src: 'p2', type: 1, side: 1 },
    ]);
    expect([...sources]).toEqual(['p2']);
  });

  test('picks every source when the skin has no 2P character', () => {
    const sources = resolvePomyuCharaChartSources([
      { src: 'p1', type: 0, side: 1 },
      { src: 'bg', type: 1, side: 1 },
      { src: 'p2', type: 1, side: 2 },
    ]);
    expect([...sources]).toEqual(['p1', 'bg', 'p2']);
  });
});
