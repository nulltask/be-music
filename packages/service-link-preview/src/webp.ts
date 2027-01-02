import decode, { init } from '@jsquash/webp/decode.js';
import type { DecodeWebP } from './pictures.ts';

/** Decodes WebP with libwebp, whose compiled module is `wasm`. */
export function webPDecoder(wasm: WebAssembly.Module): DecodeWebP {
  let ready: Promise<void> | undefined;
  return async (file) => {
    // The types leave out the module, which the code takes first and a Worker has to give: it may compile none itself.
    await (ready ??= (init as unknown as (module: WebAssembly.Module, options: object) => Promise<void>)(wasm, {}));
    return decode(new Uint8Array(file).buffer);
  };
}
