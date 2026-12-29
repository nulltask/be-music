import { generateHandle } from '@be-music/service-avatar';
import { and, desc, eq, gt, lte, ne, or } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { handleHistory, profile } from './schema.ts';

const HANDLE_ATTEMPTS = 5;

/** Handles: letters, digits and `_`, 3 to 15 characters, case-insensitive (stored in lower case). */
const HANDLE_PATTERN = /^[A-Za-z0-9_]{3,15}$/;
export const DISPLAY_NAME_MAX = 32;

const DAY_MS = 86_400_000;
/** How long an account waits between two changes of its handle (docs/adr/0071-handle-changes.md). */
export const HANDLE_CHANGE_INTERVAL_MS = 30 * DAY_MS;
/** How long a former handle stays reserved after its account left it. The account's last one stays reserved after that. */
export const FORMER_HANDLE_HOLD_MS = 180 * DAY_MS;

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

/**
 * Creates the public profile of a new account with a generated handle (retrying on the rare collision). OAuth profile
 * names are never copied in; the player names themselves later.
 */
export async function createProfile(db: Database, userId: string, isAnonymous: boolean): Promise<void> {
  const existing = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { userId: true } });
  if (existing !== undefined) return;
  for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt += 1) {
    const handle = generateHandle();
    if (await isHandleTaken(db, handle, userId, new Date())) continue;
    const inserted = await db
      .insert(profile)
      .values({ userId, handle, displayName: isAnonymous ? 'Anonymous' : 'Player' })
      .onConflictDoNothing()
      .returning({ userId: profile.userId });
    if (inserted.length > 0) return;
    // Concurrent first requests may have inserted this player's profile with another generated handle.
    if (await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { userId: true } })) return;
  }
  throw new Error('could not generate a unique handle');
}

/** Whether another account holds `handle`, now or as a former handle still reserved for it. */
async function isHandleTaken(db: Database, handle: string, userId: string, now: Date): Promise<boolean> {
  const current = await db.query.profile.findFirst({
    where: and(eq(profile.handle, handle), ne(profile.userId, userId)),
    columns: { userId: true },
  });
  if (current !== undefined) return true;
  const former = await db.query.handleHistory.findFirst({
    where: and(eq(handleHistory.handle, handle), ne(handleHistory.userId, userId)),
  });
  if (former === undefined) return false;
  if (former.createdAt > releasedBefore(now)) return true;
  // The hold is over. The handle its account left last stays reserved all the same.
  const later = await db.query.handleHistory.findFirst({
    where: and(eq(handleHistory.userId, former.userId), gt(handleHistory.createdAt, former.createdAt)),
    columns: { handle: true },
  });
  return later === undefined;
}

/** Former handles left at this time or before are past their hold. */
function releasedBefore(now: Date): Date {
  return new Date(now.getTime() - FORMER_HANDLE_HOLD_MS);
}

/** Where an account stands with changing its handle. */
export interface HandleChange {
  /** The handle the account left last. It may go back to this one at any time. */
  previousHandle?: string;
  /** When the account may next pick another handle; absent when it may now. */
  nextChangeAt?: Date;
}

/**
 * When `userId` may change its handle. Every change leaves the old handle in the history at the time of the change, so
 * the latest entry tells both. An account without one still has its generated handle and may pick its first at once.
 */
export async function handleChangeOf(db: Database, userId: string, now = new Date()): Promise<HandleChange> {
  const last = await db.query.handleHistory.findFirst({
    where: eq(handleHistory.userId, userId),
    orderBy: desc(handleHistory.createdAt),
  });
  if (last === undefined) return {};
  const nextChangeAt = new Date(last.createdAt.getTime() + HANDLE_CHANGE_INTERVAL_MS);
  return { previousHandle: last.handle, ...(nextChangeAt > now ? { nextChangeAt } : {}) };
}

/** Who asks for a handle, and when. */
export interface HandleRequest {
  /** A guest keeps its generated handle until it adds a sign-in method. */
  guest?: boolean;
  now?: Date;
}

export type ProfileUpdate = { handle?: string; displayName?: string };
export type ProfileUpdateResult =
  | { ok: true }
  | { ok: false; status: 400; error: 'invalid-handle' | 'invalid-display-name'; detail: string }
  | { ok: false; status: 403; error: 'guest-handle' }
  | { ok: false; status: 403; error: 'handle-change-too-soon'; nextChangeAt: string }
  | { ok: false; status: 404; error: 'not-found' }
  | { ok: false; status: 409; error: 'handle-taken' };

/**
 * Changes a player's handle and display name (docs/adr/0071-handle-changes.md). A handle changes once per
 * `HANDLE_CHANGE_INTERVAL_MS`, except for the first pick and for going back to the previous handle; a guest cannot
 * change it. The old handle goes to `handle_history`, where it stays reserved for the player for
 * `FORMER_HANDLE_HOLD_MS`, or without an end while it is the last one they left. Its pages redirect to the new handle
 * until another account takes it. Taking a handle removes it from the history.
 */
