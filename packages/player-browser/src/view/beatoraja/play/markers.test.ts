import { Texture, TextureSource, type Container, type Sprite } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { TIMER_PLAY, TIMER_PREVIEW, type BeatorajaImageElement, type BeatorajaImageId } from '@be-music/skin-beatoraja';
import { resolveConstantAlpha, resolveConstantVisibility } from '@be-music/player-scene-model';
import { BeatorajaMarkerLayer } from './markers.ts';
import { resolveNoteDrawWindow } from '../../../chart/note-draw-window.ts';
import type { BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';

// Match the skin-view tests' fake-texture pattern: a 1×1 non-EMPTY texture so the marker layer
// treats the entry as a real texture without needing a GPU device.
function fakeTextureCache(): BeatorajaTextureCache {
  const fakeSource = new TextureSource({ resource: new Uint8Array(4), width: 1, height: 1 });
  const tex = new Texture({ source: fakeSource });
  return {
    get: () => tex,
    values: () => [tex][Symbol.iterator](),
    pathOf: () => undefined,
  };
}

function makeImages(): ReadonlyMap<BeatorajaImageId, BeatorajaImageElement> {
  // The marker rect's `id` references this image — its source-rect crop becomes the marker
  // texture. Geometry doesn't matter for the alignment test; we only need a resolvable id.
  const map = new Map<BeatorajaImageId, BeatorajaImageElement>();
  map.set('section-line', {
    id: 'section-line',
    src: 0,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    divx: 1,
    divy: 1,
    timer: 0,
    cycle: 0,
    ref: 0,
    len: 0,
    op: [],
    act: 0,
    click: 0,
    ifCodes: [],
  } as unknown as BeatorajaImageElement);
  return map;
}

/** What a frame draws with: a play that started with its scene, at `nowMs`, with no other timer but those given. */
function contextAt(
  nowMs: number,
  context: Partial<BeatorajaRenderContext> = {},
  timers: Readonly<Record<number, number>> = { [TIMER_PLAY]: 0 },
): BeatorajaRenderContext {
  return { nowMs, activeOps: new Set(), getTimerStart: (id) => timers[id], ...context };
}

/** The bottom edge of a drawn marker, which its bar line stands on. */
function bottomOf(child: unknown): number {
  const { y, anchor, height } = child as Sprite;
  return y + (1 - anchor.y) * height;
}

const shownBottoms = (container: Container): number[] =>
  container.children.filter((child) => child.visible).map(bottomOf);

describe('BeatorajaMarkerLayer — barline alignment vs lane bottom (upstream `y - hl`)', () => {
  // Mirrors upstream `LaneRenderer.java:373`'s `line.draw(sprite, time, main, 0, (int) (y - hl))`: the marker stands
  // where the skin put it, moved by how far its beat is from the lanes' bottom.
  //
  // ModernChic authors lane.y_gdx = NOTES_JUDGE_Y - 12 and barline.y_gdx = NOTES_JUDGE_Y: the barline is 12 px ABOVE the
  // lane bottom, and stays 12 px above wherever its beat scrolls to.
  const canvasHeight = 1000;
  const NOTES_JUDGE_Y_GDX = 200; // libGDX Y-UP — pretend judge line is at 200 from bottom.
  // The lane bottom in Y-UP is NOTES_JUDGE_Y_GDX - 12 = 188; after the flip to Pixi, 812.
  const LANE_BOTTOM_Y_PIXI = canvasHeight - (NOTES_JUDGE_Y_GDX - 12);

  it('barline at scroll=judgement lands 12 px above judgement in Pixi (matching ModernChic offset)', () => {
    const layer = new BeatorajaMarkerLayer({
      // ModernChic-shaped barline declaration: y = NOTES_JUDGE_Y, h = 3.
      group: [
        {
          id: 'section-line',
          dst: [{ x: 100, y: NOTES_JUDGE_Y_GDX, w: 500, h: 3, a: 255, r: 255, g: 255, b: 255 }],
        },
      ],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });

    layer.update({
      context: contextAt(0),
      currentBeat: 0,
      judgementY: LANE_BOTTOM_Y_PIXI,
      laneTopY: 0,
      pixelsPerBeat: 100,
      markers: { group: [0], bpm: [], stop: [], time: [] },
    });
    expect(shownBottoms(layer.container)).toEqual([LANE_BOTTOM_Y_PIXI - 12]);
  });

  it('follows LIFT by the `offset` its destination names, as every element does', () => {
    const line = { id: 'section-line', dst: [{ x: 0, y: NOTES_JUDGE_Y_GDX, w: 500, h: 3 }] };
    const layer = new BeatorajaMarkerLayer({
      group: [{ ...line, offset: 3 }, line],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });
    // LIFT raises the lanes 100 px. beatoraja takes the distance from the lifted lanes, so the line without the offset
    // stays 100 px below the one with it.
    const lifted = { x: 0, y: 100, w: 0, h: 0, r: 0, a: 0 };
    layer.update({
      context: contextAt(0, { resolveOffset: (id) => (id === 3 ? lifted : undefined) }),
      currentBeat: 0,
      judgementY: LANE_BOTTOM_Y_PIXI - 100,
      laneTopY: 0,
      pixelsPerBeat: 100,
      markers: { group: [1], bpm: [], stop: [], time: [] },
    });
    expect(shownBottoms(layer.container)).toEqual([LANE_BOTTOM_Y_PIXI - 212, LANE_BOTTOM_Y_PIXI - 112]);
  });

  it('shows the bar lines of the beats in the lane under LIFT, wherever each of them draws', () => {
    const layer = new BeatorajaMarkerLayer({
      // katandps_SSSkin's: no `offset`, so LIFT leaves it where it is.
      group: [{ id: 'section-line', dst: [{ x: 0, y: 100, w: 500, h: 2 }] }],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });
    // The lane is 900 px high, 600 px once lifted, which holds the beats 0 to 6 at 100 px each.
    for (const rules of ['lr2', 'beatoraja'] as const) {
      layer.update({
        context: contextAt(0),
        currentBeat: 0,
        judgementY: 600,
        laneTopY: 0,
        pixelsPerBeat: 100,
        markers: { group: [0, 1, 2, 3, 4, 5, 6, 7, 8], bpm: [], stop: [], time: [] },
        window: resolveNoteDrawWindow({
          rules,
          currentBeat: 0,
          nowSeconds: 0,
          laneBeats: 6,
          overscanBeats: 0,
          stageBottomY: canvasHeight,
        }),
        secondsAt: (beat) => beat,
      });
      expect(shownBottoms(layer.container)).toEqual([900, 800, 700, 600, 500, 400, 300]);
    }
  });

  it('barline at upcoming beat scrolls upward by `(beat - currentBeat) * pixelsPerBeat` plus the lane offset', () => {
    const layer = new BeatorajaMarkerLayer({
      group: [
        {
          id: 'section-line',
          dst: [{ x: 0, y: NOTES_JUDGE_Y_GDX, w: 500, h: 3, a: 255, r: 255, g: 255, b: 255 }],
        },
      ],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });

    // beat=4, currentBeat=2, pixelsPerBeat=100 → 200 px above the lane bottom.
    layer.update({
      context: contextAt(0),
      currentBeat: 2,
      judgementY: LANE_BOTTOM_Y_PIXI,
      laneTopY: 0,
      pixelsPerBeat: 100,
      markers: { group: [4], bpm: [], stop: [], time: [] },
    });
    expect(shownBottoms(layer.container)).toEqual([LANE_BOTTOM_Y_PIXI - 200 - 12]);
  });

  it('DP-style multi-destination markers paint each prototype (1P + 2P side)', () => {
    // DP skins author one `group[]` destination per side (typical layout: a 1P-side x and a
    // 2P-side x), so a chart with a single section-line beat must emit TWO sprites — one per
    // authored destination. Upstream `LaneRenderer.java:412-416` mirrors this with a
    // `for (SkinImage line : skin.getLine())` loop over every registered marker image. Prior
    // to this fix `kind.find(...)` short-circuited to the FIRST prototype and painted it at
    // every beat, leaving the 2P-side markers invisible. User-reported symptom: "2P 側に
    // 小節線や BPM 変更線が表示されない" on DP charts.
    const layer = new BeatorajaMarkerLayer({
      group: [
        // 1P-side barline — authored at x=50.
        {
          id: 'section-line',
          dst: [{ x: 50, y: NOTES_JUDGE_Y_GDX, w: 300, h: 3, a: 255, r: 255, g: 255, b: 255 }],
        },
        // 2P-side barline — authored at x=600 (the right-hand DP playfield).
        {
          id: 'section-line',
          dst: [{ x: 600, y: NOTES_JUDGE_Y_GDX, w: 300, h: 3, a: 255, r: 255, g: 255, b: 255 }],
        },
      ],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });

    layer.update({
      context: contextAt(0),
      currentBeat: 0,
      judgementY: 850,
      laneTopY: 0,
      pixelsPerBeat: 100,
      markers: { group: [0], bpm: [], stop: [], time: [] },
    });

    // Both 1P (x=50) and 2P (x=600) lines must paint at the same scroll position.
    const sprites = layer.container.children as Sprite[];
    expect(sprites).toHaveLength(2);
    expect(sprites.map((sprite) => sprite.x - sprite.anchor.x * sprite.width)).toEqual([50, 600]);
    expect(shownBottoms(layer.container)).toEqual([LANE_BOTTOM_Y_PIXI - 12, LANE_BOTTOM_Y_PIXI - 12]);
  });
});

describe('BeatorajaMarkerLayer — a marker is a destination', () => {
  const canvasHeight = 1000;
  const markerOf = (fields: Record<string, unknown>, image: Partial<BeatorajaImageElement> = {}) => {
    const images = new Map(makeImages());
    images.set('section-line', { ...images.get('section-line')!, ...image });
    const layer = new BeatorajaMarkerLayer({
      group: [{ id: 'section-line', dst: [{ x: 0, y: 200, w: 500, h: 3 }], ...fields }],
      bpm: [],
      stop: [],
      time: [],
      images,
      textures: fakeTextureCache(),
      canvasHeight,
    });
    return (context: BeatorajaRenderContext, judgeTimingMs?: number): Sprite[] => {
      layer.update({
        context,
        ...(judgeTimingMs === undefined ? {} : { judgeTimingMs }),
        currentBeat: 0,
        judgementY: 800,
        laneTopY: 0,
        pixelsPerBeat: 100,
        markers: { group: [0], bpm: [], stop: [], time: [] },
      });
      return (layer.container.children as Sprite[]).filter((child) => child.visible);
    };
  };

  it('takes its colour and size from the keyframes at the time, past the `loop` too', () => {
    // mcendu_aerial authors its bar line invisible at 0 ms and shown from 250 ms on, `loop = 250`.
    const draw = markerOf({
      loop: 250,
      dst: [
        { time: 0, x: 0, y: 200, w: 500, h: 2, a: 0 },
        { time: 250, a: 255, r: 128, g: 64, b: 32 },
      ],
    });
    expect(draw(contextAt(0))).toEqual([]);
    const [shown] = draw(contextAt(5000));
    expect(shown).toMatchObject({ alpha: 1, tint: 0x804020 });
  });

  it('runs its keyframes from the start of the play, moved by the judge timing', () => {
    const draw = markerOf({
      loop: 250,
      dst: [
        { time: 0, x: 0, y: 200, w: 500, h: 2, a: 0 },
        { time: 250, a: 255 },
      ],
    });
    const alphaAt = (nowMs: number, timers: Readonly<Record<number, number>>, judgeTimingMs?: number) =>
      draw(contextAt(nowMs, {}, timers), judgeTimingMs)[0]?.alpha;
    // The play starts 3 s into the scene: the bar lines are still to fade in.
    expect(alphaAt(3000, { [TIMER_PLAY]: 3000 })).toBeUndefined();
    expect(alphaAt(3125, { [TIMER_PLAY]: 3000 })).toBeCloseTo(0.5, 1);
    expect(alphaAt(3125, { [TIMER_PLAY]: 3000 }, -75)).toBeCloseTo(0.2, 1);
    expect(alphaAt(3125, { [TIMER_PLAY]: 3000 }, 125)).toBe(1);
    // Before it, from the preview, and at a standstill without one.
    expect(alphaAt(1125, { [TIMER_PREVIEW]: 1000 })).toBeCloseTo(0.5, 1);
    expect(alphaAt(1125, {})).toBeUndefined();
  });

  it('waits for its first keyframe', () => {
    const draw = markerOf({ loop: 2000, dst: [{ time: 1800, x: 0, y: 200, w: 500, h: 3 }, { time: 2000 }] });
    expect(draw(contextAt(1000))).toEqual([]);
    expect(draw(contextAt(1900))).toHaveLength(1);
  });

  it('shows by its `op`, `draw` and timer, and blends as authored', () => {
    const draw = markerOf({ op: [900], timer: 40, blend: 2 });
    const started = { getTimerStart: (id: number) => (id === 40 ? 100 : id === TIMER_PLAY ? 0 : undefined) };
    expect(draw(contextAt(200, started))).toEqual([]);
    expect(draw(contextAt(200, { activeOps: new Set([900]) }))).toEqual([]);
    const [shown] = draw(contextAt(200, { ...started, activeOps: new Set([900]) }));
    expect(shown?.blendMode).toBe('add');
  });

  it("steps through its image's cells", () => {
    const draw = markerOf({}, { w: 40, h: 4, divx: 4, cycle: 400 });
    expect(draw(contextAt(0))[0]!.texture.frame).toMatchObject({ x: 0, width: 10 });
    expect(draw(contextAt(250))[0]!.texture.frame).toMatchObject({ x: 20, width: 10 });
  });
});

describe('BeatorajaMarkerLayer — beatoraja LaneRenderer window on a chart that scrolls', () => {
  const canvasHeight = 1000;
  const makeLayer = () =>
    new BeatorajaMarkerLayer({
      group: [{ id: 'section-line', dst: [{ x: 0, y: 200, w: 500, h: 3, a: 255, r: 255, g: 255, b: 255 }] }],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });
  const visibleYs = (layer: BeatorajaMarkerLayer): number[] => shownBottoms(layer.container);

  it('hides a bar line whose time has come and stops after the first timeline past the lane top', () => {
    const layer = makeLayer();
    // Lane from y=510 to the line at y=800: 2.9 beats at 100 px per beat, overrun at beat 4.9; the next timeline is
    // the bar line at beat 5, which draws in the band above the lane, and the walk stops there: beat 6, which a
    // negative scroll brings back into the lane, is not drawn.
    const window = resolveNoteDrawWindow({
      rules: 'beatoraja',
      currentBeat: 2,
      nowSeconds: 1,
      laneBeats: 2.9,
      timelineBeats: [1, 3, 5, 6],
      overscanBeats: 0,
      stageBottomY: canvasHeight,
    });
    layer.update({
      context: contextAt(0),
      currentBeat: 2,
      judgementY: 800,
      laneTopY: 510,
      pixelsPerBeat: 100,
      // Beat 1.8 lies just below the line but its time (0.9 s) has passed; beat 2 is on the line at 1 s.
      markers: { group: [1.8, 2, 3, 5, 6], bpm: [], stop: [], time: [] },
      distance: (beat) => (beat === 6 ? 1 : beat - 2),
      window,
      secondsAt: (beat) => beat / 2,
    });
    expect(visibleYs(layer)).toEqual([800, 700, 500]);
  });

  it('draws a bar line a negative scroll puts below the line while its time is ahead', () => {
    const layer = makeLayer();
    const window = resolveNoteDrawWindow({
      rules: 'beatoraja',
      currentBeat: 2,
      nowSeconds: 1,
      laneBeats: 3,
      overscanBeats: 0,
      stageBottomY: canvasHeight,
    });
    layer.update({
      context: contextAt(0),
      currentBeat: 2,
      judgementY: 800,
      laneTopY: 500,
      pixelsPerBeat: 100,
      markers: { group: [3], bpm: [], stop: [], time: [] },
      distance: () => -1.5,
      window,
      secondsAt: (beat) => beat / 2,
    });
    expect(visibleYs(layer)).toEqual([950]);
  });
});

describe('BeatorajaMarkerLayer — LR2 window on a chart that does not scroll', () => {
  const canvasHeight = 1000;
  const makeLayer = () =>
    new BeatorajaMarkerLayer({
      group: [{ id: 'section-line', dst: [{ x: 0, y: 200, w: 500, h: 3, a: 255, r: 255, g: 255, b: 255 }] }],
      bpm: [],
      stop: [],
      time: [],
      images: makeImages(),
      textures: fakeTextureCache(),
      canvasHeight,
    });
  const visibleYs = (layer: BeatorajaMarkerLayer): number[] => shownBottoms(layer.container);

  it('holds the bar line just crossed on the judgement line and drops the ones the playhead has passed', () => {
    const layer = makeLayer();
    const window = resolveNoteDrawWindow({
      rules: 'lr2',
      currentBeat: 2,
      nowSeconds: 1,
      laneBeats: 3,
      overscanBeats: 0,
    });
    layer.update({
      context: contextAt(0),
      currentBeat: 2,
      judgementY: 800,
      laneTopY: 500,
      pixelsPerBeat: 100,
      // Beat 1.995 was crossed within the last pixel: it stays, on the line rather than half a pixel below it. Beat 1.9
      // is gone (LR2 does not slide bar lines under the judgement line).
      markers: { group: [1.9, 1.995, 2, 3], bpm: [], stop: [], time: [] },
      window,
    });
    expect(visibleYs(layer)).toEqual([800, 800, 700]);
  });
  it('draws the same bar lines from a whole chart of them: those past the playhead and above the lead-in band are skipped', () => {
    const layer = makeLayer();
    const window = resolveNoteDrawWindow({
      rules: 'lr2',
      currentBeat: 400,
      nowSeconds: 200,
      laneBeats: 3,
      overscanBeats: 0,
    });
    // A bar line every half beat over 1,000 beats; the lane shows beats 400 to 403 plus the 24 px band above it.
    const group = Array.from({ length: 2001 }, (_, index) => index / 2);
    layer.update({
      context: contextAt(0),
      currentBeat: 400,
      judgementY: 800,
      laneTopY: 500,
      pixelsPerBeat: 100,
      markers: { group, bpm: [], stop: [], time: [] },
      window,
    });
    expect(visibleYs(layer)).toEqual([800, 750, 700, 650, 600, 550, 500]);
  });

  it('fades bar lines by Visual CONSTANT and drops the ones it hides', () => {
    const layer = makeLayer();
    const constant = resolveConstantVisibility({ enabled: true, durationMs: 500, fadeMs: 100 });
    layer.update({
      context: contextAt(0),
      currentBeat: 0,
      judgementY: 800,
      laneTopY: 500,
      pixelsPerBeat: 100,
      // At 1 beat per second: inside the duration, half way through the fade, and past it.
      markers: { group: [0.25, 0.55, 1], bpm: [], stop: [], time: [] },
      secondsAt: (beat) => beat,
      alphaAt: (seconds) => resolveConstantAlpha(seconds, 0, constant),
    });
    const shown = layer.container.children.filter((child) => child.visible);
    expect(shown.map(bottomOf)).toEqual([775, 745]);
    expect(shown[0]!.alpha).toBe(1);
    expect(shown[1]!.alpha).toBeCloseTo(0.5);
  });
});
