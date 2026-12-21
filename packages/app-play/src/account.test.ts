import { authPanelTemplate } from '@be-music/service-web-theme/client';
import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { describe, expect, test } from 'vite-plus/test';
import {
  accountPlayerName,
  accountProviderFromAction,
  accountSignInPath,
  describeAccountChip,
  describeScoreboardAccount,
  describeScoreboardAccountForm,
  describeStartAccount,
  shouldTurnOnSubmitting,
  loadScoreboardAccount,
  readScoreboardAccount,
  silentSignInPath,
  readStartAccountState,
  rememberStartAccountState,
  START_ACCOUNT_STATE_KEY,
  startAccountPlaceholder,
} from './account.ts';
import { render } from '@lit-labs/ssr';
import { PLAYER_APP_TEMPLATE } from './dom-template.ts';

const PLAYER_APP_HTML = collectResultSync(render(PLAYER_APP_TEMPLATE));

describe('describeScoreboardAccount', () => {
  test('summarizes the session state', () => {
    expect(describeScoreboardAccount(undefined)).toBe('Not signed in');
    expect(
      describeScoreboardAccount({ handle: 'player-abc', displayName: 'Anonymous', anonymous: true, passkeys: 0 }),
    ).toBe('player-abc (guest)');
    expect(
      describeScoreboardAccount({ handle: 'player-abc', displayName: 'Player', anonymous: false, passkeys: 1 }),
    ).toBe('Player @player-abc · 1 passkey');
    expect(describeScoreboardAccount({ handle: 'p', displayName: 'Q', anonymous: false, passkeys: 2 })).toBe(
      'Q @p · 2 passkeys',
    );
  });

  test('leaves out the passkey count of an account kept with Google or Discord alone', () => {
    expect(describeScoreboardAccount({ handle: 'p', displayName: 'Q', anonymous: false, passkeys: 0 })).toBe('Q @p');
  });
});

describe('accountPlayerName', () => {
  const account = { handle: 'player_one', displayName: 'Player One', anonymous: false, passkeys: 1 };

  test('names a kept account by its @handle, else its display name', () => {
    expect(accountPlayerName(account)).toBe('@player_one');
    expect(accountPlayerName({ ...account, handle: ' ' })).toBe('Player One');
    expect(accountPlayerName({ ...account, handle: '', displayName: '' })).toBeUndefined();
  });

  test('names no one signed out or as a guest', () => {
    expect(accountPlayerName(undefined)).toBeUndefined();
    expect(accountPlayerName({ ...account, anonymous: true })).toBeUndefined();
  });
});

describe('loadScoreboardAccount', () => {
  test('reads /api/v0/me, and reports no account without a session or a server', async () => {
    const account = { handle: 'h', displayName: 'D', anonymous: false, passkeys: 1 };
    const requested: string[] = [];
    const ok = (async (input: string | URL) => {
      requested.push(String(input));
      return String(input).endsWith('/get-session')
        ? new Response(JSON.stringify({ user: { id: 'u' } }))
        : new Response(JSON.stringify(account));
    }) as typeof fetch;
    const signedOut = (async (input: string | URL) => {
      requested.push(String(input));
      return new Response('null');
    }) as typeof fetch;
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await loadScoreboardAccount(ok)).toEqual(account);
    expect(requested.splice(0)).toEqual(['/api/auth/get-session', '/api/v0/me']);
    // Signed out: /me is never asked, so the browser logs no 401.
    expect(await loadScoreboardAccount(signedOut)).toBeUndefined();
    expect(requested.splice(0)).toEqual(['/api/auth/get-session']);
    expect(await loadScoreboardAccount(offline)).toBeUndefined();
  });

  test('says when a silent sign-in would pick up a sign-in on another host', async () => {
    const hinted = (async () => new Response('null', { headers: { 'be-music-sign-in': 'available' } })) as typeof fetch;
    expect(await readScoreboardAccount(hinted)).toEqual({
      account: undefined,
      reached: true,
      owner: 'guest',
      silentSignIn: true,
    });
    const plain = (async () => new Response('null')) as typeof fetch;
    expect(await readScoreboardAccount(plain)).toEqual({ account: undefined, reached: true, owner: 'guest' });
    expect(silentSignInPath('/?music=a#x')).toBe('/api/auth/sign-in?automatic=1&returnTo=%2F%3Fmusic%3Da%23x');
  });
});

