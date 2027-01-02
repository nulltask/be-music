import { resolveChartAudioKey } from '@be-music/chart-model';
import { parseBMSBytes } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';
import { bemuseChartEntry, bemuseExportSupport, type BemuseChartEntry } from '@be-music/chart-writer';
import { caseInsensitiveLookup, playedSoundSlots } from '../scan/analyze.ts';
import { branchAssetCharts } from '../scan/branch-headers.ts';

/**
 * Why a chart is left out of the Bemuse export (docs/registry-spec.md section 6.1). The first three come from
 * `bemuseExportSupport`; the rest are Be-Music's own limits, kept narrow:
 * - `other-folder`: Bemuse names every sound relative to one song folder, so only charts in one folder go together;
 * - `path-wav`: Bemuse does not read `#PATH_WAV` (inferred: its loader looks names up as written);
 * - `sound-name-collision`: two sounds the charts name the same once lower-cased come from different files;
 * - `too-large`: the chart is over `MAX_CHART_BYTES`, and the export parses every chart in the Worker.
 */
export type BemuseExclusion =
  | 'not-bms'
  | 'unsupported-keys'
  | 'empty'
  | 'unreadable'
  | 'unresolved-assets'
  | 'other-folder'
  | 'path-wav'
  | 'sound-name-collision'
  | 'too-large';

export interface BemuseChartInput {
  path: string;
  chartId: string;
  md5: string;
  bytes: Uint8Array;
}

export interface BemuseExportPlan {
  /** The song folder, `''` or ending in `/`: the charts' folder, relative to which every name is written. */
  folder: string;
  charts: { path: string; chartId: string; entry: BemuseChartEntry }[];
  /** Each sound under the name Bemuse looks up first (`.ogg`), and the file it comes from. */
  sounds: { name: string; sourcePath: string }[];
  excluded: { path: string; reason: BemuseExclusion }[];
}

/**
 * The name Bemuse looks a `#WAV` up by first: the name as written, with `/` for `\`, and `.ogg` for its extension
 * (`SamplesLoader` tries `.ogg` before the other extensions and the name itself). Bemuse lower-cases names when it
 * looks them up, so the case is kept as written.
 */
export function bemuseSoundName(sample: string): string {
  const name = sample.trim().replaceAll('\\', '/');
  const slash = name.lastIndexOf('/');
  const dot = name.lastIndexOf('.');
  return `${dot > slash + 1 ? name.slice(0, dot) : name}.ogg`;
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/**
 * The sounds a chart needs Bemuse to find, or why it cannot be exported. They include the sounds that only a `#RANDOM`
 * branch names, and a sound no object plays may be missing, as in the scan.
 */
function chartSounds(
  chart: BeMusicJSON,
  path: string,
  lookup: ReturnType<typeof caseInsensitiveLookup>,
): Map<string, { name: string; sourcePath: string }> | BemuseExclusion {
  if (chart.bms.pathWAV !== undefined) return 'path-wav';
  const sounds = new Map<string, { name: string; sourcePath: string }>();
  const sources = [chart, ...branchAssetCharts(chart)];
  const playedSlots = playedSoundSlots(chart, sources);
  for (const [slot, sample] of sources.flatMap((source) => Object.entries(source.resources.wav))) {
    const sourcePath = resolveChartAudioKey(path, sample, lookup);
    if (sourcePath === undefined) {
      if (playedSlots.has(slot)) return 'unresolved-assets';
      continue;
    }
    const name = bemuseSoundName(sample);
    const key = name.toLowerCase();
    const other = sounds.get(key);
    if (other !== undefined && other.sourcePath !== sourcePath) return 'sound-name-collision';
    sounds.set(key, { name, sourcePath });
  }
  return sounds;
}

/**
 * Which charts the Bemuse export holds and which sounds it packs (docs/registry-spec.md sections 6.1 and 6.3): BMS
 * charts in 5K or 7K, in the folder holding the most of them (the first such folder by path on a tie), whose sounds
 * all resolve with the player's rules. Every sound is named as its chart writes it, so the original chart is
 * delivered unchanged. A chart that would give a name another chart already uses for a different file is left out.
 */
export function planBemuseExport(charts: readonly BemuseChartInput[], filePaths: Iterable<string>): BemuseExportPlan {
  const lookup = caseInsensitiveLookup(filePaths);
  const plan: BemuseExportPlan = { folder: '', charts: [], sounds: [], excluded: [] };
  const supported: { input: BemuseChartInput; chart: BeMusicJSON }[] = [];
  for (const input of [...charts].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    let chart: BeMusicJSON;
    try {
      chart = parseBMSBytes(input.bytes);
    } catch {
      plan.excluded.push({ path: input.path, reason: 'unreadable' });
      continue;
    }
    const support = bemuseExportSupport(chart, input.path);
    if (support.supported) supported.push({ input, chart });
    else plan.excluded.push({ path: input.path, reason: support.reason });
  }
  const counts = new Map<string, number>();
  for (const { input } of supported) counts.set(folderOf(input.path), (counts.get(folderOf(input.path)) ?? 0) + 1);
  let folder = '';
  let most = 0;
  for (const [candidate, count] of counts) {
    if (count > most) [folder, most] = [candidate, count];
  }
  const sounds = new Map<string, { name: string; sourcePath: string }>();
  for (const { input, chart } of supported) {
    const exclude = (reason: BemuseExclusion) => plan.excluded.push({ path: input.path, reason });
    if (folderOf(input.path) !== folder) {
      exclude('other-folder');
      continue;
    }
    const needed = chartSounds(chart, input.path, lookup);
    if (typeof needed === 'string') {
      exclude(needed);
      continue;
    }
    if ([...needed].some(([key, sound]) => (sounds.get(key)?.sourcePath ?? sound.sourcePath) !== sound.sourcePath)) {
      exclude('sound-name-collision');
      continue;
    }
    for (const [key, sound] of needed) if (!sounds.has(key)) sounds.set(key, sound);
    plan.charts.push({
      path: input.path,
      chartId: input.chartId,
      entry: bemuseChartEntry(chart, { md5: input.md5, file: input.path.slice(folder.length) }),
    });
  }
  plan.folder = folder;
  plan.sounds = [...sounds.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  plan.excluded.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return plan;
}
