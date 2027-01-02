import { chartFolders, type BulkItem } from './bulk.ts';
import { isSystemMetadata } from '../src/scan/system-metadata.ts';
import { withoutArchives } from './skipped-archives.ts';

/** How a ZIP among picked files is read: its file names first, and its files once they are to be sent. */
export interface ZIPReader<T> {
  list(zip: T): Promise<string[]>;
  open(zip: T): Promise<T[]>;
}

export interface PickedTracks<T> {
  /** What to upload when the pick is a single track. */
  files: T[];
  /** One item for each track found, whether in a folder or in a ZIP. */
  tracks: BulkItem<T>[];
  /** The archives that are not uploaded. */
  skipped: string[];
  /** Whether a track came out of a ZIP. */
  zipped: boolean;
}

/** Leaves out the metadata macOS and Windows write, which would pass for charts, sounds and ZIPs. */
export const withoutSystemMetadata = <T extends { path: string }>(files: readonly T[]): T[] =>
  files.filter(({ path }) => !isSystemMetadata(path));

const isZIP = ({ path }: { path: string }) => /\.zip$/i.test(path);

/** The ZIPs outside every chart's folder. A ZIP beside a chart or below it is one of that track's own files. */
function looseZIPs<T extends { path: string }>(files: readonly T[]): Set<T> {
  const roots = chartFolders(files).map(({ folder }) => (folder === '.' ? '' : `${folder}/`));
  return new Set(files.filter((file) => isZIP(file) && !roots.some((root) => file.path.startsWith(root))));
}

/** The tracks inside one ZIP, which is opened again only when a track is sent, so a large pick is never held unpacked. */
function tracksInZIP<T extends { path: string }>(zip: T, names: readonly string[], open: ZIPReader<T>['open']) {
  const sorted = withoutArchives(withoutSystemMetadata(names.map((path) => ({ path }))));
  if ('refused' in sorted) return { tracks: [], skipped: [] };
  const folders = chartFolders(sorted.files).map(({ folder }) => folder);
  const tracks = folders.map((folder): BulkItem<T> => ({
    folder: folders.length === 1 || folder === '.' ? zip.path : `${zip.path}/${folder}`,
    files: [],
    open: async () => {
      const opened = withoutArchives(withoutSystemMetadata(await open(zip)));
      const files = 'refused' in opened ? [] : opened.files;
      // The only track of a ZIP keeps every file, as it does when the ZIP is picked on its own.
      return folders.length === 1 ? files : (chartFolders(files).find((group) => group.folder === folder)?.files ?? []);
    },
  }));
  return { tracks, skipped: sorted.skipped.map((path) => `${zip.path}/${path}`) };
}

/**
 * Finds the tracks of a pick, in its folders and in the ZIPs that lie outside them. A ZIP that cannot be read does not
 * stop the others, and the metadata macOS and Windows write is left out unnamed. `refused` names an archive when no track was found
 * and one of them may hold it.
 */
export async function pickedTracks<T extends { path: string }>(
  given: readonly T[],
  zip: ZIPReader<T>,
): Promise<PickedTracks<T> | { refused: string }> {
  const picked = withoutSystemMetadata(given);
  const loose = looseZIPs(picked);
  const rest: T[] = [];
  const unreadable: string[] = [];
  const chartless: string[] = [];
  const inside: string[] = [];
  const zipped: { zip: T; track: BulkItem<T> }[] = [];
  for (const file of picked) {
    if (!loose.has(file)) {
      rest.push(file);
      continue;
    }
    const names = await zip.list(file).catch(() => undefined);
    if (names === undefined) {
      unreadable.push(file.path);
      continue;
    }
    const { tracks, skipped } = tracksInZIP(file, names, (opened) => zip.open(opened));
    inside.push(...skipped);
    if (tracks.length === 0) {
      rest.push(file);
      chartless.push(file.path);
    }
    for (const track of tracks) zipped.push({ zip: file, track });
  }

  const sorted = withoutArchives(rest, zipped.length > 0);
  if ('refused' in sorted) return sorted;
  const tracks = [...chartFolders(sorted.files), ...zipped.map(({ track }) => track)];
  if (tracks.length === 0 && unreadable.length > 0) return { refused: unreadable[0]! };
  const skipped = [...unreadable, ...sorted.skipped, ...inside];
  // Several tracks take only the files of their own folders, so a ZIP without a chart goes with none of them.
  if (tracks.length > 1) skipped.push(...chartless);
  const files = [...sorted.files];
  const [only] = zipped;
  if (tracks.length === 1 && only !== undefined) {
    const folder = only.zip.path.replace(/\.zip$/i, '');
    for (const file of await only.track.open!()) files.push({ ...file, path: `${folder}/${file.path}` });
  }
  return { files, tracks, skipped, zipped: zipped.length > 0 };
}
