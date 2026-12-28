import * as api from '@be-music/audio-synth';
import * as ffmpegAPI from '@be-music/audio-synth/ffmpeg';
import { parseBMDSoundDefinition } from '@be-music/chart-model';
import { buildTestMIDIFile } from '../../../packages/audio-synth/src/test-midi-file.ts';
import { buildTestSoundFont } from '../../../packages/audio-synth/src/test-sound-font.ts';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const audioSynthBenchmarkPackage: BenchmarkPackageDefinition = {
  module: {
    ...(api as Record<string, unknown>),
    // The Node-only subpath the root leaves out, as `ffmpeg.<name>`.
    ...Object.fromEntries(Object.entries(ffmpegAPI).map(([name, value]) => [`ffmpeg.${name}`, value])),
  },
  registerCases(define) {
    const font = buildTestSoundFont();
    const definition = parseBMDSoundDefinition('P0 N69 V100 G48 A0=0,48=127 E0=127,48=40')!;
    let soundBank: Promise<api.SoundBank> | undefined;
    define('audio-synth.loadSoundBank', {
      run: async () => {
        await api.loadSoundBank(font);
      },
    });
    define('audio-synth.renderBMDSound', {
      run: async () => {
        soundBank ??= api.loadSoundBank(font);
        api.renderBMDSound(definition, { soundBank: await soundBank, sampleRate: 44100, bpm: 120 });
      },
    });
    // Two seconds of four-voice chords.
    const midiFile = buildTestMIDIFile({
      notes: Array.from({ length: 16 }, (_, index) => ({
        beat: Math.floor(index / 4),
        beats: 1,
        note: 60 + (index % 4) * 4,
      })),
    });
    define('audio-synth.renderMIDIFile', {
      run: async () => {
        soundBank ??= api.loadSoundBank(font);
        await api.renderMIDIFile(midiFile, { soundBank: await soundBank, sampleRate: 44100 });
      },
    });
    // An encoder that keeps every sample: the cost of reading and writing the bank, without FFmpeg.
    define('audio-synth.compressSoundBank', {
      run: async () => {
        await api.compressSoundBank(font, () => undefined);
      },
    });
    define('audio-synth.soundFontVorbisFFmpegArgs', {
      run: () => {
        api.soundFontVorbisFFmpegArgs(44100);
      },
    });
    // Node stands in for FFmpeg: it refuses the arguments, so each sample costs a process start and is kept.
    define('audio-synth.ffmpeg.ffmpegVorbisSampleEncoder', {
      run: async () => {
        await ffmpegAPI.ffmpegVorbisSampleEncoder({ ffmpeg: process.execPath })(new Float32Array(64), 44100);
      },
    });
    define('audio-synth.ffmpeg.compressSoundBankWithFFmpeg', {
      run: async () => {
        await ffmpegAPI.compressSoundBankWithFFmpeg(font, { ffmpeg: process.execPath });
      },
    });
    define('audio-synth.bmdTickSeconds', {
      run: () => {
        api.bmdTickSeconds(120);
      },
    });
    define('audio-synth.curveValueAt', {
      run: () => {
        api.curveValueAt(definition.expression!, 24);
      },
    });
  },
};
