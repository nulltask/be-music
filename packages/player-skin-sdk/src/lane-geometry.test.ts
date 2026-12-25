import { MAX_COMPACT_GENERIC_KEYS, PLAY_MODE_LAYOUTS } from '@be-music/chart-model';
import { resolveLR2LaneIndex } from '@be-music/player-engine/lanes';
import { describe, expect, it, test } from 'vite-plus/test';
import {
  _____DP_SIDE_GAP,
  FOOT_PEDAL_LANE_WIDTH,
  findWhiteLaneWidth,
  isCompactGenericVariant,
  isScratchLaneForVariant,
  noteHeightForLane,
  resolveNoteHeight,
  resolveBeMusicLaneKind,
  resolveFallbackLaneLayout,
  resolveFallbackPlayfieldSpan,
  resolveFixedLaneWidths,
  resolveLanePlayVariant,
  resolveLaneSide,
  resolveSkinlessLaneLayout,
  shouldPreserveFallbackSideWidth,
  uses____LaneWidths,
} from './lane-geometry.ts';

describe('resolveBeMusicLaneKind', () => {
  test('agrees with the play-mode table for every lane of every layout', () => {
    for (const layout of Object.values(PLAY_MODE_LAYOUTS)) {
      for (const lane of layout.lanes) {
        const expected = lane.kind === 'key' ? lane.tone : lane.kind;
        expect(
          resolveBeMusicLaneKind(lane.channel, resolveLR2LaneIndex(lane.channel, layout.variant), layout.variant),
          `${layout.id} ${lane.channel}`,
        ).toBe(expected);
      }
    }
  });

  test('colours a keyboard lane outside the layout like the key an octave away', () => {
    // `1R` sits past the 24 keys and the wheel; `2B` under 24 KEY SP has no lane, but its key number (11, A#) does.
    expect(resolveBeMusicLaneKind('2B', -1, '24')).toBe('black');
    expect(resolveBeMusicLaneKind('1R', -1, '24')).toBe('white');
  });
});

describe('isScratchLaneForVariant', () => {
  it('treats That-Which-Must-Not-Be-Named scratch channels as scratch lanes', () => {
    expect(isScratchLaneForVariant('16', '7')).toBe(true);
    expect(isScratchLaneForVariant('26', '14')).toBe(true);
  });

  it('keeps channel 16 as a normal lane in 9-key charts', () => {
    expect(isScratchLaneForVariant('16', '9')).toBe(false);
  });
});

