import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { parseBmson } from '../../../chart-parser/src/index.ts';
import { createEmptyJSON } from '../../../chart-source/src/index.ts';
import { describe, expect, test, vi } from 'vite-plus/test';
import { formatMusicSelectAudioBackendLabel, resolvePreviewContinueKeyFromChart } from './chart-preview.ts';

interface PhraseNote {
  measure: number;
  position: readonly [number, number];
  value: string;
}

function createComplexFallbackChart(
  playableChannels: readonly string[],
  options: { perturbIndex?: number; perturbPosition?: readonly [number, number]; reverseEventOrder?: boolean } = {},
) {
  const phraseNotes: PhraseNote[] = [
    { measure: 0, position: [0, 1], value: '01' },
    { measure: 0, position: [0, 1], value: '02' },
    { measure: 0, position: [1, 8], value: '03' },
    { measure: 0, position: [1, 2], value: '04' },
    { measure: 1, position: [0, 1], value: '05' },
    { measure: 1, position: [3, 4], value: '06' },
  ];
  const chart = createEmptyJSON('bms');
  chart.metadata.bpm = 150;
  chart.resources.wav['01'] = 'kick.ogg';
  chart.resources.wav['02'] = 'snare.ogg';
  chart.resources.wav['03'] = 'hat.ogg';
  chart.resources.wav['04'] = 'fx.ogg';
  chart.resources.wav['05'] = 'bass.ogg';
  chart.resources.wav['06'] = 'pad.ogg';
  chart.resources.wav['07'] = 'bgm.ogg';
  chart.resources.bpm['01'] = 180;
  chart.resources.stop['01'] = 96;
  const playableEvents = phraseNotes.map((note, index) => {
    const position: readonly [number, number] =
      options.perturbIndex === index && options.perturbPosition
        ? [options.perturbPosition[0], options.perturbPosition[1]]
        : [note.position[0], note.position[1]];
    return {
      measure: note.measure,
      channel: playableChannels[index] ?? '11',
      position,
      value: note.value,
    };
  });
  const controlEvents = [
    { measure: 0, channel: '08', position: [0, 1] as const, value: '01' },
    { measure: 0, channel: '09', position: [1, 2] as const, value: '01' },
    { measure: 1, channel: '08', position: [1, 4] as const, value: '01' },
    { measure: 0, channel: '01', position: [3, 4] as const, value: '07' },
  ];
  const orderedPlayableEvents = options.reverseEventOrder ? [...playableEvents].reverse() : playableEvents;
  const orderedControlEvents = options.reverseEventOrder ? [...controlEvents].reverse() : controlEvents;
  chart.events = [...orderedPlayableEvents, ...orderedControlEvents];
  return chart;
}

