import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test, vi } from 'vite-plus/test';
import { buildTestSoundFont } from '../../audio-synth/src/test-sound-font.ts';
import { synthesizeChartBMDSounds } from './bmd-synthesis.ts';

const order: string[] = [];

vi.mock('@be-music/audio-synth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/audio-synth')>();
  return {
    ...actual,
    renderBMDSound: (...args: Parameters<typeof actual.renderBMDSound>) => {
      // Stands for the job the synthesizer queues, which holds it until it runs.
      queueMicrotask(() => order.push('job'));
      order.push('render');
      return actual.renderBMDSound(...args);
    },
  };
});

describe('synthesizeChartBMDSounds', () => {
  test('lets the jobs one render queued run before it renders the next sound', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'be-music-bmd-'));
    try {
      await writeFile(join(dir, 'font.sf2'), buildTestSoundFont());
      const json = createEmptyJSON('bms');
      json.bms.bmd = true;
      json.resources.wav = { '01': 'P0 N69 V100 G48', '02': 'P0 N72 V100 G48', '03': 'D N38 V127' };
      json.events = ['01', '02', '03'].map((value, index) => ({
        measure: 0,
        channel: '11',
        position: [index, 4],
        value,
      }));
      await synthesizeChartBMDSounds(resolveChart(json), {
        sampleRate: 44100,
        baseDir: dir,
        soundFontPath: join(dir, 'font.sf2'),
        loadDefaultSoundFont: async () => undefined,
      });
      expect(order).toEqual(['render', 'job', 'render', 'job', 'render', 'job']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
