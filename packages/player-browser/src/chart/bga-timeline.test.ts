import type { TimingResolver } from '@be-music/chart-model';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, it } from 'vite-plus/test';
import {
  clipBGACuesToWindow,
  buildBGATimeline,
  buildSkinBGAFrame,
  chartVideoFileCue,
  collectBGATextureLoadKeys,
  isMissLayerShown,
  isVideoExtension,
  pickActiveBGACue,
  pickActiveBGAKey,
  placeChartVideo,
  resolveBGAImageRect,
  resolveBGAStacks,
  resolveOverflowBGAImageRect,
  resolveNonstopBGAAlpha,
  splitNonstopBGATimeline,
  toBrowserBGATimeline,
} from './bga-timeline.ts';

const resolver = {
  eventToSeconds: (event) => event.measure * 10 + event.position[0] / event.position[1],
  beatToSeconds: (beat) => beat * 2,
} satisfies Pick<TimingResolver, 'eventToSeconds' | 'beatToSeconds'> as TimingResolver;

describe('buildBGATimeline', () => {
  it('collects BMS base, layer, layer2, and poor cues in time order', () => {
    const chart = createEmptyJSON('bms');
    chart.events = [
      { measure: 2, position: [0, 1], channel: '04', value: '02' },
      { measure: 0, position: [0, 1], channel: '04', value: '01' },
      { measure: 1, position: [0, 1], channel: '07', value: 'AA' },
      { measure: 1, position: [1, 2], channel: '0A', value: 'BB' },
      { measure: 3, position: [0, 1], channel: '06', value: 'CC' },
      { measure: 4, position: [0, 1], channel: '11', value: 'DD' },
    ];

    const timeline = buildBGATimeline(chart, resolver);

    expect(timeline.base.map((cue) => cue.bmpKey)).toEqual(['01', '02']);
    expect(timeline.base.map((cue) => cue.seconds)).toEqual([0, 20]);
    expect(timeline.layer.map((cue) => cue.bmpKey)).toEqual(['AA']);
    expect(timeline.layer2.map((cue) => cue.bmpKey)).toEqual(['BB']);
    expect(timeline.poor.map((cue) => cue.bmpKey)).toEqual(['CC']);
  });

  it('treats 00 as a clear cue', () => {
    const chart = createEmptyJSON('bms');
    chart.events = [{ measure: 0, position: [0, 1], channel: '04', value: '00' }];

    expect(buildBGATimeline(chart, resolver).base).toEqual([{ seconds: 0, bmpKey: undefined }]);
  });

  it('collects bmson BGA events using header ids and pulse resolution', () => {
    const chart: BeMusicJSON = createEmptyJSON('bmson');
    chart.bmson.info = { ...chart.bmson.info, resolution: 240 };
    chart.bmson.bga.header = [{ id: 1, name: 'intro.png' }];
    chart.bmson.bga.events = [
      { y: 240, id: 1 },
      { y: 480, id: 0 },
    ];
    chart.bmson.bga.layerEvents = [{ y: 120, id: 1 }];
    chart.bmson.bga.poorEvents = [{ y: 360, id: 1 }];

    const timeline = buildBGATimeline(chart, resolver);

    expect(timeline.base).toEqual([
      { seconds: 2, bmpKey: 'intro.png' },
      { seconds: 4, bmpKey: undefined },
    ]);
    expect(timeline.layer).toEqual([{ seconds: 1, bmpKey: 'intro.png' }]);
    expect(timeline.poor).toEqual([{ seconds: 3, bmpKey: 'intro.png' }]);
  });
});

describe('BGA cue helpers', () => {
  const cues = [
    { seconds: 1, bmpKey: 'a' },
    { seconds: 3, bmpKey: 'b' },
    { seconds: 5, bmpKey: undefined },
  ];

  it('picks the last cue at or before the requested time', () => {
    expect(pickActiveBGACue(cues, 0.5)).toBeUndefined();
    expect(pickActiveBGAKey(cues, 1)).toBe('a');
    expect(pickActiveBGAKey(cues, 4)).toBe('b');
    expect(pickActiveBGAKey(cues, 6)).toBeUndefined();
  });
});

