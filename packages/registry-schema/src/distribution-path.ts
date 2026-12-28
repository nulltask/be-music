/**
 * Rules for the distribution-relative paths of a manifest's `sourceFiles` (registry spec §4.4). A path names a file in
 * the original archive; it is never a URL.
 */
import { isWellFormedUTF16 } from './strict-json.ts';

export type DistributionPathProblem =
  | 'empty'
  | 'too-long'
  | 'not-nfc'
  | 'lone-surrogate'
  | 'control-character'
  | 'backslash'
  | 'absolute'
  | 'scheme-or-drive'
  | 'empty-segment'
  | 'dot-segment';

/** Paths are at most this many UTF-8 bytes. */
export const DISTRIBUTION_PATH_MAX_BYTES = 1024;

const SCHEME_OR_DRIVE = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** The first rule `path` breaks, or `undefined` for a valid distribution path. */
export function checkDistributionPath(path: string): DistributionPathProblem | undefined {
  if (path.length === 0) {
    return 'empty';
  }
  if (!isWellFormedUTF16(path)) {
    return 'lone-surrogate';
  }
  if (new TextEncoder().encode(path).length > DISTRIBUTION_PATH_MAX_BYTES) {
    return 'too-long';
  }
  if (hasControlCharacter(path)) {
    return 'control-character';
  }
  if (path.includes('\\')) {
    return 'backslash';
  }
  if (path.startsWith('/')) {
    return 'absolute';
  }
  if (SCHEME_OR_DRIVE.test(path)) {
    return 'scheme-or-drive';
  }
  if (path.normalize('NFC') !== path) {
    return 'not-nfc';
  }
  for (const segment of path.split('/')) {
    if (segment.length === 0) {
      return 'empty-segment';
    }
    if (segment === '.' || segment === '..') {
      return 'dot-segment';
    }
  }
  return undefined;
}

/**
 * The key two paths collide under: NFC, then a case fold. Paths stay case-sensitive, but two that share this key cannot
 * both be extracted on a case-insensitive file system, so a manifest may not hold both. Upper- then lower-casing
 * approximates Unicode full case folding (`ß` and `SS` meet at `ss`).
 */
export function distributionPathCollisionKey(path: string): string {
  return path.normalize('NFC').toUpperCase().toLowerCase();
}

/** Whether `text` holds a C0 or C1 control character or DEL. */
export function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}
