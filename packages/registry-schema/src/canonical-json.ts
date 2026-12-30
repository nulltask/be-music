/**
 * The JSON Canonicalization Scheme (RFC 8785) and the manifest digest built on it. Object keys are sorted by UTF-16 code
 * units, `undefined` fields are left out, and strings and numbers take their ECMAScript `JSON.stringify` forms. Lone
 * surrogates and non-finite numbers cannot be canonicalized and throw, as RFC 8785 requires of I-JSON input.
 */
import { sha256Hex } from '@be-music/shared-utils/hash';
import { isWellFormedUTF16 } from './strict-json.ts';

/** RFC 8785 canonical form of a JSON value. Throws a `TypeError` for a value I-JSON cannot hold. */
export function canonicalizeJSON(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return quote(value);
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError('canonical JSON cannot represent a non-finite number');
      }
      return JSON.stringify(value);
    case 'object':
      break;
    case 'undefined':
    case 'function':
    case 'symbol':
    case 'bigint':
      throw new TypeError(`canonical JSON cannot represent a ${typeof value}`);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalizeJSON(item))).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    const field = record[key];
    if (field !== undefined) {
      parts.push(`${quote(key)}:${canonicalizeJSON(field)}`);
    }
  }
  return `{${parts.join(',')}}`;
}

/**
 * The manifestDigest (registry spec §4.2): SHA-256 of the UTF-8 bytes of the manifest's RFC 8785 form, as 64 lower-case
 * hex digits. It covers the whole document, unknown fields included, so compute it from the parsed JSON value.
 */
export function computeManifestDigest(value: unknown): string {
  return sha256Hex(canonicalizeJSON(value));
}

function quote(text: string): string {
  if (!isWellFormedUTF16(text)) {
    throw new TypeError('canonical JSON cannot represent a lone surrogate');
  }
  return JSON.stringify(text);
}
