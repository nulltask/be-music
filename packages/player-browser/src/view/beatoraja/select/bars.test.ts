import 'pixi.js/events';
import type { LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-scene-model';
import { parseBeatorajaSongList, type BeatorajaSkin } from '@be-music/skin-beatoraja';
import { Container, Sprite, Text, Texture, TextureSource } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { makeChart, makeCourse } from '../../../session/select/test-support.ts';
import { BeatorajaSongListBars, type BeatorajaSongListBarsContext } from './bars.ts';
import { countFolderStatus } from './folder-status.ts';
import { resolveListPosition } from './list-position.ts';

const HEIGHT = 720;
/** A cell of the sheet per id, 10 px apart, so a sprite tells which image it shows. */
const image = (id: string, column: number, more: Record<string, unknown> = {}) => ({
  id,
  src: 1,
  x: column * 10,
  y: 0,
  w: 10,
  h: 10,
  ...more,
});
const at = (id: string, x: number, y: number, w: number, h: number, more: Record<string, unknown> = {}) => ({
  id,
  dst: [{ x, y, w, h, ...more }],
});

const LAMPS = ['noplay', 'failed', 'assist', 'lassist', 'easy', 'normal', 'hard', 'exhard', 'fc', 'perfect', 'max'];

/** Three slots 40 px apart, the middle one the cursor's and 20 px to the left. */
function makeSkin(songlist: Record<string, unknown>, rest: Record<string, unknown>): BeatorajaSkin {
  return {
    type: 5,
    w: 1280,
    h: HEIGHT,
    image: [
      ...['song', 'folder', 'table', 'grade', 'nosong'].map((id, index) => image(id, index)),
      ...LAMPS.map((id, index) => image(id, 10 + index)),
      ...['bronze', 'silver', 'gold'].map((id, index) => image(id, 30 + index)),
      ...['ln', 'random', 'mine', 'cn', 'hcn'].map((id, index) => image(id, 40 + index)),
    ],
    imageset: [{ id: 'bar', images: ['song', 'folder', 'table', 'grade', 'nosong'] }],
    text: [{ id: 'title', font: 0, size: 20, align: 2, constantText: 'baked in' }],
    value: [
      { id: 'plain', src: 1, x: 0, y: 20, w: 100, h: 10, divx: 10, digit: 2, ref: 96 },
      { id: 'another', src: 1, x: 0, y: 40, w: 100, h: 10, divx: 10, digit: 2, ref: 96 },
    ],
    graph: [{ id: 'spread', src: 1, x: 0, y: 60, w: 110, h: 10, divx: 11, divy: 1, type: -1 }],
    songlist: {
      center: 1,
      clickable: [1, 2],
      liston: [0, 1, 2].map((slot) => at('bar', 780, 400 - slot * 40, 500, 36)),
      listoff: [0, 1, 2].map((slot) => at('bar', 800, 400 - slot * 40, 500, 36)),
      ...songlist,
    },
    ...rest,
  } as unknown as BeatorajaSkin;
}

const chart = (id: string, overrides: Partial<LibraryChart> = {}): LibraryEntry => ({
  kind: 'chart',
  chart: { ...makeChart(id, 'pack', { playLevel: 7, difficulty: 4 }), ...overrides },
});
const folder = (label: string, overrides: Partial<LibraryFolder> = {}): LibraryEntry => ({
  kind: 'folder',
  folder: { label, charts: [makeChart('x', label), makeChart('y', label)], ...overrides },
});

function setup(
  entries: readonly LibraryEntry[],
  songlist: Record<string, unknown> = {},
  overrides: Partial<BeatorajaSongListBarsContext> = {},
  rest: Record<string, unknown> = {},
) {
  const skin = makeSkin(songlist, rest);
  const sheet = new Texture({ source: new TextureSource({ width: 500, height: 100 }) });
  const taps: (readonly [slot: number, button: number])[] = [];
  const parent = new Container();
  const bars = new BeatorajaSongListBars(
    parseBeatorajaSongList(skin)!,
    {
      height: HEIGHT,
      kit: { skin, textures: { get: () => sheet, values: () => [sheet].values(), pathOf: () => undefined } },
      fonts: undefined,
      entries,
      lnMode: 0,
      recordOf: () => undefined,
      rivalLampOf: () => undefined,
      listedFolderStatusOf: () => undefined,
      wallClockMs: 0,
      onBarPointerTap: (slot, { button }) => taps.push([slot, button]),
      ...overrides,
    },
    parent,
  );
  const [barLayer, graphs, titles, trophies, lamps, levels, labels, hits] = (parent.children[0] as Container)
    .children as Container[];
  const draw = (cursor = 0, scroll = cursor, nowMs = 0): void =>
    bars.draw({ activeOps: new Set(), getTimerStart: () => undefined, nowMs }, resolveListPosition(scroll, cursor));
  /** The visible sprites of a pass: the sheet's column each shows and its rect. */
  const shown = (layer: Container | undefined) =>
    layer!.children
      .filter((node): node is Sprite => node instanceof Sprite && node.visible)
      .map((sprite) => ({
        column: sprite.texture.frame.x / 10,
        rect: [
          sprite.x - sprite.anchor.x * sprite.width,
          sprite.y - sprite.anchor.y * sprite.height,
          sprite.width,
          sprite.height,
        ],
      }));
  const shownTitles = () => titles!.children.filter((node): node is Text => node instanceof Text && node.visible);
  return { bars, parent, draw, shown, shownTitles, taps, barLayer, graphs, trophies, lamps, levels, labels, hits };
}

beforeEach(() => {
  // The text renderer reports each text it builds.
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('BeatorajaSongListBars', () => {
  it('lays the entries round the cursor slot, the focused bar by liston and the others by listoff', () => {
    const { draw, shown, barLayer } = setup([chart('a'), folder('b'), folder('c', { kind: 'level' })]);
    draw(0);
    // Down from the slot above the cursor's: the last entry, the first, the second.
    expect(shown(barLayer)).toEqual([
      { column: 2, rect: [800, HEIGHT - 436, 500, 36] },
      { column: 0, rect: [780, HEIGHT - 396, 500, 36] },
      { column: 1, rect: [800, HEIGHT - 356, 500, 36] },
    ]);
  });

  it('draws nothing for an empty list', () => {
    const { draw, shown, barLayer, hits } = setup([]);
    draw();
    expect([...shown(barLayer), ...shown(hits)]).toEqual([]);
  });

  it('glides the bars from the slots they leave, the focused one marked at once', () => {
    const { draw, shown, barLayer } = setup([chart('a'), folder('b')]);
    draw(1, 0.5);
    // Each bar is halfway up from the slot below it; the last slot has none below to come from.
    expect(shown(barLayer).map(({ column, rect }) => [column, rect[0], rect[1]])).toEqual([
      [0, 790, HEIGHT - 416],
      [1, 790, HEIGHT - 376],
      [0, 800, HEIGHT - 356],
    ]);
  });

  it('cuts a bar on its way, and one that rests between pixels, to whole pixels from the bottom left', () => {
    const gliding = setup([chart('a'), folder('b')]);
    gliding.draw(1, 0.33);
    // The first bar at 786.6 from the left and 373.2 from the bottom.
    expect(gliding.shown(gliding.barLayer)[0]!.rect).toEqual([786, HEIGHT - 373 - 36, 500, 36]);
    const resting = setup([chart('a')], { listoff: [0, 1, 2].map(() => at('bar', 800.7, 400.6, 500, 36)) });
    resting.draw();
    expect(resting.shown(resting.barLayer)[0]!.rect).toEqual([800, HEIGHT - 400 - 36, 500, 36]);
  });

  it('shows the first image for a value past the last, and the rest of a bar whose own image is missing', () => {
    const songlist = { lamp: [at('noplay', 0, 2, 15, 34)], liston: [at('bar', 0, 0, 500, 36)], center: 0 };
    const columns = (images: readonly string[]) => {
      const { draw, shown, barLayer, lamps } = setup(
        [folder('b')],
        songlist,
        {},
        { imageset: [{ id: 'bar', images }] },
      );
      draw();
      return [barLayer, lamps].map((layer) => shown(layer).map(({ column }) => column));
    };
    expect(columns(['song'])).toEqual([[0], [10]]);
    expect(columns(['song', 'not there'])).toEqual([[], [10]]);
    expect(columns(['not there', 'nor this'])).toEqual([[], []]);
  });

  it("titles each bar in the look of its status, in the element's own alignment", () => {
    const text = [0, 1, 2, 3, 4].map((status) => at('title', 80, 6, 400, 24, { r: status * 10 }));
    const { draw, shownTitles } = setup([chart('a', { title: 'Song', subtitle: '[H]' }), folder('Pack')], { text });
    draw();
    const titles = shownTitles();
    expect(titles.map((title) => [title.text, Number(title.tint) >> 16])).toEqual([
      ['Pack', 40],
      ['Song [H]', 20],
      ['Pack', 40],
    ]);
    // Its right edge at the destination's x on the bar, and the destination's top.
    expect([titles[1]!.anchor.x, titles[1]!.x, titles[1]!.y]).toEqual([1, 780 + 80, HEIGHT - 360 - 30]);
  });

  it("draws a chart's level by its difficulty, a missing chart's and a folder's not at all", () => {
    const level = [at('plain', 20, 8, 24, 24), {}, {}, {}, at('another', 20, 8, 24, 24)];
    const songlist = { level, liston: [at('bar', 0, 0, 500, 36)], center: 0 };
    const rows = (entry: LibraryEntry) => {
      const { draw, levels } = setup([entry], songlist);
      draw();
      return levels!.children
        .filter((node): node is Sprite => node instanceof Sprite && node.visible)
        .map((sprite) => sprite.texture.frame.y);
    };
    expect(rows(chart('a'))).toEqual([40]);
    // HYPER has no look of its own in this skin: no level.
    const hyper = makeChart('h', 'pack', { playLevel: 7, difficulty: 3 });
    expect(rows({ kind: 'chart', chart: hyper })).toEqual([]);
    expect(rows(chart('m', { availability: 'unavailable' }))).toEqual([]);
    expect(rows(folder('b'))).toEqual([]);
  });

  it("lights each bar's own lamp: a chart's best, and the worst of a folder's", () => {
    const lamp = LAMPS.map((id) => at(id, -5, 2, 15, 34));
    const entries = [chart('hard'), chart('none'), folder('b')];
    const recordOf: BeatorajaSongListBarsContext['recordOf'] = (entry) =>
      entry.kind === 'chart' && entry.chart.id === 'hard' ? { lamp: 'HARD' } : undefined;
    const listedFolderStatusOf = (listed: LibraryFolder) =>
      countFolderStatus(listed, 'ALL', ({ id }) => ({ lamp: id === 'x' ? 'FAILED' : 'EASY' }));
    const { draw, shown, lamps } = setup(entries, { lamp }, { recordOf, listedFolderStatusOf });
    draw(0);
    expect(shown(lamps)).toEqual([
      { column: 11, rect: [795, HEIGHT - 436, 15, 34] },
      { column: 16, rect: [775, HEIGHT - 396, 15, 34] },
      { column: 10, rect: [795, HEIGHT - 356, 15, 34] },
    ]);
  });

  it("shows the player's half lamp where a skin has no whole one", () => {
    const { draw, shown, lamps } = setup([chart('a')], { playerlamp: [at('noplay', 0, 19, 15, 17)] });
    draw();
    expect(shown(lamps).map(({ column }) => column)).toEqual([10, 10, 10]);
  });

  it("draws the rival's lamp beside the player's own on a chart the rival has a score on", () => {
    const songlist = {
      lamp: LAMPS.map((id) => at(id, 0, 0, 15, 34)),
      playerlamp: LAMPS.map((id) => at(id, 0, 19, 15, 17)),
      rivallamp: LAMPS.map((id) => at(id, 0, 2, 15, 17)),
      center: 0,
      liston: [0, 1].map((slot) => at('bar', 0, 400 - slot * 40, 500, 36)),
    };
    const rivalLampOf = ({ id }: LibraryChart) => (id === 'a' ? 'EASY' : undefined);
    const recordOf = () => ({ lamp: 'HARD' }) as const;
    const { draw, shown, lamps } = setup(
      [chart('a'), chart('b')],
      { ...songlist, listoff: songlist.liston },
      {
        rivalLampOf,
        recordOf,
      },
    );
    draw();
    expect(shown(lamps).map(({ column, rect }) => [column, HEIGHT - rect[1]! - rect[3]!])).toEqual([
      [16, 419],
      [14, 402],
      [16, 360],
    ]);
  });

  it("draws the title of a chart taken in within a day in the skin's look for it", () => {
    const text = [2, 3].map((status) => ({ id: `t${status}`, font: 0, size: 10 + status, constantText: '' }));
    const entries = [chart('old', { addedAtMs: 0 }), chart('new', { addedAtMs: 100_000_000 })];
    const looks = ['t2', 't2', 't2', 't3'].map((id) => at(id, 10, 5, 100, 20));
    const { draw, shownTitles } = setup(entries, { text: looks }, { wallClockMs: 100_000_000 }, { text });
    draw();
    expect(shownTitles().map(({ text: title, style }) => [title, style.fontSize])).toEqual([
      ['new', 13],
      ['old', 12],
      ['new', 13],
    ]);
  });

  it("hangs a course's trophy on its bar", () => {
    const trophy = ['bronze', 'silver', 'gold'].map((id) => at(id, 37, 8, 20, 20));
    const recordOf = () => ({ lamp: 'HARD', trophy: 'silvermedal' }) as const;
    const entries: LibraryEntry[] = [{ kind: 'course', course: makeCourse('Dan') }, chart('a'), chart('b')];
    const { draw, shown, trophies } = setup(entries, { trophy }, { recordOf });
    draw();
    expect(shown(trophies).map(({ column }) => column)).toEqual([31]);
  });

  it('labels the long notes by mode and the mines, each where the skin puts it', () => {
    const label = ['ln', 'random', 'mine', 'cn', 'hcn'].map((id, index) => at(id, -20 * (index + 1), 5, 16, 30));
    const long: LibraryEntry = { kind: 'chart', chart: makeChart('a', 'pack', { channels: ['51', 'D1'] }) };
    const songlist = { label, liston: [at('bar', 780, 0, 500, 36)], center: 0 };
    const { draw, shown, labels } = setup([long], songlist, { lnMode: 1 });
    draw();
    expect(shown(labels).map(({ column, rect }) => [column, rect[0]])).toEqual([
      [43, 780 - 80],
      [42, 780 - 60],
    ]);
  });

  it("spreads a folder's lamps over its graph, once they are counted", () => {
    const songlist = { graph: at('spread', 40, 5, 200, 10), liston: [at('bar', 0, 0, 500, 36)], center: 0 };
    let isCounted = false;
    const listedFolderStatusOf = (listed: LibraryFolder) =>
      isCounted ? countFolderStatus(listed, 'ALL', ({ id }) => (id === 'x' ? { lamp: 'MAX' } : undefined)) : undefined;
    const { draw, shown, graphs } = setup([folder('b')], songlist, { listedFolderStatusOf });
    draw();
    expect(shown(graphs)).toEqual([]);
    isCounted = true;
    draw();
    // By band, the worst first: NO PLAY on the right half, MAX on the left.
    expect(shown(graphs).map(({ column, rect }) => [column, ...rect])).toEqual([
      [0, 140, HEIGHT - 15, 100, 10],
      [10, 40, HEIGHT - 15, 100, 10],
    ]);
  });

  it('takes clicks on the clickable slots alone, where their bars rest', () => {
    const { draw, hits, taps } = setup([chart('a'), chart('b')]);
    draw(1, 0.5);
    expect(hits!.children.map(({ x, y, width, height }) => [x, y, width, height])).toEqual([
      [780, HEIGHT - 396, 500, 36],
      [800, HEIGHT - 356, 500, 36],
    ]);
    for (const hit of hits!.children) hit.emit('pointertap', { button: 2, pointerType: 'mouse' } as never);
    expect(taps).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('dims a folder that cannot be opened', () => {
    const { draw, barLayer } = setup([folder('b', { disabled: true })]);
    draw();
    expect(barLayer!.children.map(({ alpha }) => alpha)).toEqual([0.45, 0.45, 0.45]);
  });

  it('takes its nodes with it', () => {
    const { bars, parent } = setup([chart('a')]);
    bars.destroy();
    expect(parent.children).toEqual([]);
  });
});