describe('describeAccountChip', () => {
  test('shows the sign-in state, linking to the player page when there is an account', () => {
    expect(describeAccountChip(undefined)).toMatchObject({
      state: 'signed-out',
      label: 'Not signed in',
      href: undefined,
    });
    expect(
      describeAccountChip({ handle: 'player-abc', displayName: 'Anonymous', anonymous: true, passkeys: 0 }),
    ).toMatchObject({
      state: 'anonymous',
      label: '@player-abc · guest',
      href: '/players/player-abc',
    });
    expect(describeAccountChip({ handle: 'a b', displayName: 'Player', anonymous: false, passkeys: 1 })).toMatchObject({
      state: 'signed-in',
      label: '@a b',
      href: '/players/a%20b',
    });
  });
});

describe('describeStartAccount', () => {
  test('offers sign-in and sign-up when signed out', () => {
    expect(describeStartAccount(undefined)).toEqual({
      state: 'signed-out',
      label: 'Not signed in',
      href: undefined,
      actions: ['sign-in', 'sign-up'],
      hint: 'Sign up or sign in with a passkey, Google or Discord before submitting plays. You can also play as a guest.',
    });
  });

  test('offers to keep a guest account, sign in to another or sign out', () => {
    expect(
      describeStartAccount({ handle: 'player-abc', displayName: 'Anonymous', anonymous: true, passkeys: 0 }),
    ).toEqual({
      state: 'anonymous',
      label: '@player-abc · guest',
      href: '/players/player-abc',
      actions: ['keep', 'sign-in', 'sign-out'],
      hint: 'Guest accounts work only in this browser. Add a passkey or link Google or Discord to join the rankings and sign in on other devices.',
    });
  });

  test('names a signed-in player and links their page', () => {
    expect(describeStartAccount({ handle: 'taro dj', displayName: 'Taro', anonymous: false, passkeys: 1 })).toEqual({
      state: 'signed-in',
      label: 'Taro @taro dj',
      href: '/players/taro%20dj',
      actions: ['sign-out'],
      hint: undefined,
    });
  });
});

describe('account sign-in', () => {
  test('sends Google and Discord through the same Accounts URL as a passkey', () => {
    expect(accountSignInPath('/play?chart=1')).toBe('/api/auth/sign-in?returnTo=%2Fplay%3Fchart%3D1');
    expect(accountSignInPath('/play?chart=1', 'google')).toBe(
      '/api/auth/sign-in?returnTo=%2Fplay%3Fchart%3D1&method=google',
    );
    expect(accountSignInPath('/settings', 'discord')).toBe('/api/auth/sign-in?returnTo=%2Fsettings&method=discord');
    // A guest signing in to another account asks Accounts for its login page.
    expect(accountSignInPath('/', 'google', true)).toBe(
      '/api/auth/sign-in?returnTo=%2F&method=google&choose_account=1',
    );
    expect(accountProviderFromAction('sign-in-google')).toBe('google');
    expect(accountProviderFromAction('sign-up-discord')).toBe('discord');
    expect(accountProviderFromAction('sign-in')).toBeUndefined();
  });

  test('the sign-in dialog offers Google and Discord as actions', () => {
    expect(PLAYER_APP_HTML).toContain('id="scoreboard-sign-in"');
    expect(PLAYER_APP_HTML).toContain('id="scoreboard-sign-up"');
    const panels = collectResultSync(
      render([
        authPanelTemplate({ id: 'scoreboard-sign-in', locale: 'en', mode: 'sign-in' }),
        authPanelTemplate({ id: 'scoreboard-sign-up', locale: 'en', mode: 'sign-up' }),
      ]),
    );
    expect(panels).toContain('data-auth-action="sign-in-google"');
    expect(panels).toContain('data-auth-action="sign-up-discord"');
    expect(panels).toContain('Sign in with a passkey');
    expect(PLAYER_APP_HTML + panels).not.toContain('Coming soon');
    expect(PLAYER_APP_HTML + panels).not.toContain('coming soon');
  });
});

