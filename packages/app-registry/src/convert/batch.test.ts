import { describe, expect, test } from 'vite-plus/test';
import {
  isConversionRefusal,
  readTarArchive,
  runConversionBatch,
  tarArchive,
  type ContainerExec,
  CONVERSION_TIMEOUT_MS,
} from './batch.ts';
import { wavText } from '../test-support/support.ts';
import { BEMUSE_OGG_RECIPE, WEB_OPUS_RECIPE } from './recipes.ts';

const bytesOf = (text: string) => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('tarArchive', () => {
  test('writes ustar headers a reader takes back, with the files padded to blocks', () => {
    const archive = tarArchive([
      { name: 'in0.wav', bytes: bytesOf('first') },
      { name: 'in1.bmp', bytes: new Uint8Array(513).fill(7) },
      { name: 'empty.bin', bytes: new Uint8Array(0) },
    ]);
    // Three headers, one and two blocks of data, and the two empty blocks that end an archive.
    expect(archive.length).toBe(512 * (3 + 1 + 2 + 2));
    expect(textOf(archive.subarray(257, 262))).toBe('ustar');
    expect(textOf(archive.subarray(124, 135))).toBe('00000000005');
    const header = archive.slice(0, 512);
    const stored = Number.parseInt(textOf(header.subarray(148, 154)), 8);
    header.fill(0x20, 148, 156);
    expect(header.reduce((total, byte) => total + byte, 0)).toBe(stored);
    const files = readTarArchive(archive);
    expect([...files.keys()]).toEqual(['in0.wav', 'in1.bmp', 'empty.bin']);
    expect(textOf(files.get('in0.wav')!)).toBe('first');
    expect(files.get('in1.bmp')).toEqual(new Uint8Array(513).fill(7));
    expect(files.get('empty.bin')!.length).toBe(0);
  });

  test('refuses a name its header cannot hold', () => {
    expect(() => tarArchive([{ name: 'x'.repeat(101), bytes: new Uint8Array(1) }])).toThrow('too long');
  });
});

describe('readTarArchive', () => {
  test('skips entries that are not regular files and refuses an archive cut short', () => {
    const archive = tarArchive([
      { name: 'directory', bytes: new Uint8Array(0) },
      { name: 'file', bytes: bytesOf('kept') },
    ]);
    archive[156] = 0x35;
    expect([...readTarArchive(archive).keys()]).toEqual(['file']);
    expect(() => readTarArchive(archive.subarray(0, 512 * 2 + 2))).toThrow('cut short');
  });
});

/** A Container whose FFmpeg writes `<recipe output extension> of <input name>` and refuses the inputs named. */
function fakeContainer(refused: readonly string[] = []) {
  const commands: string[][] = [];
  const files = new Map<string, Uint8Array>();
  const exec: ContainerExec = async (command, options) => {
    commands.push(command);
    const [program, ...args] = command;
    if (program === 'tar' && args[0] === '-xf') {
      for (const [name, bytes] of readTarArchive(options!.stdin!)) files.set(`${args[3]}/${name}`, bytes.slice());
    } else if (program === 'ffmpeg') {
      const inputs = args.flatMap((arg, index) => (args[index - 1] === '-i' ? [arg] : []));
      const bad = inputs.find((input) => refused.some((name) => input.endsWith(`/${name}`)));
      if (bad !== undefined) throw new Error(`ffmpeg exited with 183: ${bad}: Invalid data found`);
      for (const [index, arg] of args.entries()) {
        if (args[index - 1] !== '-y') continue;
        const input = inputs[Number(args[args.lastIndexOf('-map', index) + 1]!.split(':')[0])]!;
        files.set(arg, bytesOf(`${arg.slice(arg.lastIndexOf('.') + 1)} of ${textOf(files.get(input)!)}`));
      }
    } else if (program === 'tar') {
      return tarArchive(args.slice(4).map((name) => ({ name, bytes: files.get(`${args[3]}/${name}`)! })));
    } else if (program === 'rm') {
      for (const path of files.keys()) if (path.startsWith(`${args[1]}/`)) files.delete(path);
    }
    return new Uint8Array(0);
  };
  return { exec, commands, files };
}

const both = [WEB_OPUS_RECIPE.recipeId, BEMUSE_OGG_RECIPE.recipeId];

