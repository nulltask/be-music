import { PLAY_MODE_LAYOUTS } from '@be-music/chart-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  createLaneBindings,
  LANE_KEY_CONFIG,
  laneKeyLabel,
  resolveLaneChannels,
  resolvePlayVariantLaneChannels,
  resolveLaneDisplayMode,
  resolveLaneOptionChannels,
  resolveLR2LaneIndex,
  resolveSideKeySlot,
  resolveSideRelativeLaneIndex,
  resolveWheelLaneDirection,
} from './lane-layout.ts';

describe('resolveSideKeySlot', () => {
  test('That-Which-Must-Not-Be-Named-side default — 11..15 → 1..5, 16/26 → 0 (scratch), 18/19 → 6/7', () => {
    expect(resolveSideKeySlot('11')).toBe(1);
    expect(resolveSideKeySlot('15')).toBe(5);
    expect(resolveSideKeySlot('16')).toBe(0);
    expect(resolveSideKeySlot('26')).toBe(0);
    expect(resolveSideKeySlot('18')).toBe(6);
    expect(resolveSideKeySlot('19')).toBe(7);
  });

  test('PMS / 9 KEY (COMPAT) — 11..19 each map to lane slots 1..9', () => {
    // Channels 16, 17, 18, 19 are LANE NOTES under 9KEY-COMPAT (not scratch / FREE ZONE), so they get distinct slots 6,
    // 7, 8, 9 — matching `play_9.lr2skin`'s `#SRC_NOTE,1..9`.
    expect(resolveSideKeySlot('11', '9')).toBe(1);
    expect(resolveSideKeySlot('15', '9')).toBe(5);
    expect(resolveSideKeySlot('16', '9')).toBe(6);
    expect(resolveSideKeySlot('17', '9')).toBe(7);
    expect(resolveSideKeySlot('18', '9')).toBe(8);
    expect(resolveSideKeySlot('19', '9')).toBe(9);
  });

  test('PMS / 9 KEY (STD) — 22..25 map to slots 6..9 of the 1P-side bank', () => {
    expect(resolveSideKeySlot('22', '9')).toBe(6);
    expect(resolveSideKeySlot('23', '9')).toBe(7);
    expect(resolveSideKeySlot('24', '9')).toBe(8);
    expect(resolveSideKeySlot('25', '9')).toBe(9);
    // Channels outside the PMS-STD 22..25 band on the 2P side are rejected — there's no `#SRC_NOTE` slot for them.
    expect(resolveSideKeySlot('21', '9')).toBe(-1);
    expect(resolveSideKeySlot('28', '9')).toBe(-1);
  });

  test('5 KEY / 10 KEY — channels 18/19 (and 28/29) reject (no 6/7-key columns)', () => {
    // 5K SP: keys 1..5 + scratch on 1P side. Channels 18/19 are not valid lane notes.
    expect(resolveSideKeySlot('11', '5')).toBe(1);
    expect(resolveSideKeySlot('15', '5')).toBe(5);
    expect(resolveSideKeySlot('16', '5')).toBe(0);
    expect(resolveSideKeySlot('18', '5')).toBe(-1);
    expect(resolveSideKeySlot('19', '5')).toBe(-1);
    // 10K DP: 5 keys + scratch per side. Same rejection on 2P side.
    expect(resolveSideKeySlot('21', '10')).toBe(1);
    expect(resolveSideKeySlot('25', '10')).toBe(5);
    expect(resolveSideKeySlot('26', '10')).toBe(0);
    expect(resolveSideKeySlot('28', '10')).toBe(-1);
    expect(resolveSideKeySlot('29', '10')).toBe(-1);
  });

  test('7 KEY / 14 KEY — channels 18/19 stay valid (= slots 6/7)', () => {
    // Sanity: the 5K-family clamp doesn't accidentally affect the 7K-family (where 18/19 ARE
    // the 6/7-key columns). Without this regression test the clamp would silently break
    // 7K play if someone misclassified the variant guard.
    expect(resolveSideKeySlot('18', '7')).toBe(6);
    expect(resolveSideKeySlot('19', '7')).toBe(7);
    expect(resolveSideKeySlot('28', '14')).toBe(6);
    expect(resolveSideKeySlot('29', '14')).toBe(7);
    // Default (variant unset) keeps the legacy `'7'`-equivalent behavior — pre-existing callers
    // that don't pass a variant still resolve 18/19 to 6/7 (matches the prior contract).
    expect(resolveSideKeySlot('18')).toBe(6);
    expect(resolveSideKeySlot('19')).toBe(7);
  });
});