describe('collectBGATextureLoadKeys', () => {
  it('includes source BMPs for referenced #BGA sub-region aliases', () => {
    const chart = createEmptyJSON('bms');
    chart.bms.bga = {
      '01': '10 0 0 64 64 0 0',
      '02': '20 0 0 64 64 0 0',
      '03': '30 0 0 64 64 0 0',
    };
    const keys = collectBGATextureLoadKeys(
      chart,
      {
        base: [{ seconds: 0, bmpKey: '01' }],
        layer: [{ seconds: 1, bmpKey: '02' }],
        poor: [{ seconds: 2, bmpKey: '04' }],
      },
      '00',
    );

    expect([...keys.base].sort()).toEqual(['00', '01', '04', '10']);
    expect([...keys.layer].sort()).toEqual(['02', '20']);
  });

  it('normalizes base-62 #BGA slots before matching timeline keys', () => {
    const chart = createEmptyJSON('bms');
    chart.bms.base = 62;
    chart.bms.bga = {
      a: 'Zz 0 0 64 64 0 0',
    };
    const keys = collectBGATextureLoadKeys(
      chart,
      {
        base: [{ seconds: 0, bmpKey: '0a' }],
        layer: [],
        poor: [],
      },
      undefined,
    );

    expect([...keys.base].sort()).toEqual(['0a', 'Zz']);
  });
});

describe('isVideoExtension', () => {
  it('recognizes browser/video BGA extensions case-insensitively', () => {
    expect(isVideoExtension('movie.MPG')).toBe(true);
    expect(isVideoExtension('movie.webm')).toBe(true);
    expect(isVideoExtension('movie.m1v')).toBe(true);
    expect(isVideoExtension('movie.M2V')).toBe(true);
    expect(isVideoExtension('image.png')).toBe(false);
  });
});

describe('buildSkinBGAFrame', () => {
  it('passes sub-region origins with the corresponding active images', () => {
    const frame = buildSkinBGAFrame(
      { base: 'base', layer: 'crop', layer2: 'other', poor: undefined },
      (key) => key,
      new Map([
        ['crop', { x: 32, y: 48 }],
        ['other', { x: 96, y: 96 }],
      ]),
    );
    expect(frame.origins).toEqual({ layer: { x: 32, y: 48 }, layer2: { x: 96, y: 96 } });
  });
  const images = {
    base: new Map([
      ['01', 'base-01'],
      ['CC', 'poor-CC'],
    ]),
    layer: new Map([['AA', 'layer-AA']]),
  };
  const resolve = (key: string, track: 'base' | 'layer') => images[track].get(key);

  it('hands over the base and layer images outside a POOR', () => {
    expect(buildSkinBGAFrame({ base: '01', layer: 'AA', poor: undefined }, resolve)).toEqual({
      base: 'base-01',
      layer: 'layer-AA',
      poorActive: false,
    });
  });

  it('reads the layer from the keyed layer map, not the base map', () => {
    expect(buildSkinBGAFrame({ base: undefined, layer: '01', poor: undefined }, resolve)).toEqual({
      poorActive: false,
    });
  });

  it('marks the POOR active only when its image is there', () => {
    expect(buildSkinBGAFrame({ base: '01', layer: undefined, poor: 'CC' }, resolve)).toEqual({
      base: 'base-01',
      poor: 'poor-CC',
      poorActive: true,
    });
    expect(buildSkinBGAFrame({ base: '01', layer: undefined, poor: 'ZZ' }, resolve)).toEqual({
      base: 'base-01',
      poorActive: false,
    });
  });
});

