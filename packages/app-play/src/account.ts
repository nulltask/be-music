import { localOnly } from './local-only.ts';
import { libraryOwner } from './services/library-owner.ts';
import { playerText } from './player-copy.ts';

/** The player's Scoreboard account as `GET /api/v0/me` reports it. */
export interface ScoreboardAccount {
  handle: string;
  displayName: string;
  anonymous: boolean;
  passkeys: number;
  /** The player's avatar: a Scoreboard path (`/players/<handle>/avatar?v=…`) or an absolute URL. */
  avatarUrl?: string;
}

/**
 * The name a play shows for a Scoreboard player: their handle as `@handle`, else their display name; `undefined` when
 * neither is set.
 */
export function scoreboardPlayerName(player: {
  readonly handle?: unknown;
  readonly displayName?: unknown;
}): string | undefined {
  const handle = typeof player.handle === 'string' ? player.handle.trim() : '';
  if (handle.length > 0) return `@${handle}`;
  const displayName = typeof player.displayName === 'string' ? player.displayName.trim() : '';
  return displayName.length > 0 ? displayName : undefined;
}

/**
 * The name a play shows for the signed-in player (see {@link scoreboardPlayerName}); `undefined` signed out or as a
 * guest, whose generated name names no one.
 */
export function accountPlayerName(account: ScoreboardAccount | undefined): string | undefined {
  if (account === undefined || account.anonymous) return undefined;
  return scoreboardPlayerName(account);
}

export type AccountActionResult = { ok: true } | { ok: false; error: string; code?: string };

/**
 * The signed-in account, or `undefined` without a session (or when the Scoreboard cannot be reached). The session is
 * checked first (`null` when signed out), so a signed-out player never triggers a 401 the browser would log.
 */
export async function loadScoreboardAccount(doFetch: typeof fetch = fetch): Promise<ScoreboardAccount | undefined> {
  return (await readScoreboardAccount(doFetch)).account;
}

/**
 * {@link loadScoreboardAccount}, saying whether the Scoreboard answered: `reached` is false when a request failed (no
 * network, the page unloading), so the account is unknown rather than signed out.
 */
export async function readScoreboardAccount(
  doFetch: typeof fetch = fetch,
): Promise<{ account: ScoreboardAccount | undefined; reached: boolean; silentSignIn?: boolean; owner?: string }> {
  try {
    if (localOnly) return { account: undefined, reached: false };
    const session = await doFetch('/api/auth/get-session', { credentials: 'same-origin' });
    const data: unknown = session.ok ? await session.json() : undefined;
    if (!session.ok || data === null)
      return {
        account: undefined,
        reached: session.ok,
        ...(session.ok ? { owner: libraryOwner(null)! } : {}),
        // `SILENT_SIGN_IN_HEADER` of `@be-music/service-auth-client`, which this browser bundle does not import.
        ...(session.headers.get('be-music-sign-in') === 'available' ? { silentSignIn: true } : {}),
      };
    const owner = libraryOwner(data);
    const response = await doFetch('/api/v0/me', { credentials: 'same-origin' });
    return response.ok
      ? { account: (await response.json()) as ScoreboardAccount, reached: true, ...(owner ? { owner } : {}) }
      : { account: undefined, reached: response.status === 401 };
  } catch {
    return { account: undefined, reached: false };
  }
}

/**
 * Open Accounts to manage the shared account: keep a guest account there with a passkey (on the correct relying-party
 * origin), Google or Discord.
 */
export async function keepScoreboardAccount(): Promise<AccountActionResult> {
  location.assign('/api/auth/manage');
  return { ok: true };
}

/** Google or Discord. A passkey stays a separate click because WebAuthn needs the Accounts origin. */
export type AccountProvider = 'google' | 'discord';

/**
 * Accounts sign-in for this page. `method` asks Accounts to start Google or Discord; omitted, the
 * login page offers a passkey, as {@link signInToScoreboard} does. `chooseAccount` has Accounts show its login page to
 * a guest, who would otherwise come straight back as the same guest (`CHOOSE_ACCOUNT_PARAM` of
 * `@be-music/service-auth-client`, which this browser bundle does not import).
 */
export function accountSignInPath(returnTo: string, method?: AccountProvider, chooseAccount = false): string {
  const params = new URLSearchParams();
  if (returnTo !== '') params.set('returnTo', returnTo);
  if (method !== undefined) params.set('method', method);
  if (chooseAccount) params.set('choose_account', '1');
  const query = params.toString();
  return query === '' ? '/api/auth/sign-in' : `/api/auth/sign-in?${query}`;
}

