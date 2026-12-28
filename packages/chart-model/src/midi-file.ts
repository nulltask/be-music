import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';

/** The MIDI file a chart names with `#MIDIFILE` (bmson: `info.midi_file`), and the SoundFont it asks for. */
export interface ChartMIDIFile {
  /** The file as the chart names it, relative to the chart's folder. */
  readonly path: string;
  /** The chart's `#SOUNDFONT`, when it names one. */
  readonly soundFont?: string;
}

/** The MIDI file `chart` plays as its background music, or `undefined` when it names none. */
export function resolveChartMIDIFile(chart: BeMusicJSON): ChartMIDIFile | undefined {
  const path = chart.bms.midiFile?.trim();
  if (path === undefined || path.length === 0) return undefined;
  const soundFont = chart.bms.soundFont?.trim();
  return { path, ...(soundFont === undefined || soundFont.length === 0 ? {} : { soundFont }) };
}

/**
 * The sample key a MIDI file plays under, for the stage of a NONSTOP course it belongs to (0 outside one). It is longer
 * than any `#WAVxx` key, so it names no slot of the chart.
 */
export function midiFileSampleKey(stage = 0): string {
  return `midifile:${stage}`;
}

/**
 * The background object an audio backend plays a MIDI file with. No chart holds it: a backend makes it to have
 * something to look the rendered file up by, and it sounds as an object on the BGM channel (`01`) does.
 */
export function createMIDIFileEvent(stage = 0): BeMusicEvent {
  return { measure: 0, channel: '01', position: [0, 1], value: midiFileSampleKey(stage) };
}
