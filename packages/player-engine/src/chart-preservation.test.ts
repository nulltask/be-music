import { readdirSync, readFileSync } from 'node:fs';
import {
  computeChartFingerprint,
  computePlayFingerprint,
  resolveChart,
  type ResolvedChart,
} from '@be-music/chart-model';
import { decodeUTF8Text, parseBMSBytes, parseBmson, parseChart, resolveBMSControlFlow } from '@be-music/chart-parser';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import { resolveLR2SoundFamilies } from './core/lr2-sound-families.ts';
import { createNonstopStageTiming } from './course/nonstop/stage.ts';

/**
 * `preservation` is for writing a chart back to its format, and `editor` for editing it: a chart without the one or with
 * the other plays, judges and hashes the same, also after it went through a Be-Music JSON file.
 */

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
/** Charts for what the format text alone used to tell. */
const WRITTEN_CHARTS: Record<string, string> = {
  'order of #WAV lines.bms': '#WAV02 bb.wav\n#WAV01 aa.wav\n#WAV02 aa2.wav\n#00111:0102',
  '#WAV lines of branches.bms':
    '#WAV03 cc.wav\n#RANDOM 2\n#IF 1\n#WAV01 bb.wav\n#ELSE\n#WAV01 cc2.wav\n#ENDIF\n#ENDRANDOM\n#WAV02 bb2.wav\n#00111:01',
  "LR2's first note.bms": '#WAV01 aa.wav\n#00101:01\n#00311:01\n#00204:01',
  'authored lines.bmson': JSON.stringify({
    version: '1.0.0',
    info: { init_bpm: 120, resolution: 240 },
    lines: [{ y: 0 }, { y: 720 }, { y: 1680 }],
    stop_events: [{ y: 700, duration: 7 }],
    sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 730, l: 0, c: false }] }],
  }),
  'no lines.bmson': JSON.stringify({
    version: '1.0.0',
    info: { init_bpm: 120, resolution: 480 },
    lines: [],
    sound_channels: [{ name: 'a.wav', notes: [{ x: 1, y: 960, l: 960, c: false }] }],
  }),
};

const charts: Array<[name: string, bytes: Uint8Array]> = [
  ...Object.entries(WRITTEN_CHARTS).map(([name, text]): [string, Uint8Array] => [name, new TextEncoder().encode(text)]),
  ...readdirSync(FIXTURES)
    .filter((name) => /\.(bms|bme|bml|pms|bmson)$/iu.test(name))
    .map((name): [string, Uint8Array] => [name, new Uint8Array(readFileSync(new URL(name, FIXTURES)))]),
];

describe('a chart without preservation', () => {
  test.each(charts)('has the facts of the whole one: %s', (name, bytes) => {
    const read = () => (name.endsWith('.bmson') ? parseBmson(decodeUTF8Text(bytes)) : parseBMSBytes(bytes));
    const whole = factsOf(read(), name);
    expect(factsOf({ ...read(), preservation: createEmptyJSON().preservation }, name)).toEqual(whole);
    const { preservation: _, ...saved } = read();
    const edited = { ...saved, editor: { sketch: { bpm: 999, events: [{ measure: 0, channel: '11', value: '01' }] } } };
    expect(factsOf(parseChart(JSON.stringify(edited), 'json'), name)).toEqual(whole);
    // As the browser reads a chart it lists.
    if (!name.endsWith('.bmson'))
      expect(factsOf(parseBMSBytes(bytes, { preserveObjectLines: false }), name)).toEqual(whole);
  });
});

function factsOf(chart: BeMusicJSON, chartPath: string): unknown {
  return {
    chart: outcomeOf(() => computeChartFingerprint(chart, { chartPath })),
    play: outcomeOf(() => computePlayFingerprint(chart, { chartPath })),
    // The lowest and the highest branch of every block.
    draws: [0, 0.999].map((value) => {
      const resolved = resolveBMSControlFlow(chart, { random: () => value });
      return {
        chart: playedFactsOf(resolveChart(resolved, { chartPath })),
        soundFamilies: outcomeOf(() => resolveLR2SoundFamilies(resolved)),
        stages: [false, true].map((pms) => {
          const { secondsAt, ...timing } = createNonstopStageTiming(resolved, { pms });
          return { ...timing, seconds: [0, 1.5, timing.lastNote].map(secondsAt) };
        }),
      };
    }),
  };
}

/** What a chart plays, without the chart it was resolved from and the functions on it. */
function playedFactsOf(chart: ResolvedChart): unknown {
  const { source: _, ...facts } = chart;
  return JSON.parse(JSON.stringify(facts));
}

/** The value of `read`, or the message it refuses the chart with. */
function outcomeOf(read: () => unknown): unknown {
  try {
    return read();
  } catch (error) {
    return String(error);
  }
}
