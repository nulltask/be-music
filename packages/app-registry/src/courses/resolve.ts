import { errorReason } from '@be-music/service-auth-client/error-log';
import { bindingHashes, chartHashKey, type ChartHash, type ScoreboardChartsAPI } from '@be-music/registry-schema';
import type { Env } from '../env.ts';
import type { CourseDraftStage, PublishedCourseStage } from './definition.ts';
import type { Row } from '../db/rows.ts';

export { chartHashKey, type ChartHash } from '@be-music/registry-schema';

/** The Scoreboard's `ScoreboardCharts` entrypoint, reached through a service binding (ADR 0055). */
export type ScoreboardChartsBinding = ScoreboardChartsAPI;

/**
 * The chart fingerprints the Registry knows each hash by: chart revisions a published Release delivers, unless it is
 * private, held or taken down, so a lookup tells nothing about what is not public.
 */
async function registryFingerprints(
  env: Pick<Env, 'DB'>,
  hashes: readonly ChartHash[],
): Promise<Map<string, Set<string>>> {
  const found = new Map<string, Set<string>>();
  for (const kind of ['sha256', 'md5'] as const) {
    const values = [...new Set(hashes.filter((hash) => hash.kind === kind).map((hash) => hash.hash))];
    if (values.length === 0) continue;
    const rows = await env.DB.prepare(
      `select distinct cr.${kind} as hash, cr.chart_fingerprint from chart_revisions cr
         join release_charts rc on rc.chart_revision_id = cr.id
         join releases r on r.id = rc.release_id
       where cr.${kind} in (select value from json_each(?)) and r.state = 'published' and r.visibility != 'private'
         and r.held_at is null`,
    )
      .bind(JSON.stringify(values))
      .all<Row<'chart_revisions', 'chart_fingerprint'> & { hash: string }>();
    for (const row of rows.results) {
      const key = chartHashKey({ kind, hash: row.hash });
      found.set(key, (found.get(key) ?? new Set()).add(row.chart_fingerprint));
    }
  }
  return found;
}

/**
 * The chart fingerprints chart files identified for Courses and tables know each hash by (`chart_identities`), without
 * the outdated ones.
 */
async function identifiedFingerprints(
  env: Pick<Env, 'DB'>,
  hashes: readonly ChartHash[],
  found: Map<string, Set<string>>,
) {
  for (const kind of ['sha256', 'md5'] as const) {
    const values = [...new Set(hashes.filter((hash) => hash.kind === kind).map((hash) => hash.hash))];
    if (values.length === 0) continue;
    const rows = await env.DB.prepare(
      `select distinct ${kind} as hash, chart_fingerprint from chart_identities
       where ${kind} in (select value from json_each(?)) and outdated = 0`,
    )
      .bind(JSON.stringify(values))
      .all<Row<'chart_identities', 'chart_fingerprint'> & { hash: string }>();
    for (const row of rows.results) {
      const key = chartHashKey({ kind, hash: row.hash });
      found.set(key, (found.get(key) ?? new Set()).add(row.chart_fingerprint));
    }
  }
}

/** The hashes of one stage, the stronger first: a SHA-256 names one file, an MD5 may in rare cases name several. */
export function stageHashes(stage: CourseDraftStage): ChartHash[] {
  return [
    ...(stage.sha256 === undefined ? [] : [{ kind: 'sha256' as const, hash: stage.sha256 }]),
    ...(stage.md5 === undefined ? [] : [{ kind: 'md5' as const, hash: stage.md5 }]),
  ];
}

/** The chart fingerprints each hash names by the files the Registry has read, keyed by {@link chartHashKey}. */
async function readFileFingerprints(
  env: Pick<Env, 'DB'>,
  hashes: readonly ChartHash[],
): Promise<Map<string, Set<string>>> {
  const known = await registryFingerprints(env, hashes);
  await identifiedFingerprints(env, hashes, known);
  return known;
}

/**
 * The same for the Scoreboard (`RegistryLibrary.chartFiles`), which has only its players' word for what a chart file is.
 * It never asks the Scoreboard back.
 */
export async function chartFiles(env: Pick<Env, 'DB'>, hashes: unknown): Promise<Record<string, string[]>> {
  const known = await readFileFingerprints(env, bindingHashes(hashes));
  return Object.fromEntries([...known].map(([key, fingerprints]) => [key, [...fingerprints].sort()]));
}

/**
 * The chart fingerprints each hash names, keyed by {@link chartHashKey}: those the Registry's published Releases and the
 * chart files identified for Courses and tables know, then, for the rest, those the Scoreboard's confirmed chart files
 * know. A hash none knows is absent.
 */
export async function resolveChartHashes(env: Env, hashes: readonly ChartHash[]): Promise<Map<string, Set<string>>> {
  const known = await readFileFingerprints(env, hashes);
  const missing = [...new Map(hashes.map((hash) => [chartHashKey(hash), hash])).values()].filter(
    (hash) => !known.has(chartHashKey(hash)),
  );
  if (missing.length > 0 && env.SCOREBOARD !== undefined) {
    try {
      const answers = await env.SCOREBOARD.chartFingerprints(missing);
      for (const [key, fingerprints] of Object.entries(answers)) {
        if (fingerprints.length > 0) known.set(key, new Set(fingerprints));
      }
    } catch (error) {
      // The Scoreboard is unavailable: the hashes only it knows stay unresolved.
      console.warn(`The Scoreboard did not resolve chart hashes: ${errorReason(error)}`);
    }
  }
  return known;
}

export interface StageResolution {
  stages: (PublishedCourseStage | undefined)[];
  /** One message per stage that could not be published, by its 1-based number. */
  issues: string[];
}

/**
 * Each stage's chart fingerprint (docs/registry-spec.md section 3.7): looked up in the Registry's chart revisions and
 * identified chart files, then in the Scoreboard's confirmed chart files. A stage is resolved by its strongest hash that names exactly one chart;
 * when its hashes name different charts, or none, it stays unresolved and the Course stays a draft.
 */
export async function resolveStageFingerprints(
  env: Env,
  stages: readonly CourseDraftStage[],
): Promise<StageResolution> {
  const known = await resolveChartHashes(env, stages.flatMap(stageHashes));
  const resolved: (PublishedCourseStage | undefined)[] = [];
  const issues: string[] = [];
  for (const [index, stage] of stages.entries()) {
    const candidates = stageHashes(stage).map((hash) => known.get(chartHashKey(hash)));
    const named = new Set(candidates.flatMap((set) => (set === undefined ? [] : [...set])));
    const unique = candidates.find((set) => set !== undefined && set.size === 1);
    if (named.size === 0) {
      issues.push(`Stage ${index + 1}: no chart with this hash is known.`);
      resolved.push(undefined);
    } else if (unique === undefined || candidates.some((set) => set !== undefined && !set.has([...unique][0]!))) {
      issues.push(`Stage ${index + 1}: its hashes name different charts.`);
      resolved.push(undefined);
    } else {
      resolved.push({ ...stage, chartFingerprint: [...unique][0]! });
    }
  }
  return { stages: resolved, issues };
}
