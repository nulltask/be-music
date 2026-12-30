import * as api from '@be-music/audio-sample';
import { openChartFolder, resolveChart, type ResolvedChart } from '@be-music/chart-model';
import type { BenchmarkPackageDefinition } from '../exports.types.ts';

export const audioSampleBenchmarkPackage: BenchmarkPackageDefinition = {
  module: api,
  registerCases(define) {
    const channel = new Float32Array(1024);
    let resolved: ResolvedChart | undefined;
    define('audio-sample.renderSingleSample', {
      run: async () => {
        await api.renderSingleSample('01', undefined);
      },
    });
    define('audio-sample.createSampleLoader', {
      run: () => {
        api.createSampleLoader({ chartFolder: openChartFolder('.'), sampleRate: 44100, fallbackToneSeconds: 0 });
      },
    });
    define('audio-sample.resolveBeMusicCacheDir', {
      run: () => {
        api.resolveBeMusicCacheDir({}, 'linux', '/home/bench');
      },
    });
    define('audio-sample.synthesizeChartBMDSounds', {
      // A chart that is not a `.bmd` one: what every other chart pays for the check.
      run: async (fixtures) => {
        resolved ??= resolveChart(fixtures.sampleBmsJSON);
        await api.synthesizeChartBMDSounds(resolved, { sampleRate: 44100, baseDir: fixtures.tmpDir });
      },
    });
    define('audio-sample.renderChartMIDIFile', {
      // A chart without a `#MIDIFILE`: what nearly every chart pays for the check.
      run: async (fixtures) => {
        await api.renderChartMIDIFile(fixtures.sampleBmsJSON, { sampleRate: 44100, baseDir: fixtures.tmpDir });
      },
    });
    define('audio-sample.loadDefaultSoundFontBytes', {
      ioBound: true,
      run: async (fixtures) => {
        await api
          .loadDefaultSoundFontBytes({
            cacheDir: fixtures.tmpDir,
            url: 'https://bench.invalid/font',
            fetch: async () => new Response(null, { status: 404 }),
          })
          .catch(() => undefined);
      },
    });
    define('audio-sample.measurePeak', {
      run: () => {
        api.measurePeak(channel, channel);
      },
    });
  },
};
