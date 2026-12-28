import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  askBinding,
  BINDING_TIMEOUT_MS,
  bindingFingerprints,
  bindingHashes,
  chartHashKey,
  MAX_BINDING_FINGERPRINTS,
  MAX_BINDING_HASHES,
} from './service-bindings.ts';

const fp = (n: number) => `bmfp0:${n.toString(16).padStart(64, '0')}`;

describe('bindingFingerprints', () => {
  it('keeps distinct well-formed chart fingerprints in order', () => {
    expect(bindingFingerprints([fp(1), fp(2), fp(1)])).toEqual([fp(1), fp(2)]);
  });

  it('drops anything that is not a chart fingerprint', () => {
    expect(bindingFingerprints([fp(1), 42, null, 'sha256:abc', 'bmfp0:', 'bmfp0:has space', { fp: fp(2) }])).toEqual([
      fp(1),
    ]);
  });

  it('answers nothing for a value that is not an array', () => {
    expect(bindingFingerprints(fp(1))).toEqual([]);
    expect(bindingFingerprints(undefined)).toEqual([]);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: MAX_BINDING_FINGERPRINTS + 5 }, (_, i) => fp(i));
    expect(bindingFingerprints(many)).toEqual(many.slice(0, MAX_BINDING_FINGERPRINTS));
  });
});

describe('bindingHashes', () => {
  const md5 = (n: number) => ({ kind: 'md5' as const, hash: n.toString(16).padStart(32, '0') });

  it('keeps well-formed hashes of each kind, without anything else they carry', () => {
    const sha256 = { kind: 'sha256' as const, hash: 'a'.repeat(64) };
    expect(bindingHashes([{ ...md5(1), extra: 1 }, sha256])).toEqual([md5(1), sha256]);
  });

  it('drops anything else', () => {
    expect(
      bindingHashes([
        md5(1),
        null,
        'md5:abc',
        { kind: 'md5' },
        { kind: 'md5', hash: 'A'.repeat(32) },
        { kind: 'sha256', hash: 'a'.repeat(32) },
        { kind: 'sha1', hash: 'a'.repeat(40) },
      ]),
    ).toEqual([md5(1)]);
    expect(bindingHashes(md5(1))).toEqual([]);
    expect(bindingHashes(undefined)).toEqual([]);
  });

  it('stops at the limit', () => {
    const many = Array.from({ length: MAX_BINDING_HASHES + 5 }, (_, i) => md5(i));
    expect(bindingHashes(many)).toEqual(many.slice(0, MAX_BINDING_HASHES));
  });
});

describe('chartHashKey', () => {
  it('prefixes the hash with its kind', () => {
    expect(chartHashKey({ kind: 'md5', hash: 'ab' })).toBe('md5:ab');
  });
});

describe('askBinding', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers the call', async () => {
    expect(await askBinding(async () => 1, 0)).toBe(1);
  });

  it('falls back without a call, on a failure, on a throw and on a timeout', async () => {
    expect(await askBinding(undefined, 0)).toBe(0);
    expect(await askBinding(() => Promise.reject(new Error('down')), 0)).toBe(0);
    expect(
      await askBinding(() => {
        throw new Error('no such method');
      }, 0),
    ).toBe(0);
    vi.useFakeTimers();
    const slow = askBinding(() => new Promise<number>(() => {}), 0);
    await vi.advanceTimersByTimeAsync(BINDING_TIMEOUT_MS);
    expect(await slow).toBe(0);
  });
});
