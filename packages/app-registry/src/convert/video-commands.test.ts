import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SOUND_FONT } from '@be-music/audio-synth';
import { describe, expect, test } from 'vite-plus/test';
import { conversionArgs, PREVIEW_OGG_RECIPE, SOUND_FONT_SFE_RECIPE, WEB_VP9_RECIPE } from './recipes.ts';
import {
  detachedStartCommand,
  parseVideoSize,
  PREVIEW_COMMAND_PATH,
  previewReadyCommand,
  previewStartCommand,
  SOUND_FONT_COMMAND_PATH,
  soundFontKeepCommand,
  soundFontStartCommand,
  parseVideoStatus,
  videoCleanCommand,
  videoLogCommand,
  videoReceiveCommand,
  videoStartCommand,
  videoStatusCommand,
  videoProbeCommand,
  videoProbePaths,
  videoWorkPaths,
} from './video-commands.ts';

const sha = 'ab'.repeat(32);

describe('videoWorkPaths', () => {
  test('names one directory by recipe and source, so a later call finds the same conversion', () => {
    const paths = videoWorkPaths(WEB_VP9_RECIPE, sha, 'mpg');
    expect(paths).toEqual({
      directory: `/tmp/video-web-vp9-1-${sha}`,
      input: `/tmp/video-web-vp9-1-${sha}/in.mpg`,
      output: `/tmp/video-web-vp9-1-${sha}/out.webm`,
      started: `/tmp/video-web-vp9-1-${sha}/started`,
      exit: `/tmp/video-web-vp9-1-${sha}/exit`,
      log: `/tmp/video-web-vp9-1-${sha}/log`,
      progress: `/tmp/video-web-vp9-1-${sha}/progress`,
      duration: `/tmp/video-web-vp9-1-${sha}/duration`,
      keep: `/tmp/video-web-vp9-1-${sha}/keep.txt`,
      work: `/tmp/video-web-vp9-1-${sha}/work`,
    });
    expect(videoWorkPaths(WEB_VP9_RECIPE, sha, 'wmv')).toMatchObject({ directory: paths.directory });
  });

  test('refuses what is not a hash or an extension, as both become path segments', () => {
    expect(() => videoWorkPaths(WEB_VP9_RECIPE, '../etc', 'mpg')).toThrow('hash');
    expect(() => videoWorkPaths(WEB_VP9_RECIPE, sha.toUpperCase(), 'mpg')).toThrow('hash');
    expect(() => videoWorkPaths(WEB_VP9_RECIPE, sha, 'm/pg')).toThrow('extension');
    expect(() => videoWorkPaths(WEB_VP9_RECIPE, sha, '')).toThrow('extension');
  });
});

describe('the video commands', () => {
  const paths = videoWorkPaths(WEB_VP9_RECIPE, sha, 'mpg');

  test('pass every path as an argument, never as script text', () => {
    const commands = [
      videoReceiveCommand(paths),
      videoStartCommand(WEB_VP9_RECIPE, paths, 60),
      videoStatusCommand(paths),
    ];
    for (const command of commands) {
      expect(command.slice(0, 2)).toEqual(['sh', '-c']);
      expect(command[2]).not.toContain('/tmp/');
      expect(command[2]).not.toContain(sha);
    }
    expect(videoReceiveCommand(paths).slice(3)).toEqual(['sh', paths.directory, paths.input]);
    expect(videoStatusCommand(paths).slice(3)).toEqual([
      'sh',
      paths.started,
      paths.exit,
      paths.output,
      paths.progress,
      paths.duration,
    ]);
  });

  test('start FFmpeg with the recipe arguments under a time limit, in the background', () => {
    const command = videoStartCommand(WEB_VP9_RECIPE, paths, 2700);
    expect(command.slice(3)).toEqual([
      'sh',
      paths.exit,
      paths.log,
      paths.started,
      paths.duration,
      paths.input,
      'timeout',
      '2700',
      'ffmpeg',
      '-progress',
      paths.progress,
      '-stats_period',
      '2',
      ...conversionArgs(WEB_VP9_RECIPE, paths.input, paths.output),
    ]);
    expect(command[2]).toMatch(/&$/);
    // The source's duration is read before the conversion, for the progress of a running one.
    expect(command[2]).toContain('Duration: ');
  });

  test('read the log and remove the directory without a shell', () => {
    expect(videoLogCommand(paths)).toEqual(['tail', '-c', '500', paths.log]);
    expect(videoCleanCommand(paths)).toEqual(['rm', '-rf', paths.directory]);
  });
});