describe('24 KEY / 48 KEY keyboard modes', () => {
  const SP_KEYS = Array.from('123456789ABCDEFGHIJKLMNO', (lane) => `1${lane}`);
  const DP_KEYS = Array.from('123456789ABCDEFGHIJKLMNO', (lane) => `2${lane}`);
  // Lane order: the 1P wheel (up, down) left of the 1P keys, the 2P wheel right of the 2P keys.
  const SP_CHANNELS = ['1P', '1Q', ...SP_KEYS];
  const DP_CHANNELS = ['1P', '1Q', ...SP_KEYS, ...DP_KEYS, '2P', '2Q'];

  test('resolveSideKeySlot — the 24 columns are plain 1-based lane indices, with no scratch', () => {
    expect(resolveSideKeySlot('11', '24')).toBe(1);
    expect(resolveSideKeySlot('19', '24')).toBe(9);
    expect(resolveSideKeySlot('1A', '24')).toBe(10);
    expect(resolveSideKeySlot('1O', '24')).toBe(24);
    // `16` / `17` are ordinary lanes here — never scratch (slot 0) or FREE ZONE.
    expect(resolveSideKeySlot('16', '24')).toBe(6);
    expect(resolveSideKeySlot('17', '24')).toBe(7);
    // Slot 0 is what `isScratchLaneForVariant` keys off; no keyboard-mode channel may produce it.
    expect(SP_CHANNELS.map((channel) => resolveSideKeySlot(channel, '24'))).not.toContain(0);
    // The wheel follows the keys, as in beatoraja's keyboard lane offsets: up = 25, down = 26.
    expect(resolveSideKeySlot('1P', '24')).toBe(25);
    expect(resolveSideKeySlot('1Q', '24')).toBe(26);
    // The 2P bank uses the same side-relative slots under `'48'`.
    expect(resolveSideKeySlot('21', '48')).toBe(1);
    expect(resolveSideKeySlot('2O', '48')).toBe(24);
    expect(resolveSideKeySlot('2Q', '48')).toBe(26);
    // Past the wheel (`1R` = lane 27) and non-lane channels are rejected.
    expect(resolveSideKeySlot('1R', '24')).toBe(-1);
    expect(resolveSideKeySlot('D1', '24')).toBe(-1);
  });

  test('resolveWheelLaneDirection — 1P / 2P turn the wheel up, 1Q / 2Q down, only in the keyboard modes', () => {
    expect(resolveWheelLaneDirection('1P', '24')).toBe('up');
    expect(resolveWheelLaneDirection('1Q', '24')).toBe('down');
    expect(resolveWheelLaneDirection('1q', '48')).toBe('down');
    expect(resolveWheelLaneDirection('2P', '48')).toBe('up');
    expect(resolveWheelLaneDirection('2Q', '48')).toBe('down');
    // 24 KEY SP has no 2P wheel; the keys and other modes have no wheel at all.
    expect(resolveWheelLaneDirection('2P', '24')).toBeUndefined();
    expect(resolveWheelLaneDirection('1O', '24')).toBeUndefined();
    expect(resolveWheelLaneDirection('16', '24')).toBeUndefined();
    expect(resolveWheelLaneDirection('1P', '7')).toBeUndefined();
    expect(resolveWheelLaneDirection('1P')).toBeUndefined();
    expect(resolveWheelLaneDirection('DP', '24')).toBeUndefined();
  });

  test('resolveLaneOptionChannels — the lane options move the 24 keys and leave the wheel alone', () => {
    expect(resolveLaneOptionChannels('1P', '24')).toEqual(SP_KEYS);
    expect(resolveLaneOptionChannels('2P', '24')).toEqual([]);
    expect(resolveLaneOptionChannels('2P', '48')).toEqual(DP_KEYS);
    // The That-Which-Must-Not-Be-Named families move the keys and leave the scratch alone.
    expect(resolveLaneOptionChannels('1P', '7')).toEqual(['11', '12', '13', '14', '15', '18', '19']);
    expect(resolveLaneOptionChannels('2P', '14')).toEqual(['21', '22', '23', '24', '25', '28', '29']);
    expect(resolveLaneOptionChannels('1P')).toEqual(['11', '12', '13', '14', '15', '18', '19']);
  });

  test('resolveLR2LaneIndex — keyboard modes have no LR2 lane rects, so every channel reports -1', () => {
    // LR2 only defines the 20 That-Which-Must-Not-Be-Named rects; returning -1 sends these charts to the fallback playfield
    // instead of squeezing 26 lanes into the 7-key rect table.
    expect(resolveLR2LaneIndex('11', '24')).toBe(-1);
    expect(resolveLR2LaneIndex('1O', '24')).toBe(-1);
    expect(resolveLR2LaneIndex('2A', '48')).toBe(-1);
    expect(resolveLR2LaneIndex('1P', '24')).toBe(-1);
  });

  test('resolveLaneChannels — lanes render in ascending column order, 1P bank before 2P, wheels outside', () => {
    const notes = [{ channel: '1O' }, { channel: '1Q' }, { channel: '11' }, { channel: '1A' }, { channel: '19' }];
    expect(resolveLaneChannels(notes, '24')).toEqual(['1Q', '11', '19', '1A', '1O']);
    expect(
      resolveLaneChannels(
        DP_CHANNELS.map((channel) => ({ channel })),
        '48',
      ),
    ).toEqual(DP_CHANNELS);
  });

  test('resolveLaneDisplayMode — extended lane channels select the keyboard modes', () => {
    expect(resolveLaneDisplayMode(SP_CHANNELS)).toBe('24 KEY SP');
    expect(resolveLaneDisplayMode(DP_CHANNELS)).toBe('48 KEY DP');
    // A `.bme` extension would otherwise mean 7 KEY SP; one extended column outranks it.
    expect(resolveLaneDisplayMode(['11', '18', '1A'], { chartExtension: '.bme' })).toBe('24 KEY SP');
    // The BMS wheel channels are keyboard lanes too.
    expect(resolveLaneDisplayMode(['11', '1Q'])).toBe('24 KEY SP');
    // Host override reaches the same modes without any extended channel present.
    expect(resolveLaneDisplayMode(['11', '12'], { playVariant: '24' })).toBe('24 KEY SP');
    expect(resolveLaneDisplayMode(['11', '21'], { playVariant: '48' })).toBe('48 KEY DP');
  });

  test('createLaneBindings — every column and wheel gets its own key, none of them scratch', () => {
    const bindings = createLaneBindings(SP_CHANNELS, { playVariant: '24' });
    // In lane order, so the terminal player draws the wheel left of the keys.
    expect(bindings.map((binding) => binding.channel)).toEqual(SP_CHANNELS);
    expect(bindings.every((binding) => binding.side === '1P')).toBe(true);
    expect(bindings.some((binding) => binding.isScratch)).toBe(false);
    expect(new Set(bindings.flatMap((binding) => binding.inputTokens)).size).toBe(26);
    const keyOf = (list: typeof bindings, channel: string) =>
      list.find((binding) => binding.channel === channel)?.inputTokens;
    expect(keyOf(bindings, '1P')).toEqual(['tab']);
    expect(keyOf(bindings, '1Q')).toEqual(['shift-left']);
    // The keys keep the pool they had before the wheel existed.
    expect(keyOf(bindings, '11')).toEqual(['a']);
    expect(keyOf(bindings, '1O')).toEqual(['n']);

    const dpBindings = createLaneBindings(DP_CHANNELS, { playVariant: '48' });
    expect(dpBindings.map((binding) => binding.channel)).toEqual(DP_CHANNELS);
    expect(dpBindings.filter((binding) => binding.side === '2P')).toHaveLength(26);
    // 48 keys outrun the printable-key pool, so the tail falls back to function keys — still unique.
    expect(new Set(dpBindings.flatMap((binding) => binding.inputTokens)).size).toBe(52);
    expect(keyOf(dpBindings, '2P')).toEqual(['enter']);
    expect(keyOf(dpBindings, '2Q')).toEqual(['shift-right']);
  });

  test('createLaneBindings — a chart with lanes outside the layout still binds them off the wheel keys', () => {
    const bindings = createLaneBindings(['11', '1Q', '1R'], { playVariant: '24' });
    const tokens = bindings.flatMap((binding) => binding.inputTokens);
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(bindings.find((binding) => binding.channel === '1R')?.side).toBe('OTHER');
  });
});

