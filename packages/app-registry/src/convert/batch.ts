import { soundChannels } from './source-probe.ts';
import { CONVERSION_RECIPES, conversionBatchArgs, type ConversionJob, type ConversionRecipe } from './recipes.ts';

/** One file to convert, by each of the recipes named. */
export interface ConversionSource {
  /** The extension FFmpeg reads the file by (`inputExtensionOf`). */
  inputExtension: string;
  bytes: Uint8Array;
  recipeIds: readonly string[];
}

/** What a recipe made of a source: the file it wrote, or why FFmpeg refused (its exit code and the end of its output). */
export type ConversionOutcome = Uint8Array | { failed: string };

/** How a batch runs a command in the Container: to its end, returning its standard output. */
export type ContainerExec = (
  command: string[],
  options?: {
    stdin?: Uint8Array;
    /** The command is given up after this long, with an error that does not say it exited. */
    timeoutMs?: number;
    /** Tried again while a Container that was just started comes up. */
    retryWhileStarting?: boolean;
  },
) => Promise<Uint8Array>;

/** How long one FFmpeg run may take for each file it converts. */
export const CONVERSION_TIMEOUT_MS = 2 * 60 * 1000;

/** Whether an error says FFmpeg ran and refused, which is final, and not that the Container did not answer. */
export const isConversionRefusal = (error: unknown): boolean =>
  error instanceof Error && error.message.includes('ffmpeg exited with');

const BLOCK = 512;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * A tar archive (ustar) of `files`, which one `tar -xf -` in the Container unpacks: every input of a batch then takes
 * one command and not one each. Names are the short ASCII ones a batch gives its files.
 */
export function tarArchive(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  const padded = (size: number) => Math.ceil(size / BLOCK) * BLOCK;
  const archive = new Uint8Array(
    files.reduce((total, file) => total + BLOCK + padded(file.bytes.length), 0) + BLOCK * 2,
  );
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    if (name.length > 100) throw new Error(`The name ${file.name} is too long for a tar archive.`);
    const header = archive.subarray(offset, offset + BLOCK);
    const field = (at: number, text: string) => header.set(encoder.encode(text), at);
    header.set(name, 0);
    field(100, '0000644\0');
    field(108, '0000000\0');
    field(116, '0000000\0');
    field(124, `${file.bytes.length.toString(8).padStart(11, '0')}\0`);
    field(136, '00000000000\0');
    // The checksum is taken with its own field as spaces.
    field(148, '        ');
    field(156, '0');
    field(257, 'ustar\0');
    field(263, '00');
    const sum = header.reduce((total, byte) => total + byte, 0);
    field(148, `${sum.toString(8).padStart(6, '0')}\0 `);
    archive.set(file.bytes, offset + BLOCK);
    offset += BLOCK + padded(file.bytes.length);
  }
  return archive;
}