describe('toBrowserBGATimeline', () => {
  it('keeps base, POOR and both overlay channels independent', () => {
    expect(
      toBrowserBGATimeline({
        base: [{ seconds: 0, key: '01' }],
        layer: [{ seconds: 2, key: 'AA' }],
        layer2: [{ seconds: 1, key: 'BB' }, { seconds: 3 }],
        poor: [{ seconds: 4, key: 'CC' }],
      }),
    ).toEqual({
      base: [{ seconds: 0, bmpKey: '01' }],
      layer: [{ seconds: 2, bmpKey: 'AA' }],
      layer2: [
        { seconds: 1, bmpKey: 'BB' },
        { seconds: 3, bmpKey: undefined },
      ],
      poor: [{ seconds: 4, bmpKey: 'CC' }],
    });
  });
});

describe('resolveBGAImageRect', () => {
  const rect = { x: 100, y: 50, w: 512, h: 512 };

  it('fills the rect with a 256x256 image', () => {
    expect(resolveBGAImageRect(256, 256, rect)).toEqual(rect);
  });

  it('keeps a short image at its pixel size, top-aligned', () => {
    expect(resolveBGAImageRect(256, 161, rect)).toEqual({ x: 100, y: 50, w: 512, h: 322 });
  });

  it('centers a narrow image horizontally, flooring the canvas offset', () => {
    // (256 - 117) / 2 = 69.5 → 69 canvas px, ×2 for the 512 px rect.
    expect(resolveBGAImageRect(117, 130, rect)).toEqual({ x: 238, y: 50, w: 234, h: 260 });
  });

  it('scales the canvas to a non-square rect', () => {
    expect(resolveBGAImageRect(128, 128, { x: 0, y: 0, w: 256, h: 128 })).toEqual({ x: 64, y: 0, w: 128, h: 64 });
  });

  it('stretches an image whose long edge exceeds the canvas over the rect', () => {
    expect(resolveBGAImageRect(512, 384, rect)).toEqual(rect);
    expect(resolveBGAImageRect(300, 100, rect)).toEqual(rect);
  });

  it('places a sub-region at its authored origin instead of centering it', () => {
    expect(resolveBGAImageRect(64, 32, rect, { x: 10, y: 20 })).toEqual({ x: 120, y: 90, w: 128, h: 64 });
  });

  it('falls back to the rect for an empty image', () => {
    expect(resolveBGAImageRect(0, 0, rect)).toEqual(rect);
  });
});