describe('resolveLR2LaneIndex', () => {
  test('That-Which-Must-Not-Be-Named-side — 1P stays at 0..7, 2P offsets by 10', () => {
    expect(resolveLR2LaneIndex('11')).toBe(1);
    expect(resolveLR2LaneIndex('16')).toBe(0);
    expect(resolveLR2LaneIndex('19')).toBe(7);
    expect(resolveLR2LaneIndex('21')).toBe(11);
    expect(resolveLR2LaneIndex('26')).toBe(10);
    expect(resolveLR2LaneIndex('29')).toBe(17);
  });

  test('PMS / 9 KEY — single-side; both layouts collapse onto slots 1..9', () => {
    // COMPAT
    expect(resolveLR2LaneIndex('11', '9')).toBe(1);
    expect(resolveLR2LaneIndex('17', '9')).toBe(7);
    expect(resolveLR2LaneIndex('19', '9')).toBe(9);
    // STD
    expect(resolveLR2LaneIndex('22', '9')).toBe(6);
    expect(resolveLR2LaneIndex('25', '9')).toBe(9);
  });
});

describe('resolveLaneChannels', () => {
  test('That-Which-Must-Not-Be-Named default — `17` and unsupported channels are filtered out', () => {
    const notes = [
      { channel: '11' },
      { channel: '15' },
      { channel: '17' }, // FREE ZONE on ____-side — should NOT participate
      { channel: '18' },
      { channel: '19' },
    ];
    expect(resolveLaneChannels(notes)).toEqual(['11', '15', '18', '19']);
  });

  test('PMS / 9 KEY — `17` is a lane note and joins the rendered set', () => {
    const notes = [
      { channel: '11' },
      { channel: '12' },
      { channel: '13' },
      { channel: '14' },
      { channel: '15' },
      { channel: '16' },
      { channel: '17' },
      { channel: '18' },
      { channel: '19' },
    ];
    // Order: 11..19 — the 9 lanes of the PMS-COMPAT layout in left-to-right rendering order.
    expect(resolveLaneChannels(notes, '9')).toEqual(['11', '12', '13', '14', '15', '16', '17', '18', '19']);
  });

  test('PMS / 9 KEY (STD) — 22..25 join the 1P-side rendering set', () => {
    const notes = [{ channel: '11' }, { channel: '15' }, { channel: '22' }, { channel: '25' }];
    expect(resolveLaneChannels(notes, '9')).toEqual(['11', '15', '22', '25']);
  });
});

