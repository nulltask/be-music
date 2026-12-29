import { ScheduledContainer } from './scheduled-container.ts';
import { INACTIVITY_TIMEOUT_MS, VideoConverterContainer } from './video-container.ts';

/**
 * `VideoConverterContainer` under the Durable Object scheduling policy, in an application and a namespace of its own,
 * as `ConverterObject` is for the keysound converter. Only the start differs.
 */
export class VideoConverterObject extends VideoConverterContainer {
  private scheduled: ScheduledContainer | undefined;

  protected override ensureRunning(container: Container): Promise<void> {
    this.scheduled ??= new ScheduledContainer(container, {
      instance: 'standard-2',
      inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
    });
    return this.scheduled.ensureRunning();
  }

  protected override startFailure(error: unknown): Error | undefined {
    return this.scheduled?.startFailure(error);
  }
}
