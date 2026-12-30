import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { autoPlay, manualPlay, type CreateAudioSessionContext, type PlayerSummary } from '@be-music/player-engine';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import type { AudioBusHandle } from './audio-bus.ts';
import { runEngineDriver, type EngineDriverAudioContext } from './engine-driver.ts';
import { createWebAudioSession, type WebAudioSession } from './web-audio-session.ts';

vi.mock(import('@be-music/player-engine'), async (importOriginal) => ({
  ...(await importOriginal()),
  autoPlay: vi.fn(),
  manualPlay: vi.fn(),
}));
vi.mock(import('./web-audio-session.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  createWebAudioSession: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

test('the engine’s audio session gets everything the host prepared, with the chart the engine plays', async () => {
  const buffer = {} as AudioBuffer;
  // Every setting, so that none is dropped on the way.
  const audio: Required<EngineDriverAudioContext> = {
    audioContext: {} as AudioContext,
    audioBus: {} as AudioBusHandle,
    decodedSamples: new Map([['kick.wav', buffer]]),
    nativeSampleRates: new Map([['kick.wav', 22_050]]),
    wavCmdVolumeMultipliers: new Map([['01', 0.5]]),
    bmsonSlicePlayback: new Map(),
    synthesizedSamples: new Map(),
    midiFiles: [],
    stageMixer: {} as Required<EngineDriverAudioContext>['stageMixer'],
    guideSounds: new Map([['PG', buffer]]),
    playbackRate: 1.5,
    playbackRateFollowsTempo: true,
    tempo: 1.5,
    seekCrossfadeSeconds: 0.5,
    chartStartDelayMs: 10,
    getChartStartContextTime: () => 0,
    getOutputDelaySeconds: () => 0.02,
    backendLabel: 'test',
  };
  const session = {} as WebAudioSession;
  vi.mocked(createWebAudioSession).mockReturnValue(session);
  const chart = createEmptyJSON('bms');
  const resolvedChart = resolveChart(chart);
  for (const mode of ['manual', 'auto'] as const) {
    vi.mocked(createWebAudioSession).mockClear();
    const summary = {} as PlayerSummary;
    vi.mocked(mode === 'auto' ? autoPlay : manualPlay).mockImplementationOnce(async (_chart, options) => {
      const created = await options!.createAudioSession!({ mode, resolvedChart } as CreateAudioSessionContext);
      expect(created).toBe(session);
      return summary;
    });
    expect(await runEngineDriver({ chart, audio, mode, ui: {} })).toBe(summary);
    expect(createWebAudioSession).toHaveBeenCalledExactlyOnceWith({ ...audio, resolvedChart });
  }
});
