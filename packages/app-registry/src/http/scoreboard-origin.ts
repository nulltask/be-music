import { configuredServiceOrigins, serviceOrigins } from '@be-music/service-web-theme';
import type { Env } from '../env.ts';

/**
 * The Scoreboard's origin, with its trailing slash, for the links the Registry's pages make to it (ADR 0055): the
 * deployment's `SCOREBOARD_ORIGIN`, or, unset or malformed, the sibling of the request's host. On `workers.dev` the
 * hosts share no parent domain, so a deployment there sets it.
 */
export function scoreboardOrigin(env: Pick<Env, 'SCOREBOARD_ORIGIN'>, requestURL: string): string {
  return (
    configuredServiceOrigins({ scoreboard: env.SCOREBOARD_ORIGIN }).scoreboard ??
    serviceOrigins(new URL(requestURL).hostname).scoreboard
  );
}

/** A chart's page on the Scoreboard. */
export const scoreboardChartURL = (origin: string, chartFingerprint: string): string =>
  `${origin}charts/${encodeURIComponent(chartFingerprint)}`;

/** A course's ranking on the Scoreboard. */
export const scoreboardCourseURL = (origin: string, courseFingerprint: string): string =>
  `${origin}courses/${encodeURIComponent(courseFingerprint)}`;

/** A work (BMS Search's) on the Scoreboard, with every chart filed under it. */
export const scoreboardChartsetURL = (origin: string, chartsetId: string): string =>
  `${origin}chartsets/${encodeURIComponent(chartsetId)}`;

/** The play statistics of an Artist's, a Team's or a track's published charts on the Scoreboard. */
export const scoreboardCreatorURL = (origin: string, kind: 'artist' | 'team' | 'track', id: string): string =>
  `${origin}creators/${kind}/${id}`;
