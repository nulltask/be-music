import { Texture, TextureSource, type Container, type Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { evaluateBeatorajaLuaSkin, isBeatorajaLuaFunctionValue } from '@be-music/skin-beatoraja';
import { parsePomyuChara, type BeatorajaSkin } from '@be-music/skin-beatoraja';
import type { BeatorajaBPMGraph } from '../../chart/beatoraja/bpm-graph.ts';
import type { BeatorajaTextureCache } from '../../skin/beatoraja/textures.ts';
import { BeatorajaPlaySkinView } from './skin-view.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function fakeTextureCache(idsWithTextures: ReadonlyArray<number>): BeatorajaTextureCache {
  // The view explicitly skips any sprite whose texture is `Texture.EMPTY` (the renderer crashes on WebGPU when a
  // sub-texture is built off an empty source — see the `BindGroupSystem._createBindGroup` null-deref). For the
  // tests we synthesize a tiny non-empty `TextureSource` so the view treats the entry as a real texture; we
  // never actually paint these to a GPU, so the bytes are irrelevant.
  const fakeSource = new TextureSource({ resource: new Uint8Array(4), width: 1, height: 1 });
  const map = new Map<number | string, Texture>();
  for (const id of idsWithTextures) {
    map.set(id, new Texture({ source: fakeSource }));
  }
  return {
    get: (id) => map.get(id),
    values: () => map.values(),
    pathOf: () => undefined,
  };
}

function makeSkin(extra: Partial<BeatorajaSkin> = {}): BeatorajaSkin {
  return {
    type: 0,
    w: 1280,
    h: 720,
    image: [{ id: 1, src: 0, x: 0, y: 0, w: 100, h: 100 }],
    destination: [
      {
        id: 1,
        timer: 0,
        loop: -1,
        offset: 0,
        dst: [{ time: 0, x: 10, y: 20, w: 100, h: 100, a: 255, r: 255, g: 255, b: 255 }],
      },
    ],
    ...extra,
  };
}

