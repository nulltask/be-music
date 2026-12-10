import { authPanelTemplate } from '@be-music/service-web-theme/client';
import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { describe, expect, test } from 'vite-plus/test';
import {
  accountProviderFromAction,
  accountSignInPath,
  describeAccountChip,
  describeScoreboardAccount,
  describeProfileError,
  describeScoreboardAccountForm,
  describeStartAccount,
  saveProfile,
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

describe('loadScoreboardAccount', () => {
  test('reads /api/v0/me, and reports no account without a session or a server', async () => {
    const account = { handle: 'h', displayName: 'D', anonymous: false, passkeys: 1 };
    const requested: string[] = [];
    const ok = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return String(input).endsWith('/get-session')
        ? new Response(JSON.stringify({ user: { id: 'u' } }))
        : new Response(JSON.stringify(account));
    }) as typeof fetch;
    const signedOut = (async (input: RequestInfo | URL) => {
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
    expect(await readScoreboardAccount(hinted)).toEqual({ account: undefined, reached: true, silentSignIn: true });
    const plain = (async () => new Response('null')) as typeof fetch;
    expect(await readScoreboardAccount(plain)).toEqual({ account: undefined, reached: true });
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
      hint: 'Sign in through Accounts before submitting plays. You can start with a guest account.',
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
      hint: 'Rankings leave guest accounts out, and other devices cannot sign in to one. Keep it with a passkey, Google or Discord to join them.',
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

describe('saveProfile', () => {
  test('patches the account and explains what the server refused', async () => {
    const sent: Array<{ url: string; init: RequestInit | undefined }> = [];
    const answer = (status: number, body: unknown) =>
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({ url: String(input), init });
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch;
    expect(await saveProfile({ handle: 'taro_dj', displayName: 'Taro' }, answer(200, {}))).toEqual({ ok: true });
    expect(sent[0]).toMatchObject({ url: '/api/v0/me', init: { method: 'PATCH' } });
    expect(JSON.parse(String(sent[0]!.init!.body))).toEqual({ handle: 'taro_dj', displayName: 'Taro' });
    expect(await saveProfile({ handle: 'x', displayName: 'Taro' }, answer(409, { error: 'handle-taken' }))).toEqual({
      ok: false,
      error: 'That handle is taken.',
      code: 'handle-taken',
    });
  });
});

describe('describeProfileError', () => {
  test('names each refusal, and falls back to the code', () => {
    expect(describeProfileError('invalid-handle')).toBe('Handles are 3 to 15 letters, digits or _.');
    expect(describeProfileError('invalid-handle', 'reserved')).toBe('That handle is reserved. Pick another.');
    expect(describeProfileError('invalid-display-name', 'empty')).toBe('The name cannot be empty.');
    expect(describeProfileError('invalid-display-name', 'length')).toBe('Names are at most 32 characters.');
    expect(describeProfileError('invalid-display-name', 'control')).toBe(
      'Names cannot contain line breaks or control characters.',
    );
    expect(describeProfileError('http-500')).toBe('Something went wrong (http-500).');
  });
});

describe('account sign-in', () => {
  test('sends Google and Discord through the same Accounts URL as a passkey', () => {
    expect(accountSignInPath('/play?chart=1')).toBe('/api/auth/sign-in?returnTo=%2Fplay%3Fchart%3D1');
    expect(accountSignInPath('/play?chart=1', 'google')).toBe(
      '/api/auth/sign-in?returnTo=%2Fplay%3Fchart%3D1&method=google',
    );
    expect(accountSignInPath('/settings', 'discord')).toBe('/api/auth/sign-in?returnTo=%2Fsettings&method=discord');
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
      (async (input: RequestInfo | URL) =>
        String(input).endsWith('/get-session') ? session : (me ?? new Response('null'))) as typeof fetch;
    expect(await readScoreboardAccount(respond(new Response('{}'), new Response(JSON.stringify(account))))).toEqual({
      account,
      reached: true,
    });
    expect(await readScoreboardAccount(respond(new Response('null')))).toEqual({ account: undefined, reached: true });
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
