// Why a release a play link names could not be opened, as the player tells it (docs/player-browser.md, "Be-Music Registry releases").
import type { LibraryChart } from '@be-music/player-scene-model';
import { FetchNetworkError, FetchStatusError } from './bemuse-fetch.ts';
import { RegistryReleaseError } from './registry-releases.ts';

/**
 * Why a release did not open: the link names none (`invalid-link`); the Registry has no such public release (404, which
 * a private release also answers to anyone but its authors); it was taken down (410); it could not be reached; the
 * server failed; it holds no chart this player plays; or a file did not match its manifest.
 */
export type ReleaseLoadFailureKind =
  | 'invalid-link'
  | 'not-found'
  | 'taken-down'
  | 'network'
  | 'server'
  | 'unsupported'
  | 'invalid'
  | 'other';

export interface ReleaseLoadFailure {
  readonly kind: ReleaseLoadFailureKind;
  /** The error's own message, shown as the details. */
  readonly detail?: string;
}

/** Why a Registry chart was not loaded as it started: it failed, or the player cancelled it. */
export type RegistryChartMiss = ReleaseLoadFailure | 'cancelled';

/** Whether a failure may pass when the player tries again. */
export function isRetryableFailure(failure: ReleaseLoadFailure): boolean {
  return failure.kind === 'network' || failure.kind === 'server' || failure.kind === 'other';
}

/** The failure `error` stands for. */
export function releaseLoadFailure(error: unknown): ReleaseLoadFailure {
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof FetchStatusError) {
    if (error.status === 404) return { kind: 'not-found', detail };
    if (error.status === 410) return { kind: 'taken-down', detail };
    return { kind: error.status >= 500 ? 'server' : 'other', detail };
  }
  if (error instanceof FetchNetworkError) return { kind: 'network', detail };
  if (error instanceof RegistryReleaseError) return { kind: error.kind, detail };
  return { kind: 'other', detail };
}

/**
 * What keeps a listed Registry chart from being played, as a failure; `undefined` for one that can be tried, and for a
 * chart of a folder that is not open.
 */
export function chartLoadFailureOf(
  chart: Pick<LibraryChart, 'availability' | 'unavailableReason'>,
): ReleaseLoadFailure | undefined {
  if (chart.availability === 'unsupported') return { kind: 'unsupported' };
  if (chart.availability !== 'unavailable') return undefined;
  const reason = chart.unavailableReason;
  return reason === 'not-found' || reason === 'taken-down' ? { kind: reason } : undefined;
}
