import { describe, expect, test, vi } from 'vite-plus/test';
import {
  readRenewedSession,
  readSession,
  RENEW_PATH,
  sendWithSession,
  SessionChangedError,
  sharedRenewal,
} from './session-renewal.ts';

const answer = (body: unknown, hint = false) =>
  (async () =>
    new Response(JSON.stringify(body), { headers: hint ? { 'be-music-sign-in': 'available' } : {} })) as typeof fetch;

describe('session renewal', () => {
  test('starts a silent sign-in that lands on the empty page', () => {
    expect(RENEW_PATH).toBe('/api/auth/sign-in?automatic=1&returnTo=%2Fsession-renewed');
  });

  test('reads a session, and whether a silent sign-in would bring one', async () => {
    expect(await readSession(answer({ user: { id: 'u' } }))).toEqual({
      answered: true,
      signedIn: true,
      owner: 'account-u',
      renewable: false,
    });
    expect(await readSession(answer(null, true))).toEqual({ answered: true, signedIn: false, renewable: true });
    expect(await readSession(answer(null))).toEqual({ answered: true, signedIn: false, renewable: false });
  });

  test('tells a service that fails from a player who signed out', async () => {
    const failing = (async () => new Response(null, { status: 503 })) as typeof fetch;
    expect(await readSession(failing)).toEqual({ answered: false, signedIn: false, renewable: false });
    const signInPageOfNetwork = (async () => new Response('<!doctype html>')) as typeof fetch;
    expect(await readSession(signInPageOfNetwork)).toEqual({ answered: false, signedIn: false, renewable: false });
  });

  test('renews only an ended session someone could sign in to again', async () => {
    let renewals = 0;
    const renew = async () => void (renewals += 1);
    expect(await readRenewedSession(answer({ user: { id: 'u' } }), renew)).toMatchObject({ signedIn: true });
    expect(await readRenewedSession(answer(null), renew)).toMatchObject({ signedIn: false });
    expect(renewals).toBe(0);
    // The renewal did not bring a session: the hint stays, but the answer is still no.
    expect(await readRenewedSession(answer(null, true), renew)).toMatchObject({ signedIn: false, renewable: true });
    expect(renewals).toBe(1);
  });

  test('a failed renewal counts as no session, not an error', async () => {
    const failing = async () => Promise.reject(new Error('frame'));
    expect(await readRenewedSession(answer(null, true), failing)).toMatchObject({ signedIn: false });
  });

  test('renews once for every caller while a renewal runs', async () => {
    let runs = 0;
    let release!: () => void;
    const renew = sharedRenewal(() => {
      runs += 1;
      return new Promise<void>((resolve) => (release = resolve));
    });
    const both = Promise.all([renew(), renew()]);
    release();
    await both;
    expect(runs).toBe(1);
    const again = renew();
    release();
    await again;
    expect(runs).toBe(2);
  });
});

describe('sendWithSession', () => {
  const refused = () => Response.json({ error: 'sign-in-required' }, { status: 401 });
  const changed = () => Response.json({ error: 'session-changed' }, { status: 409 });
  /** Sends a request that is answered with `answers` in turn, by a page whose session is `session`. */
  function sending(answers: (() => Response)[], session: unknown, hint = false) {
    const renewSession = vi.fn(async () => {});
    const send = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]!)());
    const sent = sendWithSession(send, { fetch: answer(session, hint), renewSession, owner: 'account-u' });
    return { sent, send, renewSession };
  }
  const mine = { user: { id: 'u' } };

  test('hands on what is not about the session, a conflict included', async () => {
    for (const status of [200, 403, 409, 422, 500]) {
      const { sent, send, renewSession } = sending([() => Response.json({ error: 'stale' }, { status })], mine);
      const response = await sent;
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: 'stale' });
      expect(send).toHaveBeenCalledTimes(1);
      expect(renewSession).not.toHaveBeenCalled();
    }
  });

  test.each([
    ['401', refused],
    ['session-changed', changed],
  ])('sends once more after %s, and no more than once', async (_, refusal) => {
    const back = sending([refusal, () => new Response('ok')], mine);
    expect(await (await back.sent).text()).toBe('ok');
    expect(back.send).toHaveBeenCalledTimes(2);
    const again = sending([refusal], mine);
    await again.sent.catch(() => undefined);
    expect(again.send).toHaveBeenCalledTimes(2);
  });

  test('sends nothing under the session of another account', async () => {
    for (const refusal of [refused, changed]) {
      const { sent, send } = sending([refusal], { user: { id: 'other' } });
      await expect(sent).rejects.toThrow(SessionChangedError);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  test('says that nobody is signed in once the session cannot be renewed', async () => {
    const { sent, send, renewSession } = sending([refused], null, true);
    expect((await sent).status).toBe(401);
    expect(renewSession).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    // Not a conflict of what the caller sent.
    await expect(sending([changed], null).sent).rejects.toThrow(SessionChangedError);
  });

  test('starts at once, so that a closing page still sends', () => {
    expect(sending([() => new Response()], mine).send).toHaveBeenCalledTimes(1);
  });
});
