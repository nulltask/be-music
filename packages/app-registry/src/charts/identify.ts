import { computeChartFingerprint } from '@be-music/chart-model';
import { md5HexOfBytes, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import type { Actor, AppContext } from '../context.ts';
import { Problem, type ProblemIssue } from '../http/problem.ts';
import { chartFormatOf, MAX_CHART_BYTES, parseChartBytes } from '../scan/analyze.ts';

/**
 * Chart files the Registry does not host, identified from their bytes (docs/registry-spec.md section 3.7): a Course
 * stage or a difficulty table entry can name a chart distributed elsewhere by its file, and publishing finds its chart
 * fingerprint here as it finds a Registry chart's. Only the hashes and the fingerprint are kept, never the file.
 */

/** Chart files one request identifies at most: a Course's stages, or a handful of table entries. */
export const MAX_IDENTIFIED_FILES = 32;

/** What a chart file is: its hashes, the chart fingerprint, and the names to show for it. */
export interface ChartIdentity {
  sha256: string;
  md5: string;
  chartFingerprint: string;
  format: string;
  title: string;
  artist?: string;
}

/** Reads one chart file, or says why it is not a chart the Registry reads. */
export function identifyChartFile(name: string, bytes: Uint8Array): { identity: ChartIdentity } | { problem: string } {
  const format = chartFormatOf(name);
  if (format === undefined) return { problem: 'Not a chart file (.bms, .bme, .bml, .pms, .mbm, .bmc, .bmd, .bmson).' };
  if (bytes.length > MAX_CHART_BYTES) return { problem: 'The chart file is too large to read.' };
  let chart;
  try {
    chart = parseChartBytes(format, bytes).chart;
  } catch {
    return { problem: 'The chart could not be read.' };
  }
  const title = chart.metadata.title?.trim() || name.slice(name.lastIndexOf('/') + 1);
  const artist = chart.metadata.artist?.trim();
  return {
    identity: {
      sha256: sha256HexOfBytes(bytes),
      md5: md5HexOfBytes(bytes),
      chartFingerprint: computeChartFingerprint(chart, { chartPath: name }),
      format,
      title,
      ...(artist ? { artist } : {}),
    },
  };
}

/**
 * Identifies uploaded chart files and records each, so publishing a Course or table finds it. Refuses (422) when any
 * file is not a readable chart, naming each, and records nothing then. A file already recorded stays as it is, unless
 * it is outdated.
 */
export async function identifyChartFiles(
  c: AppContext,
  actor: Actor,
  files: readonly File[],
): Promise<ChartIdentity[]> {
  if (files.length === 0) throw new Problem(422, 'invalid-body', 'Choose one or more chart files.');
  if (files.length > MAX_IDENTIFIED_FILES) {
    throw new Problem(422, 'invalid-body', `Choose at most ${MAX_IDENTIFIED_FILES} chart files at a time.`);
  }
  const identities: ChartIdentity[] = [];
  const issues: ProblemIssue[] = [];
  for (const [index, file] of files.entries()) {
    if (file.size > MAX_CHART_BYTES) {
      issues.push({ path: `/files/${index}`, message: `${file.name}: the chart file is too large to read.` });
      continue;
    }
    const result = identifyChartFile(file.name, new Uint8Array(await file.arrayBuffer()));
    if ('problem' in result) issues.push({ path: `/files/${index}`, message: `${file.name}: ${result.problem}` });
    else identities.push(result.identity);
  }
  if (issues.length > 0)
    throw new Problem(422, 'invalid-body', 'Some files are not charts the Registry reads.', issues);
  const now = c.get('deps').now();
  await c.env.DB.prepare(
    `insert into chart_identities (sha256, md5, chart_fingerprint, format, title, artist,
       identified_by_account_sub, created_at)
     select json_extract(j.value, '$.sha256'), json_extract(j.value, '$.md5'),
       json_extract(j.value, '$.chartFingerprint'), json_extract(j.value, '$.format'), json_extract(j.value, '$.title'),
       json_extract(j.value, '$.artist'), ?2, ?3
     from json_each(?1) j where true
     on conflict (sha256) do update set chart_fingerprint = excluded.chart_fingerprint, format = excluded.format,
       title = excluded.title, artist = excluded.artist, identified_by_account_sub = excluded.identified_by_account_sub,
       created_at = excluded.created_at, outdated = 0
     where chart_identities.outdated = 1`,
  )
    .bind(JSON.stringify(identities), actor.sub, now)
    .run();
  return identities;
}

/** The files a form sent under `name` (empty file inputs send nothing worth reading). */
export const formFiles = (form: FormData, name = 'files') =>
  form.getAll(name).filter((value): value is File => typeof value !== 'string' && value.size > 0);