/**
 * The path that signs this page in without a prompt, picking up a sign-in made on another Be-Music host
 * (`silentSignInPath` of `@be-music/service-auth-client`).
 */
export function silentSignInPath(returnTo: string): string {
  return `/api/auth/sign-in?${new URLSearchParams({ automatic: '1', returnTo })}`;
}

/** The provider a sign-in or sign-up button names, if it is Google or Discord. */
export function accountProviderFromAction(action: string | undefined): AccountProvider | undefined {
  if (action === 'sign-in-google' || action === 'sign-up-google') return 'google';
  if (action === 'sign-in-discord' || action === 'sign-up-discord') return 'discord';
  return undefined;
}

/**
 * Open Accounts to sign in, or to start an account, with any method it offers; the OIDC callback returns to this
 * player. Accounts asks a new account for its handle and name. `guest` is whether a guest is signed in here.
 */
export async function signInToScoreboard(guest: boolean): Promise<AccountActionResult> {
  location.assign(accountSignInPath(`${location.pathname}${location.search}`, undefined, guest));
  return { ok: true };
}

/** Open Accounts and start Google or Discord. The session and return path match a passkey sign-in. */
export async function signInWithAccountProvider(method: AccountProvider, guest: boolean): Promise<AccountActionResult> {
  location.assign(accountSignInPath(`${location.pathname}${location.search}`, method, guest));
  return { ok: true };
}

export async function signOutOfScoreboard(): Promise<AccountActionResult> {
  const response = await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'same-origin' });
  return response.ok ? { ok: true } : { ok: false, error: playerText().account.couldNotSignOut };
}

/** One status-line summary of the account. */
export function describeScoreboardAccount(account: ScoreboardAccount | undefined): string {
  const copy = playerText().account;
  if (account === undefined) return copy.notSignedIn;
  // Short enough for the Options dialog row; the "Add a sign-in method" button carries the hint.
  if (account.anonymous) return `${account.handle} (${copy.anonymous})`;
  // An account kept with Google or Discord alone has no passkey to count.
  if (account.passkeys === 0) return `${account.displayName} @${account.handle}`;
  return `${account.displayName} @${account.handle} · ${copy.passkey(account.passkeys)}`;
}

/** What the account chip on the select screens shows: the sign-in state at a glance. */
export interface AccountChip {
  state: 'signed-in' | 'anonymous' | 'signed-out';
  label: string;
  /** Longer explanation for the tooltip. */
  title: string;
  /** The player's Scoreboard page, when there is an account. */
  href: string | undefined;
}

export function describeAccountChip(account: ScoreboardAccount | undefined): AccountChip {
  const copy = playerText().account;
  if (account === undefined) {
    return {
      state: 'signed-out',
      label: copy.notSignedIn,
      title: copy.chipSignedOutTitle,
      href: undefined,
    };
  }
  const href = `/players/${encodeURIComponent(account.handle)}`;
  if (account.anonymous) {
    return {
      state: 'anonymous',
      label: `@${account.handle} · ${copy.anonymous}`,
      title: copy.chipAnonymousTitle,
      href,
    };
  }
  return {
    state: 'signed-in',
    label: `@${account.handle}`,
    title: copy.chipSignedInTitle(account.displayName, account.handle),
    href,
  };
}

/** An action the start card offers for the account. */
export type StartAccountAction = 'sign-in' | 'sign-up' | 'keep' | 'sign-out';

/** What the start card's Scoreboard row shows: who the plays go to, and what the player can do about it. */
export interface StartAccountView {
  state: AccountChip['state'];
  label: string;
  /** The player's Scoreboard page, when there is an account. */
  href: string | undefined;
  actions: StartAccountAction[];
  /**
   * What the player needs to know about where plays go: signed out, that submitting needs an account (a guest one is
   * enough); as a guest, that the rankings leave its plays out until it is kept. Undefined when signed in.
   */
  hint: string | undefined;
}

/** The button text of each start card action, in the player's language. */
export function startAccountActionLabels(): Readonly<Record<StartAccountAction, string>> {
  const copy = playerText().account;
  const shell = playerText().shell;
  return {
    'sign-in': shell.signIn,
    'sign-up': copy.signUp,
    keep: copy.keep,
    'sign-out': copy.signOut,
  };
}

/** What the Options dialog's Scoreboard account form offers. */
export type ScoreboardAccountFormAction =
  | 'keep'
  | 'sign-in-passkey'
  | 'sign-in-google'
  | 'sign-in-discord'
  | 'sign-up'
  | 'sign-out';

