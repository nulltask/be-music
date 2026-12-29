import { sha256HexAsync as sha256Hex } from '@be-music/shared-utils/hash';

export { generateHandle } from './handle.ts';

/**
 * Player icons. A player may upload one (the clients shrink it to a 256 px square first); without one, an icon is
 * generated from the account id, so it stays the same when the handle changes.
 */

/** Uploads above this are refused; a 256 px WebP is a few KB. */
export const AVATAR_MAX_BYTES = 128 * 1024;

const TYPES = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
} as const;
export type AvatarType = keyof typeof TYPES;

/** The image type of `bytes` by its signature, or undefined for anything else (the declared type is not trusted). */
export function detectAvatarType(bytes: Uint8Array): AvatarType | undefined {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  return undefined;
}

/**
 * Marks the address of a generated icon (`?v=`), where an upload has its hash. Caches may keep a versioned address for
 * a year, so change it whenever `generatedAvatarSVG` comes to draw another picture for the same seed.
 */
export const GENERATED_AVATAR_VERSION = 'g2';

/** The ground of a generated icon and the two colours of its rings, which both stand out from the ground. */
type AvatarPalette = readonly [ground: string, first: string, second: string];

const PALETTES: readonly AvatarPalette[] = [
  ['#1b1f3b', '#5b8cff', '#ffd23f'],
  ['#10312b', '#2ec4a0', '#ffe8b8'],
  ['#3a1230', '#ff5c8a', '#ffd9e4'],
  ['#2a1a4a', '#9b6bff', '#5ef0d0'],
  ['#402010', '#ff8a3d', '#ffe3c2'],
  ['#0d2b45', '#35b6ff', '#ff6b6b'],
  ['#3b0f14', '#f0454f', '#ffd0a6'],
  ['#1f2e12', '#93cf3f', '#fff3b0'],
  ['#232323', '#f2f2f2', '#ff4d5e'],
  ['#f4e9d8', '#d9432f', '#1e2a44'],
  ['#d8ecff', '#2563d9', '#ff7a45'],
  ['#ffe06b', '#27213c', '#f2545b'],
  ['#ffd3dc', '#b3205a', '#2c2350'],
  ['#cdf3e1', '#0b7a5c', '#f08a24'],
];

/** FNV-1a, 32 bits: a small stable hash to draw the generated icon from. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** Integers drawn from `seed` (mulberry32): each call returns the next one, from 0 up to but not including `limit`. */
function seededIntegers(seed: string): (limit: number) => number {
  let state = fnv1a(seed);
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000) * limit);
  };
}

/** The centre of the 64 by 64 icon. */
const CENTRE = 32;

function pointAt(radius: number, degrees: number): string {
  const angle = (degrees * Math.PI) / 180;
  return `${(CENTRE + radius * Math.cos(angle)).toFixed(2)} ${(CENTRE + radius * Math.sin(angle)).toFixed(2)}`;
}

/** Part of a ring between two radii: `sweep` degrees, less than a full turn, clockwise from `start`. */
function ringSegment(inner: number, outer: number, start: number, sweep: number, fill: string): string {
  const end = start + sweep;
  const large = sweep > 180 ? 1 : 0;
  return (
    `<path d="M${pointAt(outer, start)}A${outer} ${outer} 0 ${large} 1 ${pointAt(outer, end)}` +
    `L${pointAt(inner, end)}A${inner} ${inner} 0 ${large} 0 ${pointAt(inner, start)}Z" fill="${fill}"/>`
  );
}

/**
 * A generated icon: a turntable of two broken rings around a label, its colours and angles drawn from `seed` (the
 * account or Team ID). The same seed always gives the same picture. The outer ring runs to the edge, so it fits the
 * circle a person's avatar is cut to; a Team's squircle also shows the ground in the corners. Services serve the icon
 * under `default-src 'none'`, so it uses presentation attributes only.
 */
export function generatedAvatarSVG(seed: string): string {
  const next = seededIntegers(seed);
  const [ground, first, second] = PALETTES[next(PALETTES.length)]!;
  const ring = (inner: number, outer: number, colours: readonly [string, string]): string => {
    const segments = 1 + next(3);
    const slot = 360 / segments;
    const start = next(360);
    let paths = '';
    for (let i = 0; i < segments; i++) {
      // Each segment fills 35 to 80 % of its slot, so the gaps always show.
      const sweep = Math.round((slot * (35 + next(46))) / 100);
      paths += ringSegment(inner, outer, start + i * slot, sweep, colours[i % 2]!);
    }
    return paths;
  };
  // One unit past the edge: ending on it, the ring would let the ground through as a thin line around the circle.
  const outerRing = ring(23, CENTRE + 1, [first, second]);
  const innerRing = ring(13, 21, [second, first]);
  const label = next(2) === 0 ? first : second;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    `<rect width="64" height="64" fill="${ground}"/>${outerRing}${innerRing}` +
    `<circle cx="${CENTRE}" cy="${CENTRE}" r="9" fill="${label}"/>` +
    `<circle cx="${CENTRE}" cy="${CENTRE}" r="2.5" fill="${ground}"/></svg>`
  );
}

type AvatarUploadError = {
  ok: false;
  status: 400 | 413 | 415;
  error: 'empty-body' | 'avatar-too-large' | 'unsupported-image';
};
export type AvatarUpload = { ok: true; avatarKey: string } | AvatarUploadError;

export async function prepareAvatarUpload(
  userId: string,
  bytes: Uint8Array,
): Promise<AvatarUploadError | { ok: true; avatarKey: string; type: AvatarType }> {
  if (bytes.length === 0) return { ok: false, status: 400, error: 'empty-body' };
  if (bytes.length > AVATAR_MAX_BYTES) return { ok: false, status: 413, error: 'avatar-too-large' };
  const type = detectAvatarType(bytes);
  if (type === undefined) return { ok: false, status: 415, error: 'unsupported-image' };
  const avatarKey = `avatars/${userId}/${await sha256Hex(bytes)}.${TYPES[type]}`;
  return { ok: true, avatarKey, type };
}
