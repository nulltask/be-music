import { DUMMY_NOTE_ALPHA } from '../../shared/playfield/dummy-note.ts';
import { resolveConstantVisibility } from '@be-music/player-scene-model';
import { Sprite, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it, test } from 'vite-plus/test';
import {
  createLR2ConstantScrollMapper,
  listNotesInPlay,
  type ScrollDistanceMapperLike,
} from '@be-music/player-engine/display';
import { BEATORAJA_OP, normalizeBeatorajaNote, normalizeBeatorajaImages } from '@be-music/skin-beatoraja';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';
import { resolveBeatorajaScrollPlacement } from './scroll-placement.ts';
import {
  BeatorajaNoteLayer,
  beatorajaDisplayScrollBeat,
  beatorajaPixelsPerBeat,
  noteLeadInBeats,
  resolveBeatorajaNoteLane,
} from './notes.ts';

// Mirrors upstream `LaneRenderer.java:271-276`'s `rxhs = (hu - hl) * hispeed` divided by
// `getMeasureBeats(1.0) === 4` to convert "y-delta per measure" into "y-delta per beat".
// The previous implementation used a fixed 72 px/beat regardless of skin lane height; that
// produced a ~2.9× slower scroll on ModernChic (lane = 841 px → upstream's 210 px/beat
// vs our 72), which the user reported as the beatoraja path falling slower than the LR2
// path on the same chart at the same hispeed.
describe('beatorajaPixelsPerBeat (upstream `rxhs / 4` for the beatoraja note layer)', () => {
  it('returns laneHeight / 4 at hispeed=1 (= 1 measure visible per lane height)', () => {
    // ModernChic-shaped lane (841 px in skin coords): 1 measure = 4 beats spans 1 lane.
    expect(beatorajaPixelsPerBeat(841, 1)).toBeCloseTo(841 / 4, 6);
    // Default play5.json's 580-px lane authored at `y:140, h:580`: 580 / 4 = 145 px/beat.
    expect(beatorajaPixelsPerBeat(580, 1)).toBeCloseTo(145, 6);
  });

  it('scales linearly with hispeed', () => {
    expect(beatorajaPixelsPerBeat(800, 2)).toBeCloseTo(400, 6);
    expect(beatorajaPixelsPerBeat(800, 0.5)).toBeCloseTo(100, 6);
    // hispeed 4× → 4× the per-beat scroll → only 1 beat fits per lane height.
    expect(beatorajaPixelsPerBeat(800, 4)).toBeCloseTo(800, 6);
  });

  it('returns 0 for non-positive lane height (degenerate skin or pre-mount frames)', () => {
    expect(beatorajaPixelsPerBeat(0, 1)).toBe(0);
    expect(beatorajaPixelsPerBeat(-50, 1)).toBe(0);
  });

  it('returns 0 for non-positive hispeed (paused / clamped state)', () => {
    expect(beatorajaPixelsPerBeat(800, 0)).toBe(0);
    expect(beatorajaPixelsPerBeat(800, -1)).toBe(0);
  });

  it('returns 0 for non-finite inputs (NaN guard)', () => {
    expect(beatorajaPixelsPerBeat(Number.NaN, 1)).toBe(0);
    expect(beatorajaPixelsPerBeat(800, Number.NaN)).toBe(0);
    expect(beatorajaPixelsPerBeat(Number.POSITIVE_INFINITY, 1)).not.toBeNaN();
  });
});

// The display layers (note + marker) scroll from the engine's mirrored `displayBeat` once an LR2 negative-BPM
// reversal (issue #134) is past; before that the field is unset and the true `currentBeat` drives the scroll.
describe('beatorajaDisplayScrollBeat (LR2 negative-BPM reversal display clock)', () => {
  it('returns currentBeat while no reversal mirror is armed', () => {
    expect(beatorajaDisplayScrollBeat({ currentBeat: 12.5 })).toBe(12.5);
    expect(beatorajaDisplayScrollBeat({ currentBeat: 12.5, displayBeat: undefined })).toBe(12.5);
  });

  it('returns the mirrored displayBeat once the engine publishes it (scrolling backwards past the reversal)', () => {
    // Past the reversal the engine mirrors the clock — displayBeat runs BEHIND currentBeat and shrinks each
    // frame while currentBeat keeps advancing; the display consumer must follow the mirror, not the true clock.
    expect(beatorajaDisplayScrollBeat({ currentBeat: 20, displayBeat: 12 })).toBe(12);
    expect(beatorajaDisplayScrollBeat({ currentBeat: 21, displayBeat: 11 })).toBe(11);
    // A mirrored beat of 0 is a valid position (back at the chart head) — `??` must not treat it as unset.
    expect(beatorajaDisplayScrollBeat({ currentBeat: 32, displayBeat: 0 })).toBe(0);
  });
});

