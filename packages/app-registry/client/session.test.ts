import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  ensureSession,
  RENEW_PATH,
  SESSION_MARGIN_MS,
  sendWithRenewal,
  sessionExpiry,
  sharedRenewal,
  SIGN_IN_AGAIN_PATH,
} from './session.ts';

const answer = (status: number) => new Response(null, { status });

describe('sendWithRenewal', () => {
  it('sends once more after a 401 when the session was renewed', async () => {
    const send = vi.fn().mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200));
    const renew = vi.fn(async () => true);
    expect((await sendWithRenewal(send, renew)).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('answers the 401 when the session could not be renewed', async () => {
    for (const renew of [async () => false, async () => Promise.reject(new Error('offline'))]) {
      const send = vi.fn(async () => answer(401));
      expect((await sendWithRenewal(send, renew)).status).toBe(401);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it('renews only for a 401, and sends a second time at most', async () => {
    const renew = vi.fn(async () => true);
    for (const status of [200, 403, 500]) {
      expect((await sendWithRenewal(async () => answer(status), renew)).status).toBe(status);
    }
    expect(renew).not.toHaveBeenCalled();
    const send = vi.fn(async () => answer(401));
    expect((await sendWithRenewal(send, renew)).status).toBe(401);
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('sharedRenewal', () => {
  it('renews once for the callers that wait at the same time, and again later', async () => {
    let finish!: (value: boolean) => void;
    const renew = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const shared = sharedRenewal(renew);
    const first = shared();
    const second = shared();
    finish(true);
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(renew).toHaveBeenCalledTimes(1);
    const third = shared();
    finish(false);
    expect(await third).toBe(false);
    expect(renew).toHaveBeenCalledTimes(2);
  });
});

it('signs in again through the page that may be framed', () => {
  expect(new URL(RENEW_PATH, 'https://registry.example').searchParams.get('automatic')).toBe('1');
  for (const path of [RENEW_PATH, SIGN_IN_AGAIN_PATH]) {
    expect(new URL(path, 'https://registry.example').searchParams.get('returnTo')).toBe('/session-renewed');
  }
});

describe('ensureSession', () => {
  const now = 1_000_000;

  it('lets a form post on a session that lasts past the margin, without renewing', async () => {
    const renew = vi.fn(async () => true);
    expect(await ensureSession(async () => now + SESSION_MARGIN_MS + 1, renew, now)).toBe(true);
    expect(renew).not.toHaveBeenCalled();
  });

  it('renews a session that ends within the margin or has ended, and says whether that worked', async () => {
    for (const ends of [now + SESSION_MARGIN_MS, now - 1, null]) {
      expect(
        await ensureSession(
          async () => ends,
          async () => true,
          now,
        ),
      ).toBe(true);
      expect(
        await ensureSession(
          async () => ends,
          async () => false,
          now,
        ),
      ).toBe(false);
      expect(
        await ensureSession(
          async () => ends,
          async () => Promise.reject(new Error('offline')),
          now,
        ),
      ).toBe(false);
    }
  });

  it('lets the post through when the Registry could not report the session', async () => {
    const renew = vi.fn(async () => false);
    expect(await ensureSession(async () => undefined, renew, now)).toBe(true);
    expect(renew).not.toHaveBeenCalled();
  });
});

describe('sessionExpiry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const answering = (response: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(response));

  it('reads when the session ends, or that there is none', async () => {
    answering(async () => Response.json({ user: { id: 'u' }, session: { expiresAt: '2026-12-08T13:00:00.000Z' } }));
    expect(await sessionExpiry()).toBe(Date.parse('2026-12-08T13:00:00.000Z'));
    answering(async () => Response.json(null));
    expect(await sessionExpiry()).toBeNull();
  });

  it('cannot say when the Registry fails or answers something else', async () => {
    answering(async () => new Response(null, { status: 503 }));
    expect(await sessionExpiry()).toBeUndefined();
    answering(async () => Response.json({ session: {} }));
    expect(await sessionExpiry()).toBeUndefined();
    answering(async () => Promise.reject(new TypeError('offline')));
    expect(await sessionExpiry()).toBeUndefined();
  });
});
