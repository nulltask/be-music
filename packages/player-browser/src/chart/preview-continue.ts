// When the select screen's chart preview plays on as the cursor moves to another chart instead of starting over: the
// charts must sound the same preview. One that names a `#PREVIEW` file plays that file, so the same file keeps it
// playing. One that names none sounds its own first seconds in place (the fallback), so the same sounds keep it playing,
// as the terminal player's `fallback-preview-signature` does: the MIDI file, and the samples' files, times, slices,
// effects, volumes and voices, whatever lanes the notes sit on, at the same level.
import { resolveChartMIDIFile, usesMonophonicWAVPlayback, type TimedSampleTrigger } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { LibraryChart } from '@be-music/player-scene-model';
import { chartAssetKey } from '../collection/chart-asset-key.ts';
import type { PreviewSounds } from './preview-voices.ts';

/** The `#PATH_WAV` prefix the audio lookup reads a chart's sounds under. */
function soundPrefix(chart: BeMusicJSON): string | undefined {
  return typeof chart.bms?.pathWAV === 'string' ? chart.bms.pathWAV : undefined;
}

/** The key of a `#PREVIEW` file (`file:` and its {@link chartAssetKey}), or `undefined` without a path. */
export function previewFileKey(chartEntry: LibraryChart, previewPath: string | undefined): string | undefined {
  const key = chartAssetKey(chartEntry, previewPath, soundPrefix(chartEntry.chart));
  return key === undefined ? undefined : `file:${key}`;
}

const round = (value: number | undefined): string =>
  typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 1_000_000)) : '-';

/**
 * The key of the fallback preview that sounds `triggers` (what it plays of the chart, in chart seconds) at `level`:
 * equal for two charts whose fallbacks sound the same, lane arrangement aside. `undefined` without a trigger or a MIDI
 * file.
 */
export function fallbackPreviewKey(
  chartEntry: LibraryChart,
  triggers: readonly TimedSampleTrigger[],
  sounds: Pick<PreviewSounds, 'wavResources' | 'modifiers' | 'gainOf'>,
  level: number,
): string | undefined {
  const chart = chartEntry.chart;
  const midiFile = resolveChartMIDIFile(chart);
  if (triggers.length === 0 && midiFile === undefined) return undefined;
  const midi =
    midiFile === undefined
      ? '-'
      : [midiFile.path, midiFile.soundFont].map((path) => chartAssetKey(chartEntry, path) ?? '-').join('\u0001');
  const prefix = soundPrefix(chart);
  const lines = triggers
    .map((trigger) => {
      const effects = sounds.modifiers.get(trigger.sampleKey);
      return [
        round(trigger.seconds),
        trigger.sampleKey,
        chartAssetKey(chartEntry, sounds.wavResources[trigger.sampleKey], prefix) ?? '-',
        usesMonophonicWAVPlayback(chart, trigger.sampleKey) ? 'mono' : 'poly',
        round(trigger.sampleOffsetSeconds),
        round(trigger.sampleDurationSeconds),
        trigger.sampleSliceId ?? '',
        [
          sounds.gainOf(trigger),
          trigger.samplePan,
          trigger.samplePlaybackRate,
          trigger.sampleAttackSeconds,
          trigger.sampleReleaseSeconds,
        ]
          .map(round)
          .join('/'),
        [effects?.semitones, effects?.frequencyHz, effects?.rate, effects?.pan, effects?.durationSeconds]
          .map(round)
          .join('/'),
      ].join('\u0001');
    })
    .sort();
  return ['fallback', chart.sourceFormat, round(level), midi, ...lines].join('\u0000');
}
