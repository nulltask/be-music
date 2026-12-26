import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_OP } from '../runtime-ids.ts';
import { normalizeBeatorajaDestinations } from './destination.ts';
import {
  expandBeatorajaJudgeDestinations,
  normalizeBeatorajaJudges,
  placeBeatorajaJudgeDestinations,
} from './judge.ts';

/** The gate every expanded judge image and number carries: off while the play hides the judgment display. */
const HIDDEN = -BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN;

describe('expandBeatorajaJudgeDestinations', () => {
  it('gates every judge image and combo digit on the judgment display not being hidden (LR2 SILENT)', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'judgef-pg' }, { id: 'judgef-ms' }],
        numbers: [{ id: 'judgen-pg', dst: [{ x: 10, y: 0, w: 20, h: 20 }] }],
      },
      { id: 2011, index: 1, images: [{ id: 'judgef-pg-2p' }], numbers: [] },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded).toHaveLength(4);
    for (const destination of expanded) expect((destination.op as number[]).at(-1)).toBe(HIDDEN);
  });

  it('appends the matching per-judge op for each PG/GR/GD/BD/PR/MS slot', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [
          { id: 'judgef-pg' },
          { id: 'judgef-gr' },
          { id: 'judgef-gd' },
          { id: 'judgef-bd' },
          { id: 'judgef-pr' },
          { id: 'judgef-ms' },
        ],
        numbers: [],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded.map((d) => ({ id: d.id, op: d.op }))).toEqual([
      { id: 'judgef-pg', op: [241, HIDDEN] }, // _1p_perfect
      { id: 'judgef-gr', op: [242, HIDDEN] }, // _1p_great
      { id: 'judgef-gd', op: [243, HIDDEN] }, // _1p_good
      { id: 'judgef-bd', op: [244, HIDDEN] }, // _1p_bad
      { id: 'judgef-pr', op: [245, HIDDEN] }, // _1p_poor
      { id: 'judgef-ms', op: [246, HIDDEN] }, // _1p_miss
    ]);
  });

  it('makes judge[0] and judge[6] mutually exclusive via gauge-max op gating (audit 1.2)', () => {
    // Default 9K's `play9.json` authors a 7-image judge with `judgef-pg2` at index 6.
    // Beatoraja's `SkinJudge.prepare()` swaps `judge[0]` for `judge[6]` when the gauge is at
    // max — it's a SUBSTITUTE, not a parallel layer. Express that mutual exclusion via the
    // synthetic `GAUGE_NOW_AT_MAX_1P` (= 90100) op:
    //   - judge[0] (PG) gates on `[_1p_perfect, -GAUGE_NOW_AT_MAX_1P]` — fires when PG and
    //     gauge is NOT at max.
    //   - judge[6] (PG2) gates on `[_1p_perfect, GAUGE_NOW_AT_MAX_1P]` — fires when PG and
    //     gauge IS at max.
    //
    // Pre-fix the TS impl emitted both side-by-side gated on `[241]`, producing a visible
    // double-render of `judgef-pg` + `judgef-pg2` on every PG (not just full-gauge PGs).
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [
          { id: 'judgef-pg' },
          { id: 'judgef-gr' },
          { id: 'judgef-gd' },
          { id: 'judgef-bd' },
          { id: 'judgef-pr' },
          { id: 'judgef-ms' },
          { id: 'judgef-pg2' }, // index 6 — fullgauge PG substitute
        ],
        numbers: [],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded[0]).toMatchObject({ id: 'judgef-pg', op: [241, -90100, HIDDEN] });
    expect(expanded[1]).toMatchObject({ id: 'judgef-gr', op: [242, HIDDEN] });
    expect(expanded[6]).toMatchObject({ id: 'judgef-pg2', op: [241, 90100, HIDDEN] });
  });

  it('does NOT gate judge[0] on gauge-max when no fullgauge substitute is authored', () => {
    // The standard 6-image authoring (everything except default play9) shouldn't pay the cost
    // of the fullgauge gate. judge[0] keeps its plain `[241]` op so the renderer paints it
    // for every PG regardless of gauge state.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [
          { id: 'judgef-pg' },
          { id: 'judgef-gr' },
          { id: 'judgef-gd' },
          { id: 'judgef-bd' },
          { id: 'judgef-pr' },
          { id: 'judgef-ms' },
        ],
        numbers: [],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded[0]).toMatchObject({ id: 'judgef-pg', op: [241, HIDDEN] });
  });

  it('uses the 2P op block when index === 1', () => {
    const judges = normalizeBeatorajaJudges([{ id: 2011, index: 1, images: [{ id: 'pg2' }], numbers: [] }]);
    expect(expandBeatorajaJudgeDestinations(judges)[0]).toMatchObject({ op: [261, HIDDEN] }); // _2p_perfect
  });

  it('uses the 3P op block when index === 2 (POPN-9 third judge plate)', () => {
    // Upstream `play9.json` authors `id: 2012, index: 2` for the right-most judge plate over
    // POPN-9's single playfield. Each per-tier image gets the matching `_3p_*` op:
    //   PG → 361 … MISS → 366 (`SkinProperty.OPTION_3P_*`).
    const judges = normalizeBeatorajaJudges([
      {
        id: 2012,
        index: 2,
        images: [
          { id: 'judgef-pg' },
          { id: 'judgef-gr' },
          { id: 'judgef-gd' },
          { id: 'judgef-bd' },
          { id: 'judgef-pr' },
          { id: 'judgef-ms' },
        ],
        numbers: [],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded[0]).toMatchObject({ id: 'judgef-pg', op: [361, HIDDEN] });
    expect(expanded[1]).toMatchObject({ id: 'judgef-gr', op: [362, HIDDEN] });
    expect(expanded[2]).toMatchObject({ id: 'judgef-gd', op: [363, HIDDEN] });
    expect(expanded[3]).toMatchObject({ id: 'judgef-bd', op: [364, HIDDEN] });
    expect(expanded[4]).toMatchObject({ id: 'judgef-pr', op: [365, HIDDEN] });
    expect(expanded[5]).toMatchObject({ id: 'judgef-ms', op: [366, HIDDEN] });
  });

  it('clones the combo value with SYNTHETIC_NUM_JUDGE_COMBO_3P for plate 3 (per-plate ref)', () => {
    // The POPN-9 right plate (`judge.index === 2`) must NOT mutate the shared `judgen-*` value
    // in place — multiple plates reference the same value id, so a per-plate mutation would
    // race the last-processed plate's ref onto all earlier plates' combo digits. Instead, the
    // expander clones the value with a plate-suffixed id (`__plate3`), sets `ref` to the 3P
    // synthetic on the clone, and rewrites the destination's `id` to the clone. The ORIGINAL
    // value stays untouched (= plate 1's id and ref) and the cloned value carries plate 3's
    // ref. Pairs with `valuesById.set(...)` so the renderer's value lookup finds the clone at
    // render time.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2012,
        index: 2,
        images: [{ id: 'judgef-pg' }],
        numbers: [{ id: 'judgen-pg' }],
      },
    ]);
    const original = { id: 'judgen-pg', digit: 6, align: 0, ref: 75 /* = MAXCOMBO */ };
    const valuesById = new Map([['judgen-pg', original]]);
    const expanded = expandBeatorajaJudgeDestinations(
      judges,
      valuesById as unknown as Parameters<typeof expandBeatorajaJudgeDestinations>[1],
    );
    // Original stays untouched — that entry belongs to plate 1.
    expect(original.ref).toBe(75);
    expect(original.align).toBe(0);
    // A cloned entry exists with the per-plate ref + center-align override.
    const clone = valuesById.get('judgen-pg__plate3' as never) as
      | { id: string; align: number; ref: number; digit: number }
      | undefined;
    expect(clone).toBeDefined();
    expect(clone?.ref).toBe(20103);
    expect(clone?.align).toBe(2);
    expect(clone?.digit).toBe(6);
    // The destination's `id` is rewritten to the clone so the renderer's value lookup hits it.
    const judgenDest = expanded.find(
      (d) => typeof (d as { id?: unknown }).id === 'string' && (d as { id: string }).id.startsWith('judgen-pg'),
    );
    expect((judgenDest as { id: string } | undefined)?.id).toBe('judgen-pg__plate3');
  });

  it('clones the combo value for plate 1 as well, so the skin keeps its own number', () => {
    // beatoraja builds the judge a `SkinNumber` of its own: another destination of the same value still shows what its
    // `ref` names (75, the max combo), while the plate shows the combo of its latest judgment.
    const judges = normalizeBeatorajaJudges([
      { id: 2010, index: 0, images: [{ id: 'judgef-pg' }], numbers: [{ id: 'judgen-pg' }] },
    ]);
    const valueElement = { id: 'judgen-pg', digit: 6, align: 0, ref: 75 };
    const valuesById = new Map([['judgen-pg', valueElement]]);
    const expanded = expandBeatorajaJudgeDestinations(
      judges,
      valuesById as unknown as Parameters<typeof expandBeatorajaJudgeDestinations>[1],
    );
    expect(valueElement).toEqual({ id: 'judgen-pg', digit: 6, align: 0, ref: 75 });
    expect(expanded[0]).toMatchObject({ id: 'judgen-pg__plate1' });
    // SYNTHETIC_NUM_JUDGE_COMBO_1P, centred.
    expect(valuesById.get('judgen-pg__plate1')).toMatchObject({ ref: 20101, align: 2, digit: 6 });
  });

  it('preserves an existing op gate by appending the judge op (AND semantics)', () => {
    // Authors that gate the judge image on a play-side op (e.g. `op = {920}`) expect both
    // gates to be active for the image to render. The expansion appends the judge op to the
    // existing array rather than replacing it.
    const judges = normalizeBeatorajaJudges([
      { id: 2010, index: 0, images: [{ id: 'judgef-pg', op: [920] }], numbers: [] },
    ]);
    expect(expandBeatorajaJudgeDestinations(judges)[0]).toMatchObject({ op: [920, 241, HIDDEN] });
  });

  it('only emits judge.numbers[0..2] (PG/GR/GD) — drops BD/PR/MS slots (audit 1.3)', () => {
    // Beatoraja's `SkinJudge.java:96` runs `nowCount = judgenow < 3 ? count[judgenow] : null`,
    // so authoring numbers for tiers 3..5 produces nothing on screen. The TS impl previously
    // emitted all 6 slots identically gated on the matching judge op, which made authors who
    // referenced MAXCOMBO from every slot (ModernChic Play/lua/sp/judge.lua, GdbG values.lua)
    // see a stale combo digit on every BAD/POOR/MISS — Java would render nothing instead.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [],
        numbers: [
          { id: 'count-pg' },
          { id: 'count-gr' },
          { id: 'count-gd' },
          { id: 'count-bd' },
          { id: 'count-pr' },
          { id: 'count-ms' },
        ],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded.map((d) => d.id)).toEqual(['count-pg', 'count-gr', 'count-gd']);
    expect(expanded[0]).toMatchObject({ op: [241, HIDDEN] }); // _1p_perfect
    expect(expanded[1]).toMatchObject({ op: [242, HIDDEN] }); // _1p_great
    expect(expanded[2]).toMatchObject({ op: [243, HIDDEN] }); // _1p_good
  });

  it('emits all authored numbers when fewer than 3 are present', () => {
    // Authors that author only the PG count number (the most common case for
    // single-overlay popn-style skins) still get that single entry emitted with the PG op.
    const judges = normalizeBeatorajaJudges([{ id: 2010, index: 0, images: [], numbers: [{ id: 'pg-count-only' }] }]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    expect(expanded).toHaveLength(1);
    expect(expanded[0]).toMatchObject({ id: 'pg-count-only', op: [241, HIDDEN] });
  });

  it('hands a combo number the word it stands from, apart from its own offsets', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'word', offsets: [3, 10], dst: [{ x: 70, y: 240, w: 180, h: 40 }] }],
        numbers: [{ id: 'count', offset: 10, dst: [{ x: 200, y: 0, w: 40, h: 40 }] }],
      },
    ]);
    const count = expandBeatorajaJudgeDestinations(judges)[0]!;
    expect(count.parent).toBe(judges[0]!.images[0]);
    expect(count.offset).toBe(10);
    expect(count.relative).toBe(true);
  });

  it('leaves the place of a number to the word, whose layout variants are its own', () => {
    // Default `play5.json` authors `judgef-pg.dst = {x:70, y:240}` (1P layout, `if[920]`) / `{x:1010, y:240}` (2P,
    // `if[921]`) and `judgen-pg.dst = {x:200, y:0, w:40, h:40}`: the number stands 200 px right of either.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [
          {
            id: 'judgef-pg',
            timer: 46,
            dst: [
              { if: [920], value: { time: 0, x: 70, y: 240, w: 180, h: 40 } },
              { if: [921], value: { time: 0, x: 1010, y: 240, w: 180, h: 40 } },
              { time: 500 },
            ],
          },
        ],
        numbers: [{ id: 'judgen-pg', timer: 46, dst: [{ time: 0, x: 200, y: 0, w: 40, h: 40 }, { time: 500 }] }],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    // 1 image + 1 number = 2 destinations
    expect(expanded).toHaveLength(2);
    for (const [op, wordX] of [
      [920, 70],
      [921, 1010],
    ] as const) {
      const [number] = normalizeBeatorajaDestinations(expanded, new Set([op]));
      expect(number).toMatchObject({ id: 'judgen-pg', relative: true });
      expect(number!.dst.map(({ time, x, y, w }) => [time, x, y, w])).toEqual([
        [0, 200, 0, 40],
        [500, 200, 0, 40],
      ]);
      expect(number!.parent?.dst.map(({ x, y }) => [x, y])).toEqual([
        [wordX, 240],
        [wordX, 240],
      ]);
    }
  });

  it('applies upstream pre-shift (ckf.w * digit / 2) and forces align=2 on judge.numbers values', () => {
    // Mirrors `JsonPlaySkinObjectLoader.java:267-270`: judge.numbers[i].dst.x is decremented
    // by `ani.w * value.digit / 2` so the authored child.x represents the CENTRE of the digit
    // row (not the left edge). And SkinJudge constructs SkinNumber with align=2 (CENTRE)
    // hard-coded, ignoring any authored `value.align`.
    //
    // For default `play5.json`'s judge.numbers[0] = {x:200, y:0, w:40, h:40} with the matching
    // value `judgen-pg` (digit:6), the pre-shift is `40 * 6 / 2 = 120`, so the number stands
    // `200 - 120 = 80` right of the word. Without the pre-shift
    // + align=2 override, "GREAT 46" rendered with a 160 px gap between word and digits.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [
          {
            id: 'judgef-pg',
            dst: [{ if: [920], value: { time: 0, x: 70, y: 240, w: 180, h: 40 } }],
          },
        ],
        numbers: [
          {
            id: 'judgen-pg',
            dst: [{ time: 0, x: 200, y: 0, w: 40, h: 40 }],
          },
        ],
      },
    ]);
    const valueElement = {
      id: 'judgen-pg',
      src: 4,
      x: 0,
      y: 0,
      w: 300,
      h: 100,
      divx: 10,
      divy: 2,
      digit: 6,
      padding: 0,
      zeropadding: 0,
      space: 0,
      ref: 75,
      align: 0, // authored as RIGHT — the plate's copy is centred (2)
      offsets: [] as readonly number[],
      cycle: 0,
      ifCodes: [] as readonly number[],
    };
    const valuesById = new Map([['judgen-pg' as string | number, valueElement]]);
    const expanded = expandBeatorajaJudgeDestinations(judges, valuesById);
    const number = expanded[0]! as Record<string, unknown>;
    expect(number.id).toBe('judgen-pg__plate1');
    expect(number.dst).toEqual([
      // 200 (child) - 120 (preShift = 40*6/2) = 80, from the word's corner
      { time: 0, x: 80, y: 0, w: 40, h: 40 },
    ]);
    // The plate's own copy of the value is centred (2) for the SkinNumber render path; the authored one is not touched.
    expect(valuesById.get('judgen-pg__plate1')?.align).toBe(2);
    expect(valueElement.align).toBe(0);
  });

  it('appends synthetic judge-word-shift offset id on judgef-* destinations when shift=true', () => {
    // Mirrors `SkinJudge.prepare()`'s `nowJudge.region.x += -nowCount.getLength() / 2`:
    // when `judge.shift` is true, beatoraja shifts the judge word LEFT by half the
    // rendered combo's pixel width so the (word + combo) pair stays centred on the
    // authored anchor regardless of digit count. We append a synthetic offset id
    // (20001 for 1P, 20002 for 2P) that the runtime adapter resolves to the dynamic
    // `-combo_width/2` x adjustment.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'judgef-pg', dst: [{ time: 0, x: 70, y: 240, w: 180, h: 40 }] }],
        numbers: [{ id: 'judgen-pg', dst: [{ time: 0, x: 200, y: 0, w: 40, h: 40 }] }],
        shift: true,
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    const judgef = expanded[1]! as Record<string, unknown>;
    expect(judgef.id).toBe('judgef-pg');
    expect(judgef.offsets).toEqual([20001]); // 1P judge-word-shift synthetic id
  });

  it('uses the 2P synthetic offset id when index=1 and shift=true', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 1,
        images: [{ id: 'judgef-pg', dst: [{ time: 0, x: 1010, y: 240, w: 180, h: 40 }] }],
        numbers: [{ id: 'judgen-pg', dst: [{ time: 0, x: 200, y: 0, w: 40, h: 40 }] }],
        shift: true,
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    const judgef = expanded[1]! as Record<string, unknown>;
    expect(judgef.offsets).toEqual([20002]); // 2P
  });

  it('skips the synthetic offset when shift=false', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'judgef-pg', dst: [{ time: 0, x: 70, y: 240, w: 180, h: 40 }] }],
        numbers: [{ id: 'judgen-pg', dst: [{ time: 0, x: 200, y: 0, w: 40, h: 40 }] }],
        shift: false,
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    const judgef = expanded[1]! as Record<string, unknown>;
    // `offsets` is either undefined or empty — no synthetic id.
    const offsets = (judgef.offsets as number[] | undefined) ?? [];
    expect(offsets.includes(20001) || offsets.includes(20002)).toBe(false);
  });

  it('leaves a number its own place when the word has no position', () => {
    // Some skins author `judge.images[i]` with empty / time-only dst (e.g. an animation hold
    // with no spatial keyframe), which stands at the canvas's corner.
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'judgef-pg', dst: [{ time: 0 }] }],
        numbers: [{ id: 'judgen-pg', dst: [{ time: 0, x: 100, y: 200, w: 40, h: 40 }] }],
      },
    ]);
    const expanded = expandBeatorajaJudgeDestinations(judges);
    const number = expanded[0]! as Record<string, unknown>;
    expect(number.dst).toEqual([{ time: 0, x: 100, y: 200, w: 40, h: 40 }]);
  });

  it('draws the numbers before the words, as `SkinJudge.draw` does', () => {
    const judges = normalizeBeatorajaJudges([
      {
        id: 2010,
        index: 0,
        images: [{ id: 'word-pg' }, { id: 'word-gr' }],
        numbers: [{ id: 'count-pg' }, { id: 'count-gr' }],
      },
    ]);
    expect(expandBeatorajaJudgeDestinations(judges).map((d) => d.id)).toEqual([
      'count-pg',
      'count-gr',
      'word-pg',
      'word-gr',
    ]);
  });

  it('shifts only the words that show a combo beside them', () => {
    const ids = ['pg', 'gr', 'gd', 'bd', 'pr', 'ms', 'pg2'];
    const judges = normalizeBeatorajaJudges([
      { id: 2010, index: 0, shift: true, images: ids.map((id) => ({ id })), numbers: [] },
    ]);
    const shifted = expandBeatorajaJudgeDestinations(judges).filter((d) => d.offsets !== undefined);
    expect(shifted.map((d) => d.id)).toEqual(['pg', 'gr', 'gd', 'pg2']);
  });

  describe('the combo number of a full gauge', () => {
    const at = (id: string, x: number) => ({ id, dst: [{ time: 0, x, y: 0, w: 10, h: 10 }] });
    const expand = (images: number, numbers: number) =>
      expandBeatorajaJudgeDestinations(
        normalizeBeatorajaJudges([
          {
            id: 2010,
            index: 0,
            images: Array.from({ length: images }, (_, i) => at(`word${i}`, 100 * i)),
            numbers: Array.from({ length: numbers }, (_, i) => at(`count${i}`, i)),
          },
        ]),
      )
        .filter((d) => String(d.id).startsWith('count'))
        .map((d) => {
          const x = (record: unknown): number => (record as { dst: Array<{ x: number }> }).dst[0]!.x;
          return { id: d.id, op: d.op, x: x(d) + x(d.parent) };
        });

    it('takes slot 6 beside the word of slot 6', () => {
      expect(expand(7, 7)).toEqual([
        { id: 'count0', op: [241, -90100, HIDDEN], x: 0 },
        { id: 'count1', op: [242, HIDDEN], x: 101 },
        { id: 'count2', op: [243, HIDDEN], x: 202 },
        { id: 'count6', op: [241, 90100, HIDDEN], x: 606 },
      ]);
    });

    it("keeps PERFECT's number when slot 6 has none, beside the word that shows", () => {
      expect(expand(7, 6).at(-1)).toEqual({ id: 'count0', op: [241, 90100, HIDDEN], x: 600 });
    });

    it('needs no second number without a slot 6', () => {
      expect(expand(6, 6).map((d) => d.id)).toEqual(['count0', 'count1', 'count2']);
    });
  });
});

