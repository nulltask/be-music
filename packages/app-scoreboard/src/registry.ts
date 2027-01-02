import {
  askBinding,
  type ChartHash,
  type RegistryChartEntry,
  type RegistryChartPictures,
  type RegistryChartTrack,
  type RegistryCourseLink,
} from '@be-music/registry-schema';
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

/** Reading the files takes longer than a row, and a preview keeps the picture it gets first. */
const PICTURES_TIMEOUT_MS = 5000;

/** The pictures the Registry's files give a chart, or none when it does not list the chart or cannot say. */
export function registryChartPictures(
  env: Pick<Env, 'REGISTRY'>,
  chartFingerprint: string,
): Promise<RegistryChartPictures> {
  const registry = env.REGISTRY;
  return askBinding<RegistryChartPictures>(
    registry?.chartPictures === undefined ? undefined : () => registry.chartPictures!(chartFingerprint),
    {},
    PICTURES_TIMEOUT_MS,
  );
}

/** What the Registry says of where it delivers charts. */
export interface RegistryChartEntries {
  /** False when it cannot say: no binding, one that predates the call, or no answer. */
  available: boolean;
  /** Catalog entries by chart fingerprint; a chart the Registry does not list is left out. */
  entries: Record<string, RegistryChartEntry>;
}

/** Where the Registry delivers each chart, as catalog entries (`RegistryLibrary.chartEntries`). */
export function registryChartEntries(
  env: Pick<Env, 'REGISTRY'>,
  chartFingerprints: string[],
): Promise<RegistryChartEntries> {
  const registry = env.REGISTRY;
  return askBinding<RegistryChartEntries>(
    registry?.chartEntries === undefined
      ? undefined
      : async () => ({ available: true, entries: await registry.chartEntries!(chartFingerprints) }),
    { available: false, entries: {} },
  );
}

/** The charts the Registry's own reading of the files gives each hash, or `undefined` when it cannot say. */
export function registryChartFiles(
  env: Pick<Env, 'REGISTRY'>,
  hashes: ChartHash[],
): Promise<Record<string, string[]> | undefined> {
  const registry = env.REGISTRY;
  return askBinding<Record<string, string[]> | undefined>(
    registry?.chartFiles === undefined ? undefined : () => registry.chartFiles!(hashes),
    undefined,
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
