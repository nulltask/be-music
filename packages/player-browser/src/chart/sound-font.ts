// The SoundFont a chart is synthesized with, as bytes: its own `#SOUNDFONT` from its folder, or the default one the host
// serves at `DEFAULT_SOUND_FONT.servedPath`. The sounds of a `.bmd` chart (`bmd-synthesis.ts`) and a `#MIDIFILE`
// (`midi-file.ts`) find it here.

import { resolveChartAsset } from '../collection/collection.ts';
import type { BrowserAssetEntry, BrowserAssetSource } from '../collection/types.ts';
import { logger } from '../logger.ts';

const log = logger('sound-font');

/** Where a chart's SoundFont is looked for. */
export interface SoundFontSource {
  readonly source: BrowserAssetSource;
  readonly chartPath: string;
  /** Reads the default SoundFont; `fetch` of `DEFAULT_SOUND_FONT.servedPath` when absent. */
  readonly fetchDefaultSoundFont?: (servedPath: string) => Promise<Uint8Array>;
}

/** The file of the chart's `#SOUNDFONT`; `undefined` when it names none or the file is not there. */
export function resolveChartSoundFont(
  soundFont: string | undefined,
  { source, chartPath }: SoundFontSource,
): BrowserAssetEntry | undefined {
  if (soundFont === undefined) return undefined;
  const entry = resolveChartAsset(source, chartPath, soundFont);
  if (entry === undefined) {
    log.info('the chart’s #SOUNDFONT is not in its folder; using the default', { soundFont });
  }
  return entry;
}

/** Reads the default SoundFont from `servedPath`. Rejects when the host does not serve it. */
export function readDefaultSoundFont(
  servedPath: string,
  { fetchDefaultSoundFont }: Pick<SoundFontSource, 'fetchDefaultSoundFont'>,
): Promise<Uint8Array> {
  return (fetchDefaultSoundFont ?? fetchSoundFont)(servedPath);
}

async function fetchSoundFont(servedPath: string): Promise<Uint8Array> {
  const response = await fetch(servedPath);
  if (!response.ok) throw new Error(`${servedPath} answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