describe('noteLeadInBeats (how far above the lane top the note walk goes under LR2 rules)', () => {
  /** The last beat walked on a lane that ends 10 beats up. */
  const lastBeat = (
    noteDrawRules: 'lr2' | 'beatoraja',
    pixelsPerBeat: number,
    scrollMapper?: ScrollDistanceMapperLike,
  ) =>
    resolveBeatorajaScrollPlacement({
      scrollMapper,
      noteDrawRules,
      timelineBeats: undefined,
      currentBeat: 0,
      nowSeconds: 0,
      laneBeats: 10,
      overscanBeats: noteLeadInBeats(pixelsPerBeat),
      stageBottomY: 720,
    }).window.lastBeat;

  it('stops one pixel past the lead-in band above the lane top', () => {
    // 100 px per beat: the 24 px band and one more pixel are 0.25 beats past the window's last beat.
    expect(lastBeat('lr2', 100)).toBeCloseTo(10.25, 10);
  });

  it('measures the band by the distance the lanes scroll, under HS-FIX CONSTANT too', () => {
    // At 300 BPM a beat is half a beat of a 150-BPM lane, so twice as many fit it and the band.
    const constant = createLR2ConstantScrollMapper([{ beat: 0, bpm: 300 }], 300);
    expect(lastBeat('lr2', 100, constant)).toBeCloseTo(20.5, 10);
  });

  it('does not reach past the window of beatoraja rules, which end at their own', () => {
    expect(lastBeat('beatoraja', 100)).toBe(10);
  });

  it('does not stop when notes do not scroll (no speed, or a NaN one)', () => {
    expect(lastBeat('lr2', 0)).toBeGreaterThan(1e9);
    expect(lastBeat('lr2', Number.NaN)).toBeGreaterThan(1e9);
  });
});

describe('resolveBeatorajaNoteLane', () => {
  it('maps the 24 keys onto skin lanes 0..23 and the wheel up / down onto 24 / 25', () => {
    expect(resolveBeatorajaNoteLane('11', '24')).toBe(0);
    expect(resolveBeatorajaNoteLane('1O', '24')).toBe(23);
    expect(resolveBeatorajaNoteLane('1P', '24')).toBe(24);
    expect(resolveBeatorajaNoteLane('1Q', '24')).toBe(25);
    expect(resolveBeatorajaNoteLane('1R', '24')).toBeUndefined();
  });

  it('puts the 48 KEY 2P side after the 1P wheel, its wheel on 50 / 51', () => {
    expect(resolveBeatorajaNoteLane('1Q', '48')).toBe(25);
    expect(resolveBeatorajaNoteLane('21', '48')).toBe(26);
    expect(resolveBeatorajaNoteLane('2O', '48')).toBe(49);
    expect(resolveBeatorajaNoteLane('2P', '48')).toBe(50);
    expect(resolveBeatorajaNoteLane('2Q', '48')).toBe(51);
  });

  it('keeps the That-Which-Must-Not-Be-Named scratch after the keys of its side', () => {
    expect(resolveBeatorajaNoteLane('11', '7')).toBe(0);
    expect(resolveBeatorajaNoteLane('16', '7')).toBe(7);
    expect(resolveBeatorajaNoteLane('21', '14')).toBe(8);
    expect(resolveBeatorajaNoteLane('26', '14')).toBe(15);
    expect(resolveBeatorajaNoteLane('16', '10')).toBe(5);
    expect(resolveBeatorajaNoteLane('25', '9')).toBe(8);
  });
});

