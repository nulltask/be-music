import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaGaugeFlickerAlpha,
  beatorajaGaugeModeFromString,
  BEATORAJA_GAUGE_ANIMATION,
  BEATORAJA_GAUGE_MODE,
  computeBeatorajaGaugeAnimation,
  expandBeatorajaGaugeNodes,
  gaugeExBase,
  normalizeBeatorajaGauge,
  pickBeatorajaGaugeNode,
  resolveBeatorajaGaugeParts,
  resolveBeatorajaResultGaugeFill,
  type BeatorajaGaugeElement,
  type BeatorajaGaugeState,
} from './gauge.ts';

function makeGauge(
  overrides: Partial<BeatorajaGaugeElement> & Pick<BeatorajaGaugeElement, 'nodes'>,
): BeatorajaGaugeElement {
  return {
    id: 'gauge',
    parts: 50,
    type: BEATORAJA_GAUGE_ANIMATION.RANDOM,
    range: 3,
    cycle: 33,
    starttime: 0,
    endtime: 500,
    ifCodes: [],
    ...overrides,
  };
}

function state(value: number, max = 100, border = 80, mode: number = BEATORAJA_GAUGE_MODE.NORMAL): BeatorajaGaugeState {
  return { value, max, border, mode };
}

describe('gaugeExBase', () => {
  it('returns mode * 6 for modes below CLASS', () => {
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.ASSISTEASY)).toBe(0);
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.NORMAL)).toBe(12);
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.HARD)).toBe(18);
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.HAZARD)).toBe(30);
  });
  it('CLASS / EXCLASS / EXHARDCLASS reuse HARD / EXHARD / HAZARD slabs', () => {
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.CLASS)).toBe(18); // == HARD
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.EXCLASS)).toBe(24); // == EXHARD
    expect(gaugeExBase(BEATORAJA_GAUGE_MODE.EXHARDCLASS)).toBe(30); // == HAZARD
  });
});

describe('beatorajaGaugeModeFromString', () => {
  it('maps the engine gauge ids to GrooveGauge ints', () => {
    expect(beatorajaGaugeModeFromString('GROOVE')).toBe(BEATORAJA_GAUGE_MODE.NORMAL);
    expect(beatorajaGaugeModeFromString('EASY')).toBe(BEATORAJA_GAUGE_MODE.EASY);
    expect(beatorajaGaugeModeFromString('HARD')).toBe(BEATORAJA_GAUGE_MODE.HARD);
    expect(beatorajaGaugeModeFromString('DEATH')).toBe(BEATORAJA_GAUGE_MODE.HAZARD);
  });
  it("maps a course stage's gauge onto the class gauges", () => {
    expect(beatorajaGaugeModeFromString('CLASS')).toBe(BEATORAJA_GAUGE_MODE.CLASS);
    expect(beatorajaGaugeModeFromString('EXCLASS')).toBe(BEATORAJA_GAUGE_MODE.EXCLASS);
    expect(beatorajaGaugeModeFromString('EXHARDCLASS')).toBe(BEATORAJA_GAUGE_MODE.EXHARDCLASS);
    // LR2's course gauges, by their line.
    for (const id of ['GRADE', 'COURSE', 'COURSE-EASY']) {
      expect(beatorajaGaugeModeFromString(id)).toBe(BEATORAJA_GAUGE_MODE.CLASS);
    }
    for (const id of ['GRADE-HARD', 'COURSE-HARD']) {
      expect(beatorajaGaugeModeFromString(id)).toBe(BEATORAJA_GAUGE_MODE.EXCLASS);
    }
    for (const id of ['GRADE-DEATH', 'COURSE-DEATH']) {
      expect(beatorajaGaugeModeFromString(id)).toBe(BEATORAJA_GAUGE_MODE.EXHARDCLASS);
    }
  });
  it("maps LR2's attack gauges and plugout's gauges onto the nearest one", () => {
    for (const id of ['P-ATTACK', 'G-ATTACK']) {
      expect(beatorajaGaugeModeFromString(id)).toBe(BEATORAJA_GAUGE_MODE.HARD);
    }
    expect(beatorajaGaugeModeFromString('EX-NORMAL')).toBe(BEATORAJA_GAUGE_MODE.NORMAL);
    expect(beatorajaGaugeModeFromString('EX-EASY')).toBe(BEATORAJA_GAUGE_MODE.EASY);
    for (const name of ['EX-HAZARD', 'EX-DEATH']) {
      expect(beatorajaGaugeModeFromString(name)).toBe(BEATORAJA_GAUGE_MODE.HAZARD);
    }
    expect(beatorajaGaugeModeFromString('GRADE-EASY')).toBe(BEATORAJA_GAUGE_MODE.CLASS);
    for (const id of ['GRADE-HAZARD', 'COURSE-EX-HARD', 'COURSE-EX-HAZARD']) {
      expect(beatorajaGaugeModeFromString(id)).toBe(BEATORAJA_GAUGE_MODE.EXHARDCLASS);
    }
  });
  it('defaults to NORMAL for an unknown gauge and for none', () => {
    expect(beatorajaGaugeModeFromString(undefined)).toBe(BEATORAJA_GAUGE_MODE.NORMAL);
    expect(beatorajaGaugeModeFromString('NOPE')).toBe(BEATORAJA_GAUGE_MODE.NORMAL);
  });
});