describe('lane mode `playVariant` host override (PlayerOptions.playVariant)', () => {
  test('forces 9-key bindings on a `.bme` chart authored with #PLAYER 1 + channels 16/17/18/19', () => {
    // BME-format POPN-9 charts that authored `#PLAYER 1` and used channels 16/17/18/19 fell
    // through the content-based heuristic to `7-key-sp`, dropping channel 17 from
    // `scorableNotes` (FREE ZONE clamp) and binding f/v to 18/19 only (no g/b). User-reported
    // symptom: 9 KEY laser and bomb sprites failed to appear. With the host's
    // `playVariant: '9'` override,
    // the engine routes those channels through POPN-9 bindings regardless of the heuristic.
    const channels = ['11', '12', '13', '14', '15', '16', '17', '18', '19'];
    const withOverride = createLaneBindings(channels, { player: 1, chartExtension: '.bme', playVariant: '9' });
    // POPN_9KEY_BME_BINDINGS — channels 16/17/18/19 map to f/v/g/b respectively.
    const ch16 = withOverride.find((b) => b.channel === '16');
    const ch17 = withOverride.find((b) => b.channel === '17');
    const ch18 = withOverride.find((b) => b.channel === '18');
    const ch19 = withOverride.find((b) => b.channel === '19');
    expect(ch16?.keyLabel).toBe('f');
    expect(ch17?.keyLabel).toBe('v');
    expect(ch18?.keyLabel).toBe('g');
    expect(ch19?.keyLabel).toBe('b');
    expect(ch16?.isScratch).toBe(false);

    // Without the override the lane mode comes from the shared `resolveChartPlayVariant` rule, which reads a full
    // `11..19` 1P keyboard as POPN-9 too — the engine no longer falls back to 7-key-sp (16 as scratch) here.
    const withoutOverride = createLaneBindings(channels, { player: 1, chartExtension: '.bme' });
    const ch16NoOverride = withoutOverride.find((b) => b.channel === '16');
    expect(ch16NoOverride?.isScratch).toBe(false);
    expect(ch16NoOverride?.keyLabel).toBe('f');
    // A real 7 KEY chart (no `17`) keeps `16` as the scratch.
    const sevenKey = createLaneBindings(['11', '12', '13', '14', '15', '16', '18', '19'], {
      player: 1,
      chartExtension: '.bme',
    });
    expect(sevenKey.find((b) => b.channel === '16')?.isScratch).toBe(true);
  });

  test('respects the override even when chart channels are inconsistent with the variant', () => {
    // A 9-key chart that happens to use only channels 11..15 (no 16/17/18/19) is still
    // 9-key per the host's classification; the override prevents the heuristic from
    // downgrading it to 5-key.
    const channels = ['11', '12', '13', '14', '15'];
    const mode = resolveLaneDisplayMode(channels, { player: 1, chartExtension: '.bms', playVariant: '9' });
    expect(mode).toContain('9 KEY');
  });

  test('host-provided override wins over the chart-extension heuristic', () => {
    // `.bms` chart with PLAYER 1 normally classifies as `5-key-sp`. With `playVariant: '7'`
    // the override re-routes to `7-key-sp`. (Use case: a host that wants to play a 5-key
    // chart with 7-key controls; rare, but the API supports it.)
    const channels = ['11', '12', '13', '14', '15'];
    const mode = resolveLaneDisplayMode(channels, { player: 1, chartExtension: '.bms', playVariant: '7' });
    expect(mode).toBe('7 KEY SP');
  });
});