export async function updateProfile(
  db: Database,
  userId: string,
  update: ProfileUpdate,
  { guest = false, now = new Date() }: HandleRequest = {},
): Promise<ProfileUpdateResult> {
  const current = await db.query.profile.findFirst({ where: eq(profile.userId, userId) });
  if (current === undefined) return { ok: false, status: 404, error: 'not-found' };
  const changes: { handle?: string; displayName?: string } = {};
  if (update.handle !== undefined) {
    const checked = normalizeHandle(update.handle);
    if (!checked.ok) return { ok: false, status: 400, error: 'invalid-handle', detail: checked.reason };
    if (checked.handle !== current.handle) {
      if (guest) return { ok: false, status: 403, error: 'guest-handle' };
      const { previousHandle, nextChangeAt } = await handleChangeOf(db, userId, now);
      if (nextChangeAt !== undefined && checked.handle !== previousHandle)
        return {
          ok: false,
          status: 403,
          error: 'handle-change-too-soon',
          nextChangeAt: nextChangeAt.toISOString(),
        };
      if (await isHandleTaken(db, checked.handle, userId, now))
        return { ok: false, status: 409, error: 'handle-taken' };
      changes.handle = checked.handle;
    }
  }
  if (update.displayName !== undefined) {
    const checked = normalizeDisplayName(update.displayName);
    if (!checked.ok) return { ok: false, status: 400, error: 'invalid-display-name', detail: checked.reason };
    changes.displayName = checked.displayName;
  }
  if (changes.handle === undefined && changes.displayName === undefined) return { ok: true };
  const newHandle = changes.handle;
  if (newHandle === undefined) {
    await db.update(profile).set(changes).where(eq(profile.userId, userId));
    return { ok: true };
  }
  try {
    await db.batch([
      db
        .insert(handleHistory)
        .values({ handle: current.handle, userId, createdAt: now })
        .onConflictDoUpdate({ target: handleHistory.handle, set: { userId, createdAt: now } }),
      db
        .delete(handleHistory)
        .where(
          and(
            eq(handleHistory.handle, newHandle),
            or(eq(handleHistory.userId, userId), lte(handleHistory.createdAt, releasedBefore(now))),
          ),
        ),
      db.update(profile).set(changes).where(eq(profile.userId, userId)),
    ]);
  } catch (error) {
    // Another account took the handle between the check and the write (the unique index refused it).
    if (String(error).includes('UNIQUE')) return { ok: false, status: 409, error: 'handle-taken' };
    throw error;
  }
  return { ok: true };
}

/** The current handle of whoever used `handle` before, for redirecting old player URLs. */
export async function resolveFormerHandle(db: Database, handle: string): Promise<string | undefined> {
  const [row] = await db
    .select({ handle: profile.handle })
    .from(handleHistory)
    .innerJoin(profile, eq(profile.userId, handleHistory.userId))
    .where(eq(handleHistory.handle, handle.toLowerCase()));
  return row?.handle;
}

export type HandleAvailability =
  | { ok: true; handle: string }
  | { ok: false; reason: 'format' | 'reserved' | 'guest' | 'too-soon' | 'taken' };

/** Whether `userId` could take the handle the player is typing (the welcome checks it as they type). */
export async function checkHandleAvailability(
  db: Database,
  userId: string,
  input: string,
  { guest = false, now = new Date() }: HandleRequest = {},
): Promise<HandleAvailability> {
  const checked = normalizeHandle(input);
  if (!checked.ok) return checked;
  const current = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { handle: true } });
  if (checked.handle === current?.handle) return checked;
  if (guest) return { ok: false, reason: 'guest' };
  const { previousHandle, nextChangeAt } = await handleChangeOf(db, userId, now);
  if (nextChangeAt !== undefined && checked.handle !== previousHandle) return { ok: false, reason: 'too-soon' };
  if (await isHandleTaken(db, checked.handle, userId, now)) return { ok: false, reason: 'taken' };
  return checked;
}

/** Whether the player has yet to see the welcome: a profile made after sign-up that was never onboarded. */
export async function needsOnboarding(db: Database, userId: string): Promise<boolean> {
  const found = await db.query.profile.findFirst({
    where: eq(profile.userId, userId),
    columns: { onboardedAt: true },
  });
  return found !== undefined && found.onboardedAt === null;
}

/** Records that the player finished or skipped the welcome. */
export async function markOnboarded(db: Database, userId: string): Promise<void> {
  await db.update(profile).set({ onboardedAt: new Date() }).where(eq(profile.userId, userId));
}

/** The display name a guest's placeholder becomes when the account is kept; a name the player chose stays. */
export function keptDisplayName(displayName: string): string {
  return displayName === 'Anonymous' ? 'Player' : displayName;
}

/**
 * A guest kept the account (a passkey, Google or Discord): the placeholder name becomes `Player`, as the Scoreboard
 * renames it, and the welcome shows again so the player can name the account they now keep.
 */
export async function onAccountKept(db: Database, userId: string): Promise<void> {
  const found = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { displayName: true } });
  if (found === undefined) return;
  await db
    .update(profile)
    .set({ displayName: keptDisplayName(found.displayName), onboardedAt: null })
    .where(eq(profile.userId, userId));
}

/**
 * Where the welcome goes when it is done: a path on this host (`/account`, `/`), never another origin or a
 * protocol-relative URL. Anything else goes to `/account`. The path is read as a browser reads it, which drops tabs and
 * line breaks, takes a backslash for a slash and resolves dot segments.
 */
export function welcomeNextPath(next: string | null | undefined): string {
  if (typeof next !== 'string' || !next.startsWith('/')) return '/account';
  try {
    const url = new URL(next, 'https://accounts.invalid');
    if (url.origin !== 'https://accounts.invalid' || url.pathname.startsWith('//')) return '/account';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/account';
  }
}
