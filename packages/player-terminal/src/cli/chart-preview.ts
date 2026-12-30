import {
  listAutoPlaySounds,
  playsAtKeysoundVolume,
  resolveChart,
  resolveChartMIDIFile,
  volWAVToLinearGain,
  type TimedSampleTrigger,
} from '@be-music/chart-model';
import { dirname, isAbsolute, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isAbortError, throwIfAborted } from '@be-music/shared-utils/core';
import { resolveFirstExistingPath } from '@be-music/shared-utils/path';
import { writeStereoPCM16LE } from '@be-music/shared-utils/pcm';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { parseChartFile, resolveBMSControlFlow } from '@be-music/chart-parser';
import { type RenderResult, renderJSON } from '@be-music/chart-audio-renderer';
import { createNodeAudioSink } from '@be-music/player-node-audio/audio-sink';

interface PreviewPlaybackHandle {
  stop: () => void;
  done: Promise<void>;
  backend: string;
}

interface ChartPreviewAsset {
  continueKey: string;
  rendered: RenderResult;
}

interface RenderedPreviewSample {
  continueKey: string;
  rendered: RenderResult;
}

interface FallbackPreviewIdentity {
  continueKey: string;
  startSeconds: number;
}

interface FallbackSignaturePayload {
  sourceFormat: string;
  baseBPM: number;
  tempoPoints: Array<[beat: number, bpm: number, seconds: number]>;
  stopPoints: Array<[beat: number, seconds: number]>;
  midiFile?: string;
  triggers: Array<
    [
      seconds: number,
      beat: number,
      sampleKey: string,
      samplePath: string,
      sampleOffsetSeconds: number,
      sampleDurationSeconds?: number,
      sampleSliceId?: string,
      /** An LRX note's own gain, balance, rate and ramps; absent for every other trigger. */
      voice?: string,
    ]
  >;
}

export interface PreviewFocusTarget {
  filePath?: string;
  previewContinueKey?: string;
}

export interface ChartPreviewAudioOptions {
  volume?: number;
  bgmVolume?: number;
  playVolume?: number;
  settleDelayMs?: number;
}

export interface ChartPreviewController {
  focus: (target: PreviewFocusTarget) => void;
  getActiveBackend: () => string | undefined;
  getRenderingFilePath: () => string | undefined;
  dispose: () => Promise<void>;
}

const PREVIEW_CHUNK_FRAMES = 256;
const PREVIEW_SILENCE_THRESHOLD = 0.0001;
const PREVIEW_STOP_TIMEOUT_MS = 180;
const PREVIEW_BACKPRESSURE_TIMEOUT_MS = 800;
const PREVIEW_CACHE_LIMIT = 8;
const PREVIEW_FOCUS_SETTLE_DELAY_MS = 120;

