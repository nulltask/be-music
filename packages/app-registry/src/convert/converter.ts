import { MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** Runs a conversion recipe over one file's bytes and returns what it wrote. */
export interface Converter {
  convert(recipeId: string, inputExtension: string, bytes: Uint8Array): Promise<Uint8Array>;
}

/** Conversions the Container spreads over at most this many instances. */
export const CONVERTER_INSTANCES = 4;

/** The Durable Object namespace that holds the Container (`ConverterContainer`), as the Worker sees it. */
export interface ConverterNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): Converter;
}

/**
 * The converter backed by the Container (docs/registry-spec.md section 9.1). Each call goes to one of a few
 * instances in turn; the bytes travel over RPC, so the Container holds no storage credentials and needs no network.
 */
export function containerConverter(namespace: ConverterNamespace): Converter {
  let next = 0;
  return {
    convert(recipeId, inputExtension, bytes) {
      if (bytes.length > MAX_CONVERSION_INPUT_BYTES) {
        return Promise.reject(new Error(`A file over ${MAX_CONVERSION_INPUT_BYTES} bytes is not converted.`));
      }
      const name = `converter-${next % CONVERTER_INSTANCES}`;
      next += 1;
      return namespace.get(namespace.idFromName(name)).convert(recipeId, inputExtension, bytes);
    },
  };
}
