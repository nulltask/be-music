import { describe, expect, test } from 'vite-plus/test';
import {
  commandFailure,
  containerNotStarted,
  isConversionRefusal,
  isConverterUnavailable,
  unknownRecipe,
} from './failures.ts';

/** An error as the caller of a Durable Object sees it: RPC carries its message over, and none of its other facts. */
const overRPC = (error: Error) => new Error(error.message);

describe('isConversionRefusal', () => {
  test('tells FFmpeg refusing a file from a Container that did not answer', () => {
    expect(isConversionRefusal(new Error('ffmpeg exited with 1: bad'))).toBe(true);
    expect(isConversionRefusal(new Error('Network connection lost.'))).toBe(false);
    expect(isConversionRefusal('ffmpeg exited with 1')).toBe(false);
  });

  test('knows FFmpeg by what a failed command says, and no other command', () => {
    expect(isConversionRefusal(overRPC(new Error(commandFailure('ffmpeg', 183, 'Invalid data found'))))).toBe(true);
    expect(isConversionRefusal(overRPC(new Error(commandFailure('ffprobe', 1, 'Invalid data found'))))).toBe(false);
  });
});

describe('isConverterUnavailable', () => {
  test('knows an instance that had no Container, one that did not start and one that does not know the recipe', () => {
    expect(isConverterUnavailable(new Error('There is no container instance that can be provided'))).toBe(true);
    expect(isConverterUnavailable(new Error('The Container did not start: exited with 1'))).toBe(true);
    expect(isConverterUnavailable(overRPC(containerNotStarted(new Error('exited with 1'))))).toBe(true);
    // An instance of before a deployment, which does not know a recipe yet.
    expect(isConverterUnavailable(new Error('No such recipe: web-webp-0'))).toBe(true);
    expect(isConverterUnavailable(overRPC(unknownRecipe('web-webp-0')))).toBe(true);
  });

  test('takes any other failure for one of the conversion', () => {
    expect(isConverterUnavailable(new Error('The connection was lost.'))).toBe(false);
    expect(isConverterUnavailable(new Error('ffmpeg exited with 1: No such recipe: x'))).toBe(false);
    expect(isConverterUnavailable('No such recipe: x')).toBe(false);
  });
});
