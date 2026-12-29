import { ConverterContainer, INACTIVITY_TIMEOUT_MS } from './container.ts';
import { ScheduledContainer } from './scheduled-container.ts';

/**
 * `ConverterContainer` under the Durable Object scheduling policy, in an application and a namespace of its own: the
 * policy of an application cannot be changed (docs/registry-operations.md section 2.4). Only the start differs.
 */
export class ConverterObject extends ConverterContainer {
  private scheduled: ScheduledContainer | undefined;

  protected override ensureRunning(container: Container): Promise<void> {
    this.scheduled ??= new ScheduledContainer(container, {
      instance: 'basic',
      inactivityTimeoutMs: INACTIVITY_TIMEOUT_MS,
    });
    return this.scheduled.ensureRunning();
  }

  protected override startFailure(error: unknown): Error | undefined {
    return this.scheduled?.startFailure(error);
  }
}