describe('resolveFallbackLaneLayout', () => {
  it('makes scratch lanes wider than normal key lanes, edge to edge, while fitting the requested width', () => {
    const lanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19'],
      playVariant: '7',
      x: 33,
      w: 194,
    });

    expect(lanes).toHaveLength(8);
    expect(lanes[0]?.isScratch).toBe(true);
    expect(lanes[0]!.w).toBeGreaterThan(lanes[1]!.w);
    expect(lanes[1]!.x - (lanes[0]!.x + lanes[0]!.w)).toBeCloseTo(0);
    expect(lanes.at(-1)!.x + lanes.at(-1)!.w).toBeCloseTo(33 + 194);
  });

  it('uses equal widths when channels are 9-key lanes', () => {
    const lanes = resolveFallbackLaneLayout({
      channels: ['11', '12', '13', '14', '15', '16', '17', '18', '19'],
      playVariant: '9',
      x: 0,
      w: 200,
    });

    expect(lanes.some((lane) => lane.isScratch)).toBe(false);
    expect(lanes[5]!.w).toBeCloseTo(lanes[0]!.w);
  });

  it('lays the 24 keyboard-mode lanes out left to right at equal width, with no scratch', () => {
    const channels = Array.from('123456789ABCDEFGHIJKLMNO', (lane) => `1${lane}`);
    const lanes = resolveFallbackLaneLayout({ channels, playVariant: '24', x: 33, w: 194 });

    expect(lanes).toHaveLength(24);
    expect(lanes.some((lane) => lane.isScratch)).toBe(false);
    expect(lanes.every((lane) => lane.side === '1P')).toBe(true);
    expect(lanes.every((lane) => lane.w > 0)).toBe(true);
    // Equal widths, strictly increasing x, no overlap, and the bank ends exactly on the requested right edge.
    for (let index = 1; index < lanes.length; index += 1) {
      expect(lanes[index]!.w).toBeCloseTo(lanes[0]!.w);
      expect(lanes[index]!.x).toBeGreaterThanOrEqual(lanes[index - 1]!.x + lanes[index - 1]!.w);
    }
    expect(lanes[0]!.x).toBeCloseTo(33);
    expect(lanes.at(-1)!.x + lanes.at(-1)!.w).toBeCloseTo(33 + 194);
  });

  it('splits the 48 keyboard-mode lanes into edge-to-edge 1P / 2P banks', () => {
    const lanes = ['1', '2'].flatMap((side) => Array.from('123456789ABCDEFGHIJKLMNO', (lane) => `${side}${lane}`));
    const rects = resolveFallbackLaneLayout({
      channels: lanes,
      playVariant: '48',
      x: 33,
      w: 194,
      preserveSideWidth: true,
    });

    expect(rects).toHaveLength(48);
    expect(rects.filter((rect) => rect.side === '1P')).toHaveLength(24);
    expect(rects.filter((rect) => rect.side === '2P')).toHaveLength(24);
    // The 2P bank starts exactly on the 1P bank's trailing edge — no side gap.
    const lastOfP1 = rects[23]!;
    const firstOfP2 = rects[24]!;
    expect(firstOfP2.x).toBeCloseTo(lastOfP1.x + lastOfP1.w);
    // Per-side width is preserved, so a 48-lane chart extends the playfield instead of squashing each lane.
    const spRects = resolveFallbackLaneLayout({
      channels: lanes.slice(0, 24),
      playVariant: '24',
      x: 33,
      w: 194,
    });
    expect(rects[0]!.w).toBeCloseTo(spRects[0]!.w);
  });

  it('falls back to the requested lane count without scratch weighting', () => {
    const lanes = resolveFallbackLaneLayout({ laneCount: 4, x: 0, w: 100, gap: 0 });

    expect(lanes).toHaveLength(4);
    expect(lanes.every((lane) => lane.w === 25)).toBe(true);
  });

  it('preserves one-side lane widths for double-play fallback layouts', () => {
    const spLanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19'],
      playVariant: '7',
      x: 33,
      w: 194,
    });
    const dpLanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19', '26', '21', '22', '23', '24', '25', '28', '29'],
      playVariant: '14',
      x: 33,
      w: 194,
      preserveSideWidth: true,
    });

    expect(dpLanes).toHaveLength(16);
    expect(dpLanes[0]!.w).toBeCloseTo(spLanes[0]!.w);
    expect(dpLanes[1]!.w).toBeCloseTo(spLanes[1]!.w);
    expect(dpLanes.at(-1)!.x + dpLanes.at(-1)!.w).toBeGreaterThan(33 + 194);
  });

  it('places the 2P scratch lane to the right of the 2P key lanes', () => {
    const lanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19', '26', '21', '22', '23', '24', '25', '28', '29'],
      playVariant: '14',
      x: 33,
      w: 194,
      preserveSideWidth: true,
    });

    const oneScratch = lanes.find((lane) => lane.channel === '16')!;
    const oneKeyLeft = lanes.find((lane) => lane.channel === '11')!;
    const twoScratch = lanes.find((lane) => lane.channel === '26')!;
    const twoKeys = lanes.filter((lane) => lane.channel?.startsWith('2') && lane.channel !== '26');

    expect(oneScratch.x).toBeLessThan(oneKeyLeft.x);
    expect(twoScratch.x).toBeGreaterThan(Math.max(...twoKeys.map((lane) => lane.x)));
    expect(twoScratch.x + twoScratch.w).toBeCloseTo(Math.max(...lanes.map((lane) => lane.x + lane.w)));
  });

  it('butts the 2P fallback lanes straight onto the 1P lanes by default', () => {
    const lanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19', '26', '21', '22', '23', '24', '25', '28', '29'],
      playVariant: '14',
      x: 33,
      w: 194,
      preserveSideWidth: true,
    });

    const oneRight = Math.max(...lanes.filter((lane) => lane.side === '1P').map((lane) => lane.x + lane.w));
    const twoLeft = Math.min(...lanes.filter((lane) => lane.side === '2P').map((lane) => lane.x));

    expect(twoLeft - oneRight).toBeCloseTo(0);
  });

  it('uses the requested DP side gap when provided', () => {
    const lanes = resolveFallbackLaneLayout({
      channels: ['16', '11', '12', '13', '14', '15', '18', '19', '26', '21', '22', '23', '24', '25', '28', '29'],
      playVariant: '14',
      x: 33,
      w: 194,
      preserveSideWidth: true,
      sideGap: 24,
    });

    const oneRight = Math.max(...lanes.filter((lane) => lane.side === '1P').map((lane) => lane.x + lane.w));
    const twoLeft = Math.min(...lanes.filter((lane) => lane.side === '2P').map((lane) => lane.x));

    expect(twoLeft - oneRight).toBeCloseTo(24);
  });
});

