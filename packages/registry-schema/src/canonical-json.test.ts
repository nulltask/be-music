import { describe, expect, it } from 'vite-plus/test';
import { sha256Hex } from '@be-music/shared-utils/hash';
import { canonicalizeJSON, computeManifestDigest } from './canonical-json.ts';

describe('canonicalizeJSON', () => {
  it('sorts keys by UTF-16 code units and drops whitespace', () => {
    // RFC 8785 §3.2.3's sorting example: U+1F600 sorts by its high surrogate, before U+FB33.
    const value = {
      '\u20ac': 'Euro Sign',
      '\r': 'Carriage Return',
      '\ufb33': 'Hebrew Letter Dalet With Dagesh',
      '1': 'One',
      '\u{1f600}': 'Emoji: Grinning Face',
      '\u0080': 'Control',
      '\u00f6': 'Latin Small Letter O With Diaeresis',
    };
    const keys = [...canonicalizeJSON(value).matchAll(/"([^"]*)":/g)].map((match) => match[1]);
    expect(keys).toEqual(['\\r', '1', '\u0080', '\u00f6', '\u20ac', '\u{1f600}', '\ufb33']);
  });

  it('writes numbers in their ECMAScript form', () => {
    // RFC 8785 Appendix B samples.
    expect(canonicalizeJSON([1e21, 1e-7, 0.000001, -0, 333333333.3333333, 4.5, 2e-3])).toBe(
      '[1e+21,1e-7,0.000001,0,333333333.3333333,4.5,0.002]',
    );
  });

  it('leaves out undefined fields and keeps nested order canonical', () => {
    expect(canonicalizeJSON({ b: [{ z: 1, a: undefined }], a: null })).toBe('{"a":null,"b":[{"z":1}]}');
  });

  it('refuses what I-JSON cannot hold', () => {
    expect(() => canonicalizeJSON(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalizeJSON({ a: '\ud800' })).toThrow(TypeError);
    expect(() => canonicalizeJSON({ [String.fromCharCode(0xdc00)]: 1 })).toThrow(TypeError);
    expect(() => canonicalizeJSON(1n)).toThrow(TypeError);
  });
});

describe('computeManifestDigest', () => {
  it('hashes the canonical form, so key order and whitespace do not matter', () => {
    const digest = computeManifestDigest(JSON.parse('{ "b": 1, "a": [2, 3] }'));
    expect(digest).toBe(sha256Hex('{"a":[2,3],"b":1}'));
    expect(computeManifestDigest({ a: [2, 3], b: 1 })).toBe(digest);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });
});
