import * as api from '@be-music/audio-synth';
import { parseBMDSoundDefinition } from '@be-music/chart-model';
import { buildTestSoundFont } from '../../../packages/audio-synth/src/test-sound-font.ts';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const audioSynthBenchmarkPackage: BenchmarkPackageDefinition = {
  module: api,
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
