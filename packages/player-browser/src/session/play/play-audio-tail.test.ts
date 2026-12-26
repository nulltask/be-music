import { createEmptyJSON } from '@be-music/chart-source';
import { beforeEach, expect, test, vi } from 'vite-plus/test';
import { runEngineDriver } from '../../runtime/engine-driver.ts';
import { launchSharedEngine } from './play-engine.ts';
import type { PlaySessionOptions } from './play-options.ts';
import { PlaySession } from './play-session.ts';

vi.mock(import('../../runtime/engine-driver.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  runEngineDriver: vi.fn(() => new Promise<never>(() => {})),
}));

beforeEach(() => {
  vi.mocked(runEngineDriver).mockClear();
});

/** A play whose last note is at 2 s and whose BGM, started at 1 s, rings until 6 s. */
function launch(options: PlaySessionOptions, sourceFormat: 'bms' | 'lrx' = 'bms') {
  const chart = { ...createEmptyJSON('bms'), sourceFormat };
  chart.resources.wav = { '01': 'tail.wav' };
  const play = new PlaySession(options);
  Object.assign(play, {
    chart: { title: 'Tail', chart },
    audioContext: { currentTime: 0 },
    audioBus: {},
    decodedSamples: new Map([['tail.wav', { duration: 5 } as AudioBuffer]]),
    autoSampleTriggers: [{ event: { measure: 0, position: [0, 1], channel: '01', value: '01' }, seconds: 1 }],
    chartDurationSeconds: 2,
  });
  launchSharedEngine(play);
  return { play, duration: play.resolveChartDurationSeconds(), engineEnd: engineEnd() };
}

/** Where the engine is asked to keep the play going until, as it stands now. */
function engineEnd(): number | undefined {
  const end = vi.mocked(runEngineDriver).mock.calls[0]![0].ui.playbackEndSeconds;
  return typeof end === 'function' ? end() : end;
}

test('a play ends with its chart unless it is asked to wait for its sounds', () => {
  expect(launch({ autoPlay: true })).toMatchObject({ duration: 2, engineEnd: undefined });
});

test('playAudioTail keeps the play time and the engine going until the last sound ends', () => {
  expect(launch({ autoPlay: true, playAudioTail: true })).toMatchObject({ duration: 6, engineEnd: 6 });
});

test('the tail keeps its place in the chart at another tempo, and grows with a stretched sample', () => {
  expect(launch({ playAudioTail: true, tempo: 1.5 }).duration).toBe(6);
  expect(launch({ playAudioTail: true, tempo: 1.5, tempoPitchMode: 'keep-pitch' }).duration).toBe(8.5);
});

test('an LRX chart and a PRACTICE range keep their own end', () => {
  expect(launch({ playAudioTail: true }, 'lrx')).toMatchObject({ duration: 2, engineEnd: undefined });
  expect(
    launch({
      playAudioTail: true,
      practice: true,
      practiceRange: { startMs: 0, endMs: 2000, gauge: 'NORMAL', startGauge: 20 },
    }).engineEnd,
  ).toBeUndefined();
});

test('the tail follows the sounds of the #CONDITIONAL branch taken', () => {
  const { play, engineEnd: started } = launch({ playAudioTail: true });
  expect(started).toBe(6);
  play.autoSampleTriggers = [{ ...play.autoSampleTriggers[0]!, seconds: 3 }];
  expect(engineEnd()).toBe(8);
  play.autoSampleTriggers = [];
  expect(engineEnd()).toBe(0);
});
