/**
 * The audio worklet that runs {@link LowLatencyCompressorKernel}: the compressor of the bus's `'low-latency'` engine
 * (`audio-bus.ts`). A context loads the module once ({@link loadLowLatencyCompressor}); after that the bus can create
 * its nodes synchronously ({@link createLowLatencyCompressorNode}).
 *
 * The module is built from the kernel's source text and loaded from a Blob URL, as the recorder's capture worklet is,
 * so it needs no separate asset in the package or the app's build.
 */

import { LowLatencyCompressorKernel, type CompressorKernelParams } from './compressor-kernel.ts';

/** The name the worklet registers its processor under. */
export const LOW_LATENCY_COMPRESSOR_PROCESSOR = 'be-music-low-latency-compressor';

/** What a node's processor is created with. */
export interface LowLatencyCompressorOptions {
  readonly params: CompressorKernelParams;
  /** Soft-clip the output under full scale: set on a bus's last stage, which has no look-ahead to catch a peak. */
  readonly softClip: boolean;
}

/** The source text of the worklet module. */
export function lowLatencyCompressorWorkletSource(): string {
  return `const LowLatencyCompressorKernel = (${LowLatencyCompressorKernel.toString()});
class BeMusicLowLatencyCompressor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const config = (options && options.processorOptions) || {};
    this.kernel = new LowLatencyCompressorKernel(sampleRate);
    if (config.params) this.kernel.setParams(config.params);
    this.kernel.setSoftClip(config.softClip === true);
    this.alive = true;
    this.port.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === 'params') this.kernel.setParams(message.params);
      else if (message.type === 'dispose') this.alive = false;
    };
  }
  process(inputs, outputs) {
    const output = outputs[0];
    if (output && output.length > 0) this.kernel.process(inputs[0] || [], output, output[0].length);
    if (!this.alive) this.port.postMessage({ type: 'ended' });
    return this.alive;
  }
}
registerProcessor(${JSON.stringify(LOW_LATENCY_COMPRESSOR_PROCESSOR)}, BeMusicLowLatencyCompressor);
`;
}

let moduleURL: string | undefined;
const loads = new WeakMap<BaseAudioContext, Promise<boolean>>();
const loaded = new WeakSet<BaseAudioContext>();

/** Whether `context` can run audio worklets at all. */
export function supportsLowLatencyCompressor(context: BaseAudioContext): boolean {
  return typeof AudioWorkletNode !== 'undefined' && context.audioWorklet !== undefined;
}

/**
 * Loads the worklet module into `context`, once per context. Resolves `true` when its nodes can be created, `false`
 * when the context has no audio worklet or the module failed to load (the bus then keeps the native compressors).
 */
export function loadLowLatencyCompressor(context: BaseAudioContext): Promise<boolean> {
  const existing = loads.get(context);
  if (existing !== undefined) return existing;
  const load = (async (): Promise<boolean> => {
    if (!supportsLowLatencyCompressor(context)) return false;
    // One Blob URL for every context: the module text never changes.
    moduleURL ??= URL.createObjectURL(new Blob([lowLatencyCompressorWorkletSource()], { type: 'text/javascript' }));
    try {
      await context.audioWorklet.addModule(moduleURL);
    } catch {
      return false;
    }
    loaded.add(context);
    return true;
  })();
  loads.set(context, load);
  return load;
}

/** Whether {@link loadLowLatencyCompressor} has finished loading the module into `context`. */
export function isLowLatencyCompressorLoaded(context: BaseAudioContext): boolean {
  return loaded.has(context);
}

/** Creates a compressor node on a context the module has loaded into. Stereo in, stereo out, as the native node. */
export function createLowLatencyCompressorNode(
  context: BaseAudioContext,
  options: LowLatencyCompressorOptions,
): AudioWorkletNode {
  return new AudioWorkletNode(context, LOW_LATENCY_COMPRESSOR_PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'clamped-max',
    channelInterpretation: 'speakers',
    processorOptions: { params: { ...options.params }, softClip: options.softClip },
  });
}

/** Retunes a node's processor. */
export function setLowLatencyCompressorParams(node: AudioWorkletNode, params: CompressorKernelParams): void {
  node.port.postMessage({ type: 'params', params: { ...params } });
}

/**
 * Disconnects a node and lets its processor stop, which it does as the context next renders: the promise resolves
 * then. A context closed earlier keeps the node, and the node the context, for as long as the page lives.
 */
export function disposeLowLatencyCompressorNode(node: AudioWorkletNode): Promise<void> {
  const ended = new Promise<void>((resolve) => {
    node.port.onmessage = (event: MessageEvent<{ readonly type?: string } | undefined>): void => {
      if (event.data?.type !== 'ended') return;
      node.port.onmessage = null;
      resolve();
    };
  });
  node.port.postMessage({ type: 'dispose' });
  node.disconnect();
  return ended;
}
