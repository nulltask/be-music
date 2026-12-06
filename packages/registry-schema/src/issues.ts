/**
 * Validation issues, shaped like the `issues` of the Registry's problem+json errors (registry spec §7): a machine-readable
 * code, a severity, a JSON Pointer to the offending value and an English message for logs. User-facing text is localized
 * from the code, not from the message.
 */
import type * as v from 'valibot';
import { parseStrictJSON } from './strict-json.ts';

export type RegistryIssueCode =
  | 'DOCUMENT_TOO_LARGE'
  | 'INVALID_JSON'
  | 'DUPLICATE_KEY'
  | 'UNSUPPORTED_MANIFEST_VERSION'
  | 'UNSUPPORTED_CATALOG_VERSION'
  | 'SCHEMA_VIOLATION'
  | 'INVALID_PATH'
  | 'PATH_COLLISION'
  | 'DUPLICATE_ID'
  | 'UNKNOWN_REFERENCE'
  | 'INVALID_CHART_SOURCE'
  | 'HASH_MISMATCH'
  | 'BUNDLE_SLICE_OUT_OF_RANGE'
  | 'INCOMPLETE_CHART_IN_PROFILE'
  | 'UNKNOWN_CAPABILITY'
  | 'RIGHTS_VIOLATION'
  | 'UNRESOLVED_ASSET';

export interface RegistryIssue {
  code: RegistryIssueCode;
  severity: 'error' | 'warning';
  /** JSON Pointer (RFC 6901) to the value; `''` is the whole document. */
  path: string;
  message: string;
  /** The chart the issue concerns, when there is one. */
  chartId?: string;
}

/** Documents larger than this many UTF-8 bytes are refused before parsing (spec §4.4, an initial setting). */
export const DEFAULT_MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
/** Schema issues past this many are dropped; the first ones are enough to fix a document. */
export const MAX_REPORTED_ISSUES = 100;

export interface ParseDocumentOptions {
  /** Largest accepted document, in UTF-8 bytes. Defaults to `DEFAULT_MAX_DOCUMENT_BYTES`. */
  maxBytes?: number;
}

export type DocumentResult = { ok: true; value: unknown } | { ok: false; issues: RegistryIssue[] };

/** Size check, UTF-8 decoding and strict JSON parsing shared by manifests and catalogs. */
export function readStrictJSONDocument(input: string | Uint8Array, options: ParseDocumentOptions = {}): DocumentResult {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_DOCUMENT_BYTES;
  let text: string;
  if (typeof input === 'string') {
    // A UTF-16 code unit is at most 3 UTF-8 bytes, so most strings skip the encode.
    if (input.length * 3 > maxBytes && new TextEncoder().encode(input).length > maxBytes) {
      return failure(issue('DOCUMENT_TOO_LARGE', '', `the document is larger than ${maxBytes} bytes`));
    }
    text = input;
  } else {
    if (input.length > maxBytes) {
      return failure(issue('DOCUMENT_TOO_LARGE', '', `the document is larger than ${maxBytes} bytes`));
    }
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
    } catch {
      return failure(issue('INVALID_JSON', '', 'the document is not valid UTF-8'));
    }
  }
  if (text.startsWith('﻿')) {
    return failure(issue('INVALID_JSON', '', 'the document starts with a byte order mark'));
  }
  const parsed = parseStrictJSON(text);
  if (!parsed.ok) {
    const code = parsed.code === 'DUPLICATE_KEY' ? 'DUPLICATE_KEY' : 'INVALID_JSON';
    return failure(issue(code, '', `${parsed.message} at offset ${parsed.offset}`));
  }
  return { ok: true, value: parsed.value };
}

export function issue(code: RegistryIssueCode, path: string, message: string, chartId?: string): RegistryIssue {
  return chartId === undefined
    ? { code, severity: 'error', path, message }
    : { code, severity: 'error', path, message, chartId };
}

export function warning(code: RegistryIssueCode, path: string, message: string, chartId?: string): RegistryIssue {
  return { ...issue(code, path, message, chartId), severity: 'warning' };
}

/** RFC 6901 JSON Pointer of a list of keys. */
export function jsonPointer(keys: readonly (string | number)[]): string {
  return keys.map((key) => `/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

/** Converts valibot's issues to `SCHEMA_VIOLATION` issues, keeping the first `MAX_REPORTED_ISSUES`. */
export function schemaIssues(issues: readonly v.BaseIssue<unknown>[]): RegistryIssue[] {
  return issues.slice(0, MAX_REPORTED_ISSUES).map((found) => {
    const keys = (found.path ?? []).map((item) => item.key as string | number);
    return issue('SCHEMA_VIOLATION', jsonPointer(keys), found.message);
  });
}

/** The major version of a `schemaVersion` field, or `undefined` when the field is missing or malformed. */
export function majorVersionOf(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const version = (value as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version !== 'string') {
    return undefined;
  }
  const match = /^(0|[1-9][0-9]*)\./.exec(version);
  return match === null ? undefined : Number(match[1]);
}

function failure(found: RegistryIssue): DocumentResult {
  return { ok: false, issues: [found] };
}
