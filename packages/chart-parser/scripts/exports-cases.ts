import { drawRandomOutcomes, type RandomDraws } from '@be-music/chart-model';
import * as parserAPI from '@be-music/chart-parser/core';
import { parseChartFile } from '@be-music/chart-parser';
import { zlibSync } from 'fflate';
import type { DefineBenchmarkCase } from '../../../scripts/bench/exports.types.ts';

const BENCH_RANDOM_DRAWS_CACHE = new WeakMap<object, RandomDraws>();

function benchRandomDraws(source: Parameters<typeof drawRandomOutcomes>[0]): RandomDraws {
  let draws = BENCH_RANDOM_DRAWS_CACHE.get(source);
  if (draws === undefined) {
    draws = drawRandomOutcomes(source, () => 0.25);
    BENCH_RANDOM_DRAWS_CACHE.set(source, draws);
  }
  return draws;
}

/** A chart of 100 measures with 20 `#CONDITIONAL` blocks: 1,600 notes outside them, and 160 in their `#DEFAULT` branches. */
const BENCH_CONDITIONAL_CHART = parserAPI.parseBMS(
  Array.from({ length: 100 }, (_, index) => {
    const measure = String(index).padStart(3, '0');
    const notes = `#${measure}11:${'01'.repeat(16)}`;
    if (index % 5 !== 4) return [notes];
    return [
      notes,
      `#CONDITIONAL ${measure}`,
      '#WHEN MISS>=1',
      `#${measure}12:0101010101010101`,
      '#DEFAULT',
      `#${measure}18:0101010101010101`,
      '#ENDCONDITIONAL',
    ];
  })
    .flat()
    .join('\n'),
);

const BENCH_N2S_CACHE = new WeakMap<object, Uint8Array>();

/** An unencrypted ZEXA container (the `.n2s` layout) holding `chart` as `bench.pms`. */
function benchN2S(chart: Uint8Array): Uint8Array {
  let archive = BENCH_N2S_CACHE.get(chart);
  if (archive !== undefined) return archive;
  const u32 = (value: number) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, value, true);
    return [...bytes];
  };
  const tag = (name: string) => Array.from({ length: 8 }, (_, i) => (i < name.length ? name.charCodeAt(i) : 0xff));
  const payload = zlibSync(chart);
  const name = [...new TextEncoder().encode('bench.pms'), 0];
  archive = Uint8Array.from([
    ...tag('ZEXA'),
    ...u32(1),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...tag('DATA'),
    ...payload,
    ...tag('INDEX'),
    ...u32(1),
    ...u32(0),
    ...u32(0),
    ...u32(payload.length),
    ...u32(name.length),
    ...name,
  ]);
  BENCH_N2S_CACHE.set(chart, archive);
  return archive;
}

/** A small LRX chart: a sequence of keys, BGM and BPM notes, its header and its BGA file. */
const BENCH_LRX = {
  lrs: [
    '<?xml version="1.0"?>',
    '<LRS>',
    '<information rank="2" total="200" />',
    ...Array.from({ length: 16 }, (_, id) => `<sound id="${id}" filename="s${id}.wav" />`),
    '<n c="301" s="0" p="150.000000" />',
    ...Array.from({ length: 64 }, (_, bar) => `<n c="300" s="${bar * 1920}" />`),
    ...Array.from({ length: 512 }, (_, index) =>
      index % 8 === 0
        ? `<n c="${100 + (index % 4)}" s="${index * 240}" p="${index % 16}" />`
        : `<n c="${index % 6}" s="${index * 240}"${index % 16 === 1 ? ` e="${index * 240 + 480}"` : ''} p="${index % 16}" />`,
    ),
    '</LRS>',
  ].join('\r\n'),
  lrh: '<LRH><information title="Bench" artist_song="bench" lanetype="1" lrslevel="7" moviepath="_movie.lrm" /></LRH>',
  lrm: '<LRM><movie id="1" filename="bench.mp4" /><n c="200" s="0" p="1" /></LRM>',
};
const BENCH_LRX_BYTES = {
  lrs: new TextEncoder().encode(BENCH_LRX.lrs),
  lrh: new TextEncoder().encode(BENCH_LRX.lrh),
  lrm: new TextEncoder().encode(BENCH_LRX.lrm),
};

