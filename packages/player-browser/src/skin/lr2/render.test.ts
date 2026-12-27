import { ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { describe, expect, test } from 'vite-plus/test';
import {
  createCroppedTexture,
  drawLR2Bargraph,
  drawLR2Cell,
  drawLR2Image,
  drawLR2Slider,
  pickAnimatedCell,
  resolveLR2ButtonCell,
  resolveSourceCell,
  resolveSourceElapsed,
} from './render.ts';
import { evaluateElementDestination } from './keyframes.ts';
import type {
  LR2BarGraphElement,
  LR2DestinationRect,
  LR2ImageElement,
  LR2ImageRect,
  LR2SliderElement,
} from '@be-music/skin-lr2';
import { LR2_SPECIAL_GRAPHIC } from '@be-music/skin-lr2';

/** Gives every draw a sprite of its own. */
const SINK = { acquireSprite: () => new Sprite() };

function destination(overrides: Partial<LR2DestinationRect> = {}): LR2DestinationRect {
  return {
    time: 0,
    x: 10,
    y: 20,
    w: 30,
    h: 40,
    acc: 0,
    alpha: 1,
    r: 255,
    g: 255,
    b: 255,
    blend: 0,
    filter: 0,
    angle: 0,
    center: 0,
    loop: -1,
    timer: 0,
    ops: [],
    op4: 0,
    ...overrides,
  };
}

function source(overrides: Partial<LR2ImageRect> = {}): LR2ImageRect {
  return {
    imagePath: 'skin.png',
    x: 0,
    y: 0,
    w: 20,
    h: 20,
    divx: 1,
    divy: 1,
    cycle: 0,
    timer: 0,
    ...overrides,
  };
}

function texture(width = 64, height = 64): Texture {
  return new Texture({
    source: Texture.EMPTY.source,
    frame: new Rectangle(0, 0, width, height),
  });
}

describe('evaluateElementDestination', () => {
  test('returns static destinations without reading timer state', () => {
    const staticDestination = destination({ x: 12, loop: 0 });
    const element = {
      destination: staticDestination,
      keyframes: [staticDestination],
    };

    expect(evaluateElementDestination(element, () => 100)).toBe(staticDestination);
  });

  test('interpolates keyframes against the element destination timer', () => {
    const keyframes = [destination({ timer: 7, x: 0, time: 0 }), destination({ timer: 7, x: 100, time: 100 })];

    const resolved = evaluateElementDestination(
      {
        destination: keyframes[1]!,
        keyframes,
      },
      (timer) => (timer === 7 ? 25 : 0),
    );

    expect(resolved?.x).toBe(25);
  });
});

describe('drawLR2Image', () => {
  test('uses the full runtime texture for LR2 special graphics', () => {
    const image: LR2ImageElement = {
      source: source({ imagePath: LR2_SPECIAL_GRAPHIC.STAGEFILE, w: 0, h: 0 }),
      destination: destination({ w: 120, h: 90 }),
      keyframes: [],
      declarationOrder: 0,
    };

    const sprite = drawLR2Image(SINK, image, image.destination, {
      textures: new Map(),
      elapsedSinceTimer: () => 0,
      resolveSpecialGraphicTexture: () => texture(320, 240),
    });

    expect(sprite?.texture.width).toBe(320);
    expect(sprite?.width).toBe(120);
    expect(sprite?.height).toBe(90);
  });
});

describe('createCroppedTexture', () => {
  test('reuses cached crop textures for repeated LR2 frame requests', () => {
    const base = texture();
    const first = createCroppedTexture(base, { x: 1, y: 2, w: 16, h: 24 });
    const second = createCroppedTexture(base, { x: 1, y: 2, w: 16, h: 24 });

    expect(first).toBe(second);
    expect(first?.source).toBe(base.source);
  });

  test('rejects non-finite LR2 frame requests before constructing a Pixi texture', () => {
    const base = texture();

    expect(createCroppedTexture(base, { x: Number.NaN, y: 0, w: 16, h: 16 })).toBeUndefined();
    expect(createCroppedTexture(base, { x: 0, y: Number.POSITIVE_INFINITY, w: 16, h: 16 })).toBeUndefined();
    expect(createCroppedTexture(base, { x: 0, y: 0, w: Number.NaN, h: 16 })).toBeUndefined();
    expect(createCroppedTexture(base, { x: 0, y: 0, w: 16, h: Number.POSITIVE_INFINITY })).toBeUndefined();
  });
});

const options = { textures: new Map([['skin.png', texture()]]), elapsedSinceTimer: () => 0 };

describe('drawLR2Bargraph', () => {
  function bargraph(muki: LR2BarGraphElement['muki'], dst: Partial<LR2DestinationRect>): LR2BarGraphElement {
    return {
      source: source({ h: 40 }),
      destination: destination(dst),
      keyframes: [],
      type: 1,
      muki,
      declarationOrder: 0,
    };
  }

  test('stretches the whole picture from the origin of the destination', () => {
    const element = bargraph('vertical', { h: 100 });
    const sprite = drawLR2Bargraph(SINK, element, element.destination, 0.25, options);

    expect(sprite?.position.y).toBe(20);
    expect(sprite?.height).toBe(25);
    expect(sprite?.texture.frame.height).toBe(40);
  });

  test('grows a bar with a negative height upward', () => {
    const element = bargraph('vertical', { y: 120, h: -100 });
    const sprite = drawLR2Bargraph(SINK, element, element.destination, 0.25, options);

    expect(sprite?.position.y).toBe(95);
    expect(sprite?.height).toBe(25);
  });

  test('draws nothing while the bar is empty', () => {
    const element = bargraph('horizontal', {});
    expect(drawLR2Bargraph(SINK, element, element.destination, 0, options)).toBeUndefined();
  });

  test('draws a black or white bar (`gr` 110 / 111) from the whole one-pixel picture', () => {
    const element = bargraph('horizontal', { w: 200 });
    element.source = source({ imagePath: LR2_SPECIAL_GRAPHIC.WHITE, x: 8, y: 8 });
    const textures = new Map([[LR2_SPECIAL_GRAPHIC.WHITE as string, Texture.WHITE]]);
    const sprite = drawLR2Bargraph(SINK, element, element.destination, 0.5, { ...options, textures });

    expect(sprite?.texture).toBe(Texture.WHITE);
    expect(sprite?.width).toBe(100);
  });
});

describe('source cells', () => {
  const sheet = source({ x: 4, y: 6, w: 40, h: 30, divx: 4, divy: 3, cycle: 1200 });

  test('counts the cells of a sheet by rows', () => {
    expect(resolveSourceCell(sheet, 0, texture())).toEqual({ x: 4, y: 6, w: 10, h: 10 });
    expect(resolveSourceCell(sheet, 6, texture())).toEqual({ x: 24, y: 16, w: 10, h: 10 });
  });

  test('takes the size of the image for a size of -1', () => {
    expect(resolveSourceCell(source({ w: -1, h: -1, divx: 2 }), 1, texture(64, 32))).toEqual({
      x: 32,
      y: 0,
      w: 32,
      h: 32,
    });
  });

  test('plays the cells once per cycle, and holds the first before the timer starts', () => {
    expect(pickAnimatedCell(sheet, 100, texture())).toEqual(resolveSourceCell(sheet, 1, texture()));
    expect(pickAnimatedCell(sheet, 1200, texture())).toEqual(resolveSourceCell(sheet, 0, texture()));
    expect(pickAnimatedCell(sheet, -1, texture())).toEqual(resolveSourceCell(sheet, 0, texture()));
  });

  test('starts an animation with its destination when they share a timer', () => {
    const element = (timer: number) => ({
      source: { timer },
      destination: { timer: 46, time: 500 },
      keyframes: [{ time: 300 }, { time: 500 }],
    });
    expect(resolveSourceElapsed(element(46), () => 450)).toBe(150);
    expect(resolveSourceElapsed(element(0), () => 450)).toBe(450);
  });
});

describe('resolveLR2ButtonCell', () => {
  const source = { divx: 6, divy: 11, cycle: 192 };

  test('shows the cell of the value, and the last one past the cells', () => {
    expect(resolveLR2ButtonCell({ source }, 9, 0)).toBe(9);
    expect(resolveLR2ButtonCell({ source }, 99, 0)).toBe(65);
    expect(resolveLR2ButtonCell({ source }, -1, 0)).toBe(0);
  });

  test('plays the cells of the state when the button splits them', () => {
    const button = { source, states: 11 };
    expect(resolveLR2ButtonCell(button, 9, 0)).toBe(54);
    expect(resolveLR2ButtonCell(button, 9, 96)).toBe(57);
    expect(resolveLR2ButtonCell(button, 9, 192)).toBe(54);
    // A value past the states shows the first.
    expect(resolveLR2ButtonCell(button, 11, 32)).toBe(1);
    expect(resolveLR2ButtonCell({ source: { ...source, cycle: 0 }, states: 11 }, 2, 96)).toBe(12);
  });
});

describe('drawLR2Slider', () => {
  test('positions the knob along the configured slider axis', () => {
    const slider: LR2SliderElement = {
      source: source({ divx: 2, w: 40 }),
      destination: destination(),
      keyframes: [],
      type: 1,
      muki: 'right',
      disabled: false,
      range: 100,
      declarationOrder: 0,
    };

    const sprite = drawLR2Slider(SINK, slider, slider.destination, 0.3, options);

    expect(sprite?.position.x).toBe(40);
    expect(sprite?.position.y).toBe(20);
    expect(sprite?.texture.frame.width).toBe(20);
  });
});

describe('drawLR2Cell', () => {
  test('samples the picture as the filter column asks', () => {
    const sheet = new Texture({
      source: new ImageSource({ resource: { width: 8, height: 8 } as unknown as ImageBitmap, scaleMode: 'nearest' }),
    });
    const modeOf = (filter: number) => {
      const dst = destination({ filter });
      return drawLR2Cell(SINK, sheet, dst, dst, 'cell')?.texture.source.scaleMode;
    };
    expect([0, 1, 2].map(modeOf)).toEqual(['nearest', 'linear', 'linear']);
  });

  test('turns a negative size into a rectangle from its other corner, and takes no sprite for an empty one', () => {
    const drawn = (rect: Partial<LR2DestinationRect>) => {
      const dst = destination({ x: 10, y: 20, w: 30, h: 40, ...rect });
      const sprite = drawLR2Cell(SINK, texture(), dst, dst, 'cell');
      return sprite && [sprite.x, sprite.y, sprite.width, sprite.height];
    };
    expect(drawn({})).toEqual([10, 20, 30, 40]);
    expect(drawn({ w: -30, h: -40 })).toEqual([-20, -20, 30, 40]);
    expect(drawn({ w: 0 })).toBeUndefined();
    expect(drawn({ h: Number.NaN })).toBeUndefined();
  });
});