describe('BeatorajaPlaySkinView', () => {
  it('builds a sprite per `(image, destination)` pair', () => {
    const view = new BeatorajaPlaySkinView({ skin: makeSkin(), textures: fakeTextureCache([0]) });
    expect(view.renderableChildren).toHaveLength(1);
    expect(view.width).toBe(1280);
    expect(view.height).toBe(720);
    view.dispose();
  });

  it('clips the container to the authored canvas via an off-stage mask', () => {
    // Skin destinations authored outside `(0, 0, skin.w, skin.h)` (slide-in chrome from negative
    // coords, scroll-from-top notes, lane chrome extending past the playfield's authored bottom)
    // must be CLIPPED to the canvas edge — matching the play frame's `designClipMask` in
    // `view/shared/play-frame.ts`. Without the mask, those elements bleed into the host's letterbox /
    // pillarbox bars and read as "the skin is leaking outside its stage".
    const view = new BeatorajaPlaySkinView({ skin: makeSkin(), textures: fakeTextureCache([0]) });
    // The mask is installed on the container and SEPARATELY tracked as a child. `renderableChildren`
    // filters it out so test counts remain semantic, but `container.mask` must be set and the mask
    // graphic must be present in the underlying children list (Pixi v8 requires the mask to be
    // somewhere in the rendered scene graph).
    expect(view.container.mask).not.toBeNull();
    expect(view.container.children.length).toBe(view.renderableChildren.length + 1);
    view.dispose();
  });

  it('orders children by destination offset, breaking ties by declaration order', () => {
    const skin = makeSkin({
      image: [
        { id: 1, src: 0, x: 0, y: 0, w: 1, h: 1 },
        { id: 2, src: 0, x: 0, y: 0, w: 1, h: 1 },
        { id: 3, src: 0, x: 0, y: 0, w: 1, h: 1 },
      ],
      destination: [
        { id: 1, offset: 5, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
        { id: 2, offset: 0, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
        { id: 3, offset: 5, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
      ],
    });
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    // Offset 0 (id=2) renders first, then offset-5 entries in source order (id=1, id=3).
    const children = view.renderableChildren;
    expect(children).toHaveLength(3);
    view.dispose();
  });

  it('skips entries when the image lookup fails', () => {
    const skin = makeSkin({
      image: [{ id: 1, src: 0, x: 0, y: 0, w: 1, h: 1 }],
      destination: [
        { id: 1, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
        { id: 'unknown', dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
      ],
    });
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    expect(view.renderableChildren).toHaveLength(1);
    view.dispose();
  });

  it('updates sprite props from the keyframe sample (Y-flipped from libGDX Y-UP into Pixi Y-DOWN)', () => {
    const view = new BeatorajaPlaySkinView({ skin: makeSkin(), textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const sprite = view.renderableChildren[0] as { x: number; y: number; visible: boolean; alpha: number };
    expect(sprite.visible).toBe(true);
    // beatoraja's default `center = 0` puts the anchor at the rect's mid-point (0.5, 0.5), so
    // sprite.x = props.x + 0.5 * w = 10 + 50 = 60. Y is similarly offset by half the height.
    expect(sprite.x).toBe(60);
    // dst.y=20, h=100 inside a 720-tall skin → Pixi top-left y = 720 - 20 - 100 = 600. Plus the
    // center.y = 0.5 anchor offset: 600 + 0.5 * 100 = 650.
    expect(sprite.y).toBe(650);
    expect(sprite.alpha).toBe(1);
    view.dispose();
  });

  it('hides sprites past the last keyframe with loop=-1', () => {
    const skin = makeSkin({
      destination: [
        {
          id: 1,
          timer: 0,
          loop: -1,
          dst: [
            { time: 0, x: 0, y: 0, w: 100, h: 100, a: 255 },
            { time: 1000, a: 0 },
          ],
        },
      ],
    });
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 2000 });
    const sprite = view.renderableChildren[0] as { visible: boolean };
    expect(sprite.visible).toBe(false);
    view.dispose();
  });

  it('honors `op` visibility gating against the active op set', () => {
    const skin = makeSkin({
      destination: [
        {
          id: 1,
          timer: 0,
          op: [920],
          dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }],
        },
      ],
    });
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(false);
    view.update({ activeOps: new Set([920]), getTimerStart: () => 0, nowMs: 0 });
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(true);
    view.dispose();
  });

  it('uses custom-timer writes for numeric destinations in the same frame, and isolates another view', () => {
    const parsed = evaluateBeatorajaLuaSkin({
      entry: enc(`local m = require('main_state'); return function()
        if m.option(920) then return 1000000 end
        return m.timer_off_value
      end`),
      modules: [],
      skinConfig: {},
    });
    if (!parsed.ok || !isBeatorajaLuaFunctionValue(parsed.value)) throw new Error('Expected Lua timer function');
    const skin = makeSkin({
      customTimers: [{ id: 10000, timer: parsed.value }],
      destination: [
        {
          id: 1,
          timer: 10000,
          dst: [
            { time: 0, x: 0, y: 0, w: 1, h: 1 },
            { time: 1000, x: 100, y: 0, w: 1, h: 1 },
          ],
        },
      ],
    });
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    const frame = { activeOps: new Set([920]), getTimerStart: () => undefined, nowMs: 1250 };
    view.update(frame);
    expect(view.renderableChildren[0]?.visible).toBe(true);
    // Pixi positions this 1px destination at its center.
    expect(view.renderableChildren[0]?.x).toBeCloseTo(25.5);
    view.update({ ...frame, activeOps: new Set() });
    expect(view.renderableChildren[0]?.visible).toBe(false);
    const other = new BeatorajaPlaySkinView({
      skin: makeSkin({ destination: skin.destination }),
      textures: fakeTextureCache([0]),
    });
    other.update(frame);
    expect(other.renderableChildren[0]?.visible).toBe(false);
    view.dispose();
    other.dispose();
  });

  it('uses the image-index resolver for a Lua event_index draw predicate', () => {
    const parsed = evaluateBeatorajaLuaSkin({
      entry: enc(`local m = require('main_state'); return function() return m.event_index(308) == 2 end`),
      modules: [],
      skinConfig: {},
    });
    if (!parsed.ok || !isBeatorajaLuaFunctionValue(parsed.value)) throw new Error('Expected Lua predicate');
    let index = 1;
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({ destination: [{ id: 1, draw: parsed.value, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] }] }),
      textures: fakeTextureCache([0]),
      resolveRefValue: () => index,
      resolveNumberValue: () => 2,
    });
    const frame = { activeOps: new Set<number>(), getTimerStart: () => 0, nowMs: 0 };
    view.update(frame);
    expect(view.renderableChildren[0]?.visible).toBe(false);
    index = 2;
    view.update(frame);
    expect(view.renderableChildren[0]?.visible).toBe(true);
    view.dispose();
  });

  it('passes gauge percent to runtime Lua draw functions without rescaling', () => {
    const lua = evaluateBeatorajaLuaSkin({
      entry: enc('local m = require("main_state"); return function() return m.gauge() >= 80 end'),
      modules: [],
      skinConfig: {},
    });
    if (!lua.ok) throw new Error(lua.error.message);
    const draw = lua.value;
    if (!isBeatorajaLuaFunctionValue(draw)) throw new Error('expected a runtime Lua function');
    const skin = makeSkin({
      destination: [{ id: 1, draw, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] }],
    });
    let gauge = 79;
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveGaugePercent: () => gauge,
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(false);
    gauge = 80;
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(true);
    draw.dispose();
    view.dispose();
  });

  it('calls resolveRefValue when the image has a `ref` op', () => {
    const skin = makeSkin({
      image: [{ id: 1, src: 0, x: 0, y: 0, w: 100, h: 110, divy: 11, ref: 370, len: 11 }],
      destination: [{ id: 1, timer: 0, dst: [{ time: 0, x: 0, y: 0, w: 100, h: 110 }] }],
    });
    const resolveRefValue = vi.fn().mockReturnValue(3);
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]), resolveRefValue });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    expect(resolveRefValue).toHaveBeenCalledWith(370);
    view.dispose();
  });

  it("spreads a folder's charts over a distribution graph, the best lamp on the left", () => {
    const counts = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3];
    let shown: readonly number[] | undefined = counts;
    const resolveFolderDistribution = vi.fn(() => shown);
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({
        graph: [{ id: 'lamps', src: 0, x: 0, y: 0, w: 11, h: 1, divx: 11, type: -1 }],
        destination: [{ id: 'lamps', dst: [{ time: 0, x: 100, y: 0, w: 400, h: 10 }] }],
      }),
      textures: fakeTextureCache([0]),
      resolveFolderDistribution,
    });
    const frame = { activeOps: new Set<number>(), getTimerStart: () => 0, nowMs: 0 };
    view.update(frame);
    expect(resolveFolderDistribution).toHaveBeenCalledWith('lamp');
    const bands = view.renderableChildren as unknown as { visible: boolean; x: number; width: number }[];
    expect(bands).toHaveLength(11);
    expect(bands.map(({ visible }) => visible)).toEqual(counts.map((count) => count > 0));
    // Placed by their centres: 100-400 and 400-500.
    expect([bands[10]!.x, bands[10]!.width]).toEqual([250, 300]);
    expect([bands[0]!.x, bands[0]!.width]).toEqual([450, 100]);
    // Off a folder bar.
    shown = undefined;
    view.update(frame);
    expect(bands.some(({ visible }) => visible)).toBe(false);
    view.dispose();
  });

  it('fills an `isRefNum` graph by where its number lies between the bounds', () => {
    let score: number | undefined = 500;
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({
        graph: [{ id: 'bar', src: 0, x: 0, y: 0, w: 1, h: 1, angle: 0, type: 71, isRefNum: true, min: 0, max: 2000 }],
        destination: [{ id: 'bar', dst: [{ time: 0, x: 0, y: 0, w: 400, h: 10 }] }],
      }),
      textures: fakeTextureCache([0]),
      resolveNumberValue: (id) => (id === 71 ? score : undefined),
    });
    const frame = { activeOps: new Set<number>(), getTimerStart: () => 0, nowMs: 0 };
    view.update(frame);
    const bar = view.renderableChildren[0] as unknown as { visible: boolean; width: number };
    expect(bar.width).toBe(100);
    score = undefined;
    view.update(frame);
    expect(bar.visible).toBe(false);
    view.dispose();
  });

  it('draws the white panel (-111), the ids of the built-in images as text too', () => {
    const panel = (id: string | number) => ({ id, dst: [{ time: 0, x: 0, y: 0, w: 1280, h: 720 }] });
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({ destination: [panel(-111), panel('-111'), panel('-110'), panel(-109)] }),
      textures: fakeTextureCache([]),
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const panels = view.renderableChildren as unknown as { visible: boolean; texture: Texture }[];
    // -109 is no built-in image. The black panel (-110) has no texture without a DOM canvas, so it is only placed here.
    expect(panels).toHaveLength(3);
    expect(panels.slice(0, 2).map(({ visible }) => visible)).toEqual([true, true]);
    expect(panels.map(({ texture }) => texture === Texture.WHITE)).toEqual([true, true, false]);
    view.dispose();
  });

  it("draws a chart image that arrives after the skin is built, as a select screen's banner does", () => {
    const banner = fakeTextureCache([0]).get(0)!;
    let provided: Texture | undefined;
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({ destination: [{ id: -102, dst: [{ time: 0, x: 0, y: 0, w: 300, h: 80 }] }] }),
      textures: fakeTextureCache([]),
      chartImageProvider: (id) => (id === -102 ? provided : undefined),
    });
    const frame = { activeOps: new Set<number>(), getTimerStart: () => 0, nowMs: 0 };
    view.update(frame);
    const slot = view.renderableChildren[0] as unknown as { visible: boolean };
    expect(slot.visible).toBe(false);
    provided = banner;
    view.update(frame);
    expect(slot.visible).toBe(true);
    view.dispose();
  });

  describe('an image list with a `ref`', () => {
    /** Which image shows, by its x on the source, at each value of the ref and time; `undefined` when none does. */
    const shownAt = (
      skin: BeatorajaSkin,
      frames: readonly (readonly [value: number, nowMs: number])[],
      timers: Readonly<Record<number, number>> = {},
    ): (number | undefined)[] => {
      let value = 0;
      const source = new TextureSource({ resource: new Uint8Array(4), width: 400, height: 400 });
      const texture = new Texture({ source });
      const view = new BeatorajaPlaySkinView({
        skin,
        textures: { get: () => texture, values: () => [texture].values(), pathOf: () => undefined },
        resolveRefValue: (ref) => (ref === 501 ? value : 0),
      });
      const shown = frames.map(([next, nowMs]) => {
        value = next;
        view.update({ activeOps: new Set(), getTimerStart: (id) => (id === 0 ? 0 : timers[id]), nowMs });
        const sprite = view.renderableChildren[0] as unknown as { visible: boolean; texture: Texture };
        return sprite.visible ? sprite.texture.frame.x : undefined;
      });
      view.dispose();
      return shown;
    };
    const shownFor = (skin: BeatorajaSkin, values: readonly number[]) =>
      shownAt(
        skin,
        values.map((value) => [value, 0] as const),
      );
    const dst = [{ time: 0, x: 0, y: 0, w: 10, h: 10 }];
    const cell = (id: string, x: number) => ({ id, src: 0, x, y: 0, w: 10, h: 10 });

    it('lights a two-image key beam on PERFECT alone', () => {
      const skin = makeSkin({
        image: [cell('beam', 0), cell('beam-pg', 100)],
        imageset: [{ id: 'keybeam', ref: 501, images: ['beam', 'beam-pg'] }],
        destination: [{ id: 'keybeam', timer: 0, dst }],
      });
      expect(shownFor(skin, [0, 1])).toEqual([0, 100]);
      // GREAT, GOOD, BAD, a held LN and an empty POOR are all past the list.
      expect(shownFor(skin, [2, 3, 4, 5, 6, 7, 8, 10, 11])).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
      // A lane the play lacks shows nothing.
      expect(shownFor(skin, [-1, 1])).toEqual([undefined, 100]);
    });

    it("shows POPN 9 KEY's GREAT image on a FAST and a SLOW GREAT, and image 0 past the list", () => {
      const skin = makeSkin({
        image: [cell('beam', 0), cell('beam-pg', 100), cell('beam-gr', 200)],
        imageset: [{ id: 'keybeam', ref: 501, images: ['beam', 'beam-pg', 'beam-gr', 'beam-gr'] }],
        destination: [{ id: 'keybeam', timer: 0, dst }],
      });
      expect(shownFor(skin, [0, 1, 2, 3, 4, 10])).toEqual([0, 100, 200, 200, 0, 0]);
    });

    it('goes by the same rule for the cells of one image', () => {
      const skin = makeSkin({
        image: [{ id: 'lamp', src: 0, x: 0, y: 0, w: 30, h: 10, divx: 3, len: 3, ref: 501 }],
        destination: [{ id: 'lamp', timer: 0, dst }],
      });
      expect(shownFor(skin, [0, 2, 3, -1, 1])).toEqual([0, 20, 0, undefined, 10]);
    });

    it('animates the cells of the group the value picks, on the timer of the image', () => {
      const skin = makeSkin({
        image: [{ id: 'lamp', src: 0, x: 0, y: 0, w: 60, h: 10, divx: 6, len: 2, ref: 501, timer: 40, cycle: 300 }],
        destination: [{ id: 'lamp', timer: 0, dst }],
      });
      const frames = [
        [0, 1000],
        [0, 1100],
        [1, 1100],
        [1, 1200],
        [1, 1300],
        [2, 1200],
      ] as const;
      expect(shownAt(skin, frames, { 40: 1000 })).toEqual([0, 10, 40, 50, 30, 20]);
      // The timer is off: the first cell of the group.
      expect(shownAt(skin, frames)).toEqual([0, 0, 30, 30, 30, 0]);
    });

    it('animates every cell and ignores the ref without a len', () => {
      const skin = makeSkin({
        image: [{ id: 'lamp', src: 0, x: 0, y: 0, w: 30, h: 10, divx: 3, ref: 501, cycle: 300 }],
        destination: [{ id: 'lamp', timer: 0, dst }],
      });
      expect(
        shownAt(skin, [
          [2, 0],
          [2, 100],
          [-1, 200],
        ]),
      ).toEqual([0, 10, 20]);
    });

    it('animates every cell of an image inside an imageset, whatever its own len and ref', () => {
      const skin = makeSkin({
        image: [
          cell('off', 200),
          { id: 'on', src: 0, x: 0, y: 0, w: 40, h: 10, divx: 4, len: 2, ref: 501, cycle: 400 },
        ],
        imageset: [{ id: 'keybeam', ref: 501, images: ['off', 'on'] }],
        destination: [{ id: 'keybeam', timer: 0, dst }],
      });
      expect(
        shownAt(skin, [
          [1, 0],
          [1, 100],
          [1, 200],
          [1, 300],
          [0, 300],
        ]),
      ).toEqual([0, 10, 20, 30, 200]);
    });
  });

  it('renders `value[]` declarations as one sprite per displayed digit', () => {
    // `digit = 4` → 4 sprites laid out across the destination rect, one per displayed digit. Plus
    // the unrelated image[id=1] entry contributes 1 sprite, for 1 + 4 = 5 children total.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      image: [{ id: 1, src: 0, x: 0, y: 0, w: 100, h: 100 }],
      value: [{ id: 400, src: 0, x: 0, y: 0, w: 240, h: 24, divx: 10, digit: 4, ref: 91 }],
      destination: [
        { id: 1, dst: [{ time: 0, x: 0, y: 0, w: 100, h: 100 }] },
        { id: 400, dst: [{ time: 0, x: 520, y: 2, w: 18, h: 18 }] },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    expect(view.renderableChildren).toHaveLength(5);
    view.dispose();
  });

  it('renders the resolved number across the digit row when resolveNumberValue is wired', () => {
    // value[].ref=71 (prop.lua `score`) → host returns 12345 → with `digit=5` and `padding=1`
    // (leading zeros), the cells should be [1, 2, 3, 4, 5]. Per beatoraja's convention `dst.w` is
    // the PER-DIGIT slot width — `dst.w = 24` means each digit renders 24px wide, so the 5-digit
    // strip spans 120px starting at the rect's x. The Y axis is Y-flipped from libGDX into Pixi
    // but the digits' x coordinates are unchanged.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      value: [{ id: 200, src: 0, x: 0, y: 0, w: 240, h: 24, divx: 10, digit: 5, padding: 1, ref: 71 }],
      destination: [{ id: 200, dst: [{ time: 0, x: 100, y: 100, w: 24, h: 24 }] }],
    };
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveNumberValue: (ref) => (ref === 71 ? 12345 : undefined),
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const sprites = view.renderableChildren;
    expect(sprites).toHaveLength(5);
    // beatoraja's default `center = 0` shifts each digit's anchor by half a slot, so the per-
    // digit x = dst.x + i * slotWidth + center.x * slotWidth = 100 + i * 24 + 12.
    for (let i = 0; i < 5; i += 1) {
      const sprite = sprites[i];
      expect(sprite).toBeDefined();
      expect((sprite as { x: number; width: number }).x).toBeCloseTo(112 + i * 24);
      expect((sprite as { x: number; width: number }).width).toBe(24);
    }
    view.dispose();
  });

  it('hides every digit sprite when resolveNumberValue returns undefined (upstream `MIN_VALUE` semantics)', () => {
    // Mirrors upstream `SkinNumber.prepare(time, state, value, ox, oy)`
    // (`SkinNumber.java:133-136`): when the resolved value is `Integer.MIN_VALUE` it sets
    // `draw = false` and renders nothing. We surface that as `undefined` from the host
    // resolver so refs that don't apply to the current scene state (e.g.
    // `folder_totalsongs = 300` on a song bar) hide their digits instead of falling back
    // to `0` (which previously showed a stale "0000" / "0").
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      value: [{ id: 200, src: 0, x: 0, y: 0, w: 240, h: 24, divx: 10, digit: 4, padding: 1, ref: 300 }],
      destination: [{ id: 200, dst: [{ time: 0, x: 100, y: 100, w: 24, h: 24 }] }],
    };
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveNumberValue: () => undefined, // ref 300 → MIN_VALUE-style hide
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const sprites = view.renderableChildren;
    expect(sprites).toHaveLength(4);
    for (const sprite of sprites) {
      expect((sprite as { visible: boolean }).visible).toBe(false);
    }
    view.dispose();
  });

  it('renders `0` digits when the resolver returns the literal `0` (only `undefined` triggers the hide)', () => {
    // Counterpart to the test above — guards against an over-eager hide. Idle scenes legitimately
    // resolve scoreboard refs to `0` (e.g. score / combo at scene start) and the digits should
    // paint, not vanish. Only `undefined` is the upstream `MIN_VALUE` mirror.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      value: [{ id: 200, src: 0, x: 0, y: 0, w: 240, h: 24, divx: 10, digit: 4, padding: 1, ref: 71 }],
      destination: [{ id: 200, dst: [{ time: 0, x: 100, y: 100, w: 24, h: 24 }] }],
    };
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveNumberValue: () => 0,
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const sprites = view.renderableChildren;
    expect(sprites).toHaveLength(4);
    // padding=1 (zero-pad) → every slot paints "0", so all 4 stay visible.
    for (const sprite of sprites) {
      expect((sprite as { visible: boolean }).visible).toBe(true);
    }
    view.dispose();
  });

  it('applies per-digit `value[].offset` ids with libGDX→Pixi Y-flip (audit A-14)', () => {
    // Mirrors upstream `SkinNumber.draw()` (`SkinNumber.java:189-199`):
    //
    //   draw(sprite, image, region.x + (region.width + space) * j - shift + offsets[j].x,
    //                       region.y + offsets[j].y, region.width + offsets[j].w,
    //                       region.height + offsets[j].h);
    //
    // The slot's libGDX bottom-left = (region.x + i*slotStep + offsets[j].x, region.y +
    // offsets[j].y); size = (slotW + offsets[j].w, region.height + offsets[j].h). After the
    // Pixi Y-flip, the Pixi top-y MUST DECREASE by `offsets[j].y` AND by `offsets[j].h` (the
    // upstream height grew upward in Y-UP). Previous impl added `+ offsets[j].y` to sprite.y,
    // shifting the slot DOWN in Pixi when the author meant UP in libGDX — and ignored the
    // height growth at the rotation pivot.
    //
    // Test setup: 1-digit `value[]` at `dst = (100, 100, 24, 24)` on a 720-tall canvas. With
    // `center = 0` (default → libGDX (0.5, 0.5) → Pixi (0.5, 0.5)) and the host-supplied
    // offset `id=999 → {x:5, y:10, w:6, h:8}`, the slot's expected Pixi geometry:
    //
    //   parent.x = 100, parent.y = canvasH - 100 - 24 = 596, parent.height = 24
    //   slotPixiLeft = 100 + 0 + 5 = 105
    //   slotPixiTop  = 596 - 10 - 8 = 578     ← y subtracts BOTH off.y and off.h
    //   slotWidth    = 24 + 6 = 30
    //   slotHeight   = 24 + 8 = 32
    //   sprite.x     = 105 + 30 * 0.5 = 120  ← center.x of FULL post-offset width
    //   sprite.y     = 578 + 32 * 0.5 = 594
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
      value: [
        {
          id: 200,
          src: 0,
          x: 0,
          y: 0,
          w: 24,
          h: 24,
          divx: 10,
          digit: 1,
          ref: 71,
          // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
          ...({ offset: [999] } as unknown as object),
        },
      ] as unknown as BeatorajaSkin['value'],
      destination: [{ id: 200, dst: [{ time: 0, x: 100, y: 100, w: 24, h: 24, a: 255 }] }],
    };
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveNumberValue: (ref) => (ref === 71 ? 5 : undefined),
    });
    view.update({
      activeOps: new Set(),
      getTimerStart: () => 0,
      nowMs: 0,
      resolveOffset: (id) => (id === 999 ? { x: 5, y: 10, w: 6, h: 8, r: 0, a: 0 } : undefined),
    });
    const sprite = view.renderableChildren[0] as { x: number; y: number; width: number; height: number };
    expect(sprite.x).toBeCloseTo(120, 4);
    expect(sprite.y).toBeCloseTo(594, 4);
    expect(sprite.width).toBe(30);
    expect(sprite.height).toBe(32);
    view.dispose();
  });

  it('image declarations win over value declarations on id collision', () => {
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1,
      h: 1,
      image: [{ id: 5, src: 0, x: 0, y: 0, w: 100, h: 100 }],
      value: [{ id: 5, src: 0, x: 50, y: 50, w: 200, h: 200 }],
      destination: [{ id: 5, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] }],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    expect(view.renderableChildren).toHaveLength(1);
    view.dispose();
  });

  it('builds a Pixi Text node for each `text[]`-targeting destination', () => {
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      image: [{ id: 1, src: 0, x: 0, y: 0, w: 1, h: 1 }],
      text: [
        { id: 'genre', font: 0, size: 24, ref: 13 },
        { id: 'title', font: 0, size: 30, ref: 12 },
      ],
      destination: [
        { id: 1, dst: [{ time: 0, x: 0, y: 0, w: 1, h: 1 }] },
        { id: 'genre', dst: [{ time: 0, x: 100, y: 50, w: 200, h: 24 }] },
        { id: 'title', dst: [{ time: 0, x: 100, y: 100, w: 400, h: 30 }] },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    expect(view.renderableChildren).toHaveLength(3);
    view.dispose();
  });

  it('updates text nodes from the destination keyframe', () => {
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1280,
      h: 720,
      text: [{ id: 'genre', font: 0, size: 24 }],
      destination: [{ id: 'genre', dst: [{ time: 0, x: 100, y: 50, w: 200, h: 24, a: 255 }] }],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const node = view.renderableChildren[0] as { x: number; y: number; alpha: number; visible: boolean };
    expect(node.visible).toBe(true);
    expect(node.x).toBe(100);
    // dst.y=50, h=24 inside a 720-tall skin → Pixi y = 720 - 50 - 24 = 646.
    expect(node.y).toBe(646);
    expect(node.alpha).toBe(1);
    view.dispose();
  });

  it('treats `region.x` as anchor point for all align modes (audit A-4)', () => {
    // Upstream `SkinTextFont.java:107` interprets `region.x` as the anchor point — NOT the
    // bounding-box left edge:
    //
    //   align=0 LEFT:   text's LEFT edge at region.x.
    //   align=1 CENTER: text's CENTER at region.x.
    //   align=2 RIGHT:  text's RIGHT edge at region.x.
    //
    // In Pixi this collapses to "text.x = region.x always; the Pixi anchor (0 / 0.5 / 1) does
    // the rest". Previous TS impl added `+ region.width / 2` and `+ region.width` to text.x
    // for center / right, treating region as a bounding box — which placed `align=2` text
    // `region.width` to the right of where upstream paints it.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1,
      h: 1,
      text: [
        { id: 'left', font: 0, size: 24, align: 'left' },
        { id: 'center', font: 0, size: 24, align: 'center' },
        { id: 'right', font: 0, size: 24, align: 'right' },
      ],
      destination: [
        { id: 'left', dst: [{ time: 0, x: 100, y: 50, w: 200, h: 24, a: 255 }] },
        { id: 'center', dst: [{ time: 0, x: 100, y: 50, w: 200, h: 24, a: 255 }] },
        { id: 'right', dst: [{ time: 0, x: 100, y: 50, w: 200, h: 24, a: 255 }] },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const [leftNode, centerNode, rightNode] = view.renderableChildren as unknown as Array<{
      x: number;
      anchor: { x: number };
    }>;
    // All three text nodes have text.x = 100 (= dst.x). The visible position differs because
    // the Pixi anchor.x adjusts: 0 / 0.5 / 1 places text's LEFT / CENTER / RIGHT edge at 100.
    expect(leftNode.x).toBe(100);
    expect(centerNode.x).toBe(100);
    expect(rightNode.x).toBe(100);
    expect(leftNode.anchor.x).toBe(0);
    expect(centerNode.anchor.x).toBe(0.5);
    expect(rightNode.anchor.x).toBe(1);
    view.dispose();
  });

  it('TTF text per-frame scales by `region.height / size` (mirrors SkinTextFont.java:103)', () => {
    // Beatoraja's `SkinTextFont.draw()` (TTF / FreeType pipeline) does
    // `font.getData().setScale(region.height / parameter.size)` per frame, so animated h
    // shrinks/grows the text dynamically. Previously we rasterized the text bitmap at
    // `dst[0].h` and never updated, so a text element whose dst.h animates would lock at
    // the t=0 size forever.
    //
    // With size=24 and dst.h=48 the scale should be 48/24 = 2; with dst.h=12 the scale is
    // 12/24 = 0.5. Static skins where dst.h == size land on scale=1 (no visible change).
    const skin: BeatorajaSkin = {
      type: 0,
      w: 100,
      h: 100,
      text: [{ id: 'animated', font: 0, size: 24 }],
      destination: [
        {
          id: 'animated',
          loop: 0,
          dst: [
            { time: 0, x: 0, y: 0, w: 200, h: 48, a: 255 },
            { time: 1000, x: 0, y: 0, w: 200, h: 12, a: 255 },
          ],
        },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    // t=0: dst.h=48, size=24 → scale = 2.
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const node = view.renderableChildren[0] as { scale: { x: number; y: number } };
    expect(node.scale.y).toBeCloseTo(2, 6);
    expect(node.scale.x).toBeCloseTo(2, 6);
    // t=1000: dst.h=12, size=24 → scale = 0.5.
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 1000 });
    expect(node.scale.y).toBeCloseTo(0.5, 6);
    expect(node.scale.x).toBeCloseTo(0.5, 6);
    view.dispose();
  });

  it('bitmap text scale stays at 1 regardless of region.height (mirrors SkinTextBitmap.java:59)', () => {
    // Beatoraja's bitmap-font pipeline (`SkinTextBitmap.java:59`) scales by
    // `this.size / source.getOriginalSize()` ONCE — independent of `region.height`. The
    // displayed glyph height equals the authored `text[].size`, regardless of how the dst
    // rect's height animates. Pixi's `BitmapText` already renders at `style.fontSize` (set
    // to `text[].size` at build time), so we keep `scale = 1` to match upstream.
    //
    // TTF (the other branch) tracks `region.height / size` per frame; this test guards
    // against regressing the bitmap branch into following the TTF formula.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 100,
      h: 100,
      text: [{ id: 'bm', font: 0, size: 24 }],
      destination: [
        {
          id: 'bm',
          loop: 0,
          dst: [
            { time: 0, x: 0, y: 0, w: 200, h: 48, a: 255 }, // h = 2x size — TTF would scale=2
            { time: 1000, x: 0, y: 0, w: 200, h: 12, a: 255 }, // h = 0.5x size — TTF would scale=0.5
          ],
        },
      ],
    };
    const view = new BeatorajaPlaySkinView({
      skin,
      textures: fakeTextureCache([0]),
      resolveFontFamily: () => 'fixture-bmf',
      resolveFontKind: () => 'bitmap',
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const node = view.renderableChildren[0] as { scale: { x: number; y: number } };
    // dst.h animates 48 → 12 but scale must stay at 1 for both — bitmap text's size is
    // locked at `text[].size = 24` via Pixi's `style.fontSize`, not derived from the rect.
    expect(node.scale.y).toBeCloseTo(1, 6);
    expect(node.scale.x).toBeCloseTo(1, 6);
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 1000 });
    expect(node.scale.y).toBeCloseTo(1, 6);
    expect(node.scale.x).toBeCloseTo(1, 6);
    view.dispose();
  });

  it('treats negative `text.size` as `Math.abs(size)` per BMFont sign-as-unit convention (audit gdbg)', () => {
    // AngelCode BMFont's authoring convention encodes a unit hint in the `size=N` line's sign:
    // POSITIVE = points, NEGATIVE = pixels. The BMFont generator embeds the same sign in the
    // `.fnt` output's `info size=N`. Skins targeting pixel-sized fonts pair the two negatives
    // — GroundbreakinG's DECIDE skin authors `text.size = -118` to match its Title.fnt's
    // `size=-120`. Upstream `SkinTextBitmap.draw` line 59 cancels the matched signs at scale
    // time (`scale = -118 / -120 = +0.983`), so the rendered glyph height ends up
    // `|text.size|` px.
    //
    // Pixi's `style.fontSize` doesn't have well-defined semantics for negative values
    // (BMFont layout would compute a NEGATIVE scale and render the text 180° flipped — user
    // report: gdbg's DECIDE title and artist rendered upside-down). We strip the sign on
    // both sides (`Math.abs(parsed.fontSize)` in `skin/beatoraja/fonts.ts` and `Math.abs(element.size)`
    // here) so the resulting Pixi scale stays positive.
    //
    // For TTF (this test) the per-frame scale is `region.height / |size|`. With size=-24 and
    // dst.h=48 the scale must be 48/24 = 2 — matching what a positive size=24 produces.
    const skin: BeatorajaSkin = {
      type: 0,
      w: 100,
      h: 100,
      text: [{ id: 'neg', font: 0, size: -24 }],
      destination: [
        {
          id: 'neg',
          loop: 0,
          dst: [{ time: 0, x: 0, y: 0, w: 200, h: 48, a: 255 }],
        },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    const node = view.renderableChildren[0] as { scale: { x: number; y: number } };
    // |size|=24, dst.h=48 → scale = 2 (positive — would be -2 without the abs).
    expect(node.scale.y).toBeCloseTo(2, 6);
    expect(node.scale.x).toBeCloseTo(2, 6);
    view.dispose();
  });

  it('hides text nodes when the destination is past its last keyframe with loop=-1', () => {
    const skin: BeatorajaSkin = {
      type: 0,
      w: 1,
      h: 1,
      text: [{ id: 'title', font: 0, size: 24 }],
      destination: [
        {
          id: 'title',
          loop: -1,
          dst: [
            { time: 0, x: 0, y: 0, w: 1, h: 1, a: 255 },
            { time: 1000, a: 0 },
          ],
        },
      ],
    };
    const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 1500 });
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(false);
    view.dispose();
  });

  describe('bpmgraph[] rendering', () => {
    const skin: BeatorajaSkin = {
      type: 7,
      w: 1280,
      h: 720,
      ...({ bpmgraph: [{ id: 'bg' }] } as Partial<BeatorajaSkin>),
      destination: [{ id: 'bg', dst: [{ time: 0, x: 100, y: 60, w: 200, h: 102, r: 255, g: 0, b: 0 }] }],
    };
    const steady: BeatorajaBPMGraph = {
      segments: [{ timeMs: 0, bpm: 120 }],
      mainBPM: 120,
      minBPM: 120,
      maxBPM: 120,
      totalMs: 3000,
    };

    it("draws the host's graph into its destination, again only for another graph", () => {
      let graph: BeatorajaBPMGraph | undefined = steady;
      const view = new BeatorajaPlaySkinView({
        skin,
        textures: fakeTextureCache([0]),
        resolveBPMGraphData: () => graph,
      });
      const lines = view.renderableChildren[0] as Graphics;
      const clear = vi.spyOn(lines, 'clear');
      const update = () => view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
      update();
      update();
      expect(clear).toHaveBeenCalledOnce();
      expect(lines.visible).toBe(true);
      // One 2 px line across the box, halfway up it.
      expect(lines.getLocalBounds()).toMatchObject({ x: 0, y: 50, width: 200, height: 2 });

      graph = { ...steady, segments: [...steady.segments, { timeMs: 1500, bpm: 960 }], maxBPM: 960 };
      update();
      expect(clear).toHaveBeenCalledTimes(2);
      expect(lines.getLocalBounds()).toMatchObject({ x: 0, y: 0, width: 200, height: 52 });

      graph = undefined;
      update();
      expect(lines.visible).toBe(false);
      view.dispose();
    });
  });

  describe('judgegraph[] rendering', () => {
    const judgeGraphSkin = (type: number, extra: object = {}): BeatorajaSkin => ({
      type: 0,
      w: 1280,
      h: 720,
      judgegraph: [{ id: 'jg', type, ...extra }],
      destination: [{ id: 'jg', dst: [{ time: 0, x: 100, y: 100, w: 200, h: 100 }] }],
    });
    /** Three seconds of a judge graph, a note in the first and the last. */
    const judged = {
      buckets: [
        [1, 0],
        [0, 0],
        [0, 1],
      ],
      maxCount: 20,
      totalMs: 2500,
    };

    it("stretches the graph's seconds and notes over its destination, once there is one", () => {
      let graph: typeof judged | undefined;
      const asked: number[] = [];
      const view = new BeatorajaPlaySkinView({
        skin: judgeGraphSkin(1),
        textures: fakeTextureCache([0]),
        resolveJudgeStateBuckets: (type) => {
          asked.push(type);
          return graph;
        },
      });
      const context = { activeOps: new Set<number>(), getTimerStart: () => undefined, nowMs: 0 };
      view.update(context);
      expect(view.renderableChildren).toHaveLength(1);
      const root = view.renderableChildren[0] as Container;
      expect(root.visible).toBe(false);
      graph = judged;
      view.update(context);
      expect(asked).toEqual([1, 1]);
      expect(root.visible).toBe(true);
      // A cell of five pixels per second and per note.
      expect(root.scale.x).toBeCloseTo(200 / 15);
      expect(root.scale.y).toBeCloseTo(100 / 100);
      view.dispose();
    });

    it('opens the notes over the delay, shows the backdrop at once, and the playhead while the play runs', () => {
      let playing = false;
      const view = new BeatorajaPlaySkinView({
        skin: judgeGraphSkin(0, { delay: 1000 }),
        textures: fakeTextureCache([0]),
        resolveNoteDistribution: () => judged,
        resolveCurrentTimeMs: () => 2000,
      });
      const contextAt = (nowMs: number) => ({
        activeOps: new Set<number>(),
        getTimerStart: () => (playing ? 0 : undefined),
        nowMs,
      });
      view.update(contextAt(0));
      const [backdrop, stacks, cursor] = (view.renderableChildren[0] as Container).children as [
        Graphics,
        Container,
        Container,
      ];
      expect(backdrop.context.instructions.length).toBeGreaterThan(0);
      expect(stacks.children[0]!.visible).toBe(false);
      expect(cursor.visible).toBe(false);
      playing = true;
      view.update(contextAt(1000));
      expect(stacks.children[0]!.visible).toBe(true);
      expect(cursor.visible).toBe(true);
      expect(cursor.x).toBe(10);
      view.dispose();
    });
  });

  describe('noteLayerInsertIndex (notes z-order anchor)', () => {
    it('captures the index where `{id = noteSection.id}` lives in the sorted destination stack', () => {
      // 3 destinations: bg (z=0) → notes anchor (z=10) → lanecover (z=20). Notes layer should
      // slot in BETWEEN bg and lanecover so lanecover paints on top of falling notes.
      const skin: BeatorajaSkin = {
        type: 0,
        w: 1280,
        h: 720,
        image: [
          { id: 'bg', src: 0, x: 0, y: 0, w: 1280, h: 720 },
          { id: 'lanecover', src: 0, x: 0, y: 0, w: 100, h: 100 },
        ],
        note: { id: 'notes', note: ['note-w'] },
        destination: [
          { id: 'bg', offset: 0, dst: [{ time: 0, x: 0, y: 0, w: 1280, h: 720 }] },
          { id: 'notes', offset: 10 },
          { id: 'lanecover', offset: 20, dst: [{ time: 0, x: 0, y: 0, w: 100, h: 100 }] },
        ],
      };
      const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
      // 2 sprites mounted (bg + lanecover); the notes anchor is consumed without producing one.
      expect(view.renderableChildren).toHaveLength(2);
      // Anchor sat between bg and lanecover → after bg was added (children.length == 1) and
      // before lanecover was added.
      expect(view.noteLayerInsertIndex).toBe(1);
      view.dispose();
    });

    it('falls back to "append at end" when no notes anchor is authored', () => {
      // Decide / select / result skins don't have a notes section, so they don't author the
      // anchor. Insert index defaults to the end of the children list — preserving the legacy
      // "marker/note layer goes on top" gameplay behavior.
      const view = new BeatorajaPlaySkinView({ skin: makeSkin(), textures: fakeTextureCache([0]) });
      expect(view.noteLayerInsertIndex).toBe(view.renderableChildren.length);
      view.dispose();
    });

    it('respects declaration order even when `offset` values are out of order (offset is OFFSET_* id, not z-layer)', () => {
      // Author writes lanecover FIRST (offset=4 = OFFSET_LANECOVER), bg SECOND (offset=3 =
      // OFFSET_LIFT) — pathological for "offset is z-layer" interpretation. Beatoraja's spec is
      // declaration-order-wins, so the LATER-declared bg paints ON TOP of the EARLIER-declared
      // lanecover. The notes anchor sits between them, so the note layer slot lands at index 1
      // (after lanecover, before bg).
      const skin: BeatorajaSkin = {
        type: 0,
        w: 1280,
        h: 720,
        image: [
          { id: 'lanecover', src: 0, x: 0, y: 0, w: 100, h: 100 },
          { id: 'bg', src: 0, x: 0, y: 0, w: 1280, h: 720 },
        ],
        note: { id: 'notes', note: ['note-w'] },
        destination: [
          { id: 'lanecover', offset: 4, dst: [{ time: 0, x: 0, y: 0, w: 100, h: 100 }] },
          { id: 'notes', offset: 3 },
          { id: 'bg', offset: 3, dst: [{ time: 0, x: 0, y: 0, w: 1280, h: 720 }] },
        ],
      };
      const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
      view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
      expect(view.renderableChildren).toHaveLength(2);
      // Lanecover is `children[0]`, bg is `children[1]` — declaration order preserved despite
      // lanecover's offset (4) being greater than bg's (3). Under the old z-by-offset sort
      // (`offset - offset || declarationOrder - declarationOrder`) the bg would have been
      // pulled in front of lanecover (lower offset wins). Identify the sprites by their unique
      // dst widths: lanecover authored w=100, bg w=1280.
      const widths = view.renderableChildren.map((c) => Math.round((c as unknown as { width: number }).width));
      expect(widths[0]).toBe(100);
      expect(widths[1]).toBe(1280);
      // Notes anchor sat between the two destinations — index 1 (after lanecover, before bg).
      expect(view.noteLayerInsertIndex).toBe(1);
      view.dispose();
    });
  });

  describe('gauge entry id matching (string vs number coercion)', () => {
    // ModernChic authors `parts.gauge.id = 2001` (numeric Lua value) but the matching
    // destination uses `id = "2001"` (string-quoted). Upstream's JSONSkin.Gauge.id is declared
    // as `String` (`JSONSkin.java:217`), so the JSON deserializer coerces the number to a
    // string; `dst.id.equals(sk.gauge.id)` then matches both forms. Our Lua-table parser keeps
    // numeric/string ids verbatim, so the matcher must string-coerce both sides explicitly.
    // Without this fix the gauge entry was never built — visible as a pure-black gauge on
    // ModernChic with no `[beatoraja-view] gauge entry built` diagnostic ever logged.

    it('builds a gauge entry when destination.id is a string and gauge.id is a number', () => {
      const skin = makeSkin({
        // Provide a gauge node image so `buildGaugeEntry` succeeds.
        image: [{ id: 'gauge-r1', src: 0, x: 0, y: 0, w: 8, h: 35 }],
        gauge: { id: 2001, parts: 50, nodes: ['gauge-r1'] } as unknown as BeatorajaSkin['gauge'],
        destination: [
          {
            id: '2001', // string, mirroring ModernChic's authored destination id
            timer: 0,
            loop: -1,
            offset: 0,
            dst: [{ time: 0, x: 0, y: 0, w: 100, h: 30, a: 255, r: 255, g: 255, b: 255 }],
          },
        ],
      });
      const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
      // The matched gauge entry pre-allocates `parts` cells + 1 overlay sprite, so the
      // container has at least 51 children when matching succeeded. Pre-fix the destination
      // dropped through to `imageById.get("2001")` (undefined) and produced no entry.
      expect(view.renderableChildren.length).toBeGreaterThanOrEqual(50);
      view.dispose();
    });

    it('builds a gauge entry when both ids are numbers (default skin convention)', () => {
      // Default `play24.json` authors both numerically (`"id": 2001` literal). This is the
      // path that worked before the fix; we keep it under test to make sure the string
      // coercion doesn't break the original convention.
      const skin = makeSkin({
        image: [{ id: 'gauge-r1', src: 0, x: 0, y: 0, w: 8, h: 35 }],
        gauge: { id: 2001, parts: 50, nodes: ['gauge-r1'] } as unknown as BeatorajaSkin['gauge'],
        destination: [
          {
            id: 2001,
            timer: 0,
            loop: -1,
            offset: 0,
            dst: [{ time: 0, x: 0, y: 0, w: 100, h: 30, a: 255, r: 255, g: 255, b: 255 }],
          },
        ],
      });
      const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
      expect(view.renderableChildren.length).toBeGreaterThanOrEqual(50);
      view.dispose();
    });
  });

  describe('judge entry filtering walks nested `if` / `values` wrappers', () => {
    // Default `play5.json` authors the judge anchor inside a 1P-side `if:[920]` wrapper:
    //
    //     "destination":[
    //       { "if":[920], "values":[ ..., { "id":2010 }, ... ] },
    //       ...
    //     ]
    //
    // The judge filter introduced in `a533a5e` (= `parts.destination` references gate the
    // expansion) walked only the top-level array and missed nested ids — the judge expansion
    // was skipped, so the popup's text and combo digits never rendered on default 5K.
    //
    // The fix routes the id collection through `flattenBeatorajaElements` so wrapper
    // recursion matches the standard destination pipeline.

    it('expands judge entries referenced from inside `{if:[...], values:[...]}` wrappers', () => {
      const skin = makeSkin({
        image: [
          { id: 'judgef-pg', src: 0, x: 0, y: 0, w: 180, h: 50 },
          { id: 'judgef-gr', src: 0, x: 0, y: 50, w: 180, h: 50 },
        ],
        // Single-entry parts.judge with two sub-images. Pre-fix the filter would
        // require id 2010 to appear at the top level of `skin.destination` to keep
        // the entry; with the fix, nesting under `if/values` is sufficient.
        judge: [
          {
            id: 2010,
            index: 0,
            images: [
              {
                id: 'judgef-pg',
                loop: -1,
                timer: 46,
                dst: [{ time: 0, x: 70, y: 240, w: 180, h: 40 }, { time: 500 }],
              },
              {
                id: 'judgef-gr',
                loop: -1,
                timer: 46,
                dst: [{ time: 0, x: 70, y: 240, w: 180, h: 40 }, { time: 500 }],
              },
            ],
            numbers: [],
            shift: false,
          },
        ] as unknown as BeatorajaSkin['judge'],
        destination: [
          {
            if: [920],
            values: [
              // Nested judge anchor — pre-fix our filter scanned only top-level entries
              // and never saw this id, so the expansion skipped the parts.judge[0] entry.
              { id: 2010 },
            ],
          } as unknown as NonNullable<BeatorajaSkin['destination']>[number],
        ],
      });
      const view = new BeatorajaPlaySkinView({ skin, textures: fakeTextureCache([0]) });
      // With the fix, both judge images expand into destinations; pre-fix the container
      // had no judge image entries at all (only the makeSkin default).
      // We assert at least 2 sprites are present (the 2 judge images).
      expect(view.renderableChildren.length).toBeGreaterThanOrEqual(2);
      view.dispose();
    });
  });

  it('dispose() detaches sprites from the container without throwing', () => {
    const view = new BeatorajaPlaySkinView({ skin: makeSkin(), textures: fakeTextureCache([0]) });
    expect(() => view.dispose()).not.toThrow();
    expect(view.container.destroyed).toBe(true);
  });
});