describe('resolveSideRelativeLaneIndex', () => {
  test('That-Which-Must-Not-Be-Named — collapses to side-relative 0..7', () => {
    expect(resolveSideRelativeLaneIndex('11')).toBe(1);
    expect(resolveSideRelativeLaneIndex('21')).toBe(1);
    expect(resolveSideRelativeLaneIndex('19')).toBe(7);
    expect(resolveSideRelativeLaneIndex('29')).toBe(7);
  });

  test('PMS / 9 KEY — both layouts produce slots 1..9', () => {
    expect(resolveSideRelativeLaneIndex('17', '9')).toBe(7);
    expect(resolveSideRelativeLaneIndex('22', '9')).toBe(6);
    expect(resolveSideRelativeLaneIndex('25', '9')).toBe(9);
  });
});

describe('resolvePlayVariantLaneChannels', () => {
  const only = (...channels: string[]) => channels.map((channel) => ({ channel }));

  test('lays out every lane of the variant even when the chart uses one', () => {
    expect(resolvePlayVariantLaneChannels(only('11'), '5')).toEqual(['16', '11', '12', '13', '14', '15']);
    expect(resolvePlayVariantLaneChannels(only('11'), '7')).toEqual(['16', '11', '12', '13', '14', '15', '18', '19']);
  });

  test('double play lays out both sides, 2P scratch first in rendering order', () => {
    expect(resolvePlayVariantLaneChannels(only('11', '21'), '10')).toEqual([
      '16',
      '11',
      '12',
      '13',
      '14',
      '15',
      '26',
      '21',
      '22',
      '23',
      '24',
      '25',
    ]);
    expect(resolvePlayVariantLaneChannels(only('11'), '14')).toHaveLength(16);
  });

  test('picks the 9 KEY layout from the channels in use', () => {
    expect(resolvePlayVariantLaneChannels(only('11', '17'), '9')).toEqual([
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
    ]);
    expect(resolvePlayVariantLaneChannels(only('11', '23'), '9')).toEqual([
      '11',
      '12',
      '13',
      '14',
      '15',
      '22',
      '23',
      '24',
      '25',
    ]);
  });

  test('lays out all 24 / 48 keyboard columns', () => {
    expect(resolvePlayVariantLaneChannels(only('11'), '24')).toHaveLength(26);
    expect(resolvePlayVariantLaneChannels(only('11'), '48')).toHaveLength(52);
    expect(resolvePlayVariantLaneChannels(only('11'), '24').slice(0, 3)).toEqual(['1P', '1Q', '11']);
    expect(resolvePlayVariantLaneChannels(only('11'), '48').slice(-3)).toEqual(['2O', '2P', '2Q']);
  });

  test('keeps a lane in use outside the variant', () => {
    expect(resolvePlayVariantLaneChannels(only('11', '21'), '7')).toEqual([
      '16',
      '11',
      '12',
      '13',
      '14',
      '15',
      '18',
      '19',
      '21',
    ]);
  });

  test('without a variant, lists only the lanes in use', () => {
    expect(resolvePlayVariantLaneChannels(only('11', '15'))).toEqual(['11', '15']);
  });
});

