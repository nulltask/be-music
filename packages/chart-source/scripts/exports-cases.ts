import * as jsonAPI from '@be-music/chart-source';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

/** As many events as a chart of a real size has. */
const EVENTS: jsonAPI.BeMusicEvent[] = Array.from({ length: 2_000 }, (_, index) => ({
  measure: Math.floor(index / 40),
  channel: `1${(index % 5) + 1}`,
  position: [index % 8, 8],
  value: '01',
  bmsLineOrder: index,
}));

export function registerJSONExportsCases(define: DefineBenchmarkCase): void {
  define('chart-source.cloneJSONFields', {
    run: () => {
      jsonAPI.cloneJSONFields({ vendor: { values: [null, 1, false] } });
    },
  });
  define('chart-source.cloneEditorFields', {
    run: () => {
      jsonAPI.cloneEditorFields({ sketch: { markers: [{ measure: 4, label: 'Chorus' }], zoom: 1.5 } });
    },
  });
  define('chart-source.collectBmsonExtraFields', {
    run: () => {
      jsonAPI.collectBmsonExtraFields({ x: 1, y: 0, vendor: { values: [1] } }, 'note');
    },
  });
  define('chart-source.createEmptyJSON', {
    run: () => {
      jsonAPI.createEmptyJSON('bms');
    },
  });
  define('chart-source.cloneJSON', {
    revision: 2,
    run: (fixtures) => {
      jsonAPI.cloneJSON(fixtures.largeBmsJSON);
      jsonAPI.cloneJSON({
        ...fixtures.sampleBmsJSON,
        bmson: {
          ...fixtures.sampleBmsJSON.bmson,
          extraFields: { vendor: { tags: [1, null] } },
          channelExtraFields: { '01': { vendor: ['channel'] } },
        },
      });
      jsonAPI.cloneJSON({
        ...fixtures.sampleBmsJSON,
        prepared: { wavGain: { '01': 0.77 } },
      });
    },
  });
  define('chart-source.cloneEvents', {
    run: () => {
      jsonAPI.cloneEvents(EVENTS);
    },
  });
  define('chart-source.isPreparedChart', {
    run: (fixtures) => {
      jsonAPI.isPreparedChart(fixtures.largeBmsJSON);
    },
  });
  define('chart-source.normalizeObjectKey', {
    run: () => {
      jsonAPI.normalizeObjectKey('aZ');
      jsonAPI.normalizeObjectKey('aZ1', 62, true);
    },
  });
  define('chart-source.normalizeChannel', {
    run: () => {
      jsonAPI.normalizeChannel('1a');
    },
  });
  define('chart-source.parseBmsonSubartist', {
    run: () => {
      jsonAPI.parseBmsonSubartist('illust:bench');
      jsonAPI.parseBmsonSubartist('Anonymous');
    },
  });
  define('chart-source.resolveIdBase', {
    run: (fixtures) => {
      jsonAPI.resolveIdBase(fixtures.sampleBmsJSON);
    },
  });
  define('chart-source.intToBase36', {
    run: () => {
      jsonAPI.intToBase36(12_345, 2);
    },
  });
  define('chart-source.ensureMeasure', {
    revision: 2,
    run: (fixtures) => {
      // It adds to the list, so each call gets its own: a measure past the last one, then one that the list has.
      const chart = { ...fixtures.largeBmsJSON, measures: [...fixtures.largeBmsJSON.measures] };
      jsonAPI.ensureMeasure(chart, 200);
      jsonAPI.ensureMeasure(chart, 90);
    },
  });
}
