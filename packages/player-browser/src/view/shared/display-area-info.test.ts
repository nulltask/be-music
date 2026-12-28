import { describe, expect, test, vi } from 'vite-plus/test';

// Node has no canvas to measure text with: the figures are as wide as half their size, and their draws are recorded.
const drawn = vi.hoisted(() => [] as { text: string; fill: number | undefined }[]);
vi.mock('../../skins/pixi-kit/hud-text.ts', () => ({
  measureHUDNumber: (text: string, options: { size?: number }) => text.length * (options.size ?? 0) * 0.5,
  addHUDNumber: (_layer: unknown, text: string, _x: number, _y: number, options: { fill?: number }) => {
    drawn.push({ text, fill: options.fill });
    return [];
  },
}));
import {
  measureLayer,
  resolveDisplayAreaBox,
  resolveDisplayAreaLabels,
  type DisplayAreaLane,
} from './display-area-info.ts';

const lanes: DisplayAreaLane[] = [
  { side: '1P', x: 10, w: 20, top: 20, bottom: 420 },
  { side: '1P', x: 30, w: 20, top: 20, bottom: 420 },
  { side: '2P', x: 110, w: 40, top: 20, bottom: 420 },
];
const covers = [
  { side: '1P' as const, sudden: 0.25, hidden: 0, lift: 0 },
  { side: '2P' as const, sudden: 0.5, hidden: 0, lift: 0.2 },
];
const input = { lanes, covers, visibleMs: (cover: (typeof covers)[number]) => (cover.side === '1P' ? 500 : 300) };

describe('AC 34 display-area information', () => {
  test('uses the base lane for SUDDEN and the actual raised line for LIFT', () => {
    expect(
      resolveDisplayAreaLabels({
        mode: 'ON',
        lanes: [{ side: '1P', x: 10, w: 40, top: 20, bottom: 320, baseBottom: 420 }],
        covers: [{ side: '1P', sudden: 0.15, hidden: 0, lift: 0.25 }],
        visibleMs: () => 500,
      }),
    ).toEqual([
      { side: '1P', edge: 'sudden', x: 30, y: 80, width: 40, length: 150, green: 300 },
      { side: '1P', edge: 'lift', x: 30, y: 320, width: 40, length: 250, green: 300 },
    ]);
  });

  test('OFF leaves authored skin information alone', () => {
    expect(resolveDisplayAreaLabels({ ...input, mode: 'OFF' })).toEqual([]);
  });
  test('ON places cover length and green number at each side’s cover and LIFT edges', () => {
    expect(resolveDisplayAreaLabels({ ...input, mode: 'ON' })).toEqual([
      { side: '1P', edge: 'sudden', x: 30, y: 120, width: 40, length: 250, green: 300 },
      { side: '2P', edge: 'sudden', x: 130, y: 220, width: 40, length: 500, green: 180 },
      { side: '2P', edge: 'lift', x: 130, y: 420, width: 40, length: 200, green: 180 },
    ]);
  });
  test('the source’s restricted modes select only their respective edges', () => {
    expect(resolveDisplayAreaLabels({ ...input, mode: 'SUDDEN_ONLY' }).map((value) => value.edge)).toEqual([
      'sudden',
      'sudden',
    ]);
    expect(resolveDisplayAreaLabels({ ...input, mode: 'HIDDEN_LIFT_ONLY' }).map((value) => value.edge)).toEqual([
      'lift',
    ]);
    expect(
      resolveDisplayAreaLabels({
        ...input,
        covers: [{ side: '1P', sudden: 0, hidden: 0.1, lift: 0 }],
        mode: 'HIDDEN_LIFT_ONLY',
      })[0],
    ).toMatchObject({ edge: 'hidden', y: 380, length: 100 });
  });
  test('numbers are AC’s: lengths on 0–999 rounded up, green numbers rounded up', () => {
    const [sudden, lift] = resolveDisplayAreaLabels({
      mode: 'ON',
      lanes,
      covers: [{ side: '1P', sudden: 482 / 723, hidden: 0, lift: 30 / 723 }],
      visibleMs: () => 873.4,
    });
    expect(sudden).toMatchObject({ edge: 'sudden', length: 666, green: 525 });
    expect(lift).toMatchObject({ edge: 'lift', length: 42, green: 525 });
  });
  test('a sliding cover keeps its box on the drawn edge and shows the numbers of its setting', () => {
    const [sudden] = resolveDisplayAreaLabels({
      mode: 'SUDDEN_ONLY',
      lanes,
      covers: [{ side: '1P', sudden: 0.1, hidden: 0, lift: 0 }],
      settled: [{ side: '1P', sudden: 0.25, hidden: 0, lift: 0 }],
      visibleMs: (cover) => (1 - cover.sudden) * 1000,
    });
    expect(sudden).toMatchObject({ y: 60, length: 250, green: 450 });
    expect(
      resolveDisplayAreaLabels({
        mode: 'ON',
        lanes,
        covers: [{ side: '1P', sudden: 0.1, hidden: 0, lift: 0 }],
        settled: [{ side: '1P', sudden: 0, hidden: 0, lift: 0 }],
        visibleMs: () => 500,
      }),
    ).toEqual([]);
  });
  test('HIDDEN+ and LIFT each get a label when both are on', () => {
    expect(
      resolveDisplayAreaLabels({
        ...input,
        covers: [{ side: '1P', sudden: 0, hidden: 0.1, lift: 0.2 }],
        mode: 'HIDDEN_LIFT_ONLY',
      }).map((label) => [label.edge, label.y, label.length]),
    ).toEqual([
      ['hidden', 300, 100],
      ['lift', 420, 200],
    ]);
  });
  test('missing lanes, disabled covers and unknown visible time do not fabricate values', () => {
    expect(resolveDisplayAreaLabels({ ...input, lanes: [], mode: 'ON' })).toEqual([]);
    expect(
      resolveDisplayAreaLabels({ ...input, covers: [{ side: '1P', sudden: 0, hidden: 0, lift: 0 }], mode: 'ON' }),
    ).toEqual([]);
    expect(resolveDisplayAreaLabels({ ...input, visibleMs: () => undefined, mode: 'ON' })[0]?.green).toBeUndefined();
  });
});

