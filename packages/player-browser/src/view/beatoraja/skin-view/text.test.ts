import { describe, expect, it } from 'vite-plus/test';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

interface TextNode {
  readonly text: string;
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  readonly alpha: number;
  readonly tint: number;
  readonly scale: { readonly x: number; readonly y: number };
  readonly anchor: { readonly x: number };
}

/** The nodes of a skin of one text, after a frame. */
function textNodes(text: object, rect = { x: 100, y: 50, w: 200, h: 48 }, color: object = {}): readonly TextNode[] {
  const dst = [{ time: 0, ...rect, ...color }];
  const view = fixtureView({
    text: [{ id: 'title', font: 0, size: 24, constantText: 'Title', ...text }],
    destination: [fixtureDestination('title', rect, { dst })],
  });
  view.update(fixtureContext());
  return view.renderableChildren as unknown as readonly TextNode[];
}

describe('a text', () => {
  it('has a shadow in half its colour behind it, as far off as the skin says at any text size', () => {
    const offsets = { shadowOffsetX: 4, shadowOffsetY: 2, align: 2 };
    const [shadow, title, ...rest] = textNodes(offsets, undefined, { r: 255, g: 128, b: 64, a: 102 });
    expect(rest).toHaveLength(0);
    expect(title).toMatchObject({ text: 'Title', visible: true, x: 100, y: 902, tint: 0xff8040 });
    // Moved right and down whatever `shadowColor` says, which only a distance-field font reads.
    expect(shadow).toMatchObject({ text: 'Title', visible: true, x: 104, y: 904, tint: 0x7f4020 });
    expect(shadow!.alpha).toBeCloseTo(0.4);
    expect(shadow!.scale.y).toBeCloseTo(2);
    expect(shadow!.anchor.x).toBe(1);
  });

  it('has none without an offset, whatever its shadow and outline colours', () => {
    expect(textNodes({ shadowColor: '000000ff', outlineColor: 'ff0000ff', outlineWidth: 2 })).toHaveLength(1);
  });

  it('is drawn in a destination without a width too', () => {
    const [title] = textNodes({}, { x: 100, y: 50, w: 0, h: 24 });
    expect(title).toMatchObject({ visible: true, x: 100, y: 926 });
  });

  it('has the same shadow in a bitmap font', () => {
    const rect = { x: 100, y: 50, w: 200, h: 48 };
    const view = fixtureView(
      {
        text: [{ id: 'title', font: 0, size: 24, constantText: 'Title', shadowOffsetX: 3 }],
        destination: [fixtureDestination('title', rect, { dst: [{ time: 0, ...rect, r: 128, g: 0, b: 0 }] })],
      },
      { resolveFontFamily: () => 'fixture', resolveFontKind: () => 'bitmap' },
    );
    view.update(fixtureContext());
    const [shadow, title] = view.renderableChildren as unknown as readonly TextNode[];
    expect(title).toMatchObject({ x: 100, tint: 0x800000 });
    expect(shadow).toMatchObject({ x: 103, tint: 0x400000 });
  });

  it('is composed before it is drawn', () => {
    expect(textNodes({ constantText: 'e\u0301' })[0]!.text).toBe('\u00e9');
  });
});
