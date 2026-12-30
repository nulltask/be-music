/**
 * What a player's handle and display name may be. Accounts (the Dashboard) and the Scoreboard both take them from the
 * player and check them here, so one never stores a name the other refuses.
 */

/** Handles: letters, digits and `_`, 3 to 15 characters, case-insensitive (stored in lower case). */
const HANDLE_PATTERN = /^[A-Za-z0-9_]{3,15}$/;
export const DISPLAY_NAME_MAX = 32;

/** Handles nobody can take: they name the site, its pages, or look official. */
const RESERVED_HANDLES = new Set([
  'admin',
  'administrator',
  'anonymous',
  'api',
  'be_music',
  'bemusic',
  'chart',
  'charts',
  'chartset',
  'chartsets',
  'help',
  'leaderboard',
  'me',
  'mod',
  'moderator',
  'null',
  'official',
  'player',
  'players',
  'root',
  'score',
  'scoreboard',
  'scores',
  'settings',
  'staff',
  'support',
  'system',
  'undefined',
]);

export type HandleCheck = { ok: true; handle: string } | { ok: false; reason: 'format' | 'reserved' };

/** Checks a handle the player typed and gives its stored form (lower case). */
export function normalizeHandle(input: string): HandleCheck {
  const handle = input.trim();
  if (!HANDLE_PATTERN.test(handle)) return { ok: false, reason: 'format' };
  const lower = handle.toLowerCase();
  if (RESERVED_HANDLES.has(lower)) return { ok: false, reason: 'reserved' };
  return { ok: true, handle: lower };
}

export type DisplayNameCheck =
  | { ok: true; displayName: string }
  | { ok: false; reason: 'empty' | 'length' | 'characters' };

/**
 * Line breaks, other control characters and the bidirectional controls that can disguise a name (U+202A–U+202E,
 * U+2066–U+2069, U+200E, U+200F, U+061C).
 */
const FORBIDDEN_IN_NAME = /[\p{Cc}\p{Zl}\p{Zp}‪-‮⁦-⁩‎‏؜]/u;

/** Checks a display name: 1 to 32 characters (code points) after trimming, Japanese and other scripts welcome. */
export function normalizeDisplayName(input: string): DisplayNameCheck {
  const displayName = input.normalize('NFC').trim();
  if (displayName.length === 0) return { ok: false, reason: 'empty' };
  if (FORBIDDEN_IN_NAME.test(displayName)) return { ok: false, reason: 'characters' };
  if (Array.from(displayName).length > DISPLAY_NAME_MAX) return { ok: false, reason: 'length' };
  return { ok: true, displayName };
}