export function createChartPreviewController(options: ChartPreviewAudioOptions = {}): ChartPreviewController {
  const previewCache = new Map<string, ChartPreviewAsset | null>();
  const settleDelayMs = normalizePreviewSettleDelay(options.settleDelayMs);
  let focusedFilePath: string | undefined;
  let focusedPreviewContinueKey: string | undefined;
  let sequence = 0;
  let disposed = false;
  let activeRenderAbortController: AbortController | undefined;
  let activeRenderFilePath: string | undefined;
  let activePlayback: PreviewPlaybackHandle | undefined;
  let activePreviewKey: string | undefined;
  let activeBackend: string | undefined;
  let pendingFocusTimer: NodeJS.Timeout | undefined;

  const stopPlaybackSafely = async (playback: PreviewPlaybackHandle): Promise<void> => {
    playback.stop();
    await Promise.race([playback.done.catch(() => undefined), delay(PREVIEW_STOP_TIMEOUT_MS)]);
  };

  const stopActivePlayback = async (): Promise<void> => {
    if (!activePlayback) {
      return;
    }
    const playback = activePlayback;
    activePlayback = undefined;
    activePreviewKey = undefined;
    activeBackend = undefined;
    await stopPlaybackSafely(playback);
  };

  const isStale = (currentSequence: number): boolean => disposed || currentSequence !== sequence;

  const clearActiveRender = (abort = false): void => {
    if (abort) {
      activeRenderAbortController?.abort();
    }
    activeRenderAbortController = undefined;
    activeRenderFilePath = undefined;
  };

  const clearPendingFocusTimer = (): void => {
    if (!pendingFocusTimer) {
      return;
    }
    clearTimeout(pendingFocusTimer);
    pendingFocusTimer = undefined;
  };

  const cachePreview = (filePath: string, preview: ChartPreviewAsset | null): void => {
    previewCache.set(filePath, preview);
    while (previewCache.size > PREVIEW_CACHE_LIMIT) {
      const oldest = previewCache.keys().next().value as string | undefined;
      if (!oldest) {
        break;
      }
      previewCache.delete(oldest);
    }
  };

  const loadPreview = async (
    filePath: string,
    currentSequence: number,
  ): Promise<ChartPreviewAsset | null | undefined> => {
    const cachedPreview = previewCache.get(filePath);
    if (cachedPreview !== undefined) {
      return cachedPreview;
    }

    const renderAbortController = new AbortController();
    activeRenderAbortController = renderAbortController;
    activeRenderFilePath = filePath;
    let preview: ChartPreviewAsset | null;
    try {
      preview = (await renderChartPreview(filePath, renderAbortController.signal, options)) ?? null;
    } catch (error) {
      if (isAbortError(error)) {
        return undefined;
      }
      preview = null;
    } finally {
      if (activeRenderAbortController === renderAbortController) {
        clearActiveRender();
      }
    }

    if (isStale(currentSequence)) {
      return undefined;
    }

    cachePreview(filePath, preview);
    return preview;
  };

  const scheduleFocusedPreview = (
    filePath: string,
    expectedPreviewKey: string | undefined,
    currentSequence: number,
  ): void => {
    if (settleDelayMs <= 0) {
      void processFocusedPreview(filePath, expectedPreviewKey, currentSequence);
      return;
    }
    pendingFocusTimer = setTimeout(() => {
      pendingFocusTimer = undefined;
      void processFocusedPreview(filePath, expectedPreviewKey, currentSequence);
    }, settleDelayMs);
  };

  const processFocusedPreview = async (
    filePath: string,
    expectedPreviewKey: string | undefined,
    currentSequence: number,
  ): Promise<void> => {
    if (isStale(currentSequence)) {
      return;
    }
    if (expectedPreviewKey && activePlayback && activePreviewKey === expectedPreviewKey) {
      return;
    }
    if (activePlayback && (!expectedPreviewKey || activePreviewKey !== expectedPreviewKey)) {
      await stopActivePlayback();
      if (isStale(currentSequence)) {
        return;
      }
    }

    const preview = await loadPreview(filePath, currentSequence);
    if (preview === undefined || isStale(currentSequence)) {
      return;
    }

    if (!preview) {
      await stopActivePlayback();
      return;
    }
    if (expectedPreviewKey && activePlayback && activePreviewKey === expectedPreviewKey) {
      return;
    }

    if (activePlayback && activePreviewKey === preview.continueKey) {
      return;
    }

    const playback = await startPreviewPlayback(preview.rendered);
    if (!playback) {
      return;
    }
    if (isStale(currentSequence)) {
      await stopPlaybackSafely(playback);
      return;
    }
    activePlayback = playback;
    activePreviewKey = preview.continueKey;
    activeBackend = playback.backend;
    void playback.done.finally(() => {
      if (activePlayback === playback) {
        activePlayback = undefined;
        activePreviewKey = undefined;
        activeBackend = undefined;
      }
    });
  };

  return {
    focus: (target: PreviewFocusTarget): void => {
      const filePath = target.filePath;
      const expectedPreviewKey = target.previewContinueKey;
      if (disposed || (focusedFilePath === filePath && focusedPreviewContinueKey === expectedPreviewKey)) {
        return;
      }
      clearPendingFocusTimer();
      clearActiveRender(true);
      focusedFilePath = filePath;
      focusedPreviewContinueKey = expectedPreviewKey;
      sequence += 1;
      const currentSequence = sequence;
      if (!filePath) {
        void stopActivePlayback();
        return;
      }
      scheduleFocusedPreview(filePath, expectedPreviewKey, currentSequence);
    },
    getActiveBackend: (): string | undefined => activeBackend,
    getRenderingFilePath: (): string | undefined => activeRenderFilePath,
    dispose: async (): Promise<void> => {
      if (disposed) {
        return;
      }
      disposed = true;
      sequence += 1;
      clearPendingFocusTimer();
      clearActiveRender(true);
      focusedFilePath = undefined;
      focusedPreviewContinueKey = undefined;
      previewCache.clear();
      await stopActivePlayback();
    },
  };
}

