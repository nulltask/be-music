import { describe, expect, it } from 'vite-plus/test';
import {
  PACKAGE_PATH_MAX_BYTES,
  checkPackagePath,
  hasControlCharacter,
  packagePathCollisionKey,
} from './package-path.ts';

describe('checkPackagePath', () => {
  it.each(['song.bms', 'dir/sub/音.wav', 'a b/c.ogg', '.hidden/x', 'x..y/z'])('accepts %j', (path) => {
    expect(checkPackagePath(path)).toBeUndefined();
  });

  it.each([
    ['', 'empty'],
    ['a/\u0000b', 'control-character'],
    ['a\u0085b', 'control-character'],
    ['a\\b', 'backslash'],
    ['/abs', 'absolute'],
    ['C:/x', 'scheme-or-drive'],
    ['https://example.com/x', 'scheme-or-drive'],
    ['a//b', 'empty-segment'],
    ['a/', 'empty-segment'],
    ['./a', 'dot-segment'],
    ['a/../b', 'dot-segment'],
    ['e\u0301.wav', 'not-nfc'],
    ['a\ud800', 'lone-surrogate'],
  ])('refuses %j as %s', (path, problem) => {
    expect(checkPackagePath(path)).toBe(problem);
  });

  it('counts the limit in UTF-8 bytes', () => {
    expect(checkPackagePath('a'.repeat(PACKAGE_PATH_MAX_BYTES))).toBeUndefined();
    // 342 three-byte characters are 1026 bytes.
    expect(checkPackagePath('音'.repeat(342))).toBe('too-long');
  });
});

describe('packagePathCollisionKey', () => {
  it('meets under case folding and NFC', () => {
    expect(packagePathCollisionKey('Kick.WAV')).toBe(packagePathCollisionKey('kick.wav'));
    expect(packagePathCollisionKey('Straße')).toBe(packagePathCollisionKey('STRASSE'));
    expect(packagePathCollisionKey('e\u0301')).toBe(packagePathCollisionKey('\u00e9'));
    expect(packagePathCollisionKey('a.wav')).not.toBe(packagePathCollisionKey('b.wav'));
  });
});

describe('hasControlCharacter', () => {
  it('finds C0, DEL and C1 but not other characters', () => {
    expect(['a\u0000', 'a\u001f', '\u007f', '\u0085', '\u009f'].map(hasControlCharacter)).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(['a b', '\u00a0', '音', '\u{1f3b5}'].map(hasControlCharacter)).toEqual([false, false, false, false]);
  });
});