describe('the play-mode table drives the lane layout', () => {
  test('createLaneBindings binds every lane of the layout, in the table’s order, with its side and scratch flag', () => {
    for (const layout of Object.values(PLAY_MODE_LAYOUTS)) {
      const bindings = createLaneBindings(
        layout.lanes.map((lane) => lane.channel),
        { playVariant: layout.variant, platform: 'linux' },
      );
      expect(bindings.map((binding) => [binding.channel, binding.side, binding.isScratch])).toEqual(
        layout.lanes.map((lane) => [lane.channel, lane.side, lane.kind === 'scratch']),
      );
      expect(
        resolveLaneDisplayMode(
          layout.lanes.map((lane) => lane.channel),
          { playVariant: layout.variant },
        ),
      ).toBe(layout.label);
    }
  });

  test('the wheel direction is the table’s lane kind', () => {
    for (const layout of [PLAY_MODE_LAYOUTS['24'], PLAY_MODE_LAYOUTS['48']]) {
      for (const lane of layout.lanes) {
        const expected = lane.kind === 'wheel-up' ? 'up' : lane.kind === 'wheel-down' ? 'down' : undefined;
        expect(resolveWheelLaneDirection(lane.channel, layout.variant)).toBe(expected);
      }
    }
  });
});

describe('complete lane-option domains', () => {
  test.each([
    ['5', '1P', ['11', '12', '13', '14', '15']],
    ['5', '2P', []],
    ['10', '2P', ['21', '22', '23', '24', '25']],
    ['7', '2P', []],
    ['9', '1P', ['11', '12', '13', '14', '15', '16', '17', '18', '19']],
    ['9', '2P', []],
  ] as const)('%s %s uses the complete mode key set', (variant, side, expected) => {
    expect(resolveLaneOptionChannels(side, variant)).toEqual(expected);
  });

  test('PMS-STD right-bank encodings are keys of 1P, including on a sparse chart', () => {
    const bindings = createLaneBindings(['11'], { playVariant: '9', chartExtension: '.pms' });
    expect(resolveLaneOptionChannels('1P', '9', bindings)).toEqual([
      '11',
      '12',
      '13',
      '14',
      '15',
      '22',
      '23',
      '24',
      '25',
    ]);
    expect(resolveLaneOptionChannels('2P', '9', bindings)).toEqual([]);
  });
});