describe('player chart preview', () => {
  test('formats music-select audio backend label conservatively before preview starts', () => {
    expect(formatMusicSelectAudioBackendLabel(false, undefined)).toBe('disabled');
    expect(formatMusicSelectAudioBackendLabel(true, undefined)).toBe('-');
    expect(formatMusicSelectAudioBackendLabel(true, 'CoreAudio')).toBe('CoreAudio');
  });

  test('returns shared fallback continue key when #PREVIEW is missing and phrase is identical', async () => {
    const chartA = createEmptyJSON('bms');
    chartA.metadata.bpm = 130;
    chartA.resources.wav['01'] = 'same.ogg';
    chartA.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const chartB = createEmptyJSON('bms');
    chartB.metadata.bpm = 130;
    chartB.resources.wav['01'] = 'same.ogg';
    chartB.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const continueKeyA = await resolvePreviewContinueKeyFromChart(chartA, '/songs/example/a.bms');
    const continueKeyB = await resolvePreviewContinueKeyFromChart(chartB, '/songs/example/b.bms');
    expect(continueKeyA).toBeDefined();
    expect(continueKeyA).toBe(continueKeyB);
  });

  test('keys a chart by its MIDI file, also when nothing else of it sounds', async () => {
    const keyOf = (midiFile: string | undefined, key: string | undefined = 'same.ogg') => {
      const chart = createEmptyJSON('bms');
      chart.metadata.bpm = 130;
      if (midiFile !== undefined) chart.bms.midiFile = midiFile;
      if (key.length > 0) {
        chart.resources.wav['01'] = key;
        chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];
      }
      return resolvePreviewContinueKeyFromChart(chart, '/songs/example/a.bms');
    };
    expect(await keyOf('song.mid')).toBe(await keyOf('song.mid'));
    expect(await keyOf('song.mid')).not.toBe(await keyOf(undefined));
    expect(await keyOf('song.mid')).not.toBe(await keyOf('other.mid'));
    expect(await keyOf('song.mid', '')).toBeDefined();
    expect(await keyOf(undefined, '')).toBeUndefined();
  });

  test('returns different fallback continue key when tempo-related specs differ', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 130;
    chart.resources.wav['01'] = 'same.ogg';
    chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const changedTempo = createEmptyJSON('bms');
    changedTempo.metadata.bpm = 150;
    changedTempo.resources.wav['01'] = 'same.ogg';
    changedTempo.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, '/songs/example/base.bms');
    const changedKey = await resolvePreviewContinueKeyFromChart(changedTempo, '/songs/example/tempo.bms');
    expect(continueKey).toBeDefined();
    expect(changedKey).toBeDefined();
    expect(continueKey).not.toBe(changedKey);
  });

  test('returns shared fallback continue key when playable channel layout differs', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 130;
    chart.resources.wav['01'] = 'same.ogg';
    chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const changedChannel = createEmptyJSON('bms');
    changedChannel.metadata.bpm = 130;
    changedChannel.resources.wav['01'] = 'same.ogg';
    changedChannel.events = [{ measure: 0, channel: '12', position: [0, 1], value: '01' }];

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, '/songs/example/base.bms');
    const changedKey = await resolvePreviewContinueKeyFromChart(changedChannel, '/songs/example/channel.bms');
    expect(continueKey).toBeDefined();
    expect(changedKey).toBeDefined();
    expect(continueKey).toBe(changedKey);
  });

  test('returns shared fallback continue key when only an invisible note, which stays silent, is added', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 130;
    chart.resources.wav['01'] = 'same.ogg';
    chart.events = [{ measure: 1, channel: '11', position: [0, 1], value: '01' }];
    const withInvisible = structuredClone(chart);
    withInvisible.events.unshift({ measure: 0, channel: '31', position: [0, 1], value: '01' });

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, '/songs/example/base.bms');
    expect(continueKey).toBeDefined();
    expect(await resolvePreviewContinueKeyFromChart(withInvisible, '/songs/example/invisible.bms')).toBe(continueKey);
  });

  test('returns different fallback continue key when sounding sample content differs', async () => {
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 130;
    chart.resources.wav['01'] = 'same.ogg';
    chart.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const changedSample = createEmptyJSON('bms');
    changedSample.metadata.bpm = 130;
    changedSample.resources.wav['01'] = 'different.ogg';
    changedSample.events = [{ measure: 0, channel: '12', position: [0, 1], value: '01' }];

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, '/songs/example/base.bms');
    const changedKey = await resolvePreviewContinueKeyFromChart(changedSample, '/songs/example/sample.bms');
    expect(continueKey).toBeDefined();
    expect(changedKey).toBeDefined();
    expect(continueKey).not.toBe(changedKey);
  });

  test('returns shared fallback continue key when simultaneous sample order differs only by channel layout', async () => {
    const chartA = createEmptyJSON('bms');
    chartA.metadata.bpm = 130;
    chartA.resources.wav['01'] = 'a.ogg';
    chartA.resources.wav['02'] = 'b.ogg';
    chartA.events = [
      { measure: 0, channel: '11', position: [0, 1], value: '01' },
      { measure: 0, channel: '12', position: [0, 1], value: '02' },
    ];

    const chartB = createEmptyJSON('bms');
    chartB.metadata.bpm = 130;
    chartB.resources.wav['01'] = 'a.ogg';
    chartB.resources.wav['02'] = 'b.ogg';
    chartB.events = [
      { measure: 0, channel: '11', position: [0, 1], value: '02' },
      { measure: 0, channel: '12', position: [0, 1], value: '01' },
    ];

    const continueKeyA = await resolvePreviewContinueKeyFromChart(chartA, '/songs/example/a.bms');
    const continueKeyB = await resolvePreviewContinueKeyFromChart(chartB, '/songs/example/b.bms');
    expect(continueKeyA).toBeDefined();
    expect(continueKeyB).toBeDefined();
    expect(continueKeyA).toBe(continueKeyB);
  });

  test('returns shared fallback continue key on complex timeline when playable layout and event order differ', async () => {
    const chartA = createComplexFallbackChart(['11', '12', '13', '14', '15', '16'], { reverseEventOrder: false });
    const chartB = createComplexFallbackChart(['18', '19', '16', '15', '14', '13'], { reverseEventOrder: true });

    const continueKeyA = await resolvePreviewContinueKeyFromChart(chartA, '/songs/example/complex-a.bms');
    const continueKeyB = await resolvePreviewContinueKeyFromChart(chartB, '/songs/example/complex-b.bms');
    expect(continueKeyA).toBeDefined();
    expect(continueKeyB).toBeDefined();
    expect(continueKeyA).toBe(continueKeyB);
  });

  test('returns different fallback continue key on complex timeline when one trigger timing differs', async () => {
    const chartA = createComplexFallbackChart(['11', '12', '13', '14', '15', '16'], { reverseEventOrder: true });
    const chartB = createComplexFallbackChart(['18', '19', '16', '15', '14', '13'], {
      reverseEventOrder: false,
      perturbIndex: 4,
      perturbPosition: [1, 16],
    });

    const continueKeyA = await resolvePreviewContinueKeyFromChart(chartA, '/songs/example/complex-base.bms');
    const continueKeyB = await resolvePreviewContinueKeyFromChart(chartB, '/songs/example/complex-shifted.bms');
    expect(continueKeyA).toBeDefined();
    expect(continueKeyB).toBeDefined();
    expect(continueKeyA).not.toBe(continueKeyB);
  });

  test('returns preview file path key when #PREVIEW resolves to an existing file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'be-music-preview-key-'));
    const previewPath = join(dir, 'preview.ogg');
    await writeFile(previewPath, Buffer.from([0x00]));

    const chart = createEmptyJSON('bms');
    chart.metadata.preview = 'preview.ogg';

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, join(dir, 'chart.bms'));
    expect(continueKey).toBe(previewPath.replaceAll('\\', '/'));
  });

  test('reads the preview file of a bmson chart from its preview_music', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'be-music-preview-key-'));
    const previewPath = join(dir, 'preview.ogg');
    await writeFile(previewPath, Buffer.from([0x00]));
    const info = { title: '', artist: '', genre: '', level: 1, init_bpm: 120, preview_music: 'preview.ogg' };
    const chart = parseBmson(JSON.stringify({ version: '1.0.0', info, sound_channels: [] }));

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, join(dir, 'chart.bmson'));
    expect(continueKey).toBe(previewPath.replaceAll('\\', '/'));
  });

  test.each([
    { file: 'preview.ogg', preview: 'Preview.wav', pathWAV: undefined },
    { file: 'sounds/preview.ogg', preview: 'preview.wav', pathWAV: 'sounds' },
  ])('finds the preview file $file for $preview, as the rendered preview does', async ({ file, preview, pathWAV }) => {
    const dir = await mkdtemp(join(tmpdir(), 'be-music-preview-key-'));
    await mkdir(join(dir, 'sounds'));
    await writeFile(join(dir, file), Buffer.from([0x00]));
    const chart = createEmptyJSON('bms');
    chart.metadata.preview = preview;
    if (pathWAV !== undefined) chart.bms.pathWAV = pathWAV;

    const continueKey = await resolvePreviewContinueKeyFromChart(chart, join(dir, 'chart.bms'));
    expect(continueKey).toBe(join(dir, file).replaceAll('\\', '/'));
  });

  test('uses fallback signature key when #PREVIEW is specified but unresolved', async () => {
    const chartA = createEmptyJSON('bms');
    chartA.metadata.preview = 'missing-preview.ogg';
    chartA.metadata.bpm = 130;
    chartA.resources.wav['01'] = 'same.ogg';
    chartA.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const chartB = createEmptyJSON('bms');
    chartB.metadata.preview = 'missing-preview.ogg';
    chartB.metadata.bpm = 130;
    chartB.resources.wav['01'] = 'same.ogg';
    chartB.events = [{ measure: 0, channel: '11', position: [0, 1], value: '01' }];

    const continueKeyA = await resolvePreviewContinueKeyFromChart(chartA, '/songs/example/a.bms');
    const continueKeyB = await resolvePreviewContinueKeyFromChart(chartB, '/songs/example/b.bms');
    expect(continueKeyA).toBeDefined();
    expect(continueKeyA).toBe(continueKeyB);
  });

  test('applies global and BGM preview volumes to #PREVIEW sample rendering', async () => {
    vi.resetModules();
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.metadata.preview = 'preview.ogg';

    const renderJSON = vi.fn(async () => ({
      sampleRate: 44_100,
      left: new Float32Array([0.25, 0.25]),
      right: new Float32Array([0.25, 0.25]),
      durationSeconds: 2 / 44_100,
      peak: 0.25,
    }));

    vi.doMock('@be-music/chart-parser', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-parser')>('@be-music/chart-parser');
      return {
        ...actual,
        parseChartFile: vi.fn(async () => chart),
        resolveBMSControlFlow: vi.fn(() => chart),
      };
    });
    vi.doMock('@be-music/chart-audio-renderer', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-audio-renderer')>(
        '@be-music/chart-audio-renderer',
      );
      return {
        ...actual,
        renderJSON,
      };
    });
    vi.doMock('@be-music/player-node-audio/audio-sink', () => ({
      createNodeAudioSink: vi.fn(async () => undefined),
    }));

    const { createChartPreviewController } = await import('./chart-preview.ts');
    const controller = createChartPreviewController({
      volume: 0.5,
      bgmVolume: 0.4,
      playVolume: 0.2,
      settleDelayMs: 0,
    });
    controller.focus({ filePath: '/charts/preview-sample.bms' });
    await waitForMockCall(renderJSON);

    const renderCalls = renderJSON.mock.calls as unknown as Array<[unknown, { gain?: number }]>;
    expect(renderCalls[0]?.[1]).toMatchObject({
      gain: 0.2,
    });

    await controller.dispose();
    vi.doUnmock('@be-music/chart-parser');
    vi.doUnmock('@be-music/chart-audio-renderer');
    vi.doUnmock('@be-music/player-node-audio/audio-sink');
  });

  test('applies global, BGM, and key preview volumes to fallback chart rendering', async () => {
    vi.resetModules();
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.resources.wav['01'] = 'bgm.ogg';
    chart.resources.wav['02'] = 'key.ogg';
    chart.events = [
      { measure: 0, channel: '01', position: [0, 1], value: '01' },
      { measure: 0, channel: '11', position: [0, 1], value: '02' },
    ];

    const renderJSON = vi.fn(async () => ({
      sampleRate: 44_100,
      left: new Float32Array([0.25, 0.25]),
      right: new Float32Array([0.25, 0.25]),
      durationSeconds: 2 / 44_100,
      peak: 0.25,
    }));

    vi.doMock('@be-music/chart-parser', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-parser')>('@be-music/chart-parser');
      return {
        ...actual,
        parseChartFile: vi.fn(async () => chart),
        resolveBMSControlFlow: vi.fn(() => chart),
      };
    });
    vi.doMock('@be-music/chart-audio-renderer', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-audio-renderer')>(
        '@be-music/chart-audio-renderer',
      );
      return {
        ...actual,
        renderJSON,
      };
    });
    vi.doMock('@be-music/player-node-audio/audio-sink', () => ({
      createNodeAudioSink: vi.fn(async () => undefined),
    }));

    const { createChartPreviewController } = await import('./chart-preview.ts');
    const controller = createChartPreviewController({
      volume: 0.5,
      bgmVolume: 0.4,
      playVolume: 0.2,
      settleDelayMs: 0,
    });
    controller.focus({ filePath: '/charts/fallback-preview.bms' });
    await waitForMockCall(renderJSON);

    const renderCalls = renderJSON.mock.calls as unknown as Array<
      [unknown, { gain?: number; resolveTriggerGain?: (trigger: { channel: string }) => number }]
    >;
    const renderOptions = renderCalls[0]?.[1] as
      | { gain?: number; resolveTriggerGain?: (trigger: { channel: string }) => number }
      | undefined;
    expect(renderOptions?.gain).toBe(0.5);
    expect(renderOptions?.resolveTriggerGain?.({ channel: '01' })).toBe(0.4);
    expect(renderOptions?.resolveTriggerGain?.({ channel: '11' })).toBe(0.2);

    await controller.dispose();
    vi.doUnmock('@be-music/chart-parser');
    vi.doUnmock('@be-music/chart-audio-renderer');
    vi.doUnmock('@be-music/player-node-audio/audio-sink');
  });

  test('waits briefly before rendering the focused chart preview', async ({ onTestFinished }) => {
    vi.resetModules();
    const chart = createEmptyJSON('bms');
    chart.metadata.bpm = 120;
    chart.metadata.preview = 'preview.ogg';

    const parseChartFile = vi.fn(async () => chart);
    const renderJSON = vi.fn(async () => ({
      sampleRate: 44_100,
      left: new Float32Array([0.25, 0.25]),
      right: new Float32Array([0.25, 0.25]),
      durationSeconds: 2 / 44_100,
      peak: 0.25,
    }));

    vi.doMock('@be-music/chart-parser', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-parser')>('@be-music/chart-parser');
      return {
        ...actual,
        parseChartFile,
        resolveBMSControlFlow: vi.fn(() => chart),
      };
    });
    vi.doMock('@be-music/chart-audio-renderer', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-audio-renderer')>(
        '@be-music/chart-audio-renderer',
      );
      return {
        ...actual,
        renderJSON,
      };
    });
    vi.doMock('@be-music/player-node-audio/audio-sink', () => ({
      createNodeAudioSink: vi.fn(async () => undefined),
    }));

    const { createChartPreviewController } = await import('./chart-preview.ts');
    const controller = createChartPreviewController({
      settleDelayMs: 60,
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(async () => {
      try {
        await controller.dispose();
      } finally {
        vi.useRealTimers();
        vi.doUnmock('@be-music/chart-parser');
        vi.doUnmock('@be-music/chart-audio-renderer');
        vi.doUnmock('@be-music/player-node-audio/audio-sink');
      }
    });

    controller.focus({ filePath: '/charts/delayed-preview.bms' });
    await vi.advanceTimersByTimeAsync(59);
    expect(parseChartFile).not.toHaveBeenCalled();
    expect(renderJSON).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(parseChartFile).toHaveBeenCalledTimes(1);
    expect(renderJSON).toHaveBeenCalledTimes(1);
  });

  test('skips preview rendering for entries that lose focus before the settle delay elapses', async ({
    onTestFinished,
  }) => {
    vi.resetModules();
    const firstChart = createEmptyJSON('bms');
    firstChart.metadata.bpm = 120;
    firstChart.metadata.preview = 'first-preview.ogg';
    const secondChart = createEmptyJSON('bms');
    secondChart.metadata.bpm = 120;
    secondChart.metadata.preview = 'second-preview.ogg';

    const parseChartFile = vi.fn(async (filePath: string) =>
      filePath.endsWith('first.bms') ? firstChart : secondChart,
    );
    const renderJSON = vi.fn(async () => ({
      sampleRate: 44_100,
      left: new Float32Array([0.25, 0.25]),
      right: new Float32Array([0.25, 0.25]),
      durationSeconds: 2 / 44_100,
      peak: 0.25,
    }));

    vi.doMock('@be-music/chart-parser', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-parser')>('@be-music/chart-parser');
      return {
        ...actual,
        parseChartFile,
        resolveBMSControlFlow: vi.fn((value) => value),
      };
    });
    vi.doMock('@be-music/chart-audio-renderer', async () => {
      const actual = await vi.importActual<typeof import('@be-music/chart-audio-renderer')>(
        '@be-music/chart-audio-renderer',
      );
      return {
        ...actual,
        renderJSON,
      };
    });
    vi.doMock('@be-music/player-node-audio/audio-sink', () => ({
      createNodeAudioSink: vi.fn(async () => undefined),
    }));

    const { createChartPreviewController } = await import('./chart-preview.ts');
    const controller = createChartPreviewController({
      settleDelayMs: 60,
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(async () => {
      try {
        await controller.dispose();
      } finally {
        vi.useRealTimers();
        vi.doUnmock('@be-music/chart-parser');
        vi.doUnmock('@be-music/chart-audio-renderer');
        vi.doUnmock('@be-music/player-node-audio/audio-sink');
      }
    });

    controller.focus({ filePath: '/charts/first.bms' });
    await vi.advanceTimersByTimeAsync(59);
    controller.focus({ filePath: '/charts/second.bms' });

    await vi.advanceTimersByTimeAsync(59);
    expect(parseChartFile).not.toHaveBeenCalled();
    expect(renderJSON).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(parseChartFile).toHaveBeenCalledTimes(1);
    expect(parseChartFile.mock.calls[0]?.[0]).toBe('/charts/second.bms');
    expect(renderJSON).toHaveBeenCalledTimes(1);
  });
});

async function waitForMockCall(
  mock: { mock: { calls: unknown[][] } },
  options: {
    timeoutMs?: number;
    intervalMs?: number;
  } = {},
): Promise<void> {
  const timeoutMs = Math.max(10, Math.floor(options.timeoutMs ?? 1_000));
  const intervalMs = Math.max(1, Math.floor(options.intervalMs ?? 10));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (mock.mock.calls.length > 0) {
      return;
    }
    await delay(intervalMs);
  }
  throw new Error(`mock was not called within ${timeoutMs}ms`);
}