export function registerParserExportsCases(define: DefineBenchmarkCase): void {
  const defineCore: DefineBenchmarkCase = (key, benchmarkCase) => {
    define(key, benchmarkCase);
    define(key.replace('chart-parser.', 'chart-parser.core.'), benchmarkCase);
  };
  defineCore('chart-parser.applyBMSHeader', {
    run: (fixtures) => {
      parserAPI.applyBMSHeader(fixtures.sampleBmsJSON, 'VOLWAV', '100');
    },
  });
  defineCore('chart-parser.removeBMSHeader', {
    run: (fixtures) => {
      parserAPI.removeBMSHeader(fixtures.sampleBmsJSON, 'VOLWAV');
    },
  });
  defineCore('chart-parser.listObjectLinesOutsideControlFlow', {
    run: (fixtures) => {
      parserAPI.listObjectLinesOutsideControlFlow(fixtures.largeControlFlowJSON.preservation.bms.sourceLines);
    },
  });

  defineCore('chart-parser.listPlacesOutsideControlFlow', {
    run: (fixtures) => {
      parserAPI.listPlacesOutsideControlFlow(fixtures.largeControlFlowJSON.bms.controlFlow);
    },
  });

  defineCore('chart-parser.canonicalizeBMSCharset', {
    run: () => {
      parserAPI.canonicalizeBMSCharset('Shift-JIS');
      parserAPI.canonicalizeBMSCharset('utf8');
    },
  });
  defineCore('chart-parser.decodeBMSText', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.decodeBMSText(fixtures.largeBMSBuffer);
    },
  });
  defineCore('chart-parser.decodeUTF8Text', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.decodeUTF8Text(fixtures.largeBMSBuffer);
    },
  });
  defineCore('chart-parser.extractDeclaredBMSCharset', {
    run: () => {
      parserAPI.extractDeclaredBMSCharset('#CHARSET Shift_JIS\n#TITLE Bench\n');
    },
  });
  defineCore('chart-parser.parseBMS', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.parseBMS(fixtures.largeBMSText);
    },
  });
  defineCore('chart-parser.parseBMSBytes', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.parseBMSBytes(fixtures.largeBMSBuffer);
    },
  });
  defineCore('chart-parser.parseBmson', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.parseBmson(fixtures.largeBmsonText);
      // Fields that the format does not define take a path of their own.
      parserAPI.parseBmson(JSON.stringify({ ...JSON.parse(fixtures.bmsonText), vendor: { tags: [null, 1] } }));
    },
  });
  defineCore('chart-parser.isN2SArchive', {
    run: (fixtures) => {
      parserAPI.isN2SArchive(benchN2S(fixtures.bmsBuffer));
      parserAPI.isN2SArchive(fixtures.bmsBuffer);
    },
  });
  defineCore('chart-parser.readN2SArchive', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.readN2SArchive(benchN2S(fixtures.largeBMSBuffer));
    },
  });
  defineCore('chart-parser.parseN2SBytes', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.parseN2SBytes(benchN2S(fixtures.largeBMSBuffer));
    },
  });
  defineCore('chart-parser.parseLRX', {
    run: () => {
      parserAPI.parseLRX(BENCH_LRX);
    },
  });
  defineCore('chart-parser.parseLRXBytes', {
    run: () => {
      parserAPI.parseLRXBytes(BENCH_LRX_BYTES);
    },
  });
  defineCore('chart-parser.resolveLRXHeaderPath', {
    run: () => {
      parserAPI.resolveLRXHeaderPath('plugout4/song/001/01.lrs');
    },
  });
  defineCore('chart-parser.resolveLRXMoviePath', {
    run: () => {
      parserAPI.resolveLRXMoviePath(BENCH_LRX_BYTES.lrs, BENCH_LRX_BYTES.lrh);
    },
  });
  defineCore('chart-parser.parseChart', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.parseChart(fixtures.largeBMSText);
    },
  });
  define('chart-parser.parseChartFile', {
    ioBound: true,
    run: async (fixtures) => {
      await parseChartFile(fixtures.paths.bmsPath);
    },
  });
  defineCore('chart-parser.resolveBMSControlFlow', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.resolveBMSControlFlow(fixtures.largeControlFlowJSON, { random: () => 0.25 });
    },
  });
  defineCore('chart-parser.resolveUndrawnControlFlow', {
    revision: 2,
    run: () => {
      parserAPI.resolveUndrawnControlFlow(BENCH_CONDITIONAL_CHART);
    },
  });
  defineCore('chart-parser.resolveBMSControlFlowWithDraws', {
    revision: 2,
    run: (fixtures) => {
      parserAPI.resolveBMSControlFlowWithDraws(
        fixtures.largeControlFlowJSON,
        benchRandomDraws(fixtures.largeControlFlowJSON),
      );
    },
  });
}
