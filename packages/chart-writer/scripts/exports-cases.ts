import * as stringifierAPI from '@be-music/chart-writer';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseBMS } from '@be-music/chart-parser';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';
const intrinsicGainChart = createEmptyJSON();
intrinsicGainChart.resources.wav = { '01': 'a.wav' };
intrinsicGainChart.resources.wavGain = { '01': 0.8 };
intrinsicGainChart.bms.wavCmds = ['01 01 50'];

const resolutionChart = createEmptyJSON('bmson');
resolutionChart.metadata.bpm = 120;
resolutionChart.bmson.info = { initBPM: 120, resolution: 240, modeHint: 'beat-7k' };
resolutionChart.resources.wav['01'] = 'a.wav';
resolutionChart.events = [{ measure: 0, position: [1, 4], channel: '11', value: '01', bmson: { l: 240 } }];
resolutionChart.bmson.bga.header = [{ id: 1, name: 'a.png' }];
resolutionChart.bmson.bga.events = [{ y: 240, id: 1 }];

const bemuseChart = parseBMS(
  '#TITLE Song [ANOTHER]\n#BPM 150\n#BPM01 300\n#WAV01 a.ogg\n#00108:01\n#00111:0101\n#00151:0101\n#00218:01\n#00216:01',
);
const bemuseSounds = Array.from({ length: 64 }, (_, index) => ({
  name: `sound${index}.ogg`,
  bytes: new Uint8Array(4096 + index * 997).fill(index),
}));

export function registerStringifierExportsCases(define: DefineBenchmarkCase): void {
  define('chart-writer.packBemuseAssets', { run: () => void stringifierAPI.packBemuseAssets(bemuseSounds) });
  define('chart-writer.planBemuseChunks', {
    run: () => void stringifierAPI.planBemuseChunks(bemuseSounds.map((s) => ({ name: s.name, size: s.bytes.length }))),
  });
  define('chart-writer.writeBemuseChunkGroup', {
    run: () => void stringifierAPI.writeBemuseChunkGroup(0, bemuseSounds.slice(0, 8)),
  });
  define('chart-writer.writeBemuseChunk', { run: () => void stringifierAPI.writeBemuseChunk(bemuseSounds[63]!.bytes) });
  define('chart-writer.bemuseKeysOf', {
    revision: 2,
    run: (fixtures) => void stringifierAPI.bemuseKeysOf(fixtures.largeBmsJSON),
  });
  define('chart-writer.bemuseHasScratch', {
    revision: 2,
    run: (fixtures) => void stringifierAPI.bemuseHasScratch(fixtures.largeBmsJSON),
  });
  define('chart-writer.bemuseNoteCount', {
    revision: 2,
    run: (fixtures) => void stringifierAPI.bemuseNoteCount(fixtures.largeBmsJSON),
  });
  define('chart-writer.bemuseTiming', {
    revision: 2,
    run: (fixtures) => void stringifierAPI.bemuseTiming(fixtures.largeBmsJSON),
  });
  define('chart-writer.bemuseChartInfo', { run: () => void stringifierAPI.bemuseChartInfo(bemuseChart) });
  define('chart-writer.bemuseChartEntry', {
    revision: 2,
    run: (fixtures) =>
      void stringifierAPI.bemuseChartEntry(fixtures.largeBmsJSON, { md5: '0'.repeat(32), file: 'a.bms' }),
  });
  define('chart-writer.bemuseSongEntry', {
    run: () =>
      void stringifierAPI.bemuseSongEntry([
        stringifierAPI.bemuseChartEntry(bemuseChart, { md5: '0'.repeat(32), file: 'a.bms' }),
      ]),
  });
  define('chart-writer.bemuseExportSupport', {
    revision: 2,
    run: (fixtures) => void stringifierAPI.bemuseExportSupport(fixtures.largeBmsJSON, 'a.bme'),
  });
  define('chart-writer.stringifyBMS', {
    revision: 2,
    run: (fixtures) => {
      stringifierAPI.stringifyBMS(fixtures.largeBmsJSON);
      stringifierAPI.stringifyBMS(intrinsicGainChart);
    },
  });
  define('chart-writer.stringifyBmson', {
    revision: 2,
    run: (fixtures) => {
      stringifierAPI.stringifyBmson(fixtures.largeBmsonJSON);
      stringifierAPI.stringifyBmson(resolutionChart, { resolution: 480 });
      stringifierAPI.stringifyBmson({
        ...fixtures.sampleBmsonJSON,
        bmson: { ...fixtures.sampleBmsonJSON.bmson, extraFields: { vendor: { tags: [null, 1] } } },
      });
    },
  });
}