export async function resolvePreviewContinueKeyFromChart(
  chart: BeMusicJSON,
  chartPath: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  throwIfAborted(signal);
  const previewPath = chart.metadata.preview;
  if (typeof previewPath !== 'string' || previewPath.trim().length === 0) {
    return (await resolveFallbackPreviewIdentity(chart, signal))?.continueKey;
  }
  const candidates = createPreviewPathCandidates(chart, previewPath);
  if (candidates.length === 0) {
    return (await resolveFallbackPreviewIdentity(chart, signal))?.continueKey;
  }
  const baseDir = dirname(chartPath);
  const resolvedCandidate = await resolveFirstExistingPath(baseDir, candidates, signal);
  if (resolvedCandidate) {
    return normalizePreviewContinueKey(resolvedCandidate);
  }
  return (await resolveFallbackPreviewIdentity(chart, signal))?.continueKey;
}

export function formatMusicSelectAudioBackendLabel(audioEnabled: boolean, active: string | undefined): string {
  if (!audioEnabled) {
    return 'disabled';
  }
  if (active) {
    return active;
  }
  return '-';
}

async function renderChartPreview(
  filePath: string,
  signal?: AbortSignal,
  options?: ChartPreviewAudioOptions,
): Promise<ChartPreviewAsset | undefined> {
  throwIfAborted(signal);
  const chart = await parseChartFile(filePath, { signal });
  throwIfAborted(signal);
  const resolved = resolveBMSControlFlow(chart, { random: () => 0 });
  const chartWAVGain = volWAVToLinearGain(resolved.bms.volWAV);
  const gains = resolvePreviewAudioGains(options);
  const previewPath = resolved.metadata.preview;
  if (typeof previewPath === 'string' && previewPath.trim().length > 0) {
    const previewSample = await renderPreviewSampleFile(resolved, filePath, previewPath, chartWAVGain, gains, signal);
    if (previewSample) {
      return {
        continueKey: previewSample.continueKey,
        rendered: trimPreviewLeadingSilence(previewSample.rendered),
      };
    }
  }
  const fallbackPreview = await renderFallbackChartPreview(resolved, filePath, gains, signal);
  if (!fallbackPreview) {
    return undefined;
  }
  return {
    continueKey: fallbackPreview.continueKey,
    rendered: trimPreviewLeadingSilence(fallbackPreview.rendered),
  };
}

async function renderPreviewSampleFile(
  chart: BeMusicJSON,
  chartPath: string,
  previewPath: string,
  gain: number,
  gains: PreviewAudioGains,
  signal?: AbortSignal,
): Promise<RenderedPreviewSample | undefined> {
  const candidates = createPreviewPathCandidates(chart, previewPath);
  const baseDir = dirname(chartPath);
  for (const candidate of candidates) {
    throwIfAborted(signal);
    let fellBack = false;
    let loadedPreviewPath: string | undefined;
    const sampleJSON = createEmptyJSON();
    sampleJSON.metadata.bpm = chart.metadata.bpm;
    sampleJSON.resources.wav['01'] = candidate;
    sampleJSON.events = [{ measure: 0, channel: '01', position: [0, 1], value: '01' }];

    const rendered = await renderJSON(sampleJSON, {
      baseDir,
      tailSeconds: 0,
      gain: gain * gains.effectiveBGM,
      fallbackToneSeconds: 0.05,
      signal,
      onSampleLoadProgress: (progress) => {
        if (
          progress.stage === 'reading' &&
          typeof progress.resolvedPath === 'string' &&
          progress.resolvedPath.length > 0
        ) {
          loadedPreviewPath = progress.resolvedPath;
        }
        if (progress.stage === 'fallback') {
          fellBack = true;
        }
      },
    });
    if (!fellBack) {
      const resolvedCandidatePath = loadedPreviewPath ?? resolvePreviewCandidatePath(baseDir, candidate);
      return {
        rendered,
        continueKey: normalizePreviewContinueKey(resolvedCandidatePath),
      };
    }
  }
  return undefined;
}

