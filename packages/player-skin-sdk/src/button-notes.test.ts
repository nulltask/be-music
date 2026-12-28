import { resolveLR2LaneIndex } from '@be-music/player-engine/lanes';
import { describe, expect, it } from 'vite-plus/test';
import {
  BUTTON_NOTE_LOOKS,
  buttonKeyCircle,
  buttonLaneColor,
  buttonNoteBars,
  buttonNoteBody,
  fillButtonNote,
  fillRoundBar,
  resolveButtonColor,
  resolveButtonNoteHeight,
} from './button-notes.ts';

const COLORS = ['white', 'yellow', 'green', 'blue', 'red', 'blue', 'green', 'yellow', 'white'];

function recorder() {
  const calls: string[] = [];
  const ctx = {
    fillStyle: '' as unknown,
    globalAlpha: 1,
    calls,
    beginPath: () => calls.push('beginPath'),
    arc: (x: number, y: number, r: number) => calls.push(`arc ${x},${y},${r}`),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push(`fill ${String(ctx.fillStyle)} ${ctx.globalAlpha}`),
  };
  return ctx;
}

describe('resolveButtonColor', () => {
  it.each([
    ['PMS-STD', ['11', '12', '13', '14', '15', '22', '23', '24', '25']],
    ['PMS-COMPAT', ['11', '12', '13', '14', '15', '18', '19', '16', '17']],
  ])('gives the nine %s lanes their button colours', (_, channels) => {
    const byLane = channels
      .map((channel) => resolveLR2LaneIndex(channel, '9'))
      .sort((a, b) => a - b)
      .map((lane) => resolveButtonColor(lane, '9'));
    expect(byLane).toEqual(COLORS);
  });

  it('gives no colour outside 9 KEY or off its lanes', () => {
    expect(resolveButtonColor(1, '7')).toBeUndefined();
    expect(resolveButtonColor(1, 'generic-9')).toBeUndefined();
    expect(resolveButtonColor(1, undefined)).toBeUndefined();
    expect(resolveButtonColor(0, '9')).toBeUndefined();
    expect(resolveButtonColor(-1, '9')).toBeUndefined();
    expect(resolveButtonColor(10, '9')).toBeUndefined();
  });
});

describe('buttonLaneColor', () => {
  const channels = (color: number) => [color >> 16, (color >> 8) & 0xff, color & 0xff];

  it("tints the skin's lane colour with the button's, and stays dark enough for the notes", () => {
    for (const [color, { face }] of Object.entries(BUTTON_NOTE_LOOKS)) {
      const bed = channels(0x152031);
      const lane = channels(buttonLaneColor(color as keyof typeof BUTTON_NOTE_LOOKS, 0x152031));
      channels(face).forEach((value, index) => {
        expect(lane[index]).toBe(Math.round(bed[index]! + (value - bed[index]!) * 0.15));
        expect(lane[index]).toBeLessThan(90);
      });
    }
  });

  it('gives each button colour its own lane', () => {
    const lanes = Object.keys(BUTTON_NOTE_LOOKS).map((color) =>
      buttonLaneColor(color as keyof typeof BUTTON_NOTE_LOOKS, 0x050201),
    );
    expect(new Set(lanes).size).toBe(lanes.length);
  });
});

describe('buttonKeyCircle', () => {
  it('is the largest circle that fits the lane and the strip, a pixel clear of its neighbours', () => {
    expect(buttonKeyCircle(100, 24, 200, 40)).toEqual({ x: 112, y: 220, radius: 11 });
    expect(buttonKeyCircle(100, 40, 200, 20)).toEqual({ x: 120, y: 210, radius: 9 });
  });

  it('never shrinks to nothing', () => {
    expect(buttonKeyCircle(0, 1, 0, 1).radius).toBe(1);
  });
});

describe('resolveButtonNoteHeight', () => {
  it("is half the white lane's width on every lane", () => {
    expect(resolveButtonNoteHeight(24, 24)).toBe(12);
    expect(resolveButtonNoteHeight(19, 24)).toBe(12);
    expect(resolveButtonNoteHeight(40)).toBe(20);
  });

  it('is even, so the judgement position splits it on a whole pixel', () => {
    for (let width = 1; width <= 80; width += 1) expect(resolveButtonNoteHeight(width) % 2).toBe(0);
  });

  it('never gets too thin to read', () => {
    expect(resolveButtonNoteHeight(2)).toBe(4);
    expect(resolveButtonNoteHeight(0)).toBe(4);
    expect(resolveButtonNoteHeight(Number.NaN)).toBe(4);
  });
});

