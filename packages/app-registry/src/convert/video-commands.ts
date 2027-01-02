/**
 * The commands the video Container runs (`video-container.ts`), as argument arrays. A video takes minutes to convert,
 * longer than one call may wait, so FFmpeg runs detached and writes its exit code to a file when it ends; the Durable
 * Object looks for that file. Everything of one conversion lives in one directory named by the recipe and the
 * source's SHA-256, so a call after a restart of the job finds the conversion it started.
 */

import { conversionArgs, PREVIEW_OGG_RECIPE, SOUND_FONT_SFE_RECIPE, type ConversionRecipe } from './recipes.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

/** How often FFmpeg writes its progress, so the file stays small over a long conversion. */
const VIDEO_PROGRESS_PERIOD_SECONDS = 2;

export interface VideoWorkPaths {
  directory: string;
  input: string;
  output: string;
  /** Exists once FFmpeg was started: before that the input may be half written. */
  started: string;
  /** Holds FFmpeg's exit code once it has ended. */
  exit: string;
  /** FFmpeg's standard error. */
  log: string;
  /** What FFmpeg reports as it goes (`-progress`): the time it has written so far, among others. */
  progress: string;
  /** The source's duration as FFmpeg printed it (`HH:MM:SS.ss`); empty when it could not tell. */
  duration: string;
  /** The sounds a trimmed SoundFont keeps playing, a `.bmd` sound definition a line. */
  keep: string;
  /** Where the preview command unpacks the chart and its sounds. */
  work: string;
}

/**
 * The files of one conversion, named by the source's SHA-256 or by the conversion key that stands for it
 * (`VideoConversionRequest.conversionKey`). Refuses a hash or an extension that is not one, as they become path
 * segments.
 */
export function videoWorkPaths(
  recipe: ConversionRecipe,
  conversionKey: string,
  inputExtension: string,
): VideoWorkPaths {
  if (!SHA256.test(conversionKey)) throw new Error('The source hash is not valid.');
  if (!SAFE_EXTENSION.test(inputExtension)) throw new Error('The input extension is not valid.');
  const directory = `/tmp/video-${recipe.recipeId}-${conversionKey}`;
  return {
    directory,
    input: `${directory}/in.${inputExtension}`,
    output: `${directory}/out.${recipe.outputExtension}`,
    started: `${directory}/started`,
    exit: `${directory}/exit`,
    log: `${directory}/log`,
    progress: `${directory}/progress`,
    duration: `${directory}/duration`,
    keep: `${directory}/keep.txt`,
    work: `${directory}/work`,
  };
}

/** The files of one measurement: a directory of its own, apart from any conversion of the same source. */
export function videoProbePaths(
  sourceSha256: string,
  inputExtension: string,
): Pick<VideoWorkPaths, 'directory' | 'input'> {
  if (!SHA256.test(sourceSha256)) throw new Error('The source hash is not valid.');
  if (!SAFE_EXTENSION.test(inputExtension)) throw new Error('The input extension is not valid.');
  const directory = `/tmp/video-probe-${sourceSha256}`;
  return { directory, input: `${directory}/in.${inputExtension}` };
}

/**
 * Prints the first video stream FFmpeg finds as it opens the input (the image has no `ffprobe`), or nothing. FFmpeg
 * exits with an error when given no output, so its exit code is ignored; it stops after 30 seconds.
 */
export function videoProbeCommand(paths: Pick<VideoWorkPaths, 'input'>): string[] {
  const script =
    'timeout 30 ffmpeg -hide_banner -nostdin -protocol_whitelist file -i "$1" 2>&1 | grep -m 1 "Stream #.*Video:"; true';
  return ['sh', '-c', script, 'sh', paths.input];
}

/** The frame size in what `videoProbeCommand` printed: the first `<width>x<height>` after `Video:`. */
export function parseVideoSize(text: string): { width: number; height: number } | undefined {
  const at = text.indexOf('Video:');
  if (at < 0) return undefined;
  const stream = text.slice(at);
  const match = /[ ,](\d{1,5})x(\d{1,5})(?=[ ,\n]|$)/.exec(stream);
  if (match === null) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : undefined;
}

/** Writes standard input to the conversion's input file, in a directory made for it. */
export function videoReceiveCommand(paths: Pick<VideoWorkPaths, 'directory' | 'input'>): string[] {
  return ['sh', '-c', 'mkdir -p "$1" && cat > "$2"', 'sh', paths.directory, paths.input];
}

/** Writes standard input to the list of sounds a trimmed SoundFont keeps, once the input is received. */
export function soundFontKeepCommand(paths: Pick<VideoWorkPaths, 'keep'>): string[] {
  return ['sh', '-c', 'cat > "$1"', 'sh', paths.keep];
}