describe('placeBeatorajaJudgeDestinations', () => {
  const judge = (id: string, index = 0) => ({ id, index, images: [{ id: `${id}-word` }], numbers: [] });
  const ids = (destinations: ReadonlyArray<unknown>) => destinations.map((d) => (d as { id: unknown }).id);

  it('puts the judge where the skin names it, below what comes after', () => {
    const placed = placeBeatorajaJudgeDestinations(
      [{ id: 'lane' }, { id: 2010 }, { id: 'cover' }],
      normalizeBeatorajaJudges([{ ...judge('x'), id: 2010 }]),
    );
    expect(ids(placed)).toEqual(['lane', 'x-word', 'cover']);
  });

  it('leaves out a judge no destination names', () => {
    // ModernChic declares `def`, `laneCoverRest_{1,2}` and `constantRest_{1,2}` and names the layout the player chose.
    const judges = normalizeBeatorajaJudges([judge('def'), judge('laneCoverRest_1'), judge('constantRest_2')]);
    expect(ids(placeBeatorajaJudgeDestinations([{ id: 'def' }], judges))).toEqual(['def-word']);
  });

  it('keeps a judge inside the condition it was written in', () => {
    // Default `play5.json` writes the anchor in a block for each play side.
    const placed = placeBeatorajaJudgeDestinations(
      [
        { if: [920], values: [{ id: 'a' }, { id: 'def' }] },
        { if: [921], value: { id: 'def' } },
      ],
      normalizeBeatorajaJudges([judge('def')]),
    ) as Array<{ if: number[]; values: unknown[] }>;
    expect(placed.map((entry) => [entry.if, ids(entry.values)])).toEqual([
      [[920], ['a', 'def-word']],
      [[921], ['def-word']],
    ]);
  });

  it('adds the conditions of an anchor that has keyframes, and ignores them without', () => {
    const judges = normalizeBeatorajaJudges([judge('def')]);
    const dst = [{ time: 0, x: 0, y: 0, w: 1, h: 1 }];
    expect(placeBeatorajaJudgeDestinations([{ id: 'def', op: [32], dst }], judges)).toMatchObject([
      { op: [241, HIDDEN, 32] },
    ]);
    expect(placeBeatorajaJudgeDestinations([{ id: 'def', op: [32] }], judges)).toMatchObject([{ op: [241, HIDDEN] }]);
  });

  it('returns nothing for a missing destination list and the list itself without judges', () => {
    expect(placeBeatorajaJudgeDestinations(undefined, normalizeBeatorajaJudges([judge('def')]))).toEqual([]);
    const destinations = [{ id: 'a' }];
    expect(placeBeatorajaJudgeDestinations(destinations, [])).toBe(destinations);
  });
});

describe('what a judge passes on to its words and numbers', () => {
  const dst = [{ time: 0, x: 0, y: 0, w: 10, h: 10, clip_x: 0, clip_y: 0, clip_w: 5, clip_h: 5 }];
  const judges = normalizeBeatorajaJudges([
    { id: 'judge', index: 0, images: [{ id: 'word', dst }], numbers: [{ id: 'count', dst }] },
  ]);

  it('leaves their clip out: `SkinJudge` draws them past the one of its own object', () => {
    const groups = normalizeBeatorajaDestinations(expandBeatorajaJudgeDestinations(judges));
    expect(groups.map((group) => group.dst[0]!.clip)).toEqual([undefined, undefined]);
  });

  it('puts the Lua conditions of its destination on both', () => {
    const condition = { kind: 'beatoraja-lua-function', evaluate: () => true, dispose: () => {} };
    const placed = placeBeatorajaJudgeDestinations([{ id: 'judge', op: [32, condition], dst: [{}] }], judges);
    for (const group of normalizeBeatorajaDestinations(placed)) {
      expect(group.op).toContain(32);
      expect(group.opFunctions).toEqual([condition]);
    }
  });
});
