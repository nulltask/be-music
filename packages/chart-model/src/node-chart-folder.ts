/**
 * Node runtime adapter: the files of a chart kept on disk, found by the rules every host shares
 * (`./asset-resolution.ts`). Those rules ask a synchronous index of file names, as the browser and the Registry have.
 * Here the index fills in as a search needs it: each folder is listed once, and the parent folder, which may hold a
 * whole song library, only when the chart's own folder lacks a file.
 *
 * `node:fs` and `node:path` load lazily, so importing the package in a browser bundle never loads them.
 */
import { throwIfAborted } from '@be-music/shared-utils/core';
import {
  resolveChartAssetKey,
  resolveChartAudioKey,
  resolveChartBGAKey,
  type ChartAssetLookup,
} from './asset-resolution.ts';

export interface FindChartFileOptions {
  signal?: AbortSignal;
  /** Answers `false` for a file the host cannot read, so that the search goes on to the next name. */
  accepts?: (path: string) => boolean;
}

export interface FindChartSoundOptions extends FindChartFileOptions {
  /** The chart's `#PATH_WAV` directory, tried before the bare name. */
  pathPrefix?: string;
}

/** Finds the files a chart names, as absolute paths. Keep one per chart: it remembers the folders it has listed. */
export interface ChartFolder {
  /** A file found by its name alone, such as a MIDI file or a SoundFont ({@link resolveChartAssetKey}). */
  findAsset(assetPath: string, options?: FindChartFileOptions): Promise<string | undefined>;
  /** A sound, under its own name or another codec's ({@link resolveChartAudioKey}). */
  findSound(samplePath: string, options?: FindChartSoundOptions): Promise<string | undefined>;
  /** An image or a video, under its own name or another format's ({@link resolveChartBGAKey}). */
  findBGA(mediaPath: string, options?: FindChartFileOptions): Promise<string | undefined>;
}

interface FolderListing {
  readonly files: FolderNames;
  readonly folders: FolderNames;
}

/**
 * Where the shared rules see the chart: a folder in a parent folder. No file can have a null byte in its name, so
 * neither can be mistaken for a folder the chart names.
 */
const PARENT = '\0parent/';
const FOLDER = `${PARENT}\0folder/`;
const CHART_PATH = `${FOLDER}chart`;

/** The files of the chart in `baseDir`. Nothing is read until the first search. */
export function openChartFolder(baseDir: string): ChartFolder {
  const listings = new Map<string, FolderListing>();
  const reads = new Map<string, Promise<void>>();
  const list = (folder: string): Promise<void> => {
    let read = reads.get(folder);
    if (read === undefined) {
      read = listFolder(folder).then((listing) => void listings.set(folder, listing));
      reads.set(folder, read);
    }
    return read;
  };

  const find = async (
    search: (lookup: ChartAssetLookup) => string | undefined,
    { signal, accepts }: FindChartFileOptions = {},
  ): Promise<string | undefined> => {
    const { join, resolve } = await import('node:path');
    const folder = resolve(baseDir);
    const parent = resolve(folder, '..');
    for (;;) {
      throwIfAborted(signal);
      let unlisted: string | undefined;
      const findUnder = (start: string, path: string): string | undefined => {
        const listing = listings.get(start);
        if (listing === undefined) {
          unlisted = start;
          return undefined;
        }
        // A ZIP made on Windows and unpacked elsewhere can leave `wav\kick.wav` as one file name.
        const file = listing.files.find(path) ?? listing.files.find(path.replaceAll('/', '\\'));
        if (file !== undefined) return join(start, file);
        const slash = path.indexOf('/');
        const subfolder = slash < 0 ? undefined : listing.folders.find(path.slice(0, slash));
        return subfolder === undefined ? undefined : findUnder(join(start, subfolder), path.slice(slash + 1));
      };
      const found = search((candidate) => {
        // The rules also try the top of the source. On disk there is none: a chart reaches its parent folder at most.
        const file = candidate.startsWith(FOLDER)
          ? findUnder(folder, candidate.slice(FOLDER.length))
          : candidate.startsWith(PARENT)
            ? findUnder(parent, candidate.slice(PARENT.length))
            : undefined;
        // Any answer ends the search, which starts again once the folder is listed.
        if (unlisted !== undefined) return candidate;
        return file !== undefined && accepts?.(file) !== false ? file : undefined;
      });
      if (unlisted === undefined) return found;
      await list(unlisted);
    }
  };

  return {
    findAsset: (assetPath, options) => find((lookup) => resolveChartAssetKey(CHART_PATH, assetPath, lookup), options),
    findSound: (samplePath, options) =>
      find(
        (lookup) =>
          resolveChartAudioKey(
            CHART_PATH,
            samplePath,
            lookup,
            options?.pathPrefix === undefined ? {} : { pathPrefix: options.pathPrefix },
          ),
        options,
      ),
    findBGA: (mediaPath, options) => find((lookup) => resolveChartBGAKey(CHART_PATH, mediaPath, lookup)?.key, options),
  };
}

/** The names in a folder. A folder that is missing or cannot be listed has none. */
async function listFolder(folder: string): Promise<FolderListing> {
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  // What a link leads to is not known here, so it counts as both.
  return {
    files: new FolderNames(entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name)),
    folders: new FolderNames(entries.filter((entry) => !entry.isFile()).map((entry) => entry.name)),
  };
}

/** File names found as written, then without regard to case or to how an accented letter is composed. */
class FolderNames {
  readonly #names: ReadonlySet<string>;
  readonly #byFoldedName = new Map<string, string>();

  constructor(names: readonly string[]) {
    this.#names = new Set(names);
    // Sorted, so that of `KICK.wav` and `Kick.wav` the same one answers for `kick.wav` on every file system.
    for (const name of [...names].sort()) {
      const folded = foldName(name);
      if (!this.#byFoldedName.has(folded)) this.#byFoldedName.set(folded, name);
    }
  }

  find(name: string): string | undefined {
    return this.#names.has(name) ? name : this.#byFoldedName.get(foldName(name));
  }
}

function foldName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}