describe('NONSTOP BGA', () => {
  const stages = [
    { windowStart: 0, windowEnd: 20, bmpKeys: ['01', '02'], bgaFadeOut: { start: 20, end: 23 } },
    { windowStart: 20, windowEnd: Number.POSITIVE_INFINITY, bmpKeys: ['03'], bgaFadeIn: { start: 17, end: 20 } },
  ];

  it('splits the base, layer and POOR cues by the stage that owns each BMP key', () => {
    const split = splitNonstopBGATimeline(
      {
        base: [
          { seconds: 1, bmpKey: '01' },
          { seconds: 18, bmpKey: '03' },
          { seconds: 19, bmpKey: '02' },
        ],
        layer: [
          { seconds: 2, bmpKey: '02' },
          { seconds: 25, bmpKey: undefined },
        ],
        poor: [
          { seconds: 0, bmpKey: '01' },
          { seconds: 17, bmpKey: '03' },
          { seconds: 21, bmpKey: undefined },
        ],
      },
      stages,
    );
    expect(split[0]).toEqual({
      base: [
        { seconds: 1, bmpKey: '01' },
        { seconds: 19, bmpKey: '02' },
      ],
      layer: [{ seconds: 2, bmpKey: '02' }],
      layer2: [],
      poor: [{ seconds: 0, bmpKey: '01' }],
    });
    expect(split[1]).toEqual({
      base: [{ seconds: 18, bmpKey: '03' }],
      layer: [{ seconds: 25, bmpKey: undefined }],
      layer2: [],
      poor: [
        { seconds: 17, bmpKey: '03' },
        { seconds: 21, bmpKey: undefined },
      ],
    });
  });

  it('crossfades the stages over 3 s around the boundary', () => {
    expect(resolveNonstopBGAAlpha(stages[0]!, 10)).toBe(1);
    expect(resolveNonstopBGAAlpha(stages[0]!, 21.5)).toBeCloseTo(0.5);
    expect(resolveNonstopBGAAlpha(stages[0]!, 24)).toBe(0);
    expect(resolveNonstopBGAAlpha(stages[1]!, 16)).toBe(0);
    expect(resolveNonstopBGAAlpha(stages[1]!, 18.5)).toBeCloseTo(0.5);
    expect(resolveNonstopBGAAlpha(stages[1]!, 30)).toBe(1);
  });

  it('resolves one stack per stage at its crossfade opacity, earlier stages first', () => {
    const timelines = [
      {
        base: [{ seconds: 0, bmpKey: '01' }],
        layer: [{ seconds: 1, bmpKey: '02' }],
        poor: [{ seconds: 0, bmpKey: '01' }],
      },
      { base: [{ seconds: 18, bmpKey: '03' }], layer: [], poor: [] },
    ];
    const at = (seconds: number, inPoorWindow = false) =>
      resolveBGAStacks({ timeline: { base: [], layer: [] }, nonstop: { stages, timelines }, seconds, inPoorWindow });
    expect(at(10)).toEqual([
      { alpha: 1, baseCue: { seconds: 0, bmpKey: '01' }, layerCue: { seconds: 1, bmpKey: '02' } },
    ]);
    const seam = at(21.5);
    expect(seam.map((stack) => stack.baseCue?.bmpKey)).toEqual(['01', '03']);
    expect(seam[0]!.alpha).toBeCloseTo(0.5);
    expect(seam[1]!.alpha).toBe(1);
    expect(at(30).map((stack) => stack.baseCue?.bmpKey)).toEqual(['03']);
    // During a POOR each stage shows its own POOR image; a stage without one has none.
    expect(at(21.5, true).map((stack) => stack.poorKey)).toEqual(['01', undefined]);
  });
});

describe('resolveBGAStacks', () => {
  it('keeps NONSTOP stage opacity independent of the flattened timeline and restores it on seek', () => {
    const opacity = (value: number) => ({ base: [], layer: [{ seconds: 1, opacity: value }], layer2: [], poor: [] });
    const cues = { base: [], layer: [{ seconds: 0, bmpKey: 'layer' }], poor: [] };
    const stages = [
      { windowStart: 0, windowEnd: 2, bmpKeys: ['layer'], bgaFadeOut: { start: 2, end: 4 }, bgaOpacity: opacity(0.5) },
      { windowStart: 2, windowEnd: 4, bmpKeys: [], bgaFadeIn: { start: 0, end: 2 }, bgaOpacity: opacity(0.25) },
    ];
    const input = {
      timeline: { ...cues, opacity: opacity(0.1) },
      nonstop: { stages, timelines: [cues, cues] },
      inPoorWindow: false,
    };
    const stacks = resolveBGAStacks({ ...input, seconds: 1.5 });
    expect(stacks.map((stack) => stack.opacity?.layer)).toEqual([0.5, 0.25]);
    expect(stacks.map((stack) => stack.alpha)).toEqual([1, 0.75]);
    expect(resolveBGAStacks({ ...input, seconds: 0.5 }).map((stack) => stack.opacity?.layer)).toEqual([1, 1]);
    expect(
      buildSkinBGAFrame({ base: undefined, layer: 'layer', poor: undefined, opacity: stacks[0]!.opacity }, (key) => key)
        .opacity?.layer,
    ).toBe(0.5);
  });
  const timeline = {
    base: [{ seconds: 0, bmpKey: '01' }],
    layer: [{ seconds: 0, bmpKey: '02' }],
    poor: [{ seconds: 0, bmpKey: '03' }],
  };

  it('resolves a chart that is not stitched to one opaque stack', () => {
    expect(resolveBGAStacks({ timeline, seconds: 1, inPoorWindow: false })).toEqual([
      { alpha: 1, baseCue: { seconds: 0, bmpKey: '01' }, layerCue: { seconds: 0, bmpKey: '02' } },
    ]);
  });

  it('picks the POOR cue only during a POOR and only when POOR cues are given', () => {
    expect(resolveBGAStacks({ timeline, seconds: 1, inPoorWindow: true })[0]!.poorKey).toBe('03');
    expect(resolveBGAStacks({ timeline, seconds: 1, inPoorWindow: false })[0]).not.toHaveProperty('poorKey');
    const withoutPoor = { base: timeline.base, layer: timeline.layer };
    expect(resolveBGAStacks({ timeline: withoutPoor, seconds: 1, inPoorWindow: true })[0]).not.toHaveProperty(
      'poorKey',
    );
  });

  it('leaves out the base or layer the BGA rect hides', () => {
    const [stack] = resolveBGAStacks({ timeline, seconds: 1, noBase: true, noLayer: true, inPoorWindow: false });
    expect(stack).toEqual({ alpha: 1, baseCue: undefined, layerCue: undefined });
  });
});