/**
 * Starts FFmpeg in the background and returns at once. FFmpeg is stopped after `timeoutSeconds` (`timeout` then exits
 * with 124). The exit code goes to a temporary file first, so the exit file is never read half written. The paths
 * reach the shell as arguments, never as script text.
 *
 * So that a running conversion can say how far it is, the source's duration is read first (FFmpeg prints it when it
 * opens a file, and the image has no `ffprobe`), and the conversion writes its progress to a file every few seconds.
 * Neither changes what is converted: a source without a duration is converted all the same.
 */
export function videoStartCommand(recipe: ConversionRecipe, paths: VideoWorkPaths, timeoutSeconds: number): string[] {
  const script =
    'exit_file="$1"; log_file="$2"; duration_file="$4"; input="$5"; : > "$3"; shift 5; ' +
    '( timeout 30 ffmpeg -hide_banner -nostdin -protocol_whitelist file -i "$input" 2>&1 ' +
    '| sed -n "s/.*Duration: \\([0-9:.]*\\),.*/\\1/p" | head -n 1 > "$duration_file"; ' +
    '"$@" > /dev/null 2> "$log_file"; echo $? > "$exit_file.tmp"; mv "$exit_file.tmp" "$exit_file" ) ' +
    '< /dev/null > /dev/null 2>&1 &';
  return [
    'sh',
    '-c',
    script,
    'sh',
    paths.exit,
    paths.log,
    paths.started,
    paths.duration,
    paths.input,
    'timeout',
    String(timeoutSeconds),
    'ffmpeg',
    '-progress',
    paths.progress,
    '-stats_period',
    String(VIDEO_PROGRESS_PERIOD_SECONDS),
    ...conversionArgs(recipe, paths.input, paths.output),
  ];
}

/** Where the image keeps the SoundFont command (`container/Dockerfile`). */
export const SOUND_FONT_COMMAND_PATH = '/usr/local/lib/be-music/compress-soundfont.mjs';

/**
 * Starts the SoundFont recipe in the background and returns at once, as `videoStartCommand` starts FFmpeg: Node runs
 * the bundled `container/compress-soundfont.ts`, which starts an FFmpeg process for each sample. With `trim` it keeps
 * only the sounds in the keep file (`soundFontKeepCommand`). It is stopped after `timeoutSeconds`. It writes no
 * progress, so a running font shows none.
 */
export function soundFontStartCommand(paths: VideoWorkPaths, timeoutSeconds: number, trim = false): string[] {
  return nodeStartCommand(paths, timeoutSeconds, [
    SOUND_FONT_COMMAND_PATH,
    paths.input,
    paths.output,
    String(SOUND_FONT_SFE_RECIPE.parameters['quality']),
    ...(trim ? [paths.keep] : []),
  ]);
}

/** Where the image keeps the preview command (`container/Dockerfile`). */
export const PREVIEW_COMMAND_PATH = '/usr/local/lib/be-music/render-preview.mjs';

/**
 * Fails where the image does not have the preview command: an instance that still runs the image of before a
 * deployment, whose missing command must not be taken for a chart that cannot be rendered.
 */
export function previewReadyCommand(): string[] {
  return ['test', '-f', PREVIEW_COMMAND_PATH];
}

/**
 * Starts the preview recipe in the background, as `soundFontStartCommand` starts its own: Node runs the bundled
 * `container/render-preview.ts` on the chart and sounds in the input file (`previewInput`).
 */
export function previewStartCommand(paths: VideoWorkPaths, timeoutSeconds: number): string[] {
  return nodeStartCommand(paths, timeoutSeconds, [
    PREVIEW_COMMAND_PATH,
    paths.input,
    paths.output,
    String(PREVIEW_OGG_RECIPE.parameters['quality']),
    paths.work,
  ]);
}

/** Where the image keeps the chart analysis (`container/Dockerfile`). */
const ANALYZE_CHART_COMMAND_PATH = '/usr/local/lib/be-music/analyze-chart.mjs';

/**
 * Analyzes the large chart on standard input (`largeChartHeaderLine`) and prints the analysis, stopped after
 * `timeoutSeconds`: it takes seconds, so the call waits for it.
 */
export function analyzeChartCommand(timeoutSeconds: number): string[] {
  return ['timeout', String(timeoutSeconds), 'node', ANALYZE_CHART_COMMAND_PATH];
}