describe('buttonNoteBars', () => {
  it('stacks a face and a gloss inside a base that is centred on the judgement position', () => {
    const [base, face, gloss] = buttonNoteBars('green', 100, 24, 200, 12);
    expect(base).toEqual({ x: 100, y: 194, w: 24, h: 12, color: BUTTON_NOTE_LOOKS.green.shade, alpha: 1 });
    expect(face!.color).toBe(BUTTON_NOTE_LOOKS.green.face);
    for (const bar of [face!, gloss!]) {
      expect(bar.x).toBeGreaterThan(base!.x);
      expect(bar.x + bar.w).toBeLessThan(base!.x + base!.w);
      expect(bar.x + bar.w / 2).toBeCloseTo(112);
      expect(bar.y).toBeGreaterThan(base!.y);
      expect(bar.y + bar.h).toBeLessThan(206);
    }
  });

  it.each([4, 12, 16, 40])('marks the judgement position with a line across the middle of a %i px note', (h) => {
    const line = buttonNoteBars('white', 100, 24, 200, h).at(-1)!;
    expect(line.y + line.h / 2).toBe(200);
    expect(line.h).toBeGreaterThanOrEqual(1);
    expect(line.h).toBeLessThanOrEqual(h / 4);
  });
});

it('leaves the shade out of a translucent 9 KEY note, so its bars do not add up', () => {
  const [face, ...rest] = buttonNoteBars('green', 100, 24, 200, 12, true);
  expect(face).toEqual({ x: 100, y: 194, w: 24, h: 12, color: BUTTON_NOTE_LOOKS.green.face, alpha: 1 });
  expect(rest).toEqual(buttonNoteBars('green', 100, 24, 200, 12).slice(2));
});

describe('buttonNoteBody', () => {
  const points = (polygon: number[]) =>
    Array.from({ length: polygon.length / 2 }, (_, index) => [polygon[index * 2]!, polygon[index * 2 + 1]!] as const);

  it('runs from the underside of the tail to the top of the head, along their round ends', () => {
    const body = points(buttonNoteBody(100, 24, 50, 200, 12));
    const at = (x: number) => body.filter(([px]) => Math.abs(px - x) < 1e-6).map(([, y]) => y);
    // At the lane's edges it reaches the middle of either cap; past the round ends, the caps' own edges.
    for (const x of [100, 124]) expect(at(x)).toEqual([expect.closeTo(50), expect.closeTo(200)]);
    for (const x of [106, 118]) expect(at(x)).toEqual([expect.closeTo(56), expect.closeTo(194)]);
    for (const [x, y] of body) {
      const past = Math.max(0, 106 - x, x - 118);
      expect(Math.hypot(past, y < 100 ? y - 50 : y - 200)).toBeCloseTo(6);
    }
  });

  it('keeps to its inset', () => {
    const xs = points(buttonNoteBody(100, 24, 50, 200, 12, 1)).map(([x]) => x);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([101, 123]);
  });

  it('never folds over itself while the head overlaps the tail', () => {
    const body = points(buttonNoteBody(100, 24, 196, 200, 12));
    const half = body.length / 2;
    for (let index = 0; index < half; index += 1) {
      const lower = body[body.length - 1 - index]!;
      expect(body[index]![0]).toBeCloseTo(lower[0]);
      expect(body[index]![1]).toBeLessThanOrEqual(lower[1]);
    }
  });
});

describe('fillRoundBar', () => {
  it('rounds both ends with half the height', () => {
    const ctx = recorder();
    fillRoundBar(ctx, 10, 20, 30, 12);
    expect(ctx.calls).toEqual(['beginPath', 'arc 16,26,6', 'arc 34,26,6', 'closePath', 'fill  1']);
  });

  it('draws nothing without a size', () => {
    const ctx = recorder();
    fillRoundBar(ctx, 10, 20, 0, 12);
    fillRoundBar(ctx, 10, 20, 30, -1);
    expect(ctx.calls).toEqual([]);
  });
});

it("fills a 9 KEY note in its button's colours at the given opacity", () => {
  const ctx = recorder();
  const fills = () => ctx.calls.splice(0).filter((call) => call.startsWith('fill'));
  fillButtonNote(ctx, 'white', 0, 24, 100, 12);
  expect(fills()).toEqual(['fill #aeb6c6 1', 'fill #f7f8fb 1', 'fill #ffffff 0.6', 'fill #10131c 0.55']);
  fillButtonNote(ctx, 'white', 0, 24, 100, 12, 0.5);
  expect(fills()).toEqual(['fill #f7f8fb 0.5', 'fill #ffffff 0.3', 'fill #10131c 0.275']);
});