describe('isMissLayerShown', () => {
  it('shows from the miss for the duration, and never before a miss', () => {
    expect(isMissLayerShown(undefined, 1, 0.5)).toBe(false);
    expect(isMissLayerShown(10, 9.9, 0.5)).toBe(false);
    expect(isMissLayerShown(10, 10, 0.5)).toBe(true);
    expect(isMissLayerShown(10, 10.49, 0.5)).toBe(true);
    expect(isMissLayerShown(10, 10.5, 0.5)).toBe(false);
  });
});

it('carries overlay policy to skin frames', () => {
  expect(buildSkinBGAFrame({ base: 'b', layer: 'l', poor: 'p', poorOverlays: true }, (key) => key)).toEqual({
    base: 'b',
    layer: 'l',
    poor: 'p',
    poorActive: true,
    poorOverlays: true,
  });
});

it('resolves POOR overlay and hidden modes for explicit cues, including per-stage NONSTOP policy', () => {
  const timeline = { base: [{ seconds: 0, bmpKey: 'b' }], layer: [], poor: [{ seconds: 0, bmpKey: 'p' }] };
  expect(resolveBGAStacks({ timeline, seconds: 1, inPoorWindow: true, poorBGAMode: 1 })[0]).toMatchObject({
    poorKey: 'p',
    poorOverlays: true,
  });
  expect(resolveBGAStacks({ timeline, seconds: 1, inPoorWindow: true, poorBGAMode: 2 })[0]).not.toHaveProperty(
    'poorKey',
  );
  const stages = [
    { windowStart: 0, windowEnd: 10, bmpKeys: ['b', 'p'], poorBGAMode: 1 as const },
    { windowStart: 0, windowEnd: 10, bmpKeys: ['b', 'p'], poorBGAMode: 2 as const },
    { windowStart: 0, windowEnd: 10, bmpKeys: ['b', 'p'] },
  ];
  const stacks = resolveBGAStacks({
    timeline,
    seconds: 1,
    inPoorWindow: true,
    poorBGAMode: 2,
    nonstop: { stages, timelines: [timeline, timeline, timeline] },
  });
  expect(stacks[0]).toMatchObject({ poorKey: 'p', poorOverlays: true });
  expect(stacks[1]).not.toHaveProperty('poorKey');
  expect(stacks[2]?.poorKey).toBe('p');
  expect(stacks[2]).not.toHaveProperty('poorOverlays');
});