/** Runs Node with `args` in the background, stopped after `timeoutSeconds`, its exit code in the exit file. */
function nodeStartCommand(paths: VideoWorkPaths, timeoutSeconds: number, args: readonly string[]): string[] {
  const script =
    'exit_file="$1"; log_file="$2"; : > "$3"; shift 3; ' +
    '( "$@" > /dev/null 2> "$log_file"; echo $? > "$exit_file.tmp"; mv "$exit_file.tmp" "$exit_file" ) ' +
    '< /dev/null > /dev/null 2>&1 &';
  return [
    'sh',
    '-c',
    script,
    'sh',
    paths.exit,
    paths.log,
    paths.started,
    'timeout',
    String(timeoutSeconds),
    'node',
    ...args,
  ];
}

/**
 * The command that starts `recipe` on the files of `paths`: the SoundFont command for its recipe, trimmed with `trim`,
 * the preview command for its own, FFmpeg otherwise.
 */
export function detachedStartCommand(
  recipe: ConversionRecipe,
  paths: VideoWorkPaths,
  timeoutSeconds: number,
  trim = false,
): string[] {
  if (recipe.recipeId === SOUND_FONT_SFE_RECIPE.recipeId) return soundFontStartCommand(paths, timeoutSeconds, trim);
  if (recipe.recipeId === PREVIEW_OGG_RECIPE.recipeId) return previewStartCommand(paths, timeoutSeconds);
  return videoStartCommand(recipe, paths, timeoutSeconds);
}

/**
 * Prints where a conversion stands, one word and its values on a line:
 *
 * - `absent`: FFmpeg was not started (or the container restarted since); the input has to be sent again.
 * - `running out=<microseconds> duration=<HH:MM:SS.ss>`: FFmpeg has not ended; the time it has written so far and
 *   the source's duration, either empty when it is not known.
 * - `done <size> <sha256>`: it ended well; the output's size in bytes and its SHA-256.
 * - `failed <exit code>`: it ended with an error, or wrote nothing.
 */
export function videoStatusCommand(paths: VideoWorkPaths): string[] {
  const script =
    'if [ ! -f "$1" ]; then echo absent; ' +
    'elif [ ! -f "$2" ]; then echo "running' +
    ' out=$(tail -n 24 "$4" 2>/dev/null | sed -n "s/^out_time_us=\\([0-9][0-9]*\\)$/\\1/p" | tail -n 1)' +
    ' duration=$(cat "$5" 2>/dev/null)"; ' +
    'elif [ "$(cat "$2")" = 0 ] && [ -s "$3" ]; then echo "done $(stat -c %s "$3") $(sha256sum "$3" | cut -d" " -f1)"; ' +
    'else echo "failed $(cat "$2")"; fi';
  return ['sh', '-c', script, 'sh', paths.started, paths.exit, paths.output, paths.progress, paths.duration];
}

export type VideoStatus =
  | { state: 'absent' }
  /** `fraction` is how much of the source's duration is converted, from 0 to 1; absent when it is not known. */
  | { state: 'running'; fraction?: number }
  | { state: 'done'; size: number; sha256: string }
  | { state: 'failed'; exitCode: number };

/** Seconds of a duration as FFmpeg prints it (`HH:MM:SS.ss`); undefined for anything else. */
function durationSeconds(text: string): number | undefined {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(text);
  if (match === null) return undefined;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/** Reads what `videoStatusCommand` printed. */
export function parseVideoStatus(text: string): VideoStatus {
  const [word, first, second] = text.trim().split(/\s+/);
  if (word === 'absent') return { state: 'absent' };
  if (word === 'running') {
    const out = /\bout=(\d+)/.exec(text)?.[1];
    const duration = durationSeconds(/\bduration=(\S+)/.exec(text)?.[1] ?? '');
    if (out === undefined || duration === undefined || duration <= 0) return { state: 'running' };
    return { state: 'running', fraction: Math.min(Number(out) / 1e6 / duration, 1) };
  }
  if (word === 'done' && /^[1-9][0-9]*$/.test(first ?? '') && SHA256.test(second ?? '')) {
    return { state: 'done', size: Number(first), sha256: second! };
  }
  if (word === 'failed') return { state: 'failed', exitCode: /^[0-9]+$/.test(first ?? '') ? Number(first) : -1 };
  throw new Error(`The conversion status is not readable: ${text.slice(0, 100)}`);
}

/** The last lines of FFmpeg's standard error. */
export function videoLogCommand(paths: VideoWorkPaths): string[] {
  return ['tail', '-c', '500', paths.log];
}

/** Removes everything of the conversion, or of the measurement. */
export function videoCleanCommand(paths: Pick<VideoWorkPaths, 'directory'>): string[] {
  return ['rm', '-rf', paths.directory];
}