describe('BeatorajaNoteLayer lane geometry under a mutated activeOps Set', () => {
  const textures: BeatorajaTextureCache = {
    get: () => undefined,
    values: () => [][Symbol.iterator](),
    pathOf: () => undefined,
  };
  // A lift-gated layout ahead of the default one: with `LIFT1_ON` lit the lane sits 100 px higher (libGDX Y-UP).
  const noteSection = normalizeBeatorajaNote({
    dst: [
      { if: [BEATORAJA_OP.LIFT1_ON], values: [{ x: 0, y: 300, w: 50, h: 500 }] },
      { if: [], values: [{ x: 0, y: 200, w: 50, h: 500 }] },
    ],
  });

  it('raises the note judgement line while keeping its spawn edge fixed and restores the authored lane', () => {
    const layer = new BeatorajaNoteLayer({
      noteSection,
      variant: '7',
      images: new Map(),
      textures,
      canvasHeight: 1000,
    });
    const ops = new Set<number>();
    layer.setLift(0.25);
    expect(layer.getLaneBounds(ops)).toEqual({ topY: 300, bottomY: 675 });
    expect(layer.getLaneBounds(ops, false)).toEqual({ topY: 300, bottomY: 800 });
    ops.add(BEATORAJA_OP.LIFT1_ON);
    expect(layer.getLaneBounds(ops)).toEqual({ topY: 200, bottomY: 575 });
    layer.setLift(0);
    expect(layer.getLaneBounds(ops)).toEqual({ topY: 200, bottomY: 700 });
    layer.setLift(1);
    expect(layer.getLaneBounds(ops)).toEqual({ topY: 200, bottomY: 200 });
    layer.setLift(Number.NaN);
    expect(layer.getLaneBounds(ops)).toEqual({ topY: 200, bottomY: 700 });
    layer.dispose();
  });

  it('switches lane bounds when a gating op toggles on the same Set, and back again', () => {
    const layer = new BeatorajaNoteLayer({
      noteSection,
      variant: '7',
      images: new Map(),
      textures,
      canvasHeight: 1000,
    });
    const activeOps = new Set<number>();
    expect(layer.getLaneBounds(activeOps)).toEqual({ topY: 300, bottomY: 800 });
    activeOps.add(BEATORAJA_OP.LIFT1_ON);
    expect(layer.getLaneBounds(activeOps)).toEqual({ topY: 200, bottomY: 700 });
    // An op the note dst does not gate on leaves the geometry alone.
    activeOps.add(BEATORAJA_OP.LANECOVER1_ON);
    expect(layer.getLaneBounds(activeOps)).toEqual({ topY: 200, bottomY: 700 });
    activeOps.delete(BEATORAJA_OP.LIFT1_ON);
    expect(layer.getLaneBounds(activeOps)).toEqual({ topY: 300, bottomY: 800 });
    layer.dispose();
  });
});

describe('BeatorajaNoteLayer landmines', () => {
  it('draws engine landmineNotes even when the next regular note is outside the lane', () => {
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({ dst: [{ values: [{ x: 0, y: 200, w: 50, h: 600 }] }] }),
      variant: '7',
      images: new Map(),
      textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    const mine = { channel: '11', beat: 1, seconds: 0.5, judged: false, mine: true };
    const frame = {
      notes: [{ channel: '11', beat: 100, seconds: 50, judged: false }],
      landmineNotes: [mine],
      currentBeat: 0,
      currentSeconds: 0,
    };
    layer.update(frame, 1, new Set());
    const noteLayer = layer.container.children[3]!;
    expect(noteLayer.children.filter((child) => child.visible)).toHaveLength(1);
    expect(noteLayer.children[0]!.getBounds().minY).toBe(644);
    mine.judged = true;
    layer.update({ ...frame, currentBeat: 2, currentSeconds: 1 }, 1, new Set());
    expect(noteLayer.children.filter((child) => child.visible)).toHaveLength(0);
    layer.update(frame, 1, new Set());
    expect(noteLayer.children.filter((child) => child.visible)).toHaveLength(1);
    layer.dispose();
  });
});