describe('pickBeatorajaGaugeNode (non-FLICKERING)', () => {
  // 12-node strip ≥ NORMAL slab (exgauge=12). Layout per beatoraja's `SkinGauge.draw()`:
  //   [filled-above, filled-below, transition-above, transition-below, top-above, top-below]
  // We populate enough slots that NORMAL's exgauge=12 lands inside the array.
  const nodes = [
    // ASSISTEASY slab (exgauge 0)
    'a-fill-a',
    'a-fill-b',
    'a-tail-a',
    'a-tail-b',
    'a-top-a',
    'a-top-b',
    // EASY slab (exgauge 6)
    'e-fill-a',
    'e-fill-b',
    'e-tail-a',
    'e-tail-b',
    'e-top-a',
    'e-top-b',
    // NORMAL slab (exgauge 12)
    'n-fill-a',
    'n-fill-b',
    'n-tail-a',
    'n-tail-b',
    'n-top-a',
    'n-top-b',
  ];
  const gauge = makeGauge({ nodes, parts: 10, type: BEATORAJA_GAUGE_ANIMATION.RANDOM });

  it('top cell (i == notes) picks frame slot 4 (top)', () => {
    // value=50 / max=100 / parts=10 → notes = floor(50*10/100) = 5. Cell index 4 (1-indexed
    // i=5) is the top.
    const pick = pickBeatorajaGaugeNode(gauge, 4, state(50), 0);
    // Cell border for i=5: 5*100/10 = 50. Gauge border = 80, so cellBorder < border → +1
    // (danger zone). Index = 12 + 4 + 1 = 17 → 'n-top-b'.
    expect(pick?.nodeId).toBe('n-top-b');
    expect(pick?.lit).toBe(true);
    expect(pick?.danger).toBe(true);
  });

  it('above-clear-border cells get the no-danger variant (offset+0)', () => {
    // Cell index 7 (i=8): cellBorder = 80 = border → NOT danger (cellBorder < border is false).
    // value=100 → notes=10. i=8 < notes=10 → offset=0 (filled). animation=0 → notes-animation=10
    // → 10 > 8 ✓ → offset 0. Index = 12 + 0 + 0 = 12 → 'n-fill-a'.
    const pick = pickBeatorajaGaugeNode(gauge, 7, state(100), 0);
    expect(pick?.nodeId).toBe('n-fill-a');
    expect(pick?.danger).toBe(false);
  });

  it('cells in the transition tail (notes - animation <= i < notes) pick offset 2', () => {
    // value=100 → notes=10. animation=2. i=9 (1-indexed): notes - animation = 8, i >= 8, i <
    // notes (10), and i != notes → frameOffset = 2 (transition).
    const pick = pickBeatorajaGaugeNode(gauge, 8, state(100), 2);
    // Cell border = 9*100/10 = 90 ≥ 80 → not danger. Index = 12 + 2 + 0 = 14 → 'n-tail-a'.
    expect(pick?.nodeId).toBe('n-tail-a');
  });

  it('cells above the top (i > notes) pick offset 2 (= the empty transition slab)', () => {
    // value=10 → notes=1. Cell i=5 (index 4): i > notes AND `notes - animation` (= 1) is NOT
    // greater than i (5), so the picker falls through to frameOffset=2 — the "empty slab"
    // beatoraja paints above the current top.
    const pick = pickBeatorajaGaugeNode(gauge, 4, state(10), 0);
    expect(pick?.lit).toBe(false);
    // Cell border 50 < 80 → danger. Index = 12 + 2 + 1 = 15 → 'n-tail-b'.
    expect(pick?.nodeId).toBe('n-tail-b');
  });

  it('uses ASSISTEASY slab when state.mode = ASSISTEASY', () => {
    const pick = pickBeatorajaGaugeNode(gauge, 4, state(50, 100, 80, BEATORAJA_GAUGE_MODE.ASSISTEASY), 0);
    // exgauge = 0. Top cell (i=5=notes) → offset 4. cellBorder 50 < 80 → +1. Index = 0+4+1 = 5
    // → 'a-top-b'.
    expect(pick?.nodeId).toBe('a-top-b');
  });
});