describe('lane keys', () => {
  const keyOf = (bindings: ReturnType<typeof createLaneBindings>, channel: string) =>
    bindings.find((binding) => binding.channel === channel);

  test("LANE_KEY_CONFIG lists each group's lanes with the defaults the layouts take", () => {
    expect(LANE_KEY_CONFIG.beat.map((lane) => lane.id)).toEqual([
      '16',
      '11',
      '12',
      '13',
      '14',
      '15',
      '18',
      '19',
      '21',
      '22',
      '23',
      '24',
      '25',
      '28',
      '29',
      '26',
    ]);
    expect(LANE_KEY_CONFIG.beat.filter((lane) => lane.scratch).map((lane) => lane.id)).toEqual(['16', '26']);
    const sevenKey = createLaneBindings(['11', '12', '13', '14', '15', '16', '18', '19'], { playVariant: '7' });
    for (const lane of LANE_KEY_CONFIG.beat.filter((entry) => entry.side === '1P')) {
      expect(keyOf(sevenKey, lane.id)?.inputTokens[0], lane.id).toBe(lane.defaultToken);
    }
    expect(LANE_KEY_CONFIG.popn.map((lane) => lane.defaultToken).join('')).toBe('zsxdcfvgb');
  });

  test("a beat layout takes the player's keys by channel, in 5, 7, 10 and 14 KEY alike", () => {
    const laneKeys = { beat: { '11': ['a'], '16': ['q'], '21': ['l'] } };
    const seven = createLaneBindings(['11', '12', '16'], { playVariant: '7', laneKeys });
    expect(keyOf(seven, '11')).toMatchObject({ inputTokens: ['a'], keyLabel: 'a' });
    expect(keyOf(seven, '12')?.inputTokens).toEqual(['s']);
    // A scratch keeps its reverse key (the odd-even rule) after the player's own one.
    expect(keyOf(seven, '16')?.inputKeys?.[0]).toEqual(['q']);
    expect(keyOf(seven, '16')?.inputTokens[0]).toBe('q');
    const fourteen = createLaneBindings(['11', '21'], { playVariant: '14', laneKeys });
    expect(keyOf(fourteen, '21')?.inputTokens).toEqual(['l']);
  });

  test("a 9 KEY layout takes the player's keys by key number, and other layouts keep their defaults", () => {
    const laneKeys = { popn: { '1': ['a'], '9': ['shift-right'] } };
    const pms = createLaneBindings(['11', '12', '13', '14', '15', '22', '23', '24', '25'], {
      playVariant: '9',
      laneKeys,
    });
    expect(pms[0]).toMatchObject({ inputTokens: ['a'] });
    expect(pms.at(-1)).toMatchObject({ inputTokens: ['shift-right'], keyLabel: 'RShift' });
    const seven = createLaneBindings(['11'], { playVariant: '7', laneKeys });
    expect(keyOf(seven, '11')?.inputTokens).toEqual(['z']);
    const keyboard = createLaneBindings(['11'], { playVariant: '24', laneKeys: { beat: { '11': ['q'] } } });
    expect(keyOf(keyboard, '11')?.inputTokens).toEqual(['a']);
  });

  test("the 2P play side binds a single-play chart's lanes to the 2P side's keys, the player's own included", () => {
    const channels = ['16', '11', '12', '13', '14', '15', '18', '19'];
    const twoP = createLaneBindings(channels, { playVariant: '7', playSide: '2P', platform: 'linux' });
    expect(twoP.map((binding) => binding.channel)).toEqual(
      createLaneBindings(channels, { playVariant: '7' }).map((binding) => binding.channel),
    );
    expect(['11', '12', '13', '14', '15', '18', '19'].map((channel) => keyOf(twoP, channel)?.inputTokens[0])).toEqual([
      'b',
      'h',
      'n',
      'j',
      'm',
      'k',
      ',',
    ]);
    // The scratch takes Right Shift, and Right Ctrl as its second key, and stays a 1P scratch lane.
    expect(keyOf(twoP, '16')).toMatchObject({
      side: '1P',
      isScratch: true,
      keyLabel: 'RShift',
      inputKeys: [['shift-right'], ['ctrl-right', 'control-right']],
    });
    const custom = createLaneBindings(channels, {
      playVariant: '7',
      playSide: '2P',
      laneKeys: { beat: { '11': ['a'], '21': ['l'], '26': ['enter'] } },
    });
    expect(keyOf(custom, '11')?.inputTokens).toEqual(['l']);
    expect(keyOf(custom, '16')?.inputKeys?.[0]).toEqual(['enter']);
    // Other play modes ignore the play side.
    expect(keyOf(createLaneBindings(['11', '21'], { playVariant: '14', playSide: '2P' }), '11')?.inputTokens).toEqual([
      'z',
    ]);
    expect(keyOf(createLaneBindings(['11'], { playVariant: '9', playSide: '2P' }), '11')?.inputTokens).toEqual(['z']);
  });

  test('an empty key list leaves the lane on its default', () => {
    const bindings = createLaneBindings(['11'], { playVariant: '7', laneKeys: { beat: { '11': [] } } });
    expect(keyOf(bindings, '11')?.inputTokens).toEqual(['z']);
  });

  test('laneKeyLabel names modifier, named and function keys', () => {
    expect(laneKeyLabel('shift-left')).toBe('LShift');
    expect(laneKeyLabel('tab')).toBe('Tab');
    expect(laneKeyLabel('f5')).toBe('F5');
    expect(laneKeyLabel(',')).toBe(',');
    expect(laneKeyLabel('z')).toBe('z');
  });
});
