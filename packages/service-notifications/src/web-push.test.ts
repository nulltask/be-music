import { describe, expect, test, vi } from 'vite-plus/test';
import { createVapidSecret, subscriptionOf } from './test-support/database.ts';
import {
  decodeBase64URL,
  encodeBase64URL,
  encryptPush,
  MAX_PUSH_BYTES,
  parsePushTarget,
  readVapidKey,
  sendPush,
  vapidAuthorization,
} from './web-push.ts';

const bytes = (text: string) => decodeBase64URL(text)!;

test('base64url round-trips every byte, and refuses anything else', () => {
  const all = Uint8Array.from({ length: 256 }, (_, index) => index);
  expect(bytes(encodeBase64URL(all))).toEqual(all);
  expect(encodeBase64URL(Uint8Array.of(0xfb, 0xff))).toBe('-_8');
  expect(decodeBase64URL('a+b/')).toBeUndefined();
  expect(decodeBase64URL('a')).toBeUndefined();
});

describe('encryptPush', () => {
  test('makes the message of RFC 8291, appendix A', async () => {
    const publicKey = bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: encodeBase64URL(publicKey.slice(1, 33)),
      y: encodeBase64URL(publicKey.slice(33)),
    };
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const keys = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey(
        'jwk',
        { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' },
        curve,
        true,
        ['deriveBits'],
      ),
    } as CryptoKeyPair;
    const message = await encryptPush(subscriptionOf('rfc').keys, 'When I grow up, I want to be a watermelon', {
      salt: bytes('DGv6ra1nlYgDCS1FRnbzlw'),
      keys,
    });
    expect(encodeBase64URL(message)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  test('fills one record at most', async () => {
    const { keys } = subscriptionOf('size');
    expect((await encryptPush(keys, 'a'.repeat(MAX_PUSH_BYTES))).length).toBe(4096);
    await expect(encryptPush(keys, 'a'.repeat(MAX_PUSH_BYTES + 1))).rejects.toThrow(RangeError);
  });
});

describe('parsePushTarget', () => {
  const { endpoint, keys } = subscriptionOf('a');

  test('takes a subscription at a browser’s push service', () => {
    expect(parsePushTarget({ endpoint, expirationTime: null, keys })).toEqual({ endpoint, ...keys });
    for (const host of ['web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com'])
      expect(parsePushTarget({ endpoint: `https://${host}/x`, keys }), host).toBeDefined();
  });

  test('refuses an address this Worker must not post to', () => {
    for (const address of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.example.com/x',
      'https://push.apple.com.example.com/x',
      'https://evilpush.apple.com.example/x',
      'https://localhost/x',
      'https://10.0.0.1/x',
      'not a URL',
      `https://fcm.googleapis.com/${'x'.repeat(2048)}`,
    ])
      expect(parsePushTarget({ endpoint: address, keys }), address).toBeUndefined();
  });

  test('refuses keys that are none', () => {
    for (const wrong of [
      undefined,
      null,
      {},
      { ...keys, auth: 'AAAA' },
      { ...keys, p256dh: keys.auth },
      { ...keys, p256dh: 1 },
    ])
      expect(parsePushTarget({ endpoint, keys: wrong })).toBeUndefined();
    expect(parsePushTarget(null)).toBeUndefined();
  });
});

describe('the VAPID key', () => {
  test('signs a token for the push service alone', async () => {
    const key = await readVapidKey(await createVapidSecret());
    const now = Date.UTC(2027, 0, 1);
    const header = await vapidAuthorization(key, 'https://web.push.apple.com/abc', 'https://registry.example', now);
    const [, token, sent] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(sent).toBe(key.publicKey);
    const [head, claims, signature] = token!.split('.') as [string, string, string];
    const read = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part))) as unknown;
    expect(read(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(read(claims)).toEqual({
      aud: 'https://web.push.apple.com',
      exp: now / 1000 + 12 * 60 * 60,
      sub: 'https://registry.example',
    });
    const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
    const verifier = await crypto.subtle.importKey('raw', bytes(key.publicKey), algorithm, false, ['verify']);
    const signed = new TextEncoder().encode(`${head}.${claims}`);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, bytes(signature), signed)).toBe(
      true,
    );
  });

  test('is refused without quoting the secret', async () => {
    await expect(readVapidKey('top-secret')).rejects.toThrow('VAPID_KEY is not JSON.');
    await expect(readVapidKey('{"d":"top-secret"}')).rejects.toThrow('VAPID_KEY is not a P-256 key.');
  });
});

test('sendPush tells what came of a push', async () => {
  const key = await readVapidKey(await createVapidSecret());
  const target = parsePushTarget(subscriptionOf('send'))!;
  const outcomeOf = (answer: () => Promise<Response>) => {
    const fetch = vi.fn<typeof globalThis.fetch>(answer);
    return sendPush({ key, subject: 'https://registry.example', now: Date.now, fetch }, target, '{}');
  };
  for (const [status, outcome] of [
    [201, 'sent'],
    [404, 'gone'],
    [410, 'gone'],
    [400, 'failed'],
    [302, 'failed'],
    [429, 'retry'],
    [503, 'retry'],
  ] as const)
    expect(await outcomeOf(async () => new Response(null, { status })), String(status)).toBe(outcome);
  expect(await outcomeOf(() => Promise.reject(new TypeError('fetch failed')))).toBe('retry');
});
