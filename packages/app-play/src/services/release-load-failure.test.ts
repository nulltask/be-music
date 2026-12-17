import { describe, expect, test } from 'vite-plus/test';
import { FetchNetworkError, FetchStatusError } from './bemuse-fetch.ts';
import { RegistryReleaseError } from './registry-releases.ts';
import { isRetryableFailure, releaseLoadFailure } from './release-load-failure.ts';

describe('releaseLoadFailure', () => {
  test("tells a release that is missing or private from one taken down, by the Registry's answer", () => {
    expect(releaseLoadFailure(new FetchStatusError('HTTP 404', 404))).toEqual({
      kind: 'not-found',
      detail: 'HTTP 404',
    });
    expect(releaseLoadFailure(new FetchStatusError('HTTP 410', 410)).kind).toBe('taken-down');
    expect(releaseLoadFailure(new FetchStatusError('HTTP 503', 503)).kind).toBe('server');
    expect(releaseLoadFailure(new FetchStatusError('HTTP 400', 400)).kind).toBe('other');
  });

  test('tells a network failure, a release the player cannot play and one that does not match its manifest', () => {
    expect(releaseLoadFailure(new FetchNetworkError('offline')).kind).toBe('network');
    expect(releaseLoadFailure(new RegistryReleaseError('unsupported', 'no profile')).kind).toBe('unsupported');
    expect(releaseLoadFailure(new RegistryReleaseError('invalid', 'SHA-256')).kind).toBe('invalid');
    expect(releaseLoadFailure('boom')).toEqual({ kind: 'other', detail: 'boom' });
  });

  test('offers to try again only when it may pass', () => {
    expect(isRetryableFailure({ kind: 'network' })).toBe(true);
    expect(isRetryableFailure({ kind: 'server' })).toBe(true);
    expect(isRetryableFailure({ kind: 'not-found' })).toBe(false);
    expect(isRetryableFailure({ kind: 'unsupported' })).toBe(false);
  });
});
