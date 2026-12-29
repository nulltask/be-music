import { describe, expect, test } from 'vite-plus/test';
import { isPassingFailure } from '../jobs/runner.ts';
import { isConverterUnavailable } from './converter.ts';
import {
  CONVERTER_IMAGE,
  ScheduledContainer,
  TOOLCHAIN_LABEL,
  toolchainLabel,
  type SchedulableContainer,
} from './scheduled-container.ts';

const IMAGE = 'registry.example/converter@sha256:new';

/** A Container that keeps what was asked of it. `running` holds the image and labels it was started with. */
class FakeContainer implements SchedulableContainer {
  images: Record<string, string> = { [CONVERTER_IMAGE]: IMAGE };
  info: { image: string; labels: Record<string, string> } | undefined;
  readonly starts: ContainerStartupOptions[] = [];
  readonly timeouts: number[] = [];
  inspections = 0;
  destroyed = 0;
  /** Why the platform refuses to run the Container; it then stops while its timeout is set. */
  refusal: Error | undefined;

  get running(): boolean {
    return this.info !== undefined;
  }

  start(options: ContainerStartupOptions = {}): void {
    if (this.running) throw new Error('start() cannot be called on a container that is already running.');
    this.starts.push(options);
    this.info = { image: options.image ?? '', labels: options.labels ?? {} };
  }

  async inspect(): Promise<ContainerInfo | null> {
    this.inspections += 1;
    return this.info === undefined ? null : { ...this.info };
  }

  async destroy(): Promise<void> {
    this.destroyed += 1;
    this.info = undefined;
  }

  async setInactivityTimeout(durationMs: number | bigint): Promise<void> {
    if (this.refusal !== undefined) {
      this.info = undefined;
      throw this.refusal;
    }
    this.timeouts.push(Number(durationMs));
  }
}

const scheduled = (container: SchedulableContainer) =>
  new ScheduledContainer(container, { instance: 'basic', inactivityTimeoutMs: 1000 });

describe('toolchainLabel', () => {
  test('is the same every time and fits a label', async () => {
    const label = await toolchainLabel();
    expect(label).toMatch(/^[0-9a-f]{64}$/);
    expect(await toolchainLabel()).toBe(label);
    expect(new TextEncoder().encode(TOOLCHAIN_LABEL).length).toBeLessThanOrEqual(16);
  });
});

describe('ScheduledContainer', () => {
  test('starts the image on the instance size asked for, without a network and labelled', async () => {
    const container = new FakeContainer();
    await scheduled(container).ensureRunning();
    expect(container.starts).toEqual([
      {
        image: IMAGE,
        instance: 'basic',
        enableInternet: false,
        labels: { [TOOLCHAIN_LABEL]: await toolchainLabel() },
      },
    ]);
    expect(container.timeouts).toEqual([1000]);
  });

  test('leaves the Container it started alone, and starts another once that one stopped', async () => {
    const container = new FakeContainer();
    const starter = scheduled(container);
    await starter.ensureRunning();
    await starter.ensureRunning();
    expect(container.starts).toHaveLength(1);
    expect(container.inspections).toBe(0);
    container.info = undefined;
    await starter.ensureRunning();
    expect(container.starts).toHaveLength(2);
    expect(container.timeouts).toEqual([1000, 1000]);
  });

  test('starts one Container for calls that arrive together', async () => {
    const container = new FakeContainer();
    const starter = scheduled(container);
    await Promise.all([starter.ensureRunning(), starter.ensureRunning(), starter.ensureRunning()]);
    expect(container.starts).toHaveLength(1);
  });

  test('keeps a Container of another deployment with the same toolchains, and sets its timeout again', async () => {
    const container = new FakeContainer();
    container.info = {
      image: 'registry.example/converter@sha256:old',
      labels: { [TOOLCHAIN_LABEL]: await toolchainLabel() },
    };
    const starter = scheduled(container);
    await starter.ensureRunning();
    await starter.ensureRunning();
    expect(container.starts).toEqual([]);
    expect(container.destroyed).toBe(0);
    expect(container.timeouts).toEqual([1000]);
    expect(container.inspections).toBe(1);
  });

  test('replaces a Container of other toolchains once, for calls that arrive together too', async () => {
    const container = new FakeContainer();
    container.info = { image: 'registry.example/converter@sha256:old', labels: { [TOOLCHAIN_LABEL]: 'other' } };
    const starter = scheduled(container);
    await Promise.all([starter.ensureRunning(), starter.ensureRunning()]);
    expect(container.destroyed).toBe(1);
    expect(container.starts.map((options) => options.image)).toEqual([IMAGE]);
  });

  test('looks again at a Container that was still starting', async () => {
    const container = new FakeContainer();
    container.info = { image: '', labels: {} };
    const starter = scheduled(container);
    await starter.ensureRunning();
    expect(container.destroyed).toBe(0);
    container.info = { image: 'registry.example/converter@sha256:old', labels: { [TOOLCHAIN_LABEL]: 'other' } };
    await starter.ensureRunning();
    expect(container.destroyed).toBe(1);
    expect(container.starts).toHaveLength(1);
  });

  test('reports a Container that did not start as one to wait for, and starts it again on the next call', async () => {
    const container = new FakeContainer();
    container.refusal = new Error('The image could not be pulled.');
    const starter = scheduled(container);
    const error = await starter.ensureRunning().then(
      () => undefined,
      (reason: unknown) => reason,
    );
    expect(error).toEqual(new Error('The Container did not start: The image could not be pulled.'));
    expect(isConverterUnavailable(error)).toBe(true);
    expect(isPassingFailure((error as Error).message)).toBe(true);
    container.refusal = undefined;
    await starter.ensureRunning();
    expect(container.starts).toHaveLength(2);
  });

  test('passes on the error of a Container that is still running', async () => {
    const container = new FakeContainer();
    const starter = scheduled(container);
    await starter.ensureRunning();
    expect(starter.startFailure(new Error('Not listening yet.'))).toBeUndefined();
    container.info = undefined;
    expect(starter.startFailure('gone')?.message).toBe('The Container did not start: gone');
  });

  test('refuses to start without the image its configuration names', async () => {
    const container = new FakeContainer();
    container.images = {};
    await expect(scheduled(container).ensureRunning()).rejects.toThrow('The Container has no image named converter.');
    expect(container.starts).toEqual([]);
  });
});