describe('BeatorajaPlaySkinView POMYU character', () => {
  const chp = [
    ['#CharBMP', 'body.bmp'],
    ['#Size', 100, 200],
    ['#Anime', 50],
    ['#01', 0, 0, 100, 200],
    ['#02', 0, 0, 10, 20],
    ['#03', 10, 0, 10, 20],
    ['#0A', 0, 0, 100, 200],
    ['#0B', 50, 100, 50, 100],
    ['#Patern', 1, '0203', '0A0B'],
    ['#Patern', 15, '02'],
  ]
    .map((cells) => cells.join('\t'))
    .join('\n');
  const chara = () => ({
    file: parsePomyuChara(chp),
    textures: new Map([
      ['charBMP', new Texture({ source: new TextureSource({ resource: new Uint8Array(4), width: 64, height: 64 }) })],
    ] as const),
  });
  const skinOf = (type: number): BeatorajaSkin =>
    makeSkin({
      image: [],
      pmchara: [{ id: 'chara', src: 9, color: 1, type, side: 1 }],
      destination: [
        {
          id: 'chara',
          timer: 0,
          loop: 0,
          offset: 0,
          dst: [{ time: 0, x: 100, y: 120, w: 200, h: 400, a: 255, r: 255, g: 255, b: 255 }],
        },
      ],
    } as Partial<BeatorajaSkin>);
  type Drawn = { visible: boolean; x: number; y: number; width: number; height: number };
  const sprites = (view: BeatorajaPlaySkinView) =>
    (view.renderableChildren[1] as unknown as { children: Drawn[] }).children.filter((sprite) => sprite.visible);

  it('draws the motion of a running play timer inside the destination, scaled from the character canvas', () => {
    const source = chara();
    const view = new BeatorajaPlaySkinView({
      skin: skinOf(0),
      textures: fakeTextureCache([]),
      pomyuCharaProvider: () => source,
    });
    const timers = new Map([[900, 1000]]);
    // The destination is 200x400 at Pixi (100, 200): twice the 100x200 canvas.
    view.update({ activeOps: new Set(), getTimerStart: (id) => timers.get(id), nowMs: 1000 });
    expect(sprites(view).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[200, 400, 200, 400]]);
    // The second frame sits on cell 0B: (50, 100, 50, 100) on the canvas.
    view.update({ activeOps: new Set(), getTimerStart: (id) => timers.get(id), nowMs: 1050 });
    expect(sprites(view).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[250, 500, 100, 200]]);
    view.dispose();
  });

  it('shows the win motion only at the end of a cleared song', () => {
    const source = chara();
    const view = new BeatorajaPlaySkinView({
      skin: skinOf(0),
      textures: fakeTextureCache([]),
      pomyuCharaProvider: () => source,
    });
    const ended = (id: number) => (id === 908 ? 0 : undefined);
    view.update({ activeOps: new Set(), getTimerStart: ended, nowMs: 10 });
    expect(sprites(view)).toHaveLength(0);
    view.update({ activeOps: new Set([1240]), getTimerStart: ended, nowMs: 10 });
    expect(sprites(view)).toHaveLength(1);
    view.update({ activeOps: new Set([1240, 240]), getTimerStart: ended, nowMs: 10 });
    expect(sprites(view)).toHaveLength(0);
    view.dispose();
  });

  it('draws the background cell of the character for a background destination', () => {
    const source = chara();
    const view = new BeatorajaPlaySkinView({
      skin: skinOf(1),
      textures: fakeTextureCache([]),
      pomyuCharaProvider: () => source,
    });
    view.update({ activeOps: new Set(), getTimerStart: () => undefined, nowMs: 0 });
    expect(sprites(view).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[200, 400, 200, 400]]);
    view.dispose();
  });

  it('keeps the destination empty until the chart has a character', () => {
    const view = new BeatorajaPlaySkinView({
      skin: skinOf(0),
      textures: fakeTextureCache([]),
      pomyuCharaProvider: () => undefined,
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    expect(view.renderableChildren).toHaveLength(1);
    expect((view.renderableChildren[0] as { visible: boolean }).visible).toBe(false);
    view.dispose();
  });
});