async function renderFallbackChartPreview(
  chart: BeMusicJSON,
  chartPath: string,
  gains: PreviewAudioGains,
  signal?: AbortSignal,
): Promise<RenderedPreviewSample | undefined> {
  const fallbackIdentity = await resolveFallbackPreviewIdentity(chart, signal);
  if (!fallbackIdentity) {
    return undefined;
  }
  const rendered = await renderJSON(chart, {
    baseDir: dirname(chartPath),
    tailSeconds: 0,
    startSeconds: fallbackIdentity.startSeconds,
    gain: gains.master,
    fallbackToneSeconds: 0.05,
    resolveTriggerGain: (trigger) => (playsAtKeysoundVolume(trigger.channel, trigger.event) ? gains.play : gains.bgm),
    signal,
  });
  return {
    continueKey: fallbackIdentity.continueKey,
    rendered,
  };
}

function resolvePreviewCandidatePath(baseDir: string, candidate: string): string {
  if (isAbsolute(candidate)) {
    return candidate;
  }
  return resolve(baseDir, candidate);
}

function normalizePreviewContinueKey(value: string): string {
  return value.replaceAll('\\', '/');
}

interface PreviewAudioGains {
  master: number;
  bgm: number;
  play: number;
  effectiveBGM: number;
}

function resolvePreviewAudioGains(options: ChartPreviewAudioOptions | undefined): PreviewAudioGains {
  const master = normalizePreviewVolume(options?.volume);
  const bgm = normalizePreviewVolume(options?.bgmVolume);
  const play = normalizePreviewVolume(options?.playVolume);
  return {
    master,
    bgm,
    play,
    effectiveBGM: master * bgm,
  };
}

function normalizePreviewVolume(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }
  return Math.max(0, value);
}

function normalizePreviewSettleDelay(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return PREVIEW_FOCUS_SETTLE_DELAY_MS;
  }
  return Math.max(0, Math.floor(value));
}

async function resolveFallbackPreviewIdentity(
  chart: BeMusicJSON,
  signal?: AbortSignal,
): Promise<FallbackPreviewIdentity | undefined> {
  throwIfAborted(signal);
  const resolved = resolveChart(chart);
  const resolver = resolved.timing;
  const triggers = listAutoPlaySounds(resolved);
  const midiFile = resolveChartMIDIFile(chart);
  if (triggers.length === 0 && midiFile === undefined) {
    return undefined;
  }

  // The chart's `#MIDIFILE` starts with the chart, before any object.
  const firstTriggerSeconds =
    midiFile !== undefined
      ? 0
      : Math.max(
          0,
          triggers.reduce((minimum, trigger) => Math.min(minimum, trigger.seconds), Number.POSITIVE_INFINITY),
        );
  if (!Number.isFinite(firstTriggerSeconds)) {
    return undefined;
  }
  const payload: FallbackSignaturePayload = {
    sourceFormat: chart.sourceFormat,
    baseBPM: chart.metadata.bpm,
    tempoPoints: resolver.tempoPoints.map((point) => [point.beat, point.bpm, point.seconds]),
    stopPoints: resolver.stopPoints.map((point) => [point.beat, point.seconds]),
    ...(midiFile !== undefined ? { midiFile: midiFile.path } : {}),
    triggers: triggers.map((trigger) => [
      trigger.seconds,
      trigger.beat,
      trigger.sampleKey,
      trigger.samplePath ?? '',
      trigger.sampleOffsetSeconds,
      trigger.sampleDurationSeconds,
      trigger.sampleSliceId,
      encodeTriggerVoice(trigger),
    ]),
  };
  const continueKey = computeFallbackContinueKey(payload);

  return {
    continueKey,
    startSeconds: firstTriggerSeconds,
  };
}

