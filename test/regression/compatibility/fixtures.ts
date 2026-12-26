import { parseBMS, parseBmson } from '@be-music/chart-parser';
import { resolvePlayChart } from '@be-music/player-engine';
import { createRandom } from '../fuzz-scenarios.ts';
import evidence from '../../../docs/research/kaleidbeat-1.0.4-auto.json';
import type { Observation } from './compare.ts';

export const semanticsVersion = 1;
export const seed = 774;
export const reference = evidence;

// Same two notes in two encodings. Channel 12 lands one second after the BPM change.
export const pair = {
  'pair.bms': ['#BPM 240', '#WAV01 0.wav', '#00111:01', '#00203:78', '#00212:0001'],
  'pair.bmson': {
    version: '1.0.0',
    info: { title: 'Pair', init_bpm: 240, resolution: 240, mode_hint: 'beat-7k' },
    bpm_events: [{ y: 1920, bpm: 120 }],
    sound_channels: [
      {
        name: '0.wav',
        notes: [
          { x: 1, y: 960, l: 0, c: false },
          { x: 2, y: 2400, l: 0, c: false },
        ],
      },
    ],
  },
};

export const boundary = [
  '#BPM 240',
  '#WAV01 0.wav',
  '#WAV02 1.wav',
  '#WAV03 2.wav',
  '#RANDOM 2',
  '#IF 1',
  '#00111:01',
  '#ELSE',
  '#00111:02',
  '#ENDIF',
  '#ENDRANDOM',
  '#CHANGEOPTION01 774:HIDDEN_STEALTH',
  '#CHANGEOPTION02 774:HIDDEN_OFF',
  '#CONDITIONAL 2',
  '#WHEN COMBO>=1',
  '#00212:02',
  '#00201:03',
  '#002A6:01',
  '#002A6:02',
  '#DEFAULT',
  '#00212:01',
  '#ENDCONDITIONAL',
  '#003A6:02',
  '#00311:01',
];

export function prepare(
  file: string,
  source: string[] | object,
  randomSeed = seed,
  chartCompatibility?: 'kaleidbeat-1.0.4',
) {
  if (file.endsWith('.bmson') === Array.isArray(source)) throw new Error('Unexpected chart format for ' + file);
  const json = Array.isArray(source) ? parseBMS(source.join('\n')) : parseBmson(JSON.stringify(source));
  return resolvePlayChart(json, {
    conditionalBranches: true,
    chartPath: file,
    chartCompatibility,
    random: createRandom(randomSeed),
  });
}

export function audioEvents(rows: readonly number[][]): Observation[] {
  return rows.map((row) => {
    if (row.length !== 2 || !Number.isFinite(row[0]) || !Number.isFinite(row[1]) || row[1] <= 0)
      throw new Error('Invalid reference sound');
    return { kind: 'audio', timeUs: Math.round(row[0] * 1e6), data: row[1] };
  });
}
