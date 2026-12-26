import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_SONGLIST_BAR_COUNT, parseBeatorajaSongList, type BeatorajaSongListPlaces } from './song-list.ts';
import type { BeatorajaSkin } from '../types.ts';

const skinOf = (songlist: unknown, rest: Record<string, unknown> = {}): BeatorajaSkin =>
  ({ type: 5, w: 1280, h: 720, ...rest, songlist }) as unknown as BeatorajaSkin;
const at = (id: unknown, x: number, y: number, w = 500, h = 36, more: Record<string, unknown> = {}) => ({
  id,
  dst: [{ x, y, w, h, ...more }],
});
/** The first frame's rect of a place, or `undefined` for a hole. */
const rects = (places: BeatorajaSongListPlaces) =>
  places.map((place) => place && [place.dst[0]!.x, place.dst[0]!.y, place.dst[0]!.w, place.dst[0]!.h]);

describe('parseBeatorajaSongList', () => {
  it('reads nothing off a skin without a songlist', () => {
    expect(parseBeatorajaSongList(skinOf(undefined))).toBeUndefined();
    expect(parseBeatorajaSongList(skinOf('songlist'))).toBeUndefined();
  });

  it('places each slot by liston under the cursor and by listoff elsewhere', () => {
    const layout = parseBeatorajaSongList(
      skinOf({
        center: 1,
        liston: [at('bar', 780, 720), at('bar', 780, 360), at('bar', 780, 0)],
        listoff: [at('bar', 800, 720), at('bar', 800, 360), at('bar', 800, 0)],
      }),
    )!;
    expect(rects(layout.slots.map((slot) => slot?.on))).toEqual([
      [780, 720, 500, 36],
      [780, 360, 500, 36],
      [780, 0, 500, 36],
    ]);
    expect(rects(layout.slots.map((slot) => slot?.off))).toEqual([
      [800, 720, 500, 36],
      [800, 360, 500, 36],
      [800, 0, 500, 36],
    ]);
  });

  it('keeps the whole destination of a bar: its colour, timer and ops', () => {
    const bar = { ...at('bar', 0, 0, 500, 36, { a: 110 }), timer: 11, op: [2], blend: 2 };
    const layout = parseBeatorajaSongList(skinOf({ liston: [at('bar', 0, 0)], listoff: [bar] }))!;
    expect(layout.slots[0]!.off).toMatchObject({ timer: 11, op: [2], blend: 2 });
    expect(layout.slots[0]!.off.dst[0]!.a).toBe(110);
  });

  it('keeps the place of a slot that cannot be read as a hole', () => {
    const layout = parseBeatorajaSongList(skinOf({ liston: [at('bar', 0, 0), { id: 'bar' }, at('bar', 0, 72)] }))!;
    expect(layout.slots.map((slot) => slot !== undefined)).toEqual([true, false, true]);
  });

  it('leaves a bar in its liston place without a listoff one', () => {
    const layout = parseBeatorajaSongList(skinOf({ liston: [at('bar', 10, 20)] }))!;
    expect(layout.slots[0]!.off).toBe(layout.slots[0]!.on);
  });

  it('has no slot without liston, whatever listoff places', () => {
    expect(parseBeatorajaSongList(skinOf({ listoff: [at('bar', 100, 200)] }))!.slots).toEqual([]);
  });

  it('takes the slots of 60 bars at most', () => {
    const liston = Array.from({ length: 70 }, (_, index) => at('bar', 0, index * 10));
    expect(BEATORAJA_SONGLIST_BAR_COUNT).toBe(60);
    expect(parseBeatorajaSongList(skinOf({ liston }))!.slots).toHaveLength(60);
  });

  describe('the images of a bar', () => {
    const imagesOf = (id: unknown, imageset?: unknown) =>
      parseBeatorajaSongList(skinOf({ liston: [at(id, 0, 0)] }, { imageset }))!.slots[0]?.images;

    it('are those of the image set its id names, one per bar value', () => {
      const images = ['bar-song', 'bar-folder', 'bar-table', 'bar-grade', 'bar-nosong', 'bar-command', 'bar-search'];
      expect(
        imagesOf('bar', [
          { id: 'list', images: ['x'] },
          { id: 'bar', images },
        ]),
      ).toEqual(images);
    });

    it('are looked up per slot and by the text of the id', () => {
      const imageset = [
        { id: 'list', images: ['list-img'] },
        { id: 7, images: [200, 201] },
      ];
      const layout = parseBeatorajaSongList(skinOf({ liston: [at('list', 0, 36), at('7', 0, 0)] }, { imageset }))!;
      expect(layout.slots.map((slot) => slot?.images)).toEqual([['list-img'], [200, 201]]);
    });

    it('keep the place of an image that is no id', () => {
      expect(imagesOf('bar', [{ id: 'bar', images: ['a', null, 'c'] }])).toEqual(['a', '', 'c']);
    });

    it('are the plain image an id names without an image set', () => {
      expect(imagesOf('bar')).toEqual(['bar']);
      expect(imagesOf(100, [{ id: 'other', images: ['x'] }])).toEqual([100]);
    });
  });

  it('takes the cursor slot as written, even one without a bar, and 0 without one', () => {
    const center = (value: unknown) => parseBeatorajaSongList(skinOf({ center: value, liston: [at('bar', 0, 0)] }))!;
    expect([2, 25, 60, undefined, 'x'].map((value) => center(value).center)).toEqual([2, 25, 60, 0, 0]);
  });

  it('reads the slots that take a click', () => {
    expect(parseBeatorajaSongList(skinOf({ clickable: [6, 7, 'x', 8] }))!.clickable).toEqual([6, 7, 8]);
    expect(parseBeatorajaSongList(skinOf({}))!.clickable).toEqual([]);
  });

  it("keeps each part's place in its array", () => {
    const layout = parseBeatorajaSongList(
      skinOf({
        text: [at('bartext', 80, 6, 18, 24), at('bartext', 80, 6, 18, 24, { b: 0 })],
        level: [at('playlevel_bar', 20, 8, 24, 24), { id: 'none' }, at('playlevel_bar', 20, 8, 24, 24, { r: 0 })],
        lamp: [at('lamp-noplay', 0, 2, 15, 34), at('lamp-failed', 0, 2, 15, 34)],
        playerlamp: [at('lamp-noplay', 0, 19, 15, 17)],
        rivallamp: [at('lamp-noplay', 0, 2, 15, 17)],
        trophy: [at('bronze', 1, 2, 3, 4)],
        label: [at('label-ln', -20, 5, 16, 30), at('label-random', -40, 5, 16, 30), at('label-mine', -60, 5, 16, 30)],
        graph: at('graph-lamp', 40, 5, 650, 10),
      }),
    )!;
    // The same text twice, in two colours: a chart's and a new chart's title.
    expect(layout.text.map((place) => [place?.id, place?.dst[0]!.b])).toEqual([
      ['bartext', 255],
      ['bartext', 0],
    ]);
    expect(rects(layout.level)).toEqual([[20, 8, 24, 24], undefined, [20, 8, 24, 24]]);
    expect(layout.lamp.map((place) => place?.id)).toEqual(['lamp-noplay', 'lamp-failed']);
    expect(rects(layout.playerLamp)).toEqual([[0, 19, 15, 17]]);
    expect(rects(layout.rivalLamp)).toEqual([[0, 2, 15, 17]]);
    expect(rects(layout.trophy)).toEqual([[1, 2, 3, 4]]);
    expect(layout.label.map((place) => place?.id)).toEqual(['label-ln', 'label-random', 'label-mine']);
    expect(rects(layout.label)).toEqual([
      [-20, 5, 16, 30],
      [-40, 5, 16, 30],
      [-60, 5, 16, 30],
    ]);
    expect(layout.graph?.id).toBe('graph-lamp');
  });

  it('has no parts the skin leaves out', () => {
    const layout = parseBeatorajaSongList(skinOf({ liston: [at('bar', 0, 0)] }))!;
    const { text, level, lamp, playerLamp, rivalLamp, trophy, label } = layout;
    expect([text, level, lamp, playerLamp, rivalLamp, trophy, label]).toEqual(Array.from({ length: 7 }, () => []));
    expect(layout.graph).toBeUndefined();
  });
});