test('Canvas readouts update, hide and release with the view', async () => {
  const { Container } = await import('pixi.js');
  const { DisplayAreaInfoOverlay } = await import('./display-area-info.ts');
  const root = new Container();
  const overlay = new DisplayAreaInfoOverlay();
  overlay.attachCanvas(root);
  overlay.update(
    resolveDisplayAreaLabels({ ...input, mode: 'ON' }),
    { width: 640, height: 480 },
    { width: 960, height: 540 },
  );
  const layer = root.getChildByLabel('display-area-info') as InstanceType<typeof Container>;
  const boxes = layer.children
    .flatMap((child) => (child as InstanceType<typeof Container>).children)
    .filter((child) => child.visible && child.label.startsWith('display-area-info:'))
    .map((child) => child.label);
  expect(boxes).toEqual(['display-area-info:1P:sudden', 'display-area-info:2P:sudden', 'display-area-info:2P:lift']);
  expect(drawn.map((entry) => entry.text)).toEqual(
    ['SUD-LENGTH', '250', 'NOTES-TIME', '300'].concat(
      ['SUD-LENGTH', '500', 'NOTES-TIME', '180'],
      ['LIFT-LENGTH', '200', 'NOTES-TIME', '180'],
    ),
  );
  expect(drawn[3]!.fill).toBe(0x80ff55);
  overlay.update([], { width: 640, height: 480 }, { width: 960, height: 540 });
  expect(layer.visible).toBe(false);
  overlay.detach();
  expect(root.children).toHaveLength(0);
  overlay.dispose();
  expect(layer.destroyed).toBe(true);
  root.destroy();
});

describe('display-area box', () => {
  // Every character half the size wide: a caption of 10 at size 50 is 250 wide, 4 figures at 100 are 200.
  const measure = (text: string, size: number) => text.length * size * 0.5;

  test('hangs above a SUDDEN+ edge and below a LIFT edge, centred on the lanes', () => {
    const sudden = resolveDisplayAreaBox({ edge: 'sudden', x: 100, y: 200, width: 1000 }, 480, measure);
    expect(sudden.size).toBe(12);
    expect(sudden.top + sudden.height).toBeCloseTo(200);
    expect(sudden.left + sudden.width / 2).toBeCloseTo(100);
    const lift = resolveDisplayAreaBox({ edge: 'lift', x: 100, y: 400, width: 1000 }, 480, measure);
    expect(lift.top).toBe(400);
    expect(lift.captionY).toBeLessThan(lift.figureY);
    expect(lift.lengthX).toBeLessThan(lift.greenX);
  });

  test('shrinks the figures until the box fits the lanes', () => {
    const box = resolveDisplayAreaBox({ edge: 'hidden', x: 0, y: 0, width: 60 }, 480, measure);
    expect(box.width).toBeCloseTo(60);
    expect(box.size).toBeLessThan(12);
  });
});

describe('DOM overlay layer size', () => {
  test("uses the layer's own CSS box, not the renderer's screen", () => {
    const layer = { clientWidth: 855, clientHeight: 924 } as HTMLElement;
    expect(measureLayer(layer, { width: 800, height: 828 })).toEqual({ width: 855, height: 924 });
  });

  test('falls back to the screen before the layer is laid out', () => {
    const layer = { clientWidth: 0, clientHeight: 0 } as HTMLElement;
    expect(measureLayer(layer, { width: 800, height: 828 })).toEqual({ width: 800, height: 828 });
  });
});
