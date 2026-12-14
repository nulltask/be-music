import {
  askBinding,
  bindingFingerprints,
  type ScoreboardChartSummary,
  type ScoreboardChartset,
} from '@be-music/registry-schema';
import type { Env } from '../env.ts';

/**
 * How each chart has been played on the Scoreboard (ADR 0055), by chart fingerprint; empty when the Scoreboard cannot
 * say, so a page renders without the counts.
 */
export async function scoreboardChartSummaries(
  env: Pick<Env, 'SCOREBOARD'>,
  fingerprints: readonly string[],
): Promise<Map<string, ScoreboardChartSummary>> {
  const scoreboard = env.SCOREBOARD;
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0 || scoreboard?.chartSummaries === undefined) return new Map();
  const found = await askBinding(() => scoreboard.chartSummaries!(asked), {});
  return new Map(Object.entries(found));
}

/**
 * The work (BMS Search's) the Scoreboard files each chart under, by chart fingerprint; empty when the Scoreboard cannot
 * say. A reference only: it never decides a track's ownership or permissions (docs/registry-spec.md section 5.2).
 */
export async function scoreboardChartsets(
  env: Pick<Env, 'SCOREBOARD'>,
  fingerprints: readonly string[],
): Promise<Record<string, ScoreboardChartset>> {
  const scoreboard = env.SCOREBOARD;
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0 || scoreboard?.chartsets === undefined) return {};
  return askBinding(() => scoreboard.chartsets!(asked), {});
}

/**
 * The one work a track's charts are filed under: the chartset every filed chart names, when they name only one.
 * Charts in no chartset do not count against it; charts in two different ones leave the track without one.
 */
export function agreedChartset(
  chartsets: Readonly<Record<string, ScoreboardChartset>>,
  fingerprints: readonly string[],
): ScoreboardChartset | undefined {
  let agreed: ScoreboardChartset | undefined;
  for (const fingerprint of fingerprints) {
    const chartset = chartsets[fingerprint];
    if (chartset === undefined) continue;
    if (agreed !== undefined && agreed.id !== chartset.id) return undefined;
    agreed = chartset;
  }
  return agreed;
}