/** A trigger's own playback values (an LRX note's), or `undefined` so other charts keep their signature. */
function encodeTriggerVoice(trigger: TimedSampleTrigger): string | undefined {
  const values = [
    trigger.sampleGain,
    trigger.samplePan,
    trigger.samplePlaybackRate,
    trigger.sampleAttackSeconds,
    trigger.sampleReleaseSeconds,
  ];
  return values.every((value) => value === undefined) ? undefined : values.map((value) => value ?? '-').join('/');
}

function computeFallbackContinueKey(payload: FallbackSignaturePayload): string {
  const encodeSignatureNumber = (value: number | undefined): string => {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return '-';
    }
    return `${Math.round(value * 1_000_000)}`;
  };
  const normalizePath = (value: string | undefined): string => (value ?? '').replaceAll('\\', '/');
  const fnv1a64Hex = (value: string, seed: bigint): string => {
    let hash = seed;
    const prime = 0x100000001b3n;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= BigInt(value.charCodeAt(index));
      hash = BigInt.asUintN(64, hash * prime);
    }
    return hash.toString(16).padStart(16, '0');
  };

  const lines: string[] = [];
  lines.push('fallback-preview-signature-v0');
  lines.push(`source:${payload.sourceFormat}`);
  lines.push(`baseBPM:${encodeSignatureNumber(payload.baseBPM)}`);
  for (const [beat, bpm, seconds] of payload.tempoPoints) {
    lines.push(`tempo:${encodeSignatureNumber(beat)}:${encodeSignatureNumber(bpm)}:${encodeSignatureNumber(seconds)}`);
  }
  for (const [beat, seconds] of payload.stopPoints) {
    lines.push(`stop:${encodeSignatureNumber(beat)}:${encodeSignatureNumber(seconds)}`);
  }
  if (payload.midiFile !== undefined) lines.push(`midi:${normalizePath(payload.midiFile)}`);
  const normalizedTriggers = payload.triggers
    .map(
      ([seconds, beat, sampleKey, samplePath, sampleOffsetSeconds, sampleDurationSeconds, sampleSliceId, voice]) =>
        `trigger:${encodeSignatureNumber(seconds)}:${encodeSignatureNumber(beat)}:${sampleKey}:${normalizePath(samplePath)}:${encodeSignatureNumber(sampleOffsetSeconds)}:${encodeSignatureNumber(sampleDurationSeconds)}:${sampleSliceId ?? ''}${voice === undefined ? '' : `:${voice}`}`,
    )
    .sort();
  for (const line of normalizedTriggers) {
    lines.push(line);
  }
  const serialized = `${lines.join('\n')}\n`;
  const primary = fnv1a64Hex(serialized, 0xcbf29ce484222325n);
  const secondary = fnv1a64Hex(serialized, 0xaf63dc4c8601ec8cn);
  return `fallback:${`${primary}${secondary}`.slice(0, 24)}`;
}

function createPreviewPathCandidates(chart: BeMusicJSON, previewPath: string): string[] {
  const normalizedPreview = previewPath.trim();
  if (normalizedPreview.length === 0) {
    return [];
  }

  const normalizedPathWAV = typeof chart.bms.pathWAV === 'string' ? chart.bms.pathWAV.trim() : '';
  const candidates = new Set<string>([normalizedPreview]);
  if (!isAbsolute(normalizedPreview) && normalizedPathWAV.length > 0) {
    const joined = `${normalizedPathWAV.replace(/[\\/]+$/, '')}/${normalizedPreview.replace(/^[\\/]+/, '')}`;
    candidates.add(joined);
  }
  return [...candidates];
}

