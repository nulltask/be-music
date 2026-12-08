/**
 * The commands the video Container runs (`video-container.ts`), as argument arrays. A video takes minutes to convert,
 * longer than one call may wait, so FFmpeg runs detached and writes its exit code to a file when it ends; the Durable
 * Object looks for that file. Everything of one conversion lives in one directory named by the recipe and the
 * source's SHA-256, so a call after a restart of the job finds the conversion it started.
 */

import { conversionArgs, type ConversionRecipe } from './recipes.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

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
}

/** The files of one conversion. Refuses a hash or an extension that is not one, as they become path segments. */
export function videoWorkPaths(recipe: ConversionRecipe, sourceSha256: string, inputExtension: string): VideoWorkPaths {
  if (!SHA256.test(sourceSha256)) throw new Error('The source hash is not valid.');
  if (!SAFE_EXTENSION.test(inputExtension)) throw new Error('The input extension is not valid.');
  const directory = `/tmp/video-${recipe.recipeId}-${sourceSha256}`;
  return {
    directory,
    input: `${directory}/in.${inputExtension}`,
    output: `${directory}/out.${recipe.outputExtension}`,
    started: `${directory}/started`,
    exit: `${directory}/exit`,
    log: `${directory}/log`,
  };
}

/** Writes standard input to the conversion's input file, in a directory made for it. */
export function videoReceiveCommand(paths: VideoWorkPaths): string[] {
  return ['sh', '-c', 'mkdir -p "$1" && cat > "$2"', 'sh', paths.directory, paths.input];
}

/**
 * Starts FFmpeg in the background and returns at once. FFmpeg is stopped after `timeoutSeconds` (`timeout` then exits
 * with 124). The exit code goes to a temporary file first, so the exit file is never read half written. The paths
 * reach the shell as arguments, never as script text.
 */
export function videoStartCommand(recipe: ConversionRecipe, paths: VideoWorkPaths, timeoutSeconds: number): string[] {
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
    'ffmpeg',
    ...conversionArgs(recipe, paths.input, paths.output),
  ];
}

/**
 * Prints where a conversion stands, one word and its values on a line:
 *
 * - `absent`: FFmpeg was not started (or the container restarted since); the input has to be sent again.
 * - `running`: FFmpeg has not ended.
 * - `done <size> <sha256>`: it ended well; the output's size in bytes and its SHA-256.
 * - `failed <exit code>`: it ended with an error, or wrote nothing.
 */
export function videoStatusCommand(paths: VideoWorkPaths): string[] {
  const script =
    'if [ ! -f "$1" ]; then echo absent; ' +
    'elif [ ! -f "$2" ]; then echo running; ' +
    'elif [ "$(cat "$2")" = 0 ] && [ -s "$3" ]; then echo "done $(stat -c %s "$3") $(sha256sum "$3" | cut -d" " -f1)"; ' +
    'else echo "failed $(cat "$2")"; fi';
  return ['sh', '-c', script, 'sh', paths.started, paths.exit, paths.output];
}

export type VideoStatus =
  | { state: 'absent' }
  | { state: 'running' }
  | { state: 'done'; size: number; sha256: string }
  | { state: 'failed'; exitCode: number };

/** Reads what `videoStatusCommand` printed. */
export function parseVideoStatus(text: string): VideoStatus {
  const [word, first, second] = text.trim().split(/\s+/);
  if (word === 'absent' || word === 'running') return { state: word };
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

/** Removes everything of the conversion. */
export function videoCleanCommand(paths: VideoWorkPaths): string[] {
  return ['rm', '-rf', paths.directory];
}
