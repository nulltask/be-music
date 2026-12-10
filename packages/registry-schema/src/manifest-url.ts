/**
 * Rules for URLs in manifests and catalogs (registry spec §4.4): a URL relative to the document, or an absolute HTTPS
 * URL. Other schemes, scheme-relative URLs and URLs with credentials are refused.
 */
import { hasControlCharacter } from './distribution-path.ts';

export type ManifestURLProblem =
  | 'empty'
  | 'whitespace'
  | 'backslash'
  | 'scheme'
  | 'scheme-relative'
  | 'credentials'
  | 'invalid';

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
const RELATIVE_BASE = 'https://manifest.invalid/base/';

/** The first rule `url` breaks, or `undefined` for an allowed URL. */
export function checkManifestURL(url: string): ManifestURLProblem | undefined {
  if (url.length === 0) {
    return 'empty';
  }
  // A URL in JSON is already percent-encoded, so whitespace or a control character is never part of one.
  if (/\s/.test(url) || hasControlCharacter(url)) {
    return 'whitespace';
  }
  if (url.includes('\\')) {
    return 'backslash';
  }
  const scheme = SCHEME.exec(url)?.[1];
  if (scheme !== undefined && scheme.toLowerCase() !== 'https') {
    return 'scheme';
  }
  if (scheme === undefined && url.startsWith('//')) {
    return 'scheme-relative';
  }
  let parsed: URL;
  try {
    parsed = new URL(url, RELATIVE_BASE);
  } catch {
    return 'invalid';
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return 'credentials';
  }
  return undefined;
}

/** Whether `url` is an HTTPS origin and nothing else (`https://host[:port]`, no path, query or fragment). */
export function isHTTPSOrigin(url: string): boolean {
  if (checkManifestURL(url) !== undefined || !/^https:\/\//i.test(url)) {
    return false;
  }
  try {
    return new URL(url).origin === url;
  } catch {
    return false;
  }
}
