// What a chart's window previews (PRACTICE bar auditions) decode ahead, while the bar picker is open: every sample the
// chart sounds, nearest the bars picked first, so a press sounds at once instead of waiting for its samples' decodes.
// A chart whose samples are whole-track stems (most bmson) otherwise spends seconds decoding them on the first press.
import type { TimedSampleTrigger } from '@be-music/chart-model';

/** How many samples decode ahead at a time: a window that plays decodes its own at once, beside these. */
export const PREVIEW_DECODE_AHEAD_CONCURRENCY = 2;

/**
 * The sample paths `triggers` sound, each once, in the order to decode them ahead: by how near the nearest trigger of
 * each is to `aroundSeconds` (chart seconds), the earlier first on a tie. A trigger whose slot names no path is left
 * out.
 */
export function orderPreviewDecodePaths(
  triggers: readonly Pick<TimedSampleTrigger, 'seconds' | 'sampleKey'>[],
  wavResources: Readonly<Record<string, string | undefined>>,
  aroundSeconds: number,
): string[] {
  const around = Number.isFinite(aroundSeconds) ? aroundSeconds : 0;
  const nearest = new Map<string, { distance: number; seconds: number }>();
  for (const trigger of triggers) {
    const path = wavResources[trigger.sampleKey];
    if (typeof path !== 'string') continue;
    const distance = Math.abs(trigger.seconds - around);
    const known = nearest.get(path);
    if (
      known === undefined ||
      distance < known.distance ||
      (distance === known.distance && trigger.seconds < known.seconds)
    )
      nearest.set(path, { distance, seconds: trigger.seconds });
  }
  return [...nearest].sort(([, a], [, b]) => a.distance - b.distance || a.seconds - b.seconds).map(([path]) => path);
}
