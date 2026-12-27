// What a beatoraja skin reads of a chart: its traits (for the `HAS_*` / `NO_*` ops) and, in a play, each side's last note
// (for the end-of-notes timers) and its tempo facts (for the BPM and white-number readouts). All of it comes from the
// resolved chart, so it says what the play plays: which notes are long, whose side a lane is on. The ids themselves come
// from `@be-music/skin-beatoraja/scene`; this file only reads the chart.

import type { BeatorajaChartTraits, BeatorajaPlayChartFacts } from '@be-music/skin-beatoraja/scene';
import { isHeldLongNote, resolveLaneSide, type ResolvedChart } from '@be-music/chart-model';
import { readResolvedBPMRange } from '../bpm-range.ts';
import type { BeatorajaChartNoteDistribution } from './note-distribution.ts';

/**
 * The traits of a chart a skin gates chrome on, as beatoraja's `SongData` keeps them: long notes of any kind, a lowest and
 * highest BPM that differ as whole numbers, STOPs, images to show (`BMSModel.getBgaList`), and the stage file, banner and
 * back image the header names.
 */
export function beatorajaChartTraits(chart: ResolvedChart): Required<Omit<BeatorajaChartTraits, 'text' | 'random'>> {
  const { metadata, resources, bmson } = chart.source;
  const { min, max } = readResolvedBPMRange(chart);
  return {
    longNote: chart.notes.some(isHeldLongNote),
    bpmChange: Math.trunc(min) < Math.trunc(max),
    stop: hasBeatorajaStop(chart),
    bga: Object.keys(resources.bmp).length > 0 || bmson.bga.header.length > 0,
    stageFile: Boolean(metadata.stageFile),
    banner: Boolean(metadata.banner),
    backBMP: Boolean(metadata.backBMP),
  };
}

/** Whether the chart stops anywhere (`TimeLine.getStop() > 0`): a STOP object without a `#STOPxx` above 0 is none. */
export function hasBeatorajaStop({ timing }: Pick<ResolvedChart, 'timing'>): boolean {
  return timing.stopPoints.some((stop) => stop.seconds > 0);
}

/**
 * {@link beatorajaChartTraits} of a chart being played, and whether it shows text (`99`). A play held at one BPM
 * (`steadyBPM`, scroll REMOVE) has no BPM changes and no STOPs, as beatoraja reads these ops off the modified chart.
 */
export function beatorajaPlayChartTraits(chart: ResolvedChart, steadyBPM?: number): BeatorajaChartTraits {
  const text = chart.sortedEvents.some((event) => event.channel === '99');
  return {
    ...beatorajaChartTraits(chart),
    ...(steadyBPM !== undefined ? { bpmChange: false, stop: false } : {}),
    text,
  };
}

/**
 * The beat each side's last note ends at, long notes by their end (BGM, mines and invisible objects do not count, so the
 * end of the notes is the last note to play). The side is the lane's (`resolveLaneSide`), so the nine keys of a PMS chart
 * end as one. A side without notes is left out and never reaches its end. A play held at one BPM (`steadyBPM`, scroll
 * REMOVE) runs each note at its own time in the beats of that BPM.
 */
export function computeBeatorajaLastNoteBeats(chart: ResolvedChart, steadyBPM?: number): { 1?: number; 2?: number } {
  const last: { 1?: number; 2?: number } = {};
  for (const note of chart.notes) {
    const side = resolveLaneSide(note.channel, chart.playVariant, chart.footPedalChannel) === '2P' ? 2 : 1;
    const beat =
      steadyBPM === undefined
        ? (note.endBeat ?? note.beat)
        : ((note.endSeconds ?? note.seconds) * steadyBPM) / SECONDS_PER_MINUTE;
    if (!Number.isFinite(beat)) continue;
    const previous = last[side];
    if (previous === undefined || beat > previous) last[side] = beat;
  }
  return last;
}

const SECONDS_PER_MINUTE = 60;

const NO_CHART: BeatorajaPlayChartFacts = { bpm: 0, minBPM: 0, maxBPM: 0 };

/**
 * The tempo facts a play skin's numbers read: the header BPM and `#PLAYLEVEL`, the main BPM and the tempo changes of
 * the note distribution, and the tempo map's lowest and highest BPM (resolved only when a skin asks for them). A play
 * held at one BPM (`steadyBPM`, scroll REMOVE) reads that BPM everywhere, as beatoraja's `LaneRenderer` does.
 * `rateAtSeconds` is the play's `#SCROLL` × `#SPEED` rate at a chart time, when it scrolls at anything but 1.
 */
export function beatorajaPlayChartFacts(
  chart: ResolvedChart | undefined,
  distribution: Pick<BeatorajaChartNoteDistribution, 'mainBPM' | 'bpmSegments'> | undefined,
  steadyBPM?: number,
  rateAtSeconds?: (seconds: number) => number,
): BeatorajaPlayChartFacts {
  if (chart === undefined) return NO_CHART;
  const { bpm, playLevel } = chart.source.metadata;
  const shared = {
    ...(playLevel !== undefined ? { playLevel } : {}),
    ...(rateAtSeconds !== undefined ? { scrollRateAt: (timeMs: number) => rateAtSeconds(timeMs / 1000) } : {}),
  };
  if (steadyBPM !== undefined) {
    return {
      bpm: steadyBPM,
      mainBPM: steadyBPM,
      minBPM: steadyBPM,
      maxBPM: steadyBPM,
      bpmSegments: [{ timeMs: 0, bpm: steadyBPM }],
      ...shared,
    };
  }
  return {
    bpm,
    ...(distribution !== undefined ? { mainBPM: distribution.mainBPM, bpmSegments: distribution.bpmSegments } : {}),
    ...shared,
    get minBPM(): number {
      return readResolvedBPMRange(chart).min;
    },
    get maxBPM(): number {
      return readResolvedBPMRange(chart).max;
    },
  };
}