describe('runConversionBatch', () => {
  test('converts every source by its recipes in one FFmpeg run, and leaves nothing behind', async () => {
    const container = fakeContainer();
    const outcomes = await runConversionBatch(container.exec, '/tmp/c', [
      { inputExtension: 'wav', bytes: bytesOf('a'), recipeIds: both },
      { inputExtension: 'flac', bytes: bytesOf('b'), recipeIds: [BEMUSE_OGG_RECIPE.recipeId] },
    ]);
    expect(outcomes.map((row) => row.map((outcome) => textOf(outcome as Uint8Array)))).toEqual([
      ['opus of a', 'ogg of a'],
      ['ogg of b'],
    ]);
    expect(container.commands.map((command) => command[0])).toEqual(['mkdir', 'tar', 'ffmpeg', 'tar', 'rm']);
    const ffmpeg = container.commands[2]!;
    expect(ffmpeg.filter((arg) => arg === '-i')).toHaveLength(2);
    expect(ffmpeg).toContain('/tmp/c/in0.wav');
    expect(ffmpeg).toContain('/tmp/c/in1.flac');
    expect(container.files.size).toBe(0);
  });

  test("sets each Opus output's bitrate by its source's channels", async () => {
    const container = fakeContainer();
    const mono = bytesOf(wavText(100));
    const stereo = mono.slice();
    stereo[22] = 2;
    await runConversionBatch(container.exec, '/tmp/c', [
      { inputExtension: 'wav', bytes: mono, recipeIds: [WEB_OPUS_RECIPE.recipeId] },
      { inputExtension: 'wav', bytes: stereo, recipeIds: [WEB_OPUS_RECIPE.recipeId] },
    ]);
    const ffmpeg = container.commands.find((command) => command[0] === 'ffmpeg')!;
    const bitrates = ffmpeg.flatMap((arg, index) => (ffmpeg[index - 1] === '-b:a' ? [arg] : []));
    expect(bitrates).toEqual(['48000', '96000']);
  });

  test('gives one FFmpeg run the time its files would have had one by one', async () => {
    const container = fakeContainer();
    const timeouts: (number | undefined)[] = [];
    const exec: ContainerExec = (command, options) => {
      if (command[0] === 'ffmpeg') timeouts.push(options?.timeoutMs);
      return container.exec(command, options);
    };
    await runConversionBatch(exec, '/tmp/c', [
      { inputExtension: 'bmp', bytes: bytesOf('a'), recipeIds: both },
      { inputExtension: 'bmp', bytes: bytesOf('b'), recipeIds: both },
      { inputExtension: 'bmp', bytes: bytesOf('c'), recipeIds: [BEMUSE_OGG_RECIPE.recipeId] },
    ]);
    expect(timeouts).toEqual([CONVERSION_TIMEOUT_MS * 3]);
  });

  test('reports the one source FFmpeg refuses and still converts the others', async () => {
    const container = fakeContainer(['in2.wav']);
    const sources = ['a', 'b', 'c', 'd', 'e'].map((text) => ({
      inputExtension: 'wav',
      bytes: bytesOf(text),
      recipeIds: both,
    }));
    const outcomes = await runConversionBatch(container.exec, '/tmp/c', sources);
    expect(outcomes[2]).toEqual([
      { failed: expect.stringContaining('ffmpeg exited with 183') },
      { failed: expect.stringContaining('ffmpeg exited with 183') },
    ]);
    for (const index of [0, 1, 3, 4]) {
      expect(outcomes[index]!.map((outcome) => textOf(outcome as Uint8Array))).toEqual([
        `opus of ${textOf(sources[index]!.bytes)}`,
        `ogg of ${textOf(sources[index]!.bytes)}`,
      ]);
    }
    // Halved down to the refused output: far fewer runs than one an output.
    expect(container.commands.filter((command) => command[0] === 'ffmpeg').length).toBeLessThan(10);
    expect(container.files.size).toBe(0);
  });

  test('throws what is not a refusal, and still cleans up', async () => {
    const commands: string[][] = [];
    const exec: ContainerExec = async (command) => {
      commands.push(command);
      if (command[0] === 'ffmpeg') throw new Error('The operation was aborted due to timeout');
      return new Uint8Array(0);
    };
    await expect(
      runConversionBatch(exec, '/tmp/c', [{ inputExtension: 'wav', bytes: bytesOf('a'), recipeIds: both }]),
    ).rejects.toThrow('timeout');
    expect(commands.at(-1)).toEqual(['rm', '-rf', '/tmp/c']);
  });

  test('runs nothing for no recipes, and refuses a recipe it does not know', async () => {
    const container = fakeContainer();
    expect(
      await runConversionBatch(container.exec, '/tmp/c', [
        { inputExtension: 'wav', bytes: bytesOf('a'), recipeIds: [] },
      ]),
    ).toEqual([[]]);
    expect(container.commands).toEqual([]);
    await expect(
      runConversionBatch(container.exec, '/tmp/c', [{ inputExtension: 'wav', bytes: bytesOf('a'), recipeIds: ['x'] }]),
    ).rejects.toThrow('No such recipe');
  });
});

describe('isConversionRefusal', () => {
  test('tells FFmpeg refusing a file from a Container that did not answer', () => {
    expect(isConversionRefusal(new Error('ffmpeg exited with 1: bad'))).toBe(true);
    expect(isConversionRefusal(new Error('Network connection lost.'))).toBe(false);
    expect(isConversionRefusal('ffmpeg exited with 1')).toBe(false);
  });
});