describe('pickBeatorajaGaugeNode (FLICKERING)', () => {
  const nodes = ['n-fill-a', 'n-fill-b', 'n-tail-a', 'n-tail-b', 'n-top-a', 'n-top-b'];
  const gauge = makeGauge({
    nodes,
    parts: 10,
    type: BEATORAJA_GAUGE_ANIMATION.FLICKERING,
    cycle: 1500,
  });

  it('lit cells use offset 0 (filled), off cells use offset 2 (empty)', () => {
    // value=100 → notes=10. Cell i=5 (index 4): i ≤ notes → offset 0. cellBorder 50 < 80
    // → +1. Index = 0 + 0 + 1 = 1 → 'n-fill-b'. (mode=ASSISTEASY since exgauge=0 default)
    const pick = pickBeatorajaGaugeNode(gauge, 4, state(100, 100, 80, BEATORAJA_GAUGE_MODE.ASSISTEASY), 0);
    expect(pick?.nodeId).toBe('n-fill-b');
    // Cell i=8 (index 7) with value=20 → notes=2 → i > notes → offset 2. cellBorder 80 ≥ 80
    // → not danger. Index = 0 + 2 + 0 = 2 → 'n-tail-a'.
    const empty = pickBeatorajaGaugeNode(gauge, 7, state(20, 100, 80, BEATORAJA_GAUGE_MODE.ASSISTEASY), 0);
    expect(empty?.nodeId).toBe('n-tail-a');
  });

  it('emits a flickerOverlayId at the topmost lit cell (i == notes)', () => {
    // value=50 → notes=5. Cell i=5 (index 4) gets the overlay. Overlay index = 0 + 4 + 1 = 5
    // → 'n-top-b'.
    const pick = pickBeatorajaGaugeNode(gauge, 4, state(50, 100, 80, BEATORAJA_GAUGE_MODE.ASSISTEASY), 0);
    expect(pick?.flickerOverlayId).toBe('n-top-b');
    // Other cells don't get the overlay.
    const tail = pickBeatorajaGaugeNode(gauge, 3, state(50, 100, 80, BEATORAJA_GAUGE_MODE.ASSISTEASY), 0);
    expect(tail?.flickerOverlayId).toBeUndefined();
  });
});

describe('computeBeatorajaGaugeAnimation', () => {
  it('returns 0 when range is 0', () => {
    const g = makeGauge({ nodes: ['x'], range: 0, cycle: 100 });
    expect(computeBeatorajaGaugeAnimation(g, 500)).toBe(0);
  });

  it('INCLEASE climbs by `range` per cycle, modulo (range+1)', () => {
    // range=3, cycle=100. period = 4. Per-cycle increment = 3.
    // cycle 0 → 0, cycle 1 → 3, cycle 2 → 6 % 4 = 2, cycle 3 → 9 % 4 = 1.
    const g = makeGauge({ nodes: ['x'], range: 3, cycle: 100, type: BEATORAJA_GAUGE_ANIMATION.INCLEASE });
    expect(computeBeatorajaGaugeAnimation(g, 0)).toBe(0);
    expect(computeBeatorajaGaugeAnimation(g, 100)).toBe(3);
    expect(computeBeatorajaGaugeAnimation(g, 200)).toBe(2);
    expect(computeBeatorajaGaugeAnimation(g, 300)).toBe(1);
  });

  it('DECLEASE increments by 1 per cycle, modulo (range+1)', () => {
    const g = makeGauge({ nodes: ['x'], range: 3, cycle: 100, type: BEATORAJA_GAUGE_ANIMATION.DECLEASE });
    expect(computeBeatorajaGaugeAnimation(g, 0)).toBe(0);
    expect(computeBeatorajaGaugeAnimation(g, 100)).toBe(1);
    expect(computeBeatorajaGaugeAnimation(g, 400)).toBe(0); // wrap
  });

  it('RANDOM produces a deterministic but cycle-stable value (deterministic seed)', () => {
    const g = makeGauge({ nodes: ['x'], range: 3, cycle: 100, type: BEATORAJA_GAUGE_ANIMATION.RANDOM });
    // Same `nowMs` → same animation value (no per-frame instability).
    const a = computeBeatorajaGaugeAnimation(g, 250);
    const b = computeBeatorajaGaugeAnimation(g, 250);
    expect(a).toBe(b);
    // Different cycle → different value (probabilistically).
    expect(computeBeatorajaGaugeAnimation(g, 250)).not.toBe(computeBeatorajaGaugeAnimation(g, 350));
  });
});

describe('normalizeBeatorajaGauge', () => {
  it('reads `type` and `cycle` so the renderer can pick the right animation style', () => {
    const out = normalizeBeatorajaGauge({
      id: 'g',
      nodes: ['n1', 'e1'],
      type: BEATORAJA_GAUGE_ANIMATION.FLICKERING,
      cycle: 1500,
      parts: 24,
    });
    expect(out).toMatchObject({
      id: 'g',
      type: BEATORAJA_GAUGE_ANIMATION.FLICKERING,
      cycle: 1500,
      parts: 24,
    });
  });
});

