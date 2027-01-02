/** Web Push from a Worker: the message encryption of RFC 8291 and the VAPID authorization of RFC 8292, in Web Crypto. */

const encoder = new TextEncoder();

export function encodeBase64URL(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** The bytes of a base64url text, or `undefined` for anything else. */
export function decodeBase64URL(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[A-Za-z0-9_-]*=*$/.test(text)) return undefined;
  try {
    return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

function join(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

/** Where a browser takes its pushes: the parts of a `PushSubscription` that sending needs. */
export interface PushTarget {
  endpoint: string;
  /** The browser's P-256 public key, base64url. */
  p256dh: string;
  /** The authentication secret, base64url. */
  auth: string;
}

/**
 * The push services of the browsers. The endpoint comes from the client, and this Worker posts to it, so it must be
 * one of these.
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'jmt17.google.com',
  'updates.push.services.mozilla.com',
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
];

/** A subscription as a client sent it, or `undefined` if it is not one a push can be sent to. */
export function parsePushTarget(value: unknown): PushTarget | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null };
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !URL.canParse(endpoint)) return undefined;
  const { protocol, hostname, port } = new URL(endpoint);
  const known = PUSH_HOSTS.some((host) => (host.startsWith('.') ? hostname.endsWith(host) : hostname === host));
  if (protocol !== 'https:' || port !== '' || !known) return undefined;
  if (typeof keys?.p256dh !== 'string' || typeof keys.auth !== 'string') return undefined;
  const publicKey = decodeBase64URL(keys.p256dh);
  if (publicKey?.length !== 65 || publicKey[0] !== 4 || decodeBase64URL(keys.auth)?.length !== 16) return undefined;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  secret: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const;
const RECORD_SIZE = 4096;
/** The longest text one record holds: the record less the header, the tag and the delimiter. */
export const MAX_PUSH_BYTES = RECORD_SIZE - 86 - 16 - 1;

/**
 * Encrypts `plaintext` for the browser of `target` (`aes128gcm`, one record). `fixed` replaces the random salt and the
 * one-time key pair, for the test vector of RFC 8291.
 */
export async function encryptPush(
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  plaintext: string,
  fixed?: { salt: Uint8Array<ArrayBuffer>; keys: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const text = encoder.encode(plaintext);
  if (text.length > MAX_PUSH_BYTES) throw new RangeError('The push message is too long.');
  const receiver = decodeBase64URL(target.p256dh)!;
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(P256, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const sender = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const receiverKey = await crypto.subtle.importKey('raw', receiver, P256, false, []);
  // workers-types names the peer's key `$public`; the runtime and browsers read `public`.
  const agreement = { name: 'ECDH', public: receiverKey } as unknown as Parameters<SubtleCrypto['deriveBits']>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agreement, keys.privateKey, 256));
  const info = join(encoder.encode('WebPush: info\0'), receiver, sender);
  const input = await hkdf(decodeBase64URL(target.auth)!, shared, info, 32);
  const contentKey = await hkdf(salt, input, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, input, encoder.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(text, Uint8Array.of(2)));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_SIZE);
  return join(salt, size, Uint8Array.of(sender.length), sender, new Uint8Array(sealed));
}

/** The key pair a service signs its pushes with. */
export interface VapidKey {
  /** What a browser subscribes with (`applicationServerKey`), base64url. */
  publicKey: string;
  signingKey: CryptoKey;
}

/** Reads the `VAPID_KEY` secret: a P-256 private key as a JSON Web Key (`scripts/generate-key.ts` makes one). */
export async function readVapidKey(secret: string): Promise<VapidKey> {
  let jwk: JsonWebKey;
  try {
    jwk = JSON.parse(secret) as JsonWebKey;
  } catch {
    // Not the parser's error, which quotes the secret.
    throw new Error('VAPID_KEY is not JSON.');
  }
  const x = decodeBase64URL(jwk.x ?? '');
  const y = decodeBase64URL(jwk.y ?? '');
  if (x?.length !== 32 || y?.length !== 32 || jwk.d === undefined) throw new Error('VAPID_KEY is not a P-256 key.');
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x!, y: jwk.y!, d: jwk.d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  return { publicKey: encodeBase64URL(join(Uint8Array.of(4), x, y)), signingKey };
}

const TOKEN_SECONDS = 12 * 60 * 60;

/** The `Authorization` header for a push to `endpoint`; `subject` is where its service can reach the sender. */
export async function vapidAuthorization(
  key: VapidKey,
  endpoint: string,
  subject: string,
  now: number,
): Promise<string> {
  const part = (value: unknown) => encodeBase64URL(encoder.encode(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_SECONDS, sub: subject };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key.signingKey,
    encoder.encode(unsigned),
  );
  return `vapid t=${unsigned}.${encodeBase64URL(new Uint8Array(signature))}, k=${key.publicKey}`;
}

/** `gone`: the browser no longer takes pushes here. `failed`: refused for good. `retry`: may work later. */
export type PushOutcome = 'sent' | 'gone' | 'failed' | 'retry';

export interface PushSender {
  key: VapidKey;
  subject: string;
  now: () => number;
  fetch: typeof fetch;
}

const PUSH_TTL_SECONDS = 24 * 60 * 60;
const PUSH_TIMEOUT_MS = 10_000;

/** Sends one encrypted message to a browser's push service. */
export async function sendPush(sender: PushSender, target: PushTarget, message: string): Promise<PushOutcome> {
  const [body, authorization] = await Promise.all([
    encryptPush(target, message),
    vapidAuthorization(sender.key, target.endpoint, sender.subject, sender.now()),
  ]);
  let response: Response;
  try {
    response = await sender.fetch(target.endpoint, {
      method: 'POST',
      headers: {
        authorization,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(PUSH_TTL_SECONDS),
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
  } catch {
    return 'retry';
  }
  await response.body?.cancel();
  if (response.ok) return 'sent';
  if (response.status === 404 || response.status === 410) return 'gone';
  return response.status === 429 || response.status >= 500 ? 'retry' : 'failed';
}