describe('shouldPreserveFallbackSideWidth', () => {
  it('preserves side width for DP variants or detected 2P lanes', () => {
    expect(shouldPreserveFallbackSideWidth(undefined, '14')).toBe(true);
    expect(shouldPreserveFallbackSideWidth(['11', '12', '21'], '7')).toBe(true);
    expect(shouldPreserveFallbackSideWidth(['11', '12', '13'], '7')).toBe(false);
    expect(shouldPreserveFallbackSideWidth(['11', '12', '21'], '9')).toBe(false);
  });
});

describe('resolveFallbackPlayfieldSpan', () => {
  it('keeps the LR2 default 7K span for the That-Which-Must-Not-Be-Named / PMS families', () => {
    for (const variant of [undefined, '5', '7', '9', '10', '14'] as const) {
      expect(resolveFallbackPlayfieldSpan(variant)).toEqual({ x: 33, w: 194 });
    }
  });

  it('widens the keyboard modes', () => {
    expect(resolveFallbackPlayfieldSpan('24')).toEqual({ x: 12, w: 252 });
    expect(resolveFallbackPlayfieldSpan('48')).toEqual({ x: 12, w: 308 });
  });
});

/** One side's 24 keyboard-mode channels: `11..19`, `1A..1O` (or the `2x` bank). */
function keyboardChannels(side: '1' | '2'): string[] {
  return Array.from('123456789ABCDEFGHIJKLMNO', (digit) => `${side}${digit}`);
}

describe('resolveSkinlessLaneLayout', () => {
  it('lays a 7K chart out on the default span', () => {
    const layout = resolveSkinlessLaneLayout(['16', '11', '12', '13', '14', '15', '18', '19'], 8, '7');

    expect(layout.left).toBe(33);
    expect(layout.right).toBeCloseTo(227);
  });

  it('gives 24 KEY lanes the wider column, left of the BGA', () => {
    const channels = keyboardChannels('1');
    const layout = resolveSkinlessLaneLayout(channels, channels.length, '24');

    expect(layout.lanes).toHaveLength(24);
    expect(layout.left).toBe(12);
    expect(layout.right).toBeCloseTo(264);
    for (const lane of layout.lanes) expect(lane.w).toBeCloseTo(10.5);
  });

  it('spreads both 48 KEY banks across the page', () => {
    const channels = [...keyboardChannels('1'), ...keyboardChannels('2')];
    const layout = resolveSkinlessLaneLayout(channels, channels.length, '48');

    expect(layout.lanes).toHaveLength(48);
    expect(layout.right).toBeCloseTo(12 + 308 * 2);
    for (const lane of layout.lanes) expect(lane.w).toBeCloseTo(308 / 24);
  });
});

describe('uses____LaneWidths', () => {
  it('covers the 5 / 7 / 10 / 14 KEY families only', () => {
    for (const variant of ['5', '7', '10', '14'] as const) expect(uses____LaneWidths(variant)).toBe(true);
    for (const variant of [undefined, '9', '24', '48'] as const) expect(uses____LaneWidths(variant)).toBe(false);
  });
});

