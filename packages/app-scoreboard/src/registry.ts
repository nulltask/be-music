import { askBinding, type RegistryChartTrack, type RegistryCourseLink } from '@be-music/registry-schema';
import { configuredServiceOrigins, serviceOrigins } from '@be-music/service-web-theme';
import type { Env } from './env.ts';

/**
 * The Registry's origin, with its trailing slash, for the links the Scoreboard's pages make to it (ADR 0055): the
 * deployment's `REGISTRY_ORIGIN`, or, unset or malformed, the sibling of the request's host.
 */
export function registryOrigin(env: Pick<Env, 'REGISTRY_ORIGIN'>, requestURL: string): string {
  return (
    configuredServiceOrigins({ registry: env.REGISTRY_ORIGIN }).registry ??
    serviceOrigins(new URL(requestURL).hostname).registry
  );
}

/** A track's page on the Registry: its `/tracks/{id}` redirects to the page under the track's Publisher. */
export const registryTrackURL = (origin: string, trackId: string): string =>
  `${origin}tracks/${encodeURIComponent(trackId)}`;

/** A Course's public page on the Registry. */
export const registryCourseURL = (origin: string, slug: string): string =>
  `${origin}courses/${encodeURIComponent(slug)}`;

/** The public Registry tracks that deliver a chart, or none when the Registry cannot say. */
export function registryChartTracks(
  env: Pick<Env, 'REGISTRY'>,
  chartFingerprint: string,
): Promise<RegistryChartTrack[]> {
  const registry = env.REGISTRY;
  return askBinding(
    registry?.chartTracks === undefined
      ? undefined
      : async () => (await registry.chartTracks!([chartFingerprint]))[chartFingerprint] ?? [],
    [],
  );
}

/** The published Registry Courses with a course fingerprint, or none when the Registry cannot say. */
export function registryCourses(env: Pick<Env, 'REGISTRY'>, courseFingerprint: string): Promise<RegistryCourseLink[]> {
  const registry = env.REGISTRY;
  return askBinding(
    registry?.coursesByFingerprint === undefined ? undefined : () => registry.coursesByFingerprint!(courseFingerprint),
    [],
  );
}
