import { describe, expect, test } from 'vite-plus/test';
import {
  AVATAR_MAX_BYTES,
  detectAvatarType,
  GENERATED_AVATAR_VERSION,
  generatedAvatarSVG,
  generatedTeamAvatarSVG,
  prepareAvatarUpload,
} from './index.ts';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('detectAvatarType', () => {
  test('recognizes WebP, PNG and JPEG by their signatures', () => {
    expect(detectAvatarType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe('image/webp');
    expect(detectAvatarType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(detectAvatarType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
  });

  test('refuses everything else, SVG and GIF included', () => {
    expect(detectAvatarType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeUndefined();
    expect(detectAvatarType(new TextEncoder().encode('GIF89a'))).toBeUndefined();
    expect(detectAvatarType(bytes())).toBeUndefined();
  });
});

describe.each([
  ['generatedAvatarSVG', generatedAvatarSVG],
  ['generatedTeamAvatarSVG', generatedTeamAvatarSVG],
])('%s', (_name, draw) => {
  test('draws the same picture for the same ID and different ones for others', () => {
    const first = draw('user-1');
    expect(first).toBe(draw('user-1'));
    expect(first).not.toBe(draw('user-2'));
    expect(first).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });

  test('gives different IDs different pictures', () => {
    const pictures = new Set(Array.from({ length: 5000 }, (_, i) => draw(`account-${i}`)));
    expect(pictures.size).toBe(5000);
  });

  test('draws at least two parts over the field, in three colours at most', () => {
    for (let i = 0; i < 500; i++) {
      const svg = draw(`account-${i}`);
      expect(svg.match(/<path /g)!.length).toBeGreaterThanOrEqual(2);
      const colours = new Set(svg.match(/#[0-9a-f]{6}/g));
      expect(colours.size).toBe(3);
      expect(svg).not.toMatch(/NaN|undefined/);
    }
  });

  test('needs no style, script or outside resource, which the services refuse to load', () => {
    for (let i = 0; i < 500; i++) expect(draw(`account-${i}`)).not.toMatch(/style|script|href|url\(/);
  });
});

// Caches keep a versioned address for a year: when a picture changes, change GENERATED_AVATAR_VERSION with it.
test('the generated icons draw the pictures their version stands for', () => {
  expect({
    version: GENERATED_AVATAR_VERSION,
    account: generatedAvatarSVG('user-1'),
    team: generatedTeamAvatarSVG('team-1'),
  }).toEqual({
    version: 'g0',
    account:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#ff8a3d"/>' +
      '<g transform="translate(32 32) rotate(90)">' +
      '<path d="M-64 -16.91L64 -16.91L64 -3.72L-64 -3.72Z" fill="#402010"/>' +
      '<path d="M-64 3.72L64 3.72L64 16.91L-64 16.91Z" fill="#ffe3c2"/></g></svg>',
    team:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#9b6bff"/>' +
      '<g transform="translate(32 32) rotate(180) scale(0.75)">' +
      '<path d="M0 -64L64 -64L64 0L0 0Z" fill="#5ef0d0"/><path d="M-64 0L0 0L0 64L-64 64Z" fill="#5ef0d0"/>' +
      '<path d="M-12.3 -12.3L12.3 -12.3L12.3 12.3L-12.3 12.3Z" fill="#2a1a4a"/>' +
      '<path d="M-4.49 -4.49L4.49 -4.49L4.49 4.49L-4.49 4.49Z" fill="#9b6bff"/></g>' +
      '<path d="M0 0H64V64H0ZM32 4L56 18V46L32 60L8 46V18Z" fill="#2a1a4a" fill-rule="evenodd"/></svg>',
  });
});

describe('generatedTeamAvatarSVG', () => {
  type Point = [x: number, y: number];
  const inside = ([x, y]: Point, polygon: readonly Point[]): boolean => {
    let result = false;
    polygon.forEach(([ax, ay], i) => {
      const [bx, by] = polygon[(i + 1) % polygon.length]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) result = !result;
    });
    return result;
  };

  /** The points of a path of absolute M, L, H and V commands. */
  const pointsOf = (d: string): Point[] => {
    const points: Point[] = [];
    for (const [, command, first, second] of d.matchAll(/([MLHV])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
      const [x, y] = points.at(-1) ?? [0, 0];
      if (command === 'H') points.push([Number(first), y]);
      else if (command === 'V') points.push([x, Number(first)]);
      else points.push([Number(first), Number(second)]);
    }
    return points;
  };

  test('lays the flag on a crest, whose outline no ground-coloured part breaks', () => {
    let checked = 0;
    for (let i = 0; i < 1000; i++) {
      const svg = generatedTeamAvatarSVG(`team-${i}`);
      const [, crestPath, ground] = /<path d="M0 0H64V64H0Z([^"]+)" fill="(#\w+)" fill-rule="evenodd"\/><\/svg>$/.exec(
        svg,
      )!;
      const crest = pointsOf(crestPath!);
      const [, turn, scale, flag] = /rotate\((\d+)\) scale\(([\d.]+)\)">(.*)<\/g>/.exec(svg)!;
      const angle = (Number(turn) * Math.PI) / 180;
      const place = ([x, y]: Point): Point => [
        32 + Number(scale) * (x * Math.cos(angle) - y * Math.sin(angle)),
        32 + Number(scale) * (x * Math.sin(angle) + y * Math.cos(angle)),
      ];
      for (const [, d, fill] of flag!.matchAll(/<path d="([^"]+)" fill="(#\w+)"/g)) {
        if (fill !== ground) continue;
        const part = pointsOf(d!).map(place);
        expect(
          part.every((point) => inside(point, crest)),
          svg,
        ).toBe(true);
        expect(
          crest.some((point) => inside(point, part)),
          svg,
        ).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

test('returns the stored content type and stable content-addressed key', async () => {
  expect(await prepareAvatarUpload('u1', bytes(0xff, 0xd8, 0xff))).toEqual({
    ok: true,
    type: 'image/jpeg',
    avatarKey: 'avatars/u1/6e568e1f67fba258184c78181539e5e8fdee447e49bb706fc0ea34fbf12336a5.jpg',
  });
});

test('keeps upload rejection precedence and response codes', async () => {
  expect(await prepareAvatarUpload('u1', bytes())).toEqual({ ok: false, status: 400, error: 'empty-body' });
  expect(await prepareAvatarUpload('u1', new Uint8Array(AVATAR_MAX_BYTES + 1))).toEqual({
    ok: false,
    status: 413,
    error: 'avatar-too-large',
  });
  expect(await prepareAvatarUpload('u1', bytes(1))).toEqual({ ok: false, status: 415, error: 'unsupported-image' });
});