describe('resolveSkinlessLaneLayout fixed That-Which-Must-Not-Be-Named widths', () => {
  const widthsByChannel = (channels: string[], variant: '5' | '7' | '10' | '14') => {
    const layout = resolveSkinlessLaneLayout(channels, channels.length, variant);
    return { layout, widths: Object.fromEntries(layout.lanes.map((lane) => [lane.channel, lane.w])) };
  };

  it('gives 7K a 41 px scratch, 24 px white keys, and 19 px black keys', () => {
    const { layout, widths } = widthsByChannel(['16', '11', '12', '13', '14', '15', '18', '19'], '7');

    expect(widths).toEqual({ '16': 41, '11': 24, '12': 19, '13': 24, '14': 19, '15': 24, '18': 19, '19': 24 });
    expect(layout.right).toBe(33 + 194);
  });

  it('keeps the same widths in 5K, so the playfield narrows instead of stretching', () => {
    const { layout, widths } = widthsByChannel(['16', '11', '12', '13', '14', '15'], '5');

    expect(widths).toEqual({ '16': 41, '11': 24, '12': 19, '13': 24, '14': 19, '15': 24 });
    expect(layout.right).toBe(33 + 41 + 24 * 3 + 19 * 2);
  });

  it('keeps the same widths on both DP sides', () => {
    const tenKey = widthsByChannel(['16', '11', '12', '13', '14', '15', '21', '22', '23', '24', '25', '26'], '10');
    const fourteenKey = widthsByChannel(
      ['16', '11', '12', '13', '14', '15', '18', '19', '21', '22', '23', '24', '25', '28', '29', '26'],
      '14',
    );

    expect(tenKey.widths['26']).toBe(41);
    expect(tenKey.widths['21']).toBe(24);
    expect(tenKey.widths['22']).toBe(19);
    expect(tenKey.layout.right).toBe(33 + (41 + 24 * 3 + 19 * 2) * 2 + _____DP_SIDE_GAP);
    expect(fourteenKey.widths['29']).toBe(24);
    expect(fourteenKey.widths['28']).toBe(19);
    expect(fourteenKey.layout.right).toBe(33 + 194 * 2 + _____DP_SIDE_GAP);
  });

  it('opens the arcade gap between the DP banks', () => {
    const { layout } = widthsByChannel(
      ['16', '11', '12', '13', '14', '15', '18', '19', '21', '22', '23', '24', '25', '28', '29', '26'],
      '14',
    );
    const oneP = layout.lanes.filter((lane) => lane.side === '1P');
    const twoP = layout.lanes.filter((lane) => lane.side === '2P');
    const oneRight = Math.max(...oneP.map((lane) => lane.x + lane.w));
    const twoLeft = Math.min(...twoP.map((lane) => lane.x));
    expect(oneRight).toBe(33 + 194);
    expect(twoLeft - oneRight).toBe(_____DP_SIDE_GAP);
    // About 0.31 of a side, as on the cabinet.
    expect(_____DP_SIDE_GAP / 194).toBeCloseTo(0.31, 1);
  });

  it('keeps the 48 KEY banks together', () => {
    const channels = [...keyboardChannels('1'), ...keyboardChannels('2')];
    const layout = resolveSkinlessLaneLayout(channels, channels.length, '48');
    const oneRight = Math.max(...layout.lanes.filter((lane) => lane.side === '1P').map((lane) => lane.x + lane.w));
    const twoLeft = Math.min(...layout.lanes.filter((lane) => lane.side === '2P').map((lane) => lane.x));
    expect(twoLeft).toBeCloseTo(oneRight);
  });

  it('packs the lanes edge to edge in display order', () => {
    const { layout } = widthsByChannel(['16', '11', '12', '13', '14', '15', '18', '19'], '7');
    const sorted = [...layout.lanes].sort((a, b) => a.x - b.x);

    expect(sorted[0]!.channel).toBe('16');
    for (let index = 1; index < sorted.length; index += 1) {
      expect(sorted[index]!.x).toBeCloseTo(sorted[index - 1]!.x + sorted[index - 1]!.w);
    }
  });
});