describe('expandBeatorajaGaugeNodes', () => {
  const names = (count: number) => Array.from({ length: count }, (_, index) => `n${index}`);

  it('repeats 4 nodes in every gauge mode, the tip as the lit cell', () => {
    const slab = ['n0', 'n1', 'n2', 'n3', 'n0', 'n1'];
    expect(expandBeatorajaGaugeNodes(names(4))).toEqual([...slab, ...slab, ...slab, ...slab, ...slab, ...slab]);
  });

  it('gives NORMAL and HARD the first 4 of 8 nodes and the other modes the rest', () => {
    const own = ['n0', 'n1', 'n2', 'n3', 'n0', 'n1'];
    const other = ['n4', 'n5', 'n6', 'n7', 'n4', 'n5'];
    expect(expandBeatorajaGaugeNodes(names(8))).toEqual([...other, ...other, ...own, ...own, ...other, ...other]);
  });

  it('takes the tips of 12 nodes from the last 4', () => {
    const own = ['n0', 'n1', 'n2', 'n3', 'n8', 'n9'];
    const other = ['n4', 'n5', 'n6', 'n7', 'n10', 'n11'];
    expect(expandBeatorajaGaugeNodes(names(12))).toEqual([...other, ...other, ...own, ...own, ...other, ...other]);
  });

  it('keeps 36 nodes, and any other count, as authored', () => {
    expect(expandBeatorajaGaugeNodes(names(36))).toEqual(names(36));
    expect(expandBeatorajaGaugeNodes(names(6))).toEqual(names(6));
  });

  it('expands the nodes of a normalized gauge, so each mode finds its own', () => {
    const gauge = normalizeBeatorajaGauge({ id: 'g', nodes: ['red', 'blue', 'red-off', 'blue-off'], parts: 10 })!;
    expect(gauge.nodes).toHaveLength(36);
    expect(pickBeatorajaGaugeNode(gauge, 9, state(100), 0)?.nodeId).toBe('red');
    expect(pickBeatorajaGaugeNode(gauge, 0, state(100), 0)?.nodeId).toBe('blue');
    expect(pickBeatorajaGaugeNode(gauge, 9, state(10, 100, 0, BEATORAJA_GAUGE_MODE.EXHARD), 0)?.nodeId).toBe('red-off');
  });
});

describe('beatorajaGaugeFlickerAlpha', () => {
  it('runs up over half the cycle and down over the other', () => {
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 0)).toBe(0);
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 25)).toBe(0.5);
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 50)).toBe(1);
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 51)).toBe(1);
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 101)).toBe(0);
    expect(beatorajaGaugeFlickerAlpha({ cycle: 102 }, 102 + 25)).toBe(0.5);
  });
  it('stays lit for a cycle too short to flicker', () => {
    expect(beatorajaGaugeFlickerAlpha({ cycle: 0 }, 10)).toBe(1);
  });
});

describe('resolveBeatorajaResultGaugeFill', () => {
  const gauge = { starttime: 1000, endtime: 2000 };
  it('holds the minimum, then fills up to the final value', () => {
    const at = (ms: number, mode?: number) =>
      resolveBeatorajaResultGaugeFill(gauge, state(60, 100, 80, mode), ms).value;
    expect(at(0)).toBe(2);
    expect(at(0, BEATORAJA_GAUGE_MODE.HARD)).toBe(0);
    expect(at(1010)).toBe(2);
    expect(at(1300)).toBe(30);
    expect(at(1700)).toBe(60);
    expect(at(2000)).toBe(60);
  });
});

describe('resolveBeatorajaGaugeParts', () => {
  const survival = { max: 100, border: 0 };
  it('keeps the cells whose edges meet every border', () => {
    expect(resolveBeatorajaGaugeParts(50, [{ max: 100, border: 60 }, { max: 100, border: 80 }, survival])).toBe(50);
  });
  it('takes the most cells a border asks for', () => {
    // 72 cells of a gauge of 120 would meet 85 but for the 32-bit floats; 96 cells of 1.25 do.
    expect(resolveBeatorajaGaugeParts(50, [{ max: 120, border: 65 }, { max: 120, border: 85 }, survival])).toBe(96);
    expect(resolveBeatorajaGaugeParts(100, [{ max: 120, border: 85 }, survival])).toBe(120);
    expect(resolveBeatorajaGaugeParts(50, [{ max: 100, border: 75 }])).toBe(64);
  });
  it('keeps the parts when nothing up to the maximum meets a border', () => {
    expect(resolveBeatorajaGaugeParts(50, [])).toBe(50);
    expect(resolveBeatorajaGaugeParts(200, [{ max: 100, border: 80 }])).toBe(200);
  });
});
