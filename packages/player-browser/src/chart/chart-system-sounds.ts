/**
 * Reads the sounds a chart brings for the screens around its play (KaleidBeat's `#DECIDEFILE`, `#PLAYSTOPFILE` and
 * result sound headers) from the chart's source, as the play reads its keysounds: next to the chart, then in its parent
 * folders, trying the other audio extensions.
 */
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveChartSystemSoundPaths, type ChartSystemSounds, type SystemSound } from '@be-music/player-scene-model';
import { loadAssetBytes, resolveChartAudioAsset } from '../collection/collection.ts';
import type { BrowserAssetSource } from '../collection/types.ts';

/** A chart's sounds, each read once asked for: `undefined` when its file is missing or cannot be read. */
export type ChartSystemSoundLoads = ChartSystemSounds<Promise<SystemSound | undefined>>;

/** Which of a chart's sounds a screen plays. */
export type ChartSystemSoundSlot = Exclude<keyof ChartSystemSounds<unknown>, 'mix'>;

/**
 * Starts reading `slots` of the sounds `chart` names from `source`. `undefined` when the chart names none of them or
 * there is no source to read from.
 */
export function loadChartSystemSounds(
  chart: { readonly chart: Pick<BeMusicJSON, 'bms'>; readonly chartPath: string },
  source: BrowserAssetSource | undefined,
  slots: readonly ChartSystemSoundSlot[],
): ChartSystemSoundLoads | undefined {
  if (source === undefined) return undefined;
  const paths = resolveChartSystemSoundPaths(chart.chart.bms);
  const loads: { -readonly [S in ChartSystemSoundSlot]?: Promise<SystemSound | undefined> } & { mix: boolean } = {
    mix: paths.mix,
  };
  let any = false;
  for (const slot of slots) {
    const path = paths[slot];
    if (path === undefined) continue;
    loads[slot] = readChartSound(source, chart.chartPath, path);
    any = true;
  }
  return any ? loads : undefined;
}

async function readChartSound(
  source: BrowserAssetSource,
  chartPath: string,
  path: string,
): Promise<SystemSound | undefined> {
  try {
    const bytes = await loadAssetBytes(resolveChartAudioAsset(source, chartPath, path));
    return bytes === undefined ? undefined : { bytes, path };
  } catch {
    return undefined;
  }
}

/** The result screen's slots: the first-play, clear, fail and generic sounds. */
export const RESULT_CHART_SOUNDS: readonly ChartSystemSoundSlot[] = ['first', 'clear', 'fail', 'result'];

/** `{ chartSounds }` for a session's options, or nothing without any. */
export function chartSoundsOf(loads: ChartSystemSoundLoads | undefined): {
  readonly chartSounds?: ChartSystemSoundLoads;
} {
  return loads === undefined ? {} : { chartSounds: loads };
}