describe('BeatorajaNoteLayer mine sprites', () => {
  it.each([
    ['7', '11', 0],
    ['7', '16', 7],
    ['14', '21', 8],
    ['14', '26', 15],
    ['9', '25', 8],
    ['24', '1P', 24],
    ['48', '2Q', 51],
  ] as const)('uses the mine image on variant %s channel %s', (variant, channel, lane) => {
    const texture = new Texture({
      source: new TextureSource({ resource: new Uint8Array(16 * 16 * 4), width: 16, height: 16 }),
    });
    const images = normalizeBeatorajaImages([{ id: 'mine', src: 0, x: 0, y: 0, w: 16, h: 8 }]);
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({
        mine: Array(52).fill('mine'),
        dst: Array.from({ length: 52 }, (_, i) => ({ x: i * 30, y: 200, w: 30, h: 600 })),
      }),
      variant,
      images: new Map(images.map((image) => [image.id, image])),
      textures: { get: () => texture, values: () => [texture][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    const mine = { channel, beat: 1, seconds: 0.5, judged: false, mine: true };
    const frame = {
      notes: [],
      landmineNotes: [mine],
      invisibleNotes: [{ ...mine, mine: false, invisible: true }],
      currentBeat: 0,
      currentSeconds: 0,
    };
    layer.update(frame, 1, new Set());
    const sprite = layer.container.children[3]!.children[0] as Sprite;
    expect(sprite).toBeInstanceOf(Sprite);
    expect(sprite.visible).toBe(true);
    expect(sprite.x).toBe(lane * 30);
    expect(sprite.y).toBe(642);
    expect(sprite.texture.frame.height).toBe(8);
    const marker = layer.container.children[0]!;
    expect(marker.visible).toBe(false);
    layer.update(frame, 1, new Set(), undefined, true);
    expect(marker.visible).toBe(true);
    expect(marker.getBounds()).toMatchObject({ minX: lane * 30 + 2, minY: 646, maxX: lane * 30 + 28, maxY: 650 });
    layer.update(
      { ...frame, landmineNotes: [], notes: [{ channel, beat: 100, seconds: 50, judged: false }] },
      1,
      new Set(),
    );
    expect(sprite.visible).toBe(false);
    layer.dispose();
    texture.destroy(true);
  });
});

describe('BeatorajaNoteLayer invisible objects', () => {
  it('shows green inspection markers only while enabled and removes passed objects', () => {
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({ dst: [{ x: 0, y: 200, w: 50, h: 600 }] }),
      variant: '7',
      images: new Map(),
      textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    const frame = {
      notes: [],
      landmineNotes: [],
      invisibleNotes: [{ channel: '11', beat: 1, seconds: 0.5, judged: true, invisible: true }],
      currentBeat: 0,
      currentSeconds: 0,
    };
    layer.update(frame, 1, new Set());
    expect(layer.container.getBounds().width).toBe(0);
    layer.update(frame, 1, new Set(), undefined, true);
    const marker = layer.container.children.find((child) => child.label === 'invisible-notes');
    expect(marker?.visible).toBe(true);
    expect(marker!.getBounds()).toMatchObject({ minX: 2, minY: 646, maxX: 48, maxY: 650 });
    layer.update(frame, 1, new Set(), undefined, false);
    expect(marker!.visible).toBe(false);
    layer.update(frame, 1, new Set(), undefined, true);
    expect(marker!.visible).toBe(true);
    layer.update({ ...frame, currentBeat: 2, currentSeconds: 1 }, 1, new Set(), undefined, true);
    expect(marker!.visible).toBe(false);
    layer.update(frame, 1, new Set(), undefined, true);
    expect(marker!.visible).toBe(true);
    // Nor does a note of a `#CONDITIONAL` branch that is not in play.
    const { invisibleNotes } = listNotesInPlay({
      scorableNotes: [],
      notes: [],
      renderNotes: [],
      renderLandmineNotes: [],
      renderInvisibleNotes: [
        {
          ...frame.invisibleNotes[0]!,
          invisible: true,
          event: { measure: 0, position: [1, 4], channel: '31', value: '01' },
          conditionalHidden: true,
        },
      ],
    });
    layer.update({ ...frame, invisibleNotes }, 1, new Set(), undefined, true);
    expect(marker!.visible).toBe(false);
    // Invalid channels never create inspection markers.
    layer.update(
      { ...frame, invisibleNotes: [{ ...frame.invisibleNotes[0]!, channel: 'ZZ' }] },
      1,
      new Set(),
      undefined,
      true,
    );
    expect(marker!.visible).toBe(false);
    layer.dispose();
  });
});

it('uses the active authored lane block and coordinate flip for display-area information', () => {
  const layer = new BeatorajaNoteLayer({
    noteSection: normalizeBeatorajaNote({
      dst: Array.from({ length: 16 }, (_, index) => ({ x: index * 30, y: 200, w: 30, h: 600 })),
    }),
    variant: '14',
    images: new Map(),
    textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
    canvasHeight: 1000,
  });
  expect(layer.getDisplayAreaLanes(new Set(), ['11', '16', '21', '26'])).toEqual([
    { side: '1P', x: 0, w: 30, top: 200, bottom: 800 },
    { side: '1P', x: 210, w: 30, top: 200, bottom: 800 },
    { side: '2P', x: 240, w: 30, top: 200, bottom: 800 },
    { side: '2P', x: 450, w: 30, top: 200, bottom: 800 },
  ]);
  layer.dispose();
});

it('draws KaleidBeat dummies faint: a note, a long note and a mine', () => {
  const layer = new BeatorajaNoteLayer({
    noteSection: normalizeBeatorajaNote({
      dst: Array.from({ length: 8 }, (_, i) => ({ x: i * 50, y: 200, w: 50, h: 600 })),
    }),
    variant: '7',
    images: new Map(),
    textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
    canvasHeight: 1000,
  });
  const frame = {
    notes: [
      { channel: '11', beat: 0.25, seconds: 0.25, judged: false },
      { channel: '12', beat: 0.5, seconds: 0.5, judged: false, dummy: true },
      { channel: '13', beat: 0.75, seconds: 0.75, endBeat: 1, judged: false, longNoteMode: 1 as const, dummy: true },
    ],
    landmineNotes: [{ channel: '14', beat: 1, seconds: 1, judged: false, mine: true, dummy: true }],
    currentBeat: 0,
    currentSeconds: 0,
  };
  layer.update(frame, 1, new Set(), undefined, false, resolveConstantVisibility());
  const shown = layer.container.children[3]!.children.filter((child) => child.visible);
  expect(shown.map((child) => child.alpha)).toEqual([1, DUMMY_NOTE_ALPHA, DUMMY_NOTE_ALPHA, DUMMY_NOTE_ALPHA]);
  layer.dispose();
});

describe('BeatorajaNoteLayer Visual CONSTANT', () => {
  it('shows notes, long notes and mines only near their time, faded by the CONSTANT fade', () => {
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({
        dst: Array.from({ length: 8 }, (_, i) => ({ x: i * 50, y: 200, w: 50, h: 600 })),
      }),
      variant: '7',
      images: new Map(),
      textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    // At 1 beat per second: a note inside the duration, one half way through the fade, and a mine past it.
    const frame = {
      notes: [
        { channel: '11', beat: 0.25, seconds: 0.25, judged: false },
        { channel: '12', beat: 0.55, seconds: 0.55, judged: false },
      ],
      landmineNotes: [{ channel: '13', beat: 1, seconds: 1, judged: false, mine: true }],
      currentBeat: 0,
      currentSeconds: 0,
    };
    const constant = resolveConstantVisibility({ enabled: true, durationMs: 500, fadeMs: 100 });
    layer.update(frame, 1, new Set(), undefined, false, constant);
    const shown = layer.container.children[3]!.children.filter((child) => child.visible);
    expect(shown.map((child) => child.alpha)).toEqual([1, expect.closeTo(0.5)]);
    // Off, every note draws opaque again.
    layer.update(frame, 1, new Set(), undefined, false, resolveConstantVisibility());
    const all = layer.container.children[3]!.children.filter((child) => child.visible);
    expect(all.map((child) => child.alpha)).toEqual([1, 1, 1]);
    layer.dispose();
  });

  it('cuts a long note at the note duration, without its end cap, and draws none whose head is still past it', () => {
    const texture = new Texture({
      source: new TextureSource({ resource: new Uint8Array(16 * 16 * 4), width: 16, height: 16 }),
    });
    const images = normalizeBeatorajaImages([{ id: 'n', src: 0, x: 0, y: 0, w: 16, h: 8 }]);
    const lanes = Array(8).fill('n');
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({
        note: lanes,
        lnstart: lanes,
        lnend: lanes,
        lnbody: lanes,
        lnactive: lanes,
        dst: Array.from({ length: 8 }, (_, i) => ({ x: i * 50, y: 200, w: 50, h: 600 })),
      }),
      variant: '7',
      images: new Map(images.map((image) => [image.id, image])),
      textures: { get: () => texture, values: () => [texture][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    // The lane shows 4 beats in 600 px above y 800, at 1 beat per second.
    const longNote = (channel: string, beat: number, endBeat: number) => ({
      channel,
      beat,
      seconds: beat,
      endBeat,
      judged: false,
      longNoteMode: 2 as const,
    });
    const draw = (notes: ReturnType<typeof longNote>[], fadeMs: number) => {
      const constant = resolveConstantVisibility({ enabled: true, durationMs: 2000, fadeMs });
      layer.update(
        { notes, currentBeat: 0, currentSeconds: 0 },
        1,
        new Set(),
        undefined,
        false,
        constant,
        undefined,
        false,
        undefined,
        { beatAtSeconds: (seconds) => seconds },
      );
      const [, , bodies, caps] = layer.container.children;
      return {
        bodyTops: bodies!.children.filter((child) => child.visible).map((child) => child.y),
        caps: caps!.children.filter((child) => child.visible).length,
      };
    };
    // Its end inside the duration: the whole note, both caps.
    expect(draw([longNote('11', 1, 2)], 0)).toEqual({ bodyTops: [500], caps: 2 });
    // Its end past it: cut 2 beats up, with the head's cap alone, whatever the fade.
    expect(draw([longNote('11', 1, 3)], 0)).toEqual({ bodyTops: [500], caps: 1 });
    expect(draw([longNote('11', 1, 3)], 500)).toEqual({ bodyTops: [500], caps: 1 });
    // The head inside the fade, but past the duration.
    expect(draw([longNote('11', 2.1, 3)], 500)).toEqual({ bodyTops: [], caps: 0 });
    layer.dispose();
  });
});

it.each(['freeZone', 'judgedZone'] as const)(
  'draws a %s note as a band on the scratch lane, not as a long note',
  (kind) => {
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({
        dst: Array.from({ length: 8 }, (_, i) => ({ x: i * 50, y: 200, w: 50, h: 600 })),
      }),
      variant: '7',
      images: new Map(),
      textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    const zone = { channel: '17', beat: 0.25, seconds: 0.25, endBeat: 0.5, judged: false, [kind]: true as const };
    const scratch = { channel: '16', beat: 0.25, seconds: 0.25, judged: false };
    layer.update({ notes: [zone, scratch], currentBeat: 0, currentSeconds: 0 }, 1, new Set());
    const [, zoneLayer, bodyLayer, noteLayer] = layer.container.children;
    // The band spans the scratch lane's width, where the scratch note is drawn.
    const tap = noteLayer!.children.filter((child) => child.visible);
    expect(tap).toHaveLength(1);
    expect(zoneLayer!.getBounds().minX).toBeCloseTo(tap[0]!.getBounds().minX);
    expect(zoneLayer!.getBounds().width).toBeCloseTo(50);
    // No long-note body is drawn for it.
    expect(bodyLayer!.children.filter((child) => child.visible)).toHaveLength(0);
    layer.dispose();
  },
);

it.each([8, 36, 70])(
  'draws every key of a generic %s-key chart, including the last key, inside the borrowed area',
  (count) => {
    const codes = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const channels = Array.from({ length: count }, (_, index) => `${index < 35 ? '1' : '2'}${codes[index % 35]}`);
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({ dst: [{ values: [{ x: 20, y: 200, w: 160, h: 600 }] }] }),
      variant: `generic-${count}`,
      images: new Map(),
      textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
    });
    const ops = new Set<number>();
    const areas = layer.getDisplayAreaLanes(ops, channels);
    expect(areas).toHaveLength(count);
    expect(areas.every((lane) => lane.side === '1P')).toBe(true);
    layer.update(
      {
        notes: channels.map((channel) => ({ channel, beat: 1, seconds: 0.5, judged: false })),
        currentBeat: 0,
        currentSeconds: 0,
      },
      1,
      ops,
    );
    const visible = layer.container.children[3]!.children.filter((child) => child.visible);
    expect(visible).toHaveLength(count);
    expect(visible.at(-1)!.getBounds().maxX).toBeCloseTo(180);
    expect(visible.at(-1)!.getBounds().minX).toBeCloseTo(180 - 160 / count);
    layer.dispose();
  },
);

it.each(['17', '26'])('maps pedal %s separately from the scratch', (channel) => {
  for (const type of [19, 4]) {
    expect(
      ['11', '12', '13', '14', '15', '18', '19', channel, '16'].map((id) =>
        resolveBeatorajaNoteLane(id, '7', { channel, type }),
      ),
    ).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  }
  expect(resolveBeatorajaNoteLane(channel, '7', { channel, type: 2 })).toBe(15);
  expect(resolveBeatorajaNoteLane(channel, '7', { channel, type: 3 })).toBe(11);
});

describe('BeatorajaNoteLayer note boxes and falling notes', () => {
  function createLayer(section: Record<string, unknown>, offsetIds?: readonly number[], offsetCenter?: number) {
    const texture = new Texture({
      source: new TextureSource({ resource: new Uint8Array(16 * 16 * 4), width: 16, height: 16 }),
    });
    const images = normalizeBeatorajaImages([{ id: 'n', src: 0, x: 0, y: 0, w: 16, h: 8 }]);
    const layer = new BeatorajaNoteLayer({
      noteSection: normalizeBeatorajaNote({
        note: Array(9).fill('n'),
        dst: Array.from({ length: 9 }, (_, i) => ({ x: i * 40, y: 200, w: 40, h: 600 })),
        ...section,
      }),
      variant: '9',
      images: new Map(images.map((image) => [image.id, image])),
      textures: { get: () => texture, values: () => [texture][Symbol.iterator](), pathOf: () => undefined },
      canvasHeight: 1000,
      ...(offsetIds !== undefined ? { offsetIds } : {}),
      ...(offsetCenter !== undefined ? { offsetCenter } : {}),
    });
    const shown = () =>
      (layer.container.children[3]!.children as Sprite[])
        .filter((sprite) => sprite.visible)
        .map(({ x, y, width, height }) => ({ x, y, width, height }));
    return { layer, shown };
  }

  const context = (nowMs: number, offset = { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 }) =>
    ({ nowMs, activeOps: new Set(), timerStartedAt: () => undefined, resolveOffset: () => offset }) as never;
  const update = (
    layer: BeatorajaNoteLayer,
    frame: Parameters<BeatorajaNoteLayer['update']>[0],
    state: Parameters<BeatorajaNoteLayer['update']>[9],
  ) => layer.update(frame, 1, new Set(), undefined, false, undefined, undefined, false, undefined, state);
  const note = { channel: '11', beat: 1, seconds: 0.5, judged: false };

  it('moves and sizes the notes by the offsets of the notes destination', () => {
    const { layer, shown } = createLayer({}, [30]);
    const frame = { notes: [note], currentBeat: 0, currentSeconds: 0 };
    update(layer, frame, { context: context(0, { x: 2, y: 10, w: 4, h: 6, r: 0, a: 0 }) });
    expect(shown()).toEqual([{ x: 2, y: 650 - 10 - 14, width: 44, height: 14 }]);
    layer.dispose();
  });

  it('keeps the point offsetcenter names in place, and beats the note around its own middle', () => {
    const offset = { x: 2, y: 10, w: 4, h: 6, r: 0, a: 0 };
    const frame = { notes: [note], currentBeat: 0, currentSeconds: 0 };
    // 5 is the middle: half the added size goes to each side. The place is y 650, the offset 10 up.
    const { layer, shown } = createLayer({ expansionrate: [150, 200] }, [30], 5);
    update(layer, frame, { context: context(1000, offset), barLines: [0] });
    expect(shown()).toEqual([{ x: 0, y: 643 - 14, width: 44, height: 14 }]);
    update(layer, frame, { context: context(1009, offset), barLines: [0] });
    expect(shown()).toEqual([{ x: -11, y: 650 - 28, width: 66, height: 28 }]);
    layer.dispose();
    // 9 is the top right corner.
    const corner = createLayer({}, [30], 9);
    update(corner.layer, frame, { context: context(0, offset) });
    expect(corner.shown()).toEqual([{ x: -2, y: 646 - 14, width: 44, height: 14 }]);
    corner.layer.dispose();
  });

  it('moves a falling note by the offsets only under an offsetcenter', () => {
    const missed = { ...note, judged: true };
    const fallen = (offsetCenter?: number) => {
      const { layer, shown } = createLayer({ dst2: 0 }, [30], offsetCenter);
      update(
        layer,
        { notes: [missed], currentBeat: 1.4, currentSeconds: 0.7 },
        {
          context: context(0, { x: 2, y: 10, w: 4, h: 6, r: 0, a: 0 }),
          judgments: [{ judge: 'POOR', channel: '11', seconds: 0.7, deltaMs: 200 }],
          fallAfterMs: 200,
          beatAtSeconds: (seconds: number) => seconds * 2,
        },
      );
      const boxes = shown();
      layer.dispose();
      return boxes;
    };
    expect(fallen()).toEqual([{ x: 0, y: 792, width: 40, height: 8 }]);
    expect(fallen(1)).toEqual([{ x: 2, y: 790 - 14, width: 44, height: 14 }]);
  });

  it('beats the notes on each quarter note under note.expansionrate', () => {
    const { layer, shown } = createLayer({ expansionrate: [150, 200] });
    const frame = { notes: [note], currentBeat: 0, currentSeconds: 0 };
    update(layer, frame, { context: context(1000), barLines: [0] });
    expect(shown()).toEqual([{ x: 0, y: 642, width: 40, height: 8 }]);
    update(layer, frame, { context: context(1009), barLines: [0] });
    expect(shown()).toEqual([{ x: -10, y: 638, width: 60, height: 16 }]);
    layer.dispose();
  });

  it('lets a missed note fall below the line until note.dst2, and drops a hit one at once', () => {
    const { layer, shown } = createLayer({ dst2: 0 });
    const hit = { ...note, judged: true };
    const missed = { ...note, channel: '12', judged: true };
    const state = {
      context: context(0),
      judgments: [
        { judge: 'GREAT', channel: '11', seconds: 0.5, deltaMs: 0 },
        { judge: 'POOR', channel: '12', seconds: 0.7, deltaMs: 200 },
      ] as const,
      fallAfterMs: 200,
      beatAtSeconds: (seconds: number) => seconds * 2,
    };
    const at = (seconds: number) =>
      update(layer, { notes: [hit, missed], currentBeat: seconds * 2, currentSeconds: seconds }, state);
    // On the line (y 800) until 200 ms after its time, then 150 px a beat.
    at(0.7);
    expect(shown()).toEqual([{ x: 40, y: 792, width: 40, height: 8 }]);
    at(1.2);
    expect(shown()).toEqual([{ x: 40, y: 942, width: 40, height: 8 }]);
    at(2);
    expect(shown()).toEqual([]);
    layer.dispose();
  });
});

test('a note that went before an LR2 negative-BPM reversal does not come back as the lane scrolls back', () => {
  const layer = new BeatorajaNoteLayer({
    noteSection: normalizeBeatorajaNote({ dst: [{ values: [{ x: 0, y: 200, w: 50, h: 600 }] }] }),
    variant: '7',
    images: new Map(),
    textures: { get: () => undefined, values: () => [][Symbol.iterator](), pathOf: () => undefined },
    canvasHeight: 1000,
  });
  const notes = [
    { channel: '11', beat: 2, seconds: 1, judged: true },
    { channel: '11', beat: 5, seconds: 2.5, judged: false },
  ];
  // The engine arms the reversal as the play passes it: which one that is can depend on a `#CONDITIONAL` branch.
  const reversalActivation = { beat: 4, seconds: 2 };
  const drawn = (frame: { currentBeat: number; currentSeconds: number; displayBeat?: number }) => {
    const armed = frame.displayBeat === undefined ? {} : { reversalActivation };
    layer.update({ notes, ...frame, ...armed }, 1, new Set());
    return layer.container.children[3]!.children.filter((child) => child.visible).length;
  };
  expect(drawn({ currentBeat: 1, currentSeconds: 0.5 })).toBe(2);
  expect(drawn({ currentBeat: 3, currentSeconds: 1.5 })).toBe(1);
  expect(drawn({ currentBeat: 7, currentSeconds: 3.5, displayBeat: 1 })).toBe(1);
  // Played again from the start, it is there.
  expect(drawn({ currentBeat: 1, currentSeconds: 0.5 })).toBe(2);
  layer.dispose();
});