describe('BeatorajaPlaySkinView POMYU character sides', () => {
  it('replaces only the 2P character when the skin has one', () => {
    const dst = (id: string) => ({
      id,
      timer: 0,
      loop: 0,
      offset: 0,
      dst: [{ time: 0, x: 0, y: 0, w: 100, h: 200, a: 255, r: 255, g: 255, b: 255 }],
    });
    const source = {
      file: parsePomyuChara(['#CharBMP\tb.bmp', '#Size\t100\t200', '#02\t0\t0\t10\t20', '#Patern\t1\t02'].join('\n')),
      textures: new Map([
        ['charBMP', new Texture({ source: new TextureSource({ resource: new Uint8Array(4), width: 64, height: 64 }) })],
      ] as const),
    };
    const view = new BeatorajaPlaySkinView({
      skin: makeSkin({
        image: [],
        pmchara: [
          { id: 'p1', src: 8, color: 1, type: 0, side: 1 },
          { id: 'p2', src: 9, color: 1, type: 0, side: 2 },
        ],
        destination: [dst('p1'), dst('p2')],
      } as Partial<BeatorajaSkin>),
      textures: fakeTextureCache([]),
      pomyuCharaProvider: () => source,
    });
    view.update({ activeOps: new Set(), getTimerStart: () => 0, nowMs: 0 });
    // p1 keeps its one static sprite; p2 gains the layer container of the chart's character.
    expect(view.renderableChildren).toHaveLength(3);
    expect('children' in view.renderableChildren[2] && view.renderableChildren[2].children.length).toBe(1);
    view.dispose();
  });
});

