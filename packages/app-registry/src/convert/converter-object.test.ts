import { describe, expect, test, vi } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { ConverterContainer } from './container.ts';
import { ConverterObject } from './converter-object.ts';
import { toolchainLabel } from './scheduled-container.ts';
import { VideoConverterContainer } from './video-container.ts';
import { VideoConverterObject } from './video-converter-object.ts';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    protected readonly ctx: unknown;
    protected readonly env: unknown;
    constructor(ctx: unknown, env: unknown) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

/** A Container that takes a start and then stops, as one the platform could not run: every command fails. */
function stoppingContainer() {
  const starts: ContainerStartupOptions[] = [];
  let running = false;
  const container = {
    get running() {
      return running;
    },
    images: { converter: 'registry.example/converter@sha256:new' },
    start(options: ContainerStartupOptions = {}) {
      starts.push(options);
      running = true;
    },
    setInactivityTimeout: () => Promise.resolve(),
    exec: () => {
      running = false;
      return Promise.reject(new Error('The container is not running.'));
    },
  };
  return { starts, state: { container } as unknown as DurableObjectState };
}

const env = { ARTIFACTS: {} } as unknown as Env;
const SOURCE = { inputExtension: 'wav', bytes: new Uint8Array([1]), recipeIds: ['web-opus-0'] };

describe('the converters under the Durable Object policy', () => {
  test('the sound converter starts the image on basic, and reports a start that failed at once', async () => {
    const { starts, state } = stoppingContainer();
    const converter = new ConverterObject(state, env);
    expect(converter).toBeInstanceOf(ConverterContainer);
    await expect(converter.convertBatch([SOURCE])).rejects.toThrow(
      'The Container did not start: The container is not running.',
    );
    expect(starts).toEqual([
      {
        image: 'registry.example/converter@sha256:new',
        instance: 'basic',
        enableInternet: false,
        labels: { toolchain: await toolchainLabel() },
      },
    ]);
  });

  test('the video converter starts the image on standard-2, and reports a start that failed at once', async () => {
    const { starts, state } = stoppingContainer();
    const converter = new VideoConverterObject(state, env);
    expect(converter).toBeInstanceOf(VideoConverterContainer);
    await expect(
      converter.advance({
        recipeId: 'web-vp9-0',
        sourceSha256: 'a'.repeat(64),
        sourceKey: 'blobs/source',
        inputExtension: 'mpg',
        outputKeyPrefix: 'blobs/',
      }),
    ).rejects.toThrow('The Container did not start: The container is not running.');
    expect(starts).toEqual([
      {
        image: 'registry.example/converter@sha256:new',
        instance: 'standard-2',
        enableInternet: false,
        labels: { toolchain: await toolchainLabel() },
      },
    ]);
  });
});
