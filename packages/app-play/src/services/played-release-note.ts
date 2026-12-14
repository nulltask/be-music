import { isRegistryIssuer } from '../service-links.ts';
import { forgetPlayedRelease, rememberPlayedRelease, type PlayedRelease } from './played-releases.ts';
import { fetchSubscriptions, type LibraryAnswer, type LibrarySubscription } from './registry-library.ts';
import { readRegistryReleaseSummary, type RegistryReleaseSummary } from './registry-releases.ts';

/** What {@link notePlayedRelease} reads and writes; the defaults are the player's own. */
export interface PlayedReleaseNoteDeps {
  readSummary(manifestURL: string): Promise<RegistryReleaseSummary>;
  fetchSubscriptions(): Promise<LibraryAnswer<LibrarySubscription[]>>;
  remember(played: PlayedRelease): void;
  forget(trackId: string): void;
}

const defaults: PlayedReleaseNoteDeps = {
  readSummary: (manifestURL) => readRegistryReleaseSummary(manifestURL),
  fetchSubscriptions: () => fetchSubscriptions(),
  remember: (played) => rememberPlayedRelease(played),
  forget: (trackId) => forgetPlayedRelease(trackId),
};

/**
 * Notes a release a play link (`?release=`) opened, so Options → Library can add it later: one of this player's
 * Registry whose track is not in the library yet. A track the library has, as after the Registry's play dialog added
 * it, leaves the list. Signed out, the library cannot be read, so the release is kept to add after signing in.
 */
export async function notePlayedRelease(
  manifestURL: string,
  registryOrigin: string,
  deps: PlayedReleaseNoteDeps = defaults,
): Promise<void> {
  let summary: RegistryReleaseSummary;
  try {
    summary = await deps.readSummary(manifestURL);
  } catch {
    return;
  }
  if (!isRegistryIssuer(summary.issuer, registryOrigin)) return;
  const subscriptions = await deps.fetchSubscriptions();
  const following =
    subscriptions.ok && subscriptions.value.some((item) => item.type === 'track' && item.id === summary.trackId);
  if (following) deps.forget(summary.trackId);
  else deps.remember({ manifestURL, trackId: summary.trackId, title: summary.title, artist: summary.artist });
}