/** The Options dialog's Scoreboard account form, as a sign-in form reads. */
export interface ScoreboardAccountFormView {
  readonly state: AccountChip['state'];
  /** The heading when no one is signed in; an account shows its identity instead. */
  readonly title: string | undefined;
  readonly lead: string;
  /** The actions, in the order the form shows them. */
  readonly actions: readonly ScoreboardAccountFormAction[];
}

/**
 * The Scoreboard account form. Signed out: a sign-in form, a passkey first and Google and Discord after, with signing up
 * below. Guest: the account, keeping it first, then signing in to another, and signing out. Signed in: the account
 * and signing out.
 */
export function describeScoreboardAccountForm(account: ScoreboardAccount | undefined): ScoreboardAccountFormView {
  const copy = playerText().account;
  if (account === undefined)
    return {
      state: 'signed-out',
      title: copy.signIn,
      lead: copy.signInLead,
      actions: ['sign-in-passkey', 'sign-in-google', 'sign-in-discord', 'sign-up'],
    };
  if (account.anonymous)
    return {
      state: 'anonymous',
      title: undefined,
      lead: copy.anonymousLead,
      actions: ['keep', 'sign-in-passkey', 'sign-in-google', 'sign-in-discord', 'sign-out'],
    };
  return { state: 'signed-in', title: undefined, lead: copy.signedInLead, actions: ['sign-out'] };
}

/**
 * The start card's account row. Signed out: sign in, or sign up. Guest: keep it with a passkey, Google or Discord, or
 * sign in to another account, which takes this browser's plays along. Signed in: the player's page and signing out.
 */
export function describeStartAccount(account: ScoreboardAccount | undefined): StartAccountView {
  const copy = playerText().account;
  if (account === undefined) {
    return {
      state: 'signed-out',
      label: copy.notSignedIn,
      href: undefined,
      actions: ['sign-in', 'sign-up'],
      hint: copy.startSignedOutHint,
    };
  }
  const href = `/players/${encodeURIComponent(account.handle)}`;
  if (account.anonymous) {
    return {
      state: 'anonymous',
      label: `@${account.handle} · ${copy.anonymous}`,
      href,
      actions: ['keep', 'sign-in', 'sign-out'],
      hint: copy.startAnonymousHint,
    };
  }
  return {
    state: 'signed-in',
    label: `${account.displayName} @${account.handle}`,
    href,
    actions: ['sign-out'],
    hint: undefined,
  };
}

/**
 * Whether submitting should turn on: when the player arrives signed in, or signs in, to a kept account — not on every
 * re-read of an account already shown as signed in, so unticking it during a session sticks.
 */
export function shouldTurnOnSubmitting(
  previous: AccountChip['state'] | undefined,
  next: AccountChip['state'],
): boolean {
  return next === 'signed-in' && previous !== 'signed-in';
}

/** Where the start card remembers the account state it last showed, to shape its placeholder on the next visit. */
export const START_ACCOUNT_STATE_KEY = 'be-music.start-account-state';

/** The account state the start card last showed in this browser; signed out on a first visit or blocked storage. */
export function readStartAccountState(storage: Pick<Storage, 'getItem'> | undefined): AccountChip['state'] {
  let value: string | null = null;
  try {
    value = storage?.getItem(START_ACCOUNT_STATE_KEY) ?? null;
  } catch {
    // Blocked storage: a first visit.
  }
  return value === 'signed-in' || value === 'anonymous' ? value : 'signed-out';
}

/** Remembers the account state the start card shows (see {@link readStartAccountState}). */
export function rememberStartAccountState(
  state: AccountChip['state'],
  storage: Pick<Storage, 'setItem'> | undefined,
): void {
  try {
    storage?.setItem(START_ACCOUNT_STATE_KEY, state);
  } catch {
    // Blocked storage: the next visit shapes the placeholder as a first one.
  }
}

/**
 * What the start card's placeholder stands in for while the account is read: the actions and the hint the card showed
 * last time ({@link describeStartAccount} for that state), so a returning player's card keeps its size when the
 * account arrives.
 */
export function startAccountPlaceholder(state: AccountChip['state']): Pick<StartAccountView, 'actions' | 'hint'> {
  const view = describeStartAccount(
    state === 'signed-out' ? undefined : { handle: '', displayName: '', anonymous: state === 'anonymous', passkeys: 0 },
  );
  return { actions: view.actions, hint: view.hint };
}