test.each([9, 36, 70])('draws a %s-key generic keyboard as equal normal keys on one continuous side', (count) => {
  const variant = `generic-${count}` as const;
  const channels = PLAY_MODE_LAYOUTS[variant].lanes.map((lane) => lane.channel);
  const geometry = resolveSkinlessLaneLayout(channels, count, variant);
  expect(geometry.lanes).toHaveLength(count);
  expect(shouldPreserveFallbackSideWidth(channels, variant)).toBe(false);
  expect(geometry.lanes.every((lane) => lane.side === '1P' && !lane.isScratch)).toBe(true);
  for (let index = 0; index < count; index++) {
    const rect = geometry.lanes[index]!;
    expect(rect.w).toBeCloseTo(geometry.lanes[0]!.w);
    expect(resolveBeMusicLaneKind(channels[index]!, -1, variant)).toBe('white');
    if (index > 0) expect(rect.x).toBeCloseTo(geometry.lanes[index - 1]!.x + geometry.lanes[index - 1]!.w);
  }
  expect(geometry.lanes.at(-1)!.x + geometry.lanes.at(-1)!.w).toBeCloseTo(geometry.right);
});

describe('compact generic keyboards', () => {
  const layoutOf = (count: number) => {
    const variant = `generic-${count}` as const;
    const channels = PLAY_MODE_LAYOUTS[variant].lanes.map((lane) => lane.channel);
    return {
      ...resolveSkinlessLaneLayout(channels, count, variant),
      kinds: channels.map((channel) => resolveBeMusicLaneKind(channel, -1, variant)),
    };
  };

  it.each([
    [4, ['white', 'black', 'black', 'white'], [42, 33, 33, 42]],
    [6, ['white', 'black', 'white', 'white', 'black', 'white'], [34, 27, 34, 34, 27, 34]],
    [8, ['white', 'black', 'white', 'black', 'black', 'white', 'black', 'white'], [27, 21, 27, 21, 21, 27, 21, 27]],
  ])('mirrors the tones and widths of %s keys across the middle of the field', (count, kinds, widths) => {
    const layout = layoutOf(count);
    expect(layout.kinds).toEqual(kinds);
    expect(layout.lanes.map((lane) => lane.w)).toEqual(widths);
    expect(layout.lanes.every((lane) => lane.side === '1P' && !lane.isScratch)).toBe(true);
    for (let index = 1; index < count; index++) {
      expect(layout.lanes[index]!.x).toBe(layout.lanes[index - 1]!.x + layout.lanes[index - 1]!.w);
    }
  });

  it('stands where a 7 KEY side does and never gets wider than one', () => {
    for (let count = 1; count <= MAX_COMPACT_GENERIC_KEYS; count++) {
      const layout = layoutOf(count);
      expect(resolveFallbackPlayfieldSpan(`generic-${count}`)).toEqual({ x: 33, w: 194 });
      expect(layout.left).toBe(33);
      expect(layout.right).toBe(33 + layout.lanes.reduce((sum, lane) => sum + lane.w, 0));
      expect(layout.right).toBeLessThanOrEqual(227);
    }
    expect(resolveFallbackPlayfieldSpan(`generic-${MAX_COMPACT_GENERIC_KEYS + 1}`)).toEqual({ x: 12, w: 308 });
  });

  it('gives lane widths by kind to the modes that have them only', () => {
    expect(resolveFixedLaneWidths('7')).toEqual({ scratch: 41, white: 24, black: 19 });
    expect(resolveFixedLaneWidths('generic-4')).toMatchObject({ white: 42, black: 33 });
    for (const variant of [undefined, '9', '24', '48', 'generic-9', 'generic-36'] as const) {
      expect(resolveFixedLaneWidths(variant)).toBeUndefined();
    }
    expect(['generic-1', 'generic-8'].every((variant) => isCompactGenericVariant(variant as 'generic-1'))).toBe(true);
    expect([undefined, '7', 'generic-9'].some((variant) => isCompactGenericVariant(variant as '7'))).toBe(false);
  });
});

