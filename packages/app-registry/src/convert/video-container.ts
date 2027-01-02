import { readBlob } from '../storage/blob-read.ts';
import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { commandFailure, unknownRecipe } from './failures.ts';
import type { VideoConversion, VideoConversionRequest, VideoProbeRequest, VideoSize } from './converter.ts';
import {
  CONVERSION_RECIPES,
  MAX_PREVIEW_INPUT_BYTES,
  MAX_SOUND_FONT_INPUT_BYTES,
  MAX_VIDEO_INPUT_BYTES,
  PREVIEW_OGG_RECIPE,
  SOUND_FONT_SFE_RECIPE,
} from './recipes.ts';
import { previewInput, type PreviewInputFile } from './preview-input.ts';
import { MAX_LARGE_CHART_BYTES, type ChartAnalysis } from '../scan/analyze.ts';
import { largeChartHeaderLine, type LargeChartRequest } from '../scan/large-chart.ts';
import {
  analyzeChartCommand,
  parseVideoSize,
  parseVideoStatus,
  videoCleanCommand,
  videoLogCommand,
  videoProbeCommand,
  videoProbePaths,
  videoReceiveCommand,
  detachedStartCommand,
  previewReadyCommand,
  soundFontKeepCommand,
  videoStatusCommand,
  videoWorkPaths,
  type VideoWorkPaths,
} from './video-commands.ts';

/**
 * How long a container may sit idle before it stops. Every call about a running conversion counts as activity, and a
 * job that stopped is claimed again within its lease (10 minutes), so a conversion outlives the gap.
 */
export const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000;

/** How long FFmpeg may run on one video before it is stopped. */
export const VIDEO_CONVERSION_TIMEOUT_SECONDS = 45 * 60;

/** How long a preview may take to render before it is given up: a song takes seconds. */
export const PREVIEW_TIMEOUT_SECONDS = 10 * 60;

/** How long the analysis of a large chart may take: one of 22 MB takes seconds. */
export const CHART_ANALYSIS_TIMEOUT_SECONDS = 2 * 60;

/** Attempts at the first command while a container that was just started comes up. */
const STARTUP_ATTEMPTS = 20;

/**
 * The Durable Object that owns one video Container (the image of `container/Dockerfile` on a larger instance). Unlike
 * the keysound converter, it reads the source from R2 and writes the result there itself, as streams, so a video never
 * sits in a Worker's memory; the container still has no network and no credentials. FFmpeg runs detached
 * (`video-commands.ts`), and each `advance` call moves one conversion on.
 */
export class VideoConverterContainer extends DurableObject<Env> {
  /** The calls in flight by conversion: two jobs asking about one video share a call instead of racing its files. */
  private readonly inFlight = new Map<string, Promise<VideoConversion>>();
  /** The measurements in flight by source. */
  private readonly probes = new Map<string, Promise<VideoSize | undefined>>();