describe('shouldTurnOnSubmitting', () => {
  test('turns submitting on when the player arrives signed in or signs in', () => {
    expect(shouldTurnOnSubmitting(undefined, 'signed-in')).toBe(true);
    expect(shouldTurnOnSubmitting('signed-out', 'signed-in')).toBe(true);
    expect(shouldTurnOnSubmitting('anonymous', 'signed-in')).toBe(true);
  });

  test('leaves it alone on a re-read, and without a kept account', () => {
    expect(shouldTurnOnSubmitting('signed-in', 'signed-in')).toBe(false);
    expect(shouldTurnOnSubmitting(undefined, 'anonymous')).toBe(false);
    expect(shouldTurnOnSubmitting(undefined, 'signed-out')).toBe(false);
  });
});

describe('readScoreboardAccount', () => {
  test('tells a signed-out answer from a Scoreboard that did not answer', async () => {
    const account = { handle: 'h', displayName: 'D', anonymous: true, passkeys: 0 };
    const respond = (session: Response, me?: Response) =>
      (async (input: string | URL) =>
        String(input).endsWith('/get-session') ? session : (me ?? new Response('null'))) as typeof fetch;
    expect(await readScoreboardAccount(respond(new Response('{}'), new Response(JSON.stringify(account))))).toEqual({
      account,
      reached: true,
    });
    expect(await readScoreboardAccount(respond(new Response('null')))).toEqual({
      account: undefined,
      reached: true,
      owner: 'guest',
    });
    expect(await readScoreboardAccount(respond(new Response('{}'), new Response('', { status: 401 })))).toEqual({
      account: undefined,
      reached: true,
    });
    expect(await readScoreboardAccount(respond(new Response('{}'), new Response('', { status: 502 })))).toEqual({
      account: undefined,
      reached: false,
    });
    expect(await readScoreboardAccount(respond(new Response('', { status: 503 })))).toEqual({
      account: undefined,
      reached: false,
    });
    const aborted = (async () => {
      throw new DOMException('aborted', 'AbortError');
    }) as typeof fetch;
    expect(await readScoreboardAccount(aborted)).toEqual({ account: undefined, reached: false });
  });
});

describe('start account placeholder', () => {
  test('remembers the state the card showed, and reads a first visit or blocked storage as signed out', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(readStartAccountState(storage)).toBe('signed-out');
    rememberStartAccountState('anonymous', storage);
    expect(values.get(START_ACCOUNT_STATE_KEY)).toBe('anonymous');
    expect(readStartAccountState(storage)).toBe('anonymous');
    values.set(START_ACCOUNT_STATE_KEY, 'bogus');
    expect(readStartAccountState(storage)).toBe('signed-out');
    const blocked = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    };
    expect(readStartAccountState(blocked)).toBe('signed-out');
    expect(() => rememberStartAccountState('signed-in', blocked)).not.toThrow();
    expect(readStartAccountState(undefined)).toBe('signed-out');
  });

  test('stands in for the actions and hint of the state it was', () => {
    expect(startAccountPlaceholder('signed-out')).toEqual({
      actions: ['sign-in', 'sign-up'],
      hint: describeStartAccount(undefined).hint,
    });
    const guest = startAccountPlaceholder('anonymous');
    expect(guest.actions).toEqual(['keep', 'sign-in', 'sign-out']);
    expect(guest.hint).toBe(describeStartAccount({ handle: 'g', displayName: 'G', anonymous: true, passkeys: 0 }).hint);
    expect(startAccountPlaceholder('signed-in')).toEqual({ actions: ['sign-out'], hint: undefined });
  });
});

describe('describeScoreboardAccountForm', () => {
  test('is a sign-in form while signed out: a passkey first, then Google and Discord, and signing up', () => {
    expect(describeScoreboardAccountForm(undefined)).toMatchObject({
      state: 'signed-out',
      title: 'Sign in',
      actions: ['sign-in-passkey', 'sign-in-google', 'sign-in-discord', 'sign-up'],
    });
  });

  test('offers a guest keeping the account first, signing in to another, and signing out', () => {
    expect(
      describeScoreboardAccountForm({ handle: 'guest_1', displayName: 'Guest', anonymous: true, passkeys: 0 }),
    ).toMatchObject({
      state: 'anonymous',
      title: undefined,
      actions: ['keep', 'sign-in-passkey', 'sign-in-google', 'sign-in-discord', 'sign-out'],
    });
  });

  test('shows a kept account with signing out only', () => {
    expect(
      describeScoreboardAccountForm({ handle: 'taro', displayName: 'Taro', anonymous: false, passkeys: 1 }),
    ).toMatchObject({ state: 'signed-in', actions: ['sign-out'] });
  });
});