describe('independent overlays', () => {
  const timeline = {
    base: [{ seconds: 0, bmpKey: 'base' }],
    layer: [{ seconds: 1, bmpKey: 'first' }],
    layer2: [
      { seconds: 2, bmpKey: 'second' },
      { seconds: 3, bmpKey: undefined },
    ],
    poor: [{ seconds: 0, bmpKey: 'miss' }],
  };
  it('clears only the authored overlay and reconstructs both when seeking backwards', () => {
    const at = (seconds: number) => resolveBGAStacks({ timeline, seconds, inPoorWindow: false })[0]!;
    expect(at(2.5)).toMatchObject({ layerCue: { bmpKey: 'first' }, layer2Cue: { bmpKey: 'second' } });
    expect(at(3.5)).toMatchObject({ layerCue: { bmpKey: 'first' }, layer2Cue: { bmpKey: undefined } });
    expect(at(1.5).layer2Cue).toBeUndefined();
    expect(at(2.5).layer2Cue?.bmpKey).toBe('second');
  });
  it('suppresses both overlays for noLayer while keeping normal and POOR modes independent', () => {
    for (const mode of [0, 1, 2] as const) {
      const stack = resolveBGAStacks({ timeline, seconds: 2.5, inPoorWindow: true, poorBGAMode: mode })[0]!;
      expect(stack.layerCue?.bmpKey).toBe('first');
      expect(stack.layer2Cue?.bmpKey).toBe('second');
      expect(stack.poorKey).toBe(mode === 2 ? undefined : 'miss');
      expect(stack.poorOverlays).toBe(mode === 1 ? true : undefined);
    }
    const hidden = resolveBGAStacks({ timeline, seconds: 2.5, inPoorWindow: false, noLayer: true })[0]!;
    expect(hidden.layerCue).toBeUndefined();
    expect(hidden.layer2Cue).toBeUndefined();
  });
  it('loads the second overlay and exposes it to a skin as a layer image', () => {
    const chart = createEmptyJSON('bms');
    expect([...collectBGATextureLoadKeys(chart, timeline, undefined).layer]).toEqual(['first', 'second']);
    expect(
      buildSkinBGAFrame(
        { base: 'base', layer: 'first', layer2: 'second', poor: undefined },
        (key, track) => `${track}:${key}`,
      ),
    ).toEqual({ base: 'base:base', layer: 'layer:first', layer2: 'layer:second', poorActive: false });
  });
  it('retains second overlays through NONSTOP stage splitting and crossfades', () => {
    const stages = [{ windowStart: 0, windowEnd: 4, bmpKeys: ['base', 'first', 'second', 'miss'] }];
    const split = splitNonstopBGATimeline(timeline, stages);
    expect(split[0]?.layer2).toEqual(timeline.layer2);
    expect(
      resolveBGAStacks({ timeline, nonstop: { stages, timelines: split }, seconds: 2.5, inPoorWindow: false })[0]
        ?.layer2Cue?.bmpKey,
    ).toBe('second');
  });
});

it('Canvas skin image resolution receives each selected plane tint, including POOR and independent overlays', () => {
  const frame = buildSkinBGAFrame(
    {
      base: 'same',
      layer: 'same',
      layer2: 'same',
      poor: 'same',
      tint: { base: 0x123456, layer: 0x654321, layer2: 0xabcdef, poor: 0xfedcba },
    },
    (key, map, tint) => `${map}:${key}:${tint?.toString(16)}`,
  );
  expect(frame).toEqual({
    base: 'base:same:123456',
    layer: 'layer:same:654321',
    layer2: 'layer:same:abcdef',
    poor: 'base:same:fedcba',
    poorActive: true,
  });
});