/** The regular files of a tar archive as `tar -cf -` writes it, by name. The bytes are views of `archive`. */
export function readTarArchive(archive: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const text = (from: number, length: number) => {
    const field = archive.subarray(from, from + length);
    const end = field.indexOf(0);
    return decoder.decode(end < 0 ? field : field.subarray(0, end));
  };
  for (let offset = 0; offset + BLOCK <= archive.length;) {
    const name = text(offset, 100);
    if (name === '') break;
    const size = Number.parseInt(text(offset + 124, 12).trim(), 8);
    if (!Number.isSafeInteger(size) || offset + BLOCK + size > archive.length) {
      throw new Error('The tar archive is cut short.');
    }
    const type = archive[offset + 156];
    if (type === 0 || type === 0x30) files.set(name, archive.subarray(offset + BLOCK, offset + BLOCK + size));
    offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}

interface BatchOutput {
  source: number;
  /** The source's channels, from its header. */
  channels: number | undefined;
  slot: number;
  recipe: ConversionRecipe;
  input: string;
  name: string;
}

/**
 * Converts `sources` in `directory` of the Container, each by its recipes, and returns what each recipe made, in
 * the order given. The inputs go in as one tar archive, one FFmpeg process converts them all, and the outputs come
 * back as one archive: a keysound takes FFmpeg a few milliseconds to convert and far longer to start, so a batch
 * converts several times faster than a process for each file and recipe (docs/registry-spec.md section 5.4).
 *
 * When FFmpeg fails, the run is split in two and each half tried again, down to the one output it refuses: that one
 * is reported as `failed` and the others still convert. An error that is not FFmpeg's refusal of a single output
 * (the Container did not answer, or the run timed out) is thrown, for the caller to try again later.
 */
export async function runConversionBatch(
  exec: ContainerExec,
  directory: string,
  sources: readonly ConversionSource[],
): Promise<ConversionOutcome[][]> {
  const outputs: BatchOutput[] = [];
  const inputs = sources.map((source, index) => ({ name: `in${index}.${source.inputExtension}`, bytes: source.bytes }));
  for (const [index, source] of sources.entries()) {
    const channels = soundChannels(source.bytes);
    for (const [slot, recipeId] of source.recipeIds.entries()) {
      const recipe = CONVERSION_RECIPES[recipeId];
      if (recipe === undefined) throw new Error(`No such recipe: ${recipeId}`);
      outputs.push({
        source: index,
        channels,
        slot,
        recipe,
        input: `${directory}/${inputs[index]!.name}`,
        name: `out${index}_${slot}.${recipe.outputExtension}`,
      });
    }
  }
  const outcomes: ConversionOutcome[][] = sources.map((source) => Array.from({ length: source.recipeIds.length }));
  if (outputs.length === 0) return outcomes;
  await exec(['mkdir', '-p', directory], { retryWhileStarting: true });
  try {
    await exec(['tar', '-xf', '-', '-C', directory], { stdin: tarArchive(inputs) });
    const done: BatchOutput[] = [];
    const convert = async (group: readonly BatchOutput[]): Promise<void> => {
      // One job an input, in the inputs' order, so each is opened and decoded once.
      const jobs = new Map<string, ConversionJob & { outputs: { recipe: ConversionRecipe; output: string }[] }>();
      for (const output of group) {
        const job = jobs.get(output.input) ?? { input: output.input, channels: output.channels, outputs: [] };
        job.outputs.push({ recipe: output.recipe, output: `${directory}/${output.name}` });
        jobs.set(output.input, job);
      }
      try {
        // As long as its files would have had one by one: a batch must not run out of time where they would not.
        await exec(['ffmpeg', ...conversionBatchArgs([...jobs.values()])], {
          timeoutMs: CONVERSION_TIMEOUT_MS * jobs.size,
        });
        done.push(...group);
      } catch (error) {
        if (group.length === 1) {
          if (!isConversionRefusal(error)) throw error;
          const only = group[0]!;
          outcomes[only.source]![only.slot] = { failed: (error as Error).message };
          return;
        }
        // Whole sources stay together while there are several, so a source is still decoded once.
        const sourcesOfGroup = new Set(group.map((output) => output.source)).size;
        const middle = Math.ceil(group.length / 2);
        let cut = middle;
        if (sourcesOfGroup > 1) {
          cut = group.findIndex((output, index) => index >= middle && output.source !== group[index - 1]!.source);
          if (cut < 0) cut = group.findIndex((output) => output.source !== group[0]!.source);
        }
        await convert(group.slice(0, cut));
        await convert(group.slice(cut));
      }
    };
    await convert(outputs);
    if (done.length > 0) {
      const files = readTarArchive(
        await exec(['tar', '-cf', '-', '-C', directory, ...done.map((output) => output.name)]),
      );
      for (const output of done) {
        const bytes = files.get(output.name);
        if (bytes === undefined) throw new Error(`The conversion wrote no ${output.name}.`);
        // A copy: the archive is not kept for the sake of one file.
        outcomes[output.source]![output.slot] = bytes.slice();
      }
    }
    return outcomes;
  } finally {
    await exec(['rm', '-rf', directory]).catch(() => undefined);
  }
}
