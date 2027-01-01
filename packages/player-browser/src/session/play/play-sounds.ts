/** The chart's sounds as a play has prepared them, for everything that plays, measures or times them. */

import { withoutUndefined } from '@be-music/shared-utils/core';
import type { ChartSounds } from '../../runtime/web-audio-session.ts';
import type { PlayMediaContext } from './play-media.ts';

/** The play state the chart's sounds are read from: `decodePlayAudio` fills it. */
export type PlaySoundsState = Readonly<
  Pick<
    PlayMediaContext,
    | 'decodedSamples'
    | 'wavCmdVolumeMultipliers'
    | 'bmsonSlicePlayback'
    | 'synthesizedSamples'
    | 'midiFiles'
    | 'nonstopMixer'
  >
>;

/**
 * The chart's sounds of `play`. The engine's audio session, the loudness analysis and the end of the play's sound all
 * read them here, so none can play or time a chart with fewer sounds than another.
 */
export function playChartSounds(play: PlaySoundsState): ChartSounds {
  return withoutUndefined<ChartSounds>({
    decodedSamples: play.decodedSamples,
    wavCmdVolumeMultipliers: play.wavCmdVolumeMultipliers,
    bmsonSlicePlayback: play.bmsonSlicePlayback,
    synthesizedSamples: play.synthesizedSamples,
    midiFiles: play.midiFiles,
    stageMixer: play.nonstopMixer,
  });
}
