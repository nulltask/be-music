import { describe, expect, test } from 'vite-plus/test';
import { conversionArgs, WEB_VP9_RECIPE } from './recipes.ts';
import {
  parseVideoStatus,
  videoCleanCommand,
  videoLogCommand,
  videoReceiveCommand,
  videoStartCommand,
  videoStatusCommand,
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
    expect(videoStatusCommand(paths).slice(3)).toEqual(['sh', paths.started, paths.exit, paths.output]);
  });

  test('start FFmpeg with the recipe arguments under a time limit, in the background', () => {
    const command = videoStartCommand(WEB_VP9_RECIPE, paths, 2700);
    expect(command.slice(3)).toEqual([
      'sh',
      paths.exit,
      paths.log,
      paths.started,
      'timeout',
      '2700',
      'ffmpeg',
      ...conversionArgs(WEB_VP9_RECIPE, paths.input, paths.output),
    ]);
    expect(command[2]).toMatch(/&$/);
  });

  test('read the log and remove the directory without a shell', () => {
    expect(videoLogCommand(paths)).toEqual(['tail', '-c', '500', paths.log]);
    expect(videoCleanCommand(paths)).toEqual(['rm', '-rf', paths.directory]);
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

  test('refuses what the status command does not print', () => {
    expect(() => parseVideoStatus('')).toThrow('not readable');
    expect(() => parseVideoStatus('done 0 ' + sha)).toThrow('not readable');
    expect(() => parseVideoStatus('done 12 nothash')).toThrow('not readable');
    expect(() => parseVideoStatus('sh: 1: stat: not found')).toThrow('not readable');
  });
});