test('draws a note as tall as a share of its lane’s width, as the arcade cabinet does', () => {
  // The cabinet's white and black keys: 32 px and 25 px lanes, 7 px and 5 px notes.
  expect(noteHeightForLane(32)).toBe(7);
  expect(noteHeightForLane(25)).toBe(5);
  // A wider lane, a thicker note.
  expect(noteHeightForLane(64)).toBe(13);
  expect(noteHeightForLane(41)).toBeGreaterThan(noteHeightForLane(24));
  // Never thinner than 2 px, whatever it is given.
  expect(noteHeightForLane(4)).toBe(2);
  expect(noteHeightForLane(0)).toBe(2);
  expect(noteHeightForLane(Number.NaN)).toBe(2);
});

test('draws every note as tall as a white key’s, whatever its own lane’s width', () => {
  const lanes = [
    { kind: 'scratch' as const, w: 41 },
    { kind: 'white' as const, w: 24 },
    { kind: 'black' as const, w: 19 },
  ];
  expect(findWhiteLaneWidth(lanes)).toBe(24);
  expect(findWhiteLaneWidth([{ kind: 'scratch', w: 41 }])).toBeUndefined();
  // The scratch's 41 px lane and a black key's 19 px lane both draw a white key's note.
  expect(resolveNoteHeight(41, 24)).toBe(noteHeightForLane(24));
  expect(resolveNoteHeight(19, 24)).toBe(noteHeightForLane(24));
  // Without a white lane, a note takes its own lane's share.
  expect(resolveNoteHeight(41)).toBe(noteHeightForLane(41));
});

describe('resolveLanePlayVariant', () => {
  test('keeps a chart’s variant, and lays every foot pedal chart out as 7 KEY', () => {
    expect(resolveLanePlayVariant('14')).toBe('14');
    expect(resolveLanePlayVariant(undefined)).toBeUndefined();
    for (const variant of ['5', '7', '10', '14', undefined] as const) {
      expect(resolveLanePlayVariant(variant, '26')).toBe('7');
    }
  });
});

describe('resolveLaneSide', () => {
  test('puts the 2x channels of double play on 2P, and one-sided modes on 1P', () => {
    expect(resolveLaneSide('21', '14')).toBe('2P');
    expect(resolveLaneSide('11', '14')).toBe('1P');
    expect(resolveLaneSide('21', '48')).toBe('2P');
    expect(resolveLaneSide('22', '9')).toBe('1P');
    expect(resolveLaneSide('21', 'generic-70')).toBe('1P');
    expect(resolveLaneSide(undefined, '14')).toBe('1P');
    expect(resolveLaneSide('26', '14', '26')).toBe('1P');
  });
});

describe('a foot pedal chart', () => {
  // The order the engine binds the lanes in; the pedal is on 26 (read as 14 KEY) or on 17.
  const channelsWith = (pedal: string) => ['11', '12', '13', '14', '15', '18', '19', pedal, '16'];

  it.each([
    ['26', '14'],
    ['17', '7'],
  ] as const)('stands as a 7 KEY side with the pedal on %s right of the keys', (pedal, variant) => {
    const channels = channelsWith(pedal);
    const seven = resolveSkinlessLaneLayout(
      channels.filter((channel) => channel !== pedal),
      undefined,
      '7',
    );
    const { lanes, left, right } = resolveSkinlessLaneLayout(channels, undefined, variant, pedal);
    const pedalLane = lanes.find((lane) => lane.channel === pedal)!;
    expect(pedalLane).toEqual({
      channel: pedal,
      x: seven.right,
      w: FOOT_PEDAL_LANE_WIDTH,
      isScratch: false,
      isPedal: true,
      side: '1P',
    });
    expect({ left, right }).toEqual({ left: seven.left, right: seven.right + FOOT_PEDAL_LANE_WIDTH });
    // The keys and the scratch stand exactly where a 7 KEY chart has them.
    expect(lanes.filter((lane) => lane !== pedalLane)).toEqual(seven.lanes);
  });

  it('is told apart from the scratch and the keys by its kind', () => {
    expect(resolveBeMusicLaneKind('26', 9, '14', '26')).toBe('pedal');
    expect(resolveBeMusicLaneKind('16', 0, '14', '26')).toBe('scratch');
    expect(resolveBeMusicLaneKind('26', 9, '14')).toBe('scratch');
  });
});
