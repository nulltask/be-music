import { describe, expect, it } from 'vite-plus/test';
import { LOW_LATENCY_COMPRESSOR_PROCESSOR, lowLatencyCompressorWorkletSource } from './low-latency-compressor.ts';

interface FakeProcessor {
  port: { onmessage?: (event: { data: unknown }) => void; posted: unknown[]; postMessage(message: unknown): void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

/** Evaluates the worklet module as the AudioWorkletGlobalScope would, with only its globals in scope. */
function loadWorklet(): Map<string, new (options: unknown) => FakeProcessor> {
  const registered = new Map<string, new (options: unknown) => FakeProcessor>();
  class AudioWorkletProcessor {
    port: FakeProcessor['port'] = {
      posted: [],
      postMessage(message) {
        this.posted.push(message);
      },
    };
  }
  const registerProcessor = (name: string, processor: new (options: unknown) => FakeProcessor): void => {
    registered.set(name, processor);
  };
  // eslint-disable-next-line typescript/no-implied-eval -- the module must run without the bundle's scope
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', lowLatencyCompressorWorkletSource())(
    AudioWorkletProcessor,
    registerProcessor,
    48_000,
  );
  return registered;
}

describe('lowLatencyCompressorWorkletSource', () => {
  it('registers a processor that runs on its own source text', () => {
    const Processor = loadWorklet().get(LOW_LATENCY_COMPRESSOR_PROCESSOR);
    expect(Processor).toBeDefined();
    const processor = new Processor!({
      processorOptions: { params: { threshold: -20, knee: 0, ratio: 20, attack: 0, release: 0.1 }, softClip: true },
    });
    const input = new Float32Array(128).fill(1);
    const output = [new Float32Array(128), new Float32Array(128)];
    expect(processor.process([[input]], [output])).toBe(true);
    // 0 dB in → −19 dB out, plus 0.6 × 19 dB of makeup: −7.6 dB.
    expect(output[1]![127]).toBeCloseTo(10 ** (-7.6 / 20), 4);
  });

  it('retunes on a params message, stops after dispose and says so', () => {
    const Processor = loadWorklet().get(LOW_LATENCY_COMPRESSOR_PROCESSOR)!;
    const processor = new Processor({ processorOptions: { params: { threshold: 0, ratio: 1, knee: 0 } } });
    processor.port.onmessage?.({ data: { type: 'params', params: { threshold: -20, ratio: 20, attack: 0 } } });
    const output = [new Float32Array(4), new Float32Array(4)];
    processor.process([[new Float32Array(4).fill(1)]], [output]);
    expect(output[0]![3]).toBeLessThan(0.5);
    expect(processor.port.posted).toEqual([]);
    processor.port.onmessage?.({ data: { type: 'dispose' } });
    expect(processor.process([[]], [output])).toBe(false);
    expect(processor.port.posted).toEqual([{ type: 'ended' }]);
  });
});
