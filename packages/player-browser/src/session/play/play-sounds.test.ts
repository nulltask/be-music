import type { BeMusicEvent } from '@be-music/chart-source';
import { expect, test } from 'vite-plus/test';
import type { AudioBusHandle } from '../../runtime/audio-bus.ts';
import type { NonstopStageMixer } from '../../runtime/nonstop-audio.ts';
import type { WebAudioMIDIFile } from '../../runtime/web-audio-session.ts';
import { buildEngineAudio } from './play-engine-options.ts';
import type { PlayEngineContext } from './play-engine.ts';
import { playChartSounds, type PlaySoundsState } from './play-sounds.ts';

const event = {} as BeMusicEvent;
const buffer = {} as AudioBuffer;

const play: PlaySoundsState = {
  decodedSamples: new Map([['kick.wav', buffer]]),
  wavCmdVolumeMultipliers: new Map([['01', 0.5]]),
  bmsonSlicePlayback: new Map([[event, { offsetSeconds: 1 }]]),
  synthesizedSamples: new Map([[event, buffer]]),
  midiFiles: [{ event, seconds: 0, buffer } as WebAudioMIDIFile],
  nonstopMixer: {} as NonstopStageMixer,
};

const sounds = {
  decodedSamples: play.decodedSamples,
  wavCmdVolumeMultipliers: play.wavCmdVolumeMultipliers,
  bmsonSlicePlayback: play.bmsonSlicePlayback,
  synthesizedSamples: play.synthesizedSamples,
  midiFiles: play.midiFiles,
  stageMixer: play.nonstopMixer,
};

test('the chart’s sounds are every kind the play has prepared, without the ones it has none of', () => {
  expect(playChartSounds(play)).toEqual(sounds);
  const plain = { ...play, bmsonSlicePlayback: undefined, synthesizedSamples: undefined, nonstopMixer: undefined };
  expect(Object.keys(playChartSounds(plain))).toEqual(['decodedSamples', 'wavCmdVolumeMultipliers', 'midiFiles']);
});

test('the engine’s audio session gets every sound, the guide sounds and how the play sounds them', () => {
  const guideSounds = new Map([['PG' as const, buffer]]);
  const audioContext = {} as AudioContext;
  const audioBus = {} as AudioBusHandle;
  const build = (options: object) =>
    buildEngineAudio(
      { ...play, guideSounds, options, playbackTempo: 1.5, outputDelaySeconds: 0.02 } as unknown as PlayEngineContext,
      audioContext,
      audioBus,
    );
  const { getOutputDelaySeconds, ...audio } = build({ tempoPitchMode: 'pitch' });
  expect(audio).toEqual({
    ...sounds,
    audioContext,
    audioBus,
    guideSounds,
    playbackRate: 1.5,
    playbackRateFollowsTempo: true,
    tempo: 1.5,
  });
  expect(getOutputDelaySeconds!()).toBe(0.02);
  // Stretched samples keep their rate; a PRACTICE loop crossfades back to its start.
  const range = { startMs: 0, endMs: 2000, gauge: 'NORMAL', startGauge: 20 };
  const practice = build({ tempoPitchMode: 'keep-pitch', practiceRange: range });
  expect(practice).toMatchObject({ playbackRate: 1, playbackRateFollowsTempo: false });
  expect(practice.seekCrossfadeSeconds).toBeGreaterThan(0);
});