function trimPreviewLeadingSilence(rendered: RenderResult): RenderResult {
  const length = Math.min(rendered.left.length, rendered.right.length);
  let start = 0;
  while (start < length) {
    const left = Math.abs(rendered.left[start]);
    const right = Math.abs(rendered.right[start]);
    if (left > PREVIEW_SILENCE_THRESHOLD || right > PREVIEW_SILENCE_THRESHOLD) {
      break;
    }
    start += 1;
  }
  if (start <= 0 || start >= length) {
    return rendered;
  }
  const left = rendered.left.subarray(start);
  const right = rendered.right.subarray(start);
  return {
    ...rendered,
    left,
    right,
    durationSeconds: left.length / rendered.sampleRate,
  };
}

async function startPreviewPlayback(rendered: RenderResult): Promise<PreviewPlaybackHandle | undefined> {
  if (rendered.left.length === 0 || rendered.right.length === 0) {
    return undefined;
  }

  let stopRequested = false;
  let startupFailed = false;
  let playhead = 0;

  const output = await createNodeAudioSink({
    sampleRate: rendered.sampleRate,
    channels: 2,
    samplesPerFrame: PREVIEW_CHUNK_FRAMES,
    mode: 'auto',
  });

  if (!output) {
    return undefined;
  }

  output.onError(() => {
    if (playhead <= 0) {
      startupFailed = true;
    }
    stopRequested = true;
  });

  const chunk = Buffer.allocUnsafe(PREVIEW_CHUNK_FRAMES * 4);

  // Write the first chunk eagerly so that any immediate startup failure surfaces synchronously,
  // before we enter the streaming loop.
  playhead = writeLoopedPreviewPCMChunk(chunk, rendered, playhead);
  const firstWritable = output.write(chunk);
  if (!firstWritable) {
    const becameWritable = await waitPreviewWritableWithTimeout(output, () => stopRequested);
    if (!becameWritable) {
      stopRequested = true;
    }
  }

  if (startupFailed || stopRequested) {
    output.destroy();
    return undefined;
  }

  const done = (async () => {
    while (!stopRequested) {
      playhead = writeLoopedPreviewPCMChunk(chunk, rendered, playhead);

      const writable = output.write(chunk);
      if (!writable) {
        const becameWritable = await waitPreviewWritableWithTimeout(output, () => stopRequested);
        if (!becameWritable) {
          stopRequested = true;
          break;
        }
      }
    }

    output.destroy();
  })().catch(() => undefined);

  return {
    stop: () => {
      stopRequested = true;
      output.destroy();
    },
    done,
    backend: output.label,
  };
}

async function waitPreviewWritableWithTimeout(
  output: { waitWritable: (shouldStop: () => boolean) => Promise<void> },
  shouldStop: () => boolean,
): Promise<boolean> {
  if (shouldStop()) {
    return false;
  }

  const waitWritableTask = output
    .waitWritable(shouldStop)
    .then(() => true)
    .catch(() => false);
  const timeoutTask = delay(PREVIEW_BACKPRESSURE_TIMEOUT_MS).then(() => false);
  const writable = await Promise.race([waitWritableTask, timeoutTask]);
  return writable && !shouldStop();
}

function writeLoopedPreviewPCMChunk(chunk: Buffer, rendered: RenderResult, startFrame: number): number {
  const totalFrames = Math.max(1, Math.min(rendered.left.length, rendered.right.length));
  let source = startFrame;
  if (source >= totalFrames) {
    source %= totalFrames;
  }
  const firstChunkFrames = Math.min(PREVIEW_CHUNK_FRAMES, totalFrames - source);
  writeStereoPCM16LE(chunk, 0, rendered.left, rendered.right, source, firstChunkFrames);
  source += firstChunkFrames;
  if (source >= totalFrames) {
    source = 0;
  }
  const remainingFrames = PREVIEW_CHUNK_FRAMES - firstChunkFrames;
  if (remainingFrames > 0) {
    writeStereoPCM16LE(chunk, firstChunkFrames * 4, rendered.left, rendered.right, 0, remainingFrames);
    source = remainingFrames % totalFrames;
  }
  return source;
}