it('applies bmson sequence frames only to the owning NONSTOP stack during a crossfade', () => {
  const stages = [
    { windowStart: 0, windowEnd: 20, bmpKeys: ['old'], bgaFadeOut: { start: 20, end: 23 } },
    { windowStart: 20, windowEnd: Infinity, bmpKeys: ['new'], bgaFadeIn: { start: 17, end: 20 } },
  ];
  const timelines = ['old', 'new'].map((bmpKey) => ({ base: [{ seconds: 0, bmpKey }], layer: [], poor: [] }));
  for (const plane of ['layer', 'poor'] as const) {
    const stacks = resolveBGAStacks({
      timeline: timelines[0]!,
      nonstop: { stages, timelines },
      seconds: 21,
      inPoorWindow: false,
      bmsonBGA: { stage: 1, plane, key: 'sequence', startedSeconds: 20, frameStartSeconds: 20.5, playbackRate: 2 },
    });
    expect(stacks).toHaveLength(2);
    expect(stacks[0]!.layerCue).toBeUndefined();
    expect(stacks[0]!.poorCue).toBeUndefined();
    expect(plane === 'layer' ? stacks[1]!.layerCue : stacks[1]!.poorCue).toEqual({ bmpKey: 'sequence', seconds: 20.5 });
  }
});

it('HDX BGAMODE places a cropped or oversized image relative to the viewport', () => {
  const rect = { x: 100, y: 20, w: 256, h: 128 };
  expect(resolveBGAImageRect(64, 64, rect, { x: 1, y: 2 }, 0)).toEqual(rect);
  expect(resolveBGAImageRect(512, 300, rect, undefined, 1)).toEqual({ x: -28, y: 20, w: 512, h: 150 });
  expect(resolveBGAImageRect(160, 80, rect, { x: 1, y: 2 }, 2)).toEqual({ x: 164, y: 20, w: 128, h: 32 });
});

describe('clipBGACuesToWindow', () => {
  const cues = [0, 2, 5, 7, 12].map((seconds) => ({ seconds, bmpKey: `B${seconds}` }));

  it('keeps the cue in force at the window’s start and those in the window', () => {
    expect(clipBGACuesToWindow(cues, { startSeconds: 4, endSeconds: 10 }).map((cue) => cue.bmpKey)).toEqual([
      'B2',
      'B5',
      'B7',
    ]);
    // A cue on the window's start is the one in force there.
    expect(clipBGACuesToWindow(cues, { startSeconds: 5, endSeconds: 6 }).map((cue) => cue.bmpKey)).toEqual(['B5']);
  });

  it('keeps the first cues of a window before any cue, and none of an empty track', () => {
    expect(clipBGACuesToWindow(cues, { startSeconds: 0, endSeconds: 3 }).map((cue) => cue.bmpKey)).toEqual([
      'B0',
      'B2',
    ]);
    expect(clipBGACuesToWindow([], { startSeconds: 0, endSeconds: 3 })).toEqual([]);
  });
});

describe('resolveOverflowBGAImageRect', () => {
  const rect = { x: 100, y: 50, w: 512, h: 512 };
  const bms = { up: false, baseWidth: 256, baseHeight: 256 };

  it('leaves an image that fits the base canvas to the usual placement', () => {
    expect(resolveOverflowBGAImageRect(256, 256, rect, bms)).toBeUndefined();
    expect(resolveOverflowBGAImageRect(200, 100, rect, bms)).toBeUndefined();
  });

  it('keeps a larger image at its scale, centred horizontally and against the top edge', () => {
    expect(resolveOverflowBGAImageRect(512, 384, rect, bms)).toEqual({ x: -156, y: 50, w: 1024, h: 768 });
  });

  it('centres it vertically too when it may spill upwards', () => {
    expect(resolveOverflowBGAImageRect(512, 384, rect, { ...bms, up: true })).toEqual({
      x: -156,
      y: -78,
      w: 1024,
      h: 768,
    });
  });

  it('measures against a bmson base size', () => {
    expect(
      resolveOverflowBGAImageRect(
        1920,
        1080,
        { x: 0, y: 0, w: 640, h: 360 },
        {
          up: false,
          baseWidth: 1280,
          baseHeight: 720,
        },
      ),
    ).toEqual({ x: -160, y: 0, w: 960, h: 540 });
  });
});