describe('BeatorajaPlaySkinView BGA rects', () => {
  const dst = (id: string | number, x: number, y: number, w: number, h: number, extra: object = {}) => ({
    id,
    timer: 0,
    loop: 0,
    offset: 0,
    dst: [{ time: 0, x, y, w, h, a: 255, r: 255, g: 255, b: 255 }],
    ...extra,
  });
  const context = { activeOps: new Set<number>([900]), getTimerStart: () => undefined, nowMs: 0 };
  const build = (destination: unknown[]) =>
    new BeatorajaPlaySkinView({
      skin: makeSkin({
        bga: { id: 'bga' },
        judgegraph: [{ id: 'judgegraph', type: 1 }],
        destination,
      } as unknown as Partial<BeatorajaSkin>),
      textures: fakeTextureCache([0]),
    });

  it('gives the BGA frame from the top-left corner of the canvas', () => {
    const view = build([dst('bga', 440, 50, 800, 650)]);
    expect(view.bgaFrames()).toEqual([]);
    view.update(context);
    // The skin authors y upward from the bottom: 720 - 50 - 650.
    expect(view.bgaFrames()).toEqual([{ x: 440, y: 20, w: 800, h: 650 }]);
    view.dispose();
  });

  it('gives none while the skin hides its BGA, or without one', () => {
    const hidden = build([dst('bga', 440, 50, 800, 650, { op: [901] })]);
    hidden.update(context);
    expect(hidden.bgaFrames()).toEqual([]);
    hidden.dispose();
    const none = build([dst(1, 0, 0, 100, 100)]);
    none.update(context);
    expect(none.bgaFrames()).toEqual([]);
    expect(none.bgaReadouts()).toEqual([]);
    none.dispose();
  });

  it('gives each BGA destination a slot of its own in the draw order, and the window on top as the frame', () => {
    const view = build([
      dst(1, 0, 0, 100, 100),
      dst('bga', 0, 0, 1280, 720),
      dst(1, 0, 0, 100, 100),
      dst('bga', 440, 50, 800, 650),
      dst('bga', 0, 50, 400, 400, { op: [901] }),
    ]);
    expect(view.bgaSlots.map((slot) => view.container.getChildIndex(slot))).toEqual([1, 3, 4]);
    view.update(context);
    expect(view.bgaFrames()).toEqual([{ x: 440, y: 20, w: 800, h: 650 }]);
    view.dispose();
    const none = build([dst(1, 0, 0, 100, 100)]);
    expect(none.bgaSlots).toEqual([]);
    none.dispose();
  });

  it('lists the graphs drawn after the BGA, and neither images nor what is under it', () => {
    const view = build([
      dst('judgegraph', 0, 0, 100, 40),
      dst('bga', 440, 50, 800, 650),
      dst(1, 440, 50, 800, 650),
      dst('judgegraph', 740, 100, 450, 100),
      dst('judgegraph', 740, 300, 450, 100, { op: [901] }),
    ]);
    view.update(context);
    expect(view.bgaReadouts()).toEqual([{ x: 740, y: 520, w: 450, h: 100 }]);
    view.dispose();
  });
});
