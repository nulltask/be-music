import { describe, expect, test } from 'vite-plus/test';
import {
  AVATAR_MAX_BYTES,
  detectAvatarType,
  GENERATED_AVATAR_VERSION,
  generatedAvatarSVG,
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

describe('generatedAvatarSVG', () => {
  test('draws the same picture for the same account and different ones for others', () => {
    const first = generatedAvatarSVG('user-1');
    expect(first).toBe(generatedAvatarSVG('user-1'));
    expect(first).not.toBe(generatedAvatarSVG('user-2'));
    expect(first).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });

  // Caches keep a versioned address for a year: when this picture changes, change GENERATED_AVATAR_VERSION with it.
  test('draws the picture its version stands for', () => {
    expect({ version: GENERATED_AVATAR_VERSION, picture: generatedAvatarSVG('user-1') }).toEqual({
      version: 'g2',
      picture:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#402010"/>' +
        '<path d="M0.99 43.29A33 33 0 0 1 11.68 6.00L17.84 13.88A23 23 0 0 0 10.39 39.87Z" fill="#ff8a3d"/>' +
        '<path d="M63.01 20.71A33 33 0 0 1 50.45 59.36L44.86 51.07A23 23 0 0 0 53.61 24.13Z" fill="#ffe3c2"/>' +
        '<path d="M25.16 12.14A21 21 0 1 1 11.72 37.44L19.44 35.36A13 13 0 1 0 27.77 19.71Z" fill="#ffe3c2"/>' +
        '<circle cx="32" cy="32" r="9" fill="#ffe3c2"/>' +
        '<circle cx="32" cy="32" r="2.5" fill="#402010"/>' +
        '</svg>',
    });
  });

  test('draws two broken rings, a label and a spindle for every account', () => {
    for (let i = 0; i < 500; i++) {
      const svg = generatedAvatarSVG(`account-${i}`);
      const ringSegments = (radius: number) => svg.split(`A${radius} ${radius} 0 `).length - 1;
      for (const [outer, inner] of [
        [33, 23],
        [21, 13],
      ] as const) {
        expect(ringSegments(outer)).toBeGreaterThanOrEqual(1);
        expect(ringSegments(outer)).toBeLessThanOrEqual(3);
        expect(ringSegments(inner)).toBe(ringSegments(outer));
      }
      expect(svg.match(/<circle /g)).toHaveLength(2);
      expect(svg).not.toMatch(/NaN|undefined/);
    }
  });

  test('gives different accounts different pictures', () => {
    const pictures = new Set(Array.from({ length: 5000 }, (_, i) => generatedAvatarSVG(`account-${i}`)));
    expect(pictures.size).toBe(5000);
  });

  test('needs no style, script or outside resource, which the services refuse to load', () => {
    expect(generatedAvatarSVG('user-1')).not.toMatch(/style|script|href|url\(/);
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
