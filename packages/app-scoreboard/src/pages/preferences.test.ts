import { describe, expect, test } from 'vite-plus/test';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import { resolveDisplayRuleset, safeReturnPath } from './preferences.ts';

describe('display ruleset preference', () => {
  test('reads a known ruleset and defaults to LR2', () => {
    expect(resolveDisplayRuleset('beatoraja')).toBe('beatoraja');
    expect(resolveDisplayRuleset('dx')).toBe('dx');
    // A cookie from before ADR 0067.
    expect(resolveDisplayRuleset(LEGACY_DX_RULESET_ID)).toBe('dx');
    expect(resolveDisplayRuleset(undefined)).toBe('lr2');
    expect(resolveDisplayRuleset('popn')).toBe('lr2');
  });

  test('only returns to pages on this site', () => {
    expect(safeReturnPath('/charts/x?assisted=1')).toBe('/charts/x?assisted=1');
    expect(safeReturnPath('/')).toBe('/');
    for (const next of [undefined, 'https://evil.example/', '//evil.example/', '/\\..\\x', '/api/v0/me', '/api']) {
      expect(safeReturnPath(next)).toBe('/');
    }
  });
});