describe('the SoundFont command', () => {
  const paths = videoWorkPaths(SOUND_FONT_SFE_RECIPE, sha, 'sf2');

  test("runs the bundled command in Node at the default font's quality, under a time limit, in the background", () => {
    const command = soundFontStartCommand(paths, 2700);
    expect(command.slice(0, 2)).toEqual(['sh', '-c']);
    expect(command[2]).not.toContain('/tmp/');
    expect(command[2]).toMatch(/&$/);
    expect(command.slice(3)).toEqual([
      'sh',
      paths.exit,
      paths.log,
      paths.started,
      'timeout',
      '2700',
      'node',
      SOUND_FONT_COMMAND_PATH,
      paths.input,
      paths.output,
      String(DEFAULT_SOUND_FONT.vorbisQuality),
    ]);
    expect(paths.output.endsWith('/out.sfe')).toBe(true);
  });

  test('passes the keep file to trim the font', () => {
    expect(soundFontStartCommand(paths, 2700, true).slice(-2)).toEqual([
      String(DEFAULT_SOUND_FONT.vorbisQuality),
      paths.keep,
    ]);
    expect(soundFontKeepCommand(paths)).toEqual(['sh', '-c', 'cat > "$1"', 'sh', paths.keep]);
  });

  test('is the command the SoundFont recipe starts with, and FFmpeg the video one', () => {
    expect(detachedStartCommand(SOUND_FONT_SFE_RECIPE, paths, 60)).toEqual(soundFontStartCommand(paths, 60));
    expect(detachedStartCommand(SOUND_FONT_SFE_RECIPE, paths, 60, true)).toEqual(
      soundFontStartCommand(paths, 60, true),
    );
    const video = videoWorkPaths(WEB_VP9_RECIPE, sha, 'mpg');
    expect(detachedStartCommand(WEB_VP9_RECIPE, video, 60)).toEqual(videoStartCommand(WEB_VP9_RECIPE, video, 60));
  });

  test.skipIf(process.platform === 'win32')('leaves an exit code the status command reads as done', () => {
    const directory = mkdtempSync(join(tmpdir(), 'soundfont-command-'));
    try {
      const local = {
        ...paths,
        exit: join(directory, 'exit'),
        log: join(directory, 'log'),
        started: join(directory, 'started'),
      };
      // `echo` stands in for `timeout`, so the script's own bookkeeping runs without Node or FFmpeg.
      const command = soundFontStartCommand(local, 1).map((part) => (part === 'timeout' ? 'echo' : part));
      expect(spawnSync(command[0]!, command.slice(1)).status).toBe(0);
      for (let wait = 0; wait < 200 && spawnSync('test', ['-f', local.exit]).status !== 0; wait += 1) {
        spawnSync('sleep', ['0.01']);
      }
      expect(readFileSync(local.exit, 'utf8').trim()).toBe('0');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('the preview command', () => {
  const paths = videoWorkPaths(PREVIEW_OGG_RECIPE, sha, 'bms');

  test('runs the bundled command in Node on the input file, under a time limit, in the background', () => {
    const command = previewStartCommand(paths, 600);
    expect(command.slice(0, 2)).toEqual(['sh', '-c']);
    expect(command[2]).not.toContain('/tmp/');
    expect(command[2]).toMatch(/&$/);
    expect(command.slice(3)).toEqual([
      'sh',
      paths.exit,
      paths.log,
      paths.started,
      'timeout',
      '600',
      'node',
      PREVIEW_COMMAND_PATH,
      paths.input,
      paths.output,
      '4',
      paths.work,
    ]);
    expect(paths.output.endsWith('/out.ogg')).toBe(true);
    expect(detachedStartCommand(PREVIEW_OGG_RECIPE, paths, 600)).toEqual(command);
  });

  test('is looked for before it is started, so an older image is not taken for a chart that fails', () => {
    expect(previewReadyCommand()).toEqual(['test', '-f', PREVIEW_COMMAND_PATH]);
  });
});

describe('the video measurement', () => {
  test('reads into a directory apart from the conversion, and prints the first video stream', () => {
    const paths = videoProbePaths(sha, 'mp4');
    expect(paths).toEqual({ directory: `/tmp/video-probe-${sha}`, input: `/tmp/video-probe-${sha}/in.mp4` });
    expect(paths.directory).not.toBe(videoWorkPaths(WEB_VP9_RECIPE, sha, 'mp4').directory);
    const command = videoProbeCommand(paths);
    expect(command.slice(0, 2)).toEqual(['sh', '-c']);
    expect(command.slice(3)).toEqual(['sh', paths.input]);
    expect(command[2]).not.toContain(sha);
    expect(() => videoProbePaths('../etc', 'mp4')).toThrow('hash');
    expect(() => videoProbePaths(sha, 'm/p4')).toThrow('extension');
  });

  test('reads the frame size FFmpeg prints', () => {
    expect(
      parseVideoSize('  Stream #0:0[0x1e0]: Video: mpeg1video, yuv420p(tv), 352x240 [SAR 1:1 DAR 22:15], 1150 kb/s\n'),
    ).toEqual({ width: 352, height: 240 });
    expect(
      parseVideoSize(
        '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 1280x720, 2000 kb/s',
      ),
    ).toEqual({ width: 1280, height: 720 });
    expect(parseVideoSize('')).toBeUndefined();
    expect(parseVideoSize('  Stream #0:0: Audio: mp2, 44100 Hz, stereo')).toBeUndefined();
    expect(parseVideoSize('  Stream #0:0: Video: mpeg1video, 0x0')).toBeUndefined();
  });
});

describe('parseVideoStatus', () => {
  test('reads each state', () => {
    expect(parseVideoStatus('absent\n')).toEqual({ state: 'absent' });
    expect(parseVideoStatus('running\n')).toEqual({ state: 'running' });
    expect(parseVideoStatus(`done 1234 ${sha}\n`)).toEqual({ state: 'done', size: 1234, sha256: sha });
    expect(parseVideoStatus('failed 124\n')).toEqual({ state: 'failed', exitCode: 124 });
    expect(parseVideoStatus('failed \n')).toEqual({ state: 'failed', exitCode: -1 });
  });

  test('reads how far a running conversion is, when FFmpeg knows the time written and the duration', () => {
    expect(parseVideoStatus('running out=30000000 duration=00:01:00.00\n')).toEqual({
      state: 'running',
      fraction: 0.5,
    });
    expect(parseVideoStatus('running out=5400000000 duration=01:30:00.00\n')).toEqual({
      state: 'running',
      fraction: 1,
    });
    // Past the duration the header gave: never more than the whole.
    expect(parseVideoStatus('running out=90000000 duration=00:01:00.00\n')).toEqual({ state: 'running', fraction: 1 });
  });

  test('leaves the fraction out when either is unknown', () => {
    expect(parseVideoStatus('running out= duration=\n')).toEqual({ state: 'running' });
    expect(parseVideoStatus('running out=1000000 duration=\n')).toEqual({ state: 'running' });
    expect(parseVideoStatus('running out= duration=00:01:00.00\n')).toEqual({ state: 'running' });
    expect(parseVideoStatus('running out=1000000 duration=00:00:00.00\n')).toEqual({ state: 'running' });
    expect(parseVideoStatus('running out=1000000 duration=N/A\n')).toEqual({ state: 'running' });
  });

  test('refuses what the status command does not print', () => {
    expect(() => parseVideoStatus('')).toThrow('not readable');
    expect(() => parseVideoStatus('done 0 ' + sha)).toThrow('not readable');
    expect(() => parseVideoStatus('done 12 nothash')).toThrow('not readable');
    expect(() => parseVideoStatus('sh: 1: stat: not found')).toThrow('not readable');
  });
});
