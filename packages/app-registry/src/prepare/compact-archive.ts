/**
 * The compact ZIP of a draft (docs/registry-spec.md section 4.4, `distributions.compactArchive`): the files the
 * download profile (`native-web`) delivers, which LR2, beatoraja and browsers read, in a smaller download than the
 * originals' ZIP.
 */

import type { BlobDescriptor } from '@be-music/registry-schema';
import type { ProgressReporter } from '../jobs/progress.ts';
import { leaseKeeper, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { buildOriginalArchive, type ArchiveSourceFile } from './archive-run.ts';
import type { DeliveredFile } from './manifest.ts';
import type { StoredBlobReader } from './stored-blobs.ts';

/** The extension a converted file is named with in the compact ZIP, by its media type. */
const EXTENSION_OF_MEDIA_TYPE: Readonly<Record<string, string>> = {
  'audio/ogg': 'ogg',
  'image/png': 'png',
};

/**
 * The files of the compact ZIP: every uploaded file, with each one the download profile converted replaced by what it
 * became, under the extension of what it now is (`kick.wav` as `kick.ogg`, `bg.bmp` as `bg.png`). The charts are not
 * changed: LR2 and beatoraja look a sound up as Ogg, and an image up as PNG, when the name a chart gives is missing
 * (the player's own fallback, `chart-model`, does the same). A file whose new name another file already has, in any
 * case, stays as it was uploaded, so the ZIP never holds two files of one name.
 */
export function compactArchiveFiles(
  sourceFiles: readonly ArchiveSourceFile[],
  converted: ReadonlyMap<string, DeliveredFile>,
): ArchiveSourceFile[] {
  const taken = new Set(sourceFiles.map((file) => file.path.toLowerCase()));
  return sourceFiles.map((file) => {
    const delivered = converted.get(file.sha256);
    const extension = delivered === undefined ? undefined : EXTENSION_OF_MEDIA_TYPE[delivered.mediaType];
    const dot = file.path.lastIndexOf('.');
    if (delivered === undefined || extension === undefined || dot <= file.path.lastIndexOf('/')) return file;
    const path = `${file.path.slice(0, dot)}.${extension}`;
    if (taken.has(path.toLowerCase())) return file;
    taken.add(path.toLowerCase());
    // A converted file keeps the date of the file it was made from.
    return {
      path,
      size: delivered.size,
      sha256: delivered.sha256,
      ...(file.modifiedAt === undefined ? {} : { modifiedAt: file.modifiedAt }),
    };
  });
}

/**
 * Stores the compact ZIP from the blobs the preparation stored, as the job's `archive` stage, and returns it; undefined
 * when the download profile converted nothing, as the ZIP would then be the originals' one. `crc32s` holds the CRC-32
 * of the files the preparation computed as it stored or converted them, by SHA-256.
 */
export async function storeCompactArchive(
  runner: JobRunner,
  job: ClaimedJob,
  input: {
    sourceFiles: readonly ArchiveSourceFile[];
    converted: ReadonlyMap<string, DeliveredFile>;
    blobKey: (sha256: string) => string;
    progress: ProgressReporter;
    crc32s?: ReadonlyMap<string, number>;
    stored?: Pick<StoredBlobReader, 'small'>;
  },
): Promise<BlobDescriptor | undefined> {
  const { ARTIFACTS } = runner.env;
  if (ARTIFACTS === undefined) throw new Error('Storage is not configured.');
  const files = compactArchiveFiles(input.sourceFiles, input.converted);
  if (files.every((file, index) => file === input.sourceFiles[index])) return undefined;
  const keepLease = leaseKeeper(runner, job);
  return buildOriginalArchive(
    ARTIFACTS,
    input.blobKey,
    files,
    async (done, total) => {
      await keepLease();
      await input.progress('archive', done, total);
    },
    input.crc32s,
    input.stored,
  );
}
