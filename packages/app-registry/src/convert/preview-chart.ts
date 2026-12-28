import {
  parseBMDSoundDefinition,
  parseBMSExWAV,
  resolveBmsExWAVDeclarations,
  resolveBmsWAVResources,
  resolveChartAudioKey,
  type ChartAssetLookup,
} from '@be-music/chart-model';
import { resolveBMSControlFlow } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The chart a preview plays, before its sounds are renamed: `chart` with the first branch of every `#RANDOM` and
 * `#SWITCH`, so the same upload always gives the same preview.
 */
export function previewChart(chart: BeMusicJSON): BeMusicJSON {
  return chart.bms.controlFlow.length === 0 ? chart : resolveBMSControlFlow(chart, { random: () => 0 });
}

/** `#EXWAV` flags and parameters before another file name. */
function exWAVNaming(raw: string, name: string): string | undefined {
  const parsed = parseBMSExWAV(raw);
  if (parsed === undefined) return undefined;
  const text = raw.trim().split(/\s+/u).join(' ');
  return `${text.slice(0, text.length - parsed.filename.length)}${name}`;
}

/**
 * `chart` with each sound named by the file it resolves to: the path `lookup` finds for it, by the rules the scan and
 * the player resolve sounds with (`resolveChartAudioKey`), renamed by `nameOf`. The renderer then finds every sound
 * under exactly that name, whatever case or extension the chart wrote it with. A slot whose sound resolves to nothing
 * is removed, so it stays silent. A `.bmd` sound definition names no file and stays as it is. A `#MIDIFILE` is left
 * out: most need the player's default SoundFont, which the Container does not have.
 */
export function withResolvedSounds(
  chart: BeMusicJSON,
  chartPath: string,
  lookup: ChartAssetLookup,
  nameOf: (path: string) => string | undefined,
): BeMusicJSON {
  const { pathWAV, midiFile: _midiFile, ...bms } = chart.bms;
  const options = pathWAV === undefined ? {} : { pathPrefix: pathWAV };
  const wav: Record<string, string> = {};
  const exWAV: Record<string, string> = {};
  const declared = resolveBmsExWAVDeclarations(chart);
  for (const [slot, sample] of Object.entries(resolveBmsWAVResources(chart))) {
    if (chart.bms.bmd === true && parseBMDSoundDefinition(sample) !== undefined) {
      wav[slot] = sample;
      continue;
    }
    const path = resolveChartAudioKey(chartPath, sample, lookup, options);
    const name = path === undefined ? undefined : nameOf(path);
    if (name === undefined) continue;
    wav[slot] = name;
    const raw = declared[slot];
    const renamed = raw === undefined ? undefined : exWAVNaming(raw, name);
    if (renamed !== undefined) exWAV[slot] = renamed;
  }
  return { ...chart, resources: { ...chart.resources, wav }, bms: { ...bms, exWAV } };
}
