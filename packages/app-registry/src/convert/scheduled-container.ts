import { CONVERSION_RECIPES } from './recipes.ts';

/** The named image both converters start (`images` in `cloudflare.config.ts`, built from `container/Dockerfile`). */
export const CONVERTER_IMAGE = 'converter';

/** The label a Container carries from its start: which toolchains its image was built with (`toolchainLabel`). */
export const TOOLCHAIN_LABEL = 'toolchain';

/** How the error of a Container that did not start begins; `isConverterUnavailable` and the job runner look for it. */
export const CONTAINER_NOT_STARTED = 'The Container did not start';

/** What a scheduled Container needs of `ctx.container`. */
export type SchedulableContainer = Pick<
  Container,
  'running' | 'images' | 'start' | 'inspect' | 'destroy' | 'setInactivityTimeout'
>;

export interface ScheduledContainerOptions {
  /** The instance size. The platform's default is the smallest (`lite`), so it is always given. */
  instance: NonNullable<ContainerStartupOptions['instance']>;
  /** How long the Container may sit idle before it stops. */
  inactivityTimeoutMs: number;
}

let label: Promise<string> | undefined;

/**
 * The SHA-256 of the toolchains the recipes name, as hex: a label holds 64 bytes at most. Not the image's digest, which
 * differs in every deployment, as each one builds the image again.
 */
export function toolchainLabel(): Promise<string> {
  const toolchains = new Set(Object.values(CONVERSION_RECIPES).map((recipe) => recipe.toolchain));
  label ??= crypto.subtle
    .digest('SHA-256', new TextEncoder().encode([...toolchains].sort().join('\n')))
    .then((digest) => Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(''));
  return label;
}

/**
 * Starts the Container of a Durable Object under the Durable Object scheduling policy, where the platform neither
 * chooses the image nor replaces a running Container after a deployment (docs/registry-spec.md section 5.4).
 */
export class ScheduledContainer {
  private readonly container: SchedulableContainer;
  private readonly options: ScheduledContainerOptions;
  /** The preparation in flight: calls that arrive together must not each replace the Container. */
  private preparing: Promise<void> | undefined;
  /** Whether this Durable Object has seen that the running Container is current, and set its timeout. */
  private settled = false;

  constructor(container: SchedulableContainer, options: ScheduledContainerOptions) {
    this.container = container;
    this.options = options;
  }

  /**
   * Leaves a Container of the current toolchains running. One that a Durable Object of before a deployment started is
   * kept, unless the deployment changed a toolchain: it is then replaced at once, since a conversion it still ran
   * could be recorded under a toolchain that did not make it. The job sends such a conversion again.
   */
  ensureRunning(): Promise<void> {
    this.preparing ??= this.prepare().finally(() => {
      this.preparing = undefined;
    });
    return this.preparing;
  }

  /** The error to report for a command that failed while the Container came up; undefined to try the command again. */
  startFailure(error: unknown): Error | undefined {
    if (this.container.running) return undefined;
    return new Error(`${CONTAINER_NOT_STARTED}: ${error instanceof Error ? error.message : String(error)}`);
  }

  private async prepare(): Promise<void> {
    const { container } = this;
    const toolchain = await toolchainLabel();
    if (container.running && !this.settled) {
      const info = await container.inspect();
      // A Container that is still starting names no image; the next call looks again.
      const known = info !== null && info.image !== '';
      if (known && info.labels[TOOLCHAIN_LABEL] !== toolchain) {
        await container.destroy('A deployment changed the toolchain.');
      } else if (container.running) {
        // The timeout ends with the Durable Object that set it, which a deployment restarts.
        await container.setInactivityTimeout(this.options.inactivityTimeoutMs);
        this.settled = known;
      }
    }
    if (container.running) return;
    const image = container.images[CONVERTER_IMAGE];
    if (image === undefined) throw new Error(`The Container has no image named ${CONVERTER_IMAGE}.`);
    container.start({
      image,
      instance: this.options.instance,
      enableInternet: false,
      labels: { [TOOLCHAIN_LABEL]: toolchain },
    });
    this.settled = true;
    try {
      await container.setInactivityTimeout(this.options.inactivityTimeoutMs);
    } catch (error) {
      throw this.startFailure(error) ?? error;
    }
  }
}