  advance(request: VideoConversionRequest): Promise<VideoConversion> {
    const key = `${request.recipeId}:${request.conversionKey ?? request.sourceSha256}`;
    let call = this.inFlight.get(key);
    if (call === undefined) {
      call = this.advanceOnce(request).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, call);
    }
    return call;
  }

  /**
   * Measures a video: streams it from R2 into a directory of its own, reads the frame size FFmpeg prints as it opens
   * it, and removes the directory. Two calls about one video share a call.
   */
  probe(request: VideoProbeRequest): Promise<VideoSize | undefined> {
    const key = request.sourceSha256;
    let call = this.probes.get(key);
    if (call === undefined) {
      call = this.probeOnce(request).finally(() => this.probes.delete(key));
      this.probes.set(key, call);
    }
    return call;
  }

  private async probeOnce(request: VideoProbeRequest): Promise<VideoSize | undefined> {
    const artifacts = this.env.ARTIFACTS;
    if (artifacts === undefined) throw new Error('Storage is not configured.');
    const paths = videoProbePaths(request.sourceSha256, request.inputExtension);
    await this.started();
    const source = await readBlob(artifacts, request.sourceKey);
    if (source === null) throw new Error(`The blob ${request.sourceSha256} is missing from the artifacts.`);
    if (source.size > MAX_VIDEO_INPUT_BYTES) {
      await source.body.cancel();
      return undefined;
    }
    try {
      await this.run(videoCleanCommand(paths), { retryWhileStarting: true });
      await this.run(videoReceiveCommand(paths), { stdin: source.body });
      return parseVideoSize(new TextDecoder().decode(await this.run(videoProbeCommand(paths))));
    } finally {
      await this.run(videoCleanCommand(paths)).catch(() => undefined);
    }
  }

  /**
   * Analyzes a chart too large for a Worker: streams it from R2 into the analysis command and returns what it printed.
   * Nothing is written in the container.
   */
  async analyzeChart(request: LargeChartRequest): Promise<ChartAnalysis> {
    const { chart, source } = request;
    const staging = source.bucket === 'staging';
    const bucket = staging ? this.env.STAGING : this.env.ARTIFACTS;
    if (bucket === undefined) throw new Error('Storage is not configured.');
    if (chart.size > MAX_LARGE_CHART_BYTES) throw new Error(`${chart.path} is too large to analyze.`);
    await this.started();
    await this.run(['true'], { retryWhileStarting: true });
    const object = staging ? await bucket.get(source.key) : await readBlob(bucket, source.key);
    if (object === null) throw new Error(`The file ${chart.path} is missing from storage.`);
    const { readable, writable } = new IdentityTransformStream();
    const send = async () => {
      const writer = writable.getWriter();
      await writer.write(largeChartHeaderLine(request));
      writer.releaseLock();
      await object.body.pipeTo(writable);
    };
    const [output] = await Promise.all([
      this.run(analyzeChartCommand(CHART_ANALYSIS_TIMEOUT_SECONDS), { stdin: readable }),
      send(),
    ]);
    return JSON.parse(new TextDecoder().decode(output)) as ChartAnalysis;
  }

  /** Checks that there is a container, and has it running. */
  private async started(): Promise<void> {
    const container = this.ctx.container;
    if (container === undefined) throw new Error('No container is attached to the video converter.');
    await this.ensureRunning(container);
  }

  /** Starts the container when it is not running. */
  protected async ensureRunning(container: Container): Promise<void> {
    if (container.running) return;
    container.start({ enableInternet: false });
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
  }

  /** The error to end on when a command failed because the container did not start; undefined to try it again. */
  protected startFailure(_error: unknown): Error | undefined {
    return undefined;
  }

  private async advanceOnce(request: VideoConversionRequest): Promise<VideoConversion> {
    const recipe = CONVERSION_RECIPES[request.recipeId];
    if (recipe === undefined) throw unknownRecipe(request.recipeId);
    const artifacts = this.env.ARTIFACTS;
    if (artifacts === undefined) throw new Error('Storage is not configured.');
    const paths = videoWorkPaths(recipe, request.conversionKey ?? request.sourceSha256, request.inputExtension);
    const notes = recipe === SOUND_FONT_SFE_RECIPE ? request.soundFontNotes : undefined;
    await this.started();
    const container = this.ctx.container!;
    const status = parseVideoStatus(
      new TextDecoder().decode(await this.run(videoStatusCommand(paths), { retryWhileStarting: true })),
    );
    if (status.state === 'running') return status;
    if (status.state === 'absent' && recipe === PREVIEW_OGG_RECIPE) {
      return this.startPreview(request.previewFiles ?? [], artifacts, paths);
    }
    if (status.state === 'absent') {
      const source = await readBlob(artifacts, request.sourceKey);
      if (source === null) throw new Error(`The blob ${request.sourceSha256} is missing from the artifacts.`);
      const limit = recipe === SOUND_FONT_SFE_RECIPE ? MAX_SOUND_FONT_INPUT_BYTES : MAX_VIDEO_INPUT_BYTES;
      if (source.size > limit) {
        await source.body.cancel();
        return { state: 'failed', reason: 'The file is too large to convert.' };
      }
      await this.run(videoCleanCommand(paths));
      await this.run(videoReceiveCommand(paths), { stdin: source.body });
      if (notes !== undefined) {
        await this.run(soundFontKeepCommand(paths), { stdin: new Response(`${notes.join('\n')}\n`).body! });
      }
      await this.run(detachedStartCommand(recipe, paths, VIDEO_CONVERSION_TIMEOUT_SECONDS, notes !== undefined));
      return { state: 'running' };
    }
    try {
      if (status.state === 'failed') {
        const log = new TextDecoder().decode(await this.run(videoLogCommand(paths)).catch(() => new ArrayBuffer(0)));
        const command = recipe === PREVIEW_OGG_RECIPE ? 'the preview' : 'ffmpeg';
        return { state: 'failed', reason: commandFailure(command, status.exitCode, log).slice(0, 600) };
      }
      const key = `${request.outputKeyPrefix}${status.sha256}`;
      if ((await artifacts.head(key)) === null) {
        const process = await container.exec(['cat', paths.output], { stdout: 'pipe', stderr: 'ignore' });
        if (process.stdout === null) throw new Error('The converted video cannot be read.');
        // R2 stores a stream only when it knows its length.
        const sized = new FixedLengthStream(status.size);
        const [, stored] = await Promise.all([
          process.stdout.pipeTo(sized.writable),
          artifacts.put(key, sized.readable, {
            sha256: status.sha256,
            httpMetadata: { contentType: recipe.mediaType },
          }),
        ]);
        if (stored === null) throw new Error('The converted video was not stored.');
      }
      return { state: 'done', sha256: status.sha256, size: status.size };
    } finally {
      await this.run(videoCleanCommand(paths)).catch(() => undefined);
    }
  }

  /** Sends a chart and its sounds to the container as one input and starts rendering its preview. */
  private async startPreview(
    files: readonly PreviewInputFile[],
    artifacts: R2Bucket,
    paths: VideoWorkPaths,
  ): Promise<VideoConversion> {
    if (files.length === 0) throw new Error('A preview needs its chart and sounds.');
    if (files.reduce((total, file) => total + file.size, 0) > MAX_PREVIEW_INPUT_BYTES) {
      return { state: 'failed', reason: 'The chart and its sounds are too large to render.' };
    }
    await this.run(previewReadyCommand());
    await this.run(videoCleanCommand(paths));
    const { readable, writable } = new IdentityTransformStream();
    // The first to fail fails both: a file that cannot be read must not leave a shorter input behind.
    await Promise.all([
      previewInput(files, (key) => readBlob(artifacts, key)).pipeTo(writable),
      this.run(videoReceiveCommand(paths), { stdin: readable }),
    ]);
    await this.run(detachedStartCommand(PREVIEW_OGG_RECIPE, paths, PREVIEW_TIMEOUT_SECONDS));
    return { state: 'running' };
  }

  /** Runs a command to its end and returns its standard output; a non-zero exit is an error with its stderr. */
  private async run(
    command: string[],
    options: { stdin?: ReadableStream; retryWhileStarting?: boolean } = {},
  ): Promise<ArrayBuffer> {
    const container = this.ctx.container!;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const process = await container.exec(command, {
          stdout: 'pipe',
          stderr: 'pipe',
          ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
        });
        const result = await process.output();
        if (result.exitCode !== 0) {
          const stderr = new TextDecoder().decode(result.stderr).slice(0, 500);
          throw new Error(commandFailure(command[0]!, result.exitCode, stderr));
        }
        return result.stdout;
      } catch (error) {
        if (!options.retryWhileStarting) throw error;
        const failure = this.startFailure(error);
        if (failure !== undefined) throw failure;
        if (attempt >= STARTUP_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }
}