describe("a chart's own video", () => {
  const video = { seconds: 0, bmpKey: 'videofile:0' };
  const still = { seconds: 0, bmpKey: '01' };
  const stack = (base: typeof still | undefined) => ({
    alpha: 1,
    videoFileCue: video,
    baseCue: base,
    layerCue: undefined,
    poorKey: undefined,
  });
  const videos = (command: 'VIDEOFILE' | 'MOVIE', loaded: readonly string[] = ['videofile:0']) => ({
    playbackOf: (key: string) =>
      key === 'videofile:0' && loaded.includes(key) ? { command, rate: 1, startSeconds: 0 } : undefined,
    has: (key: string) => loaded.includes(key),
  });

  it('starts at the head of the chart', () => {
    const chart = createEmptyJSON('bms');
    expect(chartVideoFileCue(chart)).toBeUndefined();
    chart.bms.movie = 'opening.mpg';
    expect(chartVideoFileCue(chart)).toEqual(video);
  });

  it('is in the stack from its start, unless the base is hidden', () => {
    const timeline = { videoFile: { ...video, seconds: 2 }, base: [], layer: [], poor: [] };
    const cue = (seconds: number, noBase = false) =>
      resolveBGAStacks({ seconds, timeline, inPoorWindow: false, noBase })[0]!.videoFileCue;
    expect(cue(1)).toBeUndefined();
    expect(cue(2)).toEqual({ ...video, seconds: 2 });
    expect(cue(2, true)).toBeUndefined();
  });

  it('keeps a #VIDEOFILE under the images', () => {
    expect(placeChartVideo(stack(still), videos('VIDEOFILE'))).toEqual(stack(still));
  });

  it('puts a #MOVIE in the place of still base images, but not of a base video', () => {
    expect(placeChartVideo(stack(still), videos('MOVIE'))).toMatchObject({ baseCue: video });
    expect(placeChartVideo(stack(undefined), videos('MOVIE'))).toMatchObject({ baseCue: video });
    const over = placeChartVideo(stack(still), videos('MOVIE', ['videofile:0', '01']));
    expect(over).toMatchObject({ baseCue: still });
    expect(over.videoFileCue).toBeUndefined();
  });

  it('leaves out a video that did not load', () => {
    const { videoFileCue: _, ...images } = stack(still);
    expect(placeChartVideo(stack(still), videos('VIDEOFILE', []))).toEqual(images);
  });

  it("starts each NONSTOP stage's video at the stage's own time 0", () => {
    const stage = { windowStart: 10, windowEnd: 20, bmpKeys: [] };
    const file = { command: 'VIDEOFILE', path: 'a.mpg' } as const;
    const split = splitNonstopBGATimeline({ base: [], layer: [], poor: [] }, [
      { ...stage, windowStart: 0, windowEnd: 10 },
      { ...stage, videoFile: file, placement: { offsetSeconds: 8, rate: 1 } },
    ]);
    expect(split.map((timeline) => timeline.videoFile)).toEqual([undefined, { seconds: 8, bmpKey: 'videofile:1' }]);
  });

  it('goes to a skin as an image of its own', () => {
    const frame = buildSkinBGAFrame(
      {
        videoFile: 'videofile:0',
        base: '01',
        layer: undefined,
        poor: undefined,
        tint: { base: 1, layer: 2, layer2: 3, poor: 4 },
      },
      (key, track, tint) => `${track}/${key}/${tint}`,
    );
    expect(frame).toMatchObject({ videoFile: 'base/videofile:0/undefined', base: 'base/01/1' });
  });
});
