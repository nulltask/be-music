import {
  resolveChartAssetKey,
  resolveChartAudioKey,
  resolveChartBGAKey,
  type ChartAssetLookup,
} from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { caseInsensitiveLookup, parseChartBytes, resolveChartAssets } from './analyze.ts';
import { chartFormatOf } from './chart-format.ts';
import { fileRoleOf, isMediaPath } from './file-role.ts';

/** The headers that name a sound, image or video file, whose name may lack its extension. */
const FILE_HEADER = /^(?:(?:EX)?(?:WAV|BMP)[0-9A-Z]{2}|STAGEFILE|BACKBMP|BANNER|PREVIEW|VIDEOFILE|MOVIE)$/i;

/** Whether a path is a sound whose name starts with `preview`, which a player may play on its song list unnamed. */
const isPreviewSound = (path: string) => fileRoleOf(path) === 'audio' && /(?:^|\/)preview[^/]*$/i.test(path);

/** A header's value, and what is left of it after each space: `#EXWAV` and `#EXBMP` put parameters before the name. */
function namesIn(value: string): string[] {
  const names = [value.trim()];
  for (const space of value.matchAll(/\s+/g)) names.push(value.slice(space.index + space[0].length).trim());
  return names.filter((name) => name !== '');
}

/** Every name the chart may mean a file by, in any branch of its control flow and overridden or not. */
function fileNames(chart: BeMusicJSON): { names: Set<string>; prefixes: Set<string> } {
  const { wav, bmp } = chart.resources;
  const names = new Set([...Object.values(wav), ...Object.values(bmp)]);
  // The pictures and sounds a bmson lists, shown and played or not.
  for (const { name } of [...chart.bmson.bga.header, ...chart.preservation.bmson.soundChannels]) names.add(name);
  const prefixes = new Set(chart.bms.pathWAV === undefined ? [] : [chart.bms.pathWAV]);
  for (const line of chart.preservation.bms.sourceLines) {
    if (line.kind !== 'header') continue;
    if (line.command.toUpperCase() === 'PATH_WAV') prefixes.add(line.value);
    for (const name of namesIn(line.value)) if (FILE_HEADER.test(line.command) || isMediaPath(name)) names.add(name);
  }
  return { names, prefixes };
}

function addReferences(chart: BeMusicJSON, path: string, lookup: ChartAssetLookup, referenced: Set<string>) {
  for (const key of resolveChartAssets(chart, path, lookup).assetRefs) referenced.add(key);
  const { names, prefixes } = fileNames(chart);
  for (const name of names) {
    // The file of the very name stays beside the one the player takes for it (`bga.mpg` beside `bga.mp4`).
    const keys = [resolveChartAssetKey(path, name, lookup)];
    const role = fileRoleOf(name);
    if (role !== 'image' && role !== 'video') {
      keys.push(resolveChartAudioKey(path, name, lookup));
      for (const pathPrefix of prefixes) keys.push(resolveChartAudioKey(path, name, lookup, { pathPrefix }));
    }
    if (role !== 'audio') keys.push(resolveChartBGAKey(path, name, lookup)?.key);
    for (const key of keys) if (key !== undefined) referenced.add(key);
  }
}

/**
 * The sounds, images and videos no chart names, which an upload leaves out (docs/registry-spec.md section 3.2). It takes
 * in more than the scan's `assetRefs`: the files of every `#RANDOM` branch and the `#WAV` an `#EXWAV` takes the place of,
 * which other players load. A sound whose name starts with `preview` stays too. `chartBytes` holds the charts' bytes by path. Without a chart, or with one that cannot be
 * read, nothing tells what is unused, so the answer is empty.
 */
export function unreferencedMedia(paths: readonly string[], chartBytes: ReadonlyMap<string, Uint8Array>): string[] {
  const charts = paths.filter((path) => fileRoleOf(path) === 'chart');
  const media = paths.filter(isMediaPath);
  if (charts.length === 0 || media.length === 0) return [];
  const lookup = caseInsensitiveLookup(paths);
  const referenced = new Set<string>();
  for (const path of charts) {
    const format = chartFormatOf(path);
    const bytes = chartBytes.get(path);
    if (format === undefined || bytes === undefined) return [];
    try {
      addReferences(parseChartBytes(format, bytes).chart, path, lookup, referenced);
    } catch {
      return [];
    }
  }
  return media.filter((path) => !referenced.has(path) && !isPreviewSound(path));
}
