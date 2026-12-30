import { describe, expect, test } from 'vite-plus/test';
import { ensureSession, readSession, RENEW_PATH, sharedRenewal } from './session-renewal.ts';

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
  });

  test('renews only an ended session someone could sign in to again', async () => {
    let renewals = 0;
    const renew = async () => void (renewals += 1);
    expect(await ensureSession(answer({ user: { id: 'u' } }), renew)).toBe(true);
    expect(await ensureSession(answer(null), renew)).toBe(false);
    expect(renewals).toBe(0);
    // The renewal did not bring a session: the hint stays, but the answer is still no.
    expect(await ensureSession(answer(null, true), renew)).toBe(false);
    expect(renewals).toBe(1);
  });

  test('a failed renewal counts as no session, not an error', async () => {
    expect(await ensureSession(answer(null, true), async () => Promise.reject(new Error('frame')))).toBe(false);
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
