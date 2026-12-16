/**
 * KaleidBeat's `#LOADINGFILE` and `#READYFILE`: images a chart shows in place of its `#STAGEFILE` while the play loads
 * and from READY on. A skin draws them where it draws the stage file.
 */

/** Where the play is: still loading, or loaded (READY and after). */
export type LoadScreenPhase = 'loading' | 'ready';

/** A chart's stage file and its two load-screen images, each as `T`. */
export interface LoadScreenImages<T> {
  readonly stageFile?: T;
  readonly loadingFile?: T;
  readonly readyFile?: T;
}

/** The image a stage-file slot shows in `phase`: the phase's own image, else the stage file. */
export function resolveLoadScreenImage<T>(images: LoadScreenImages<T>, phase: LoadScreenPhase): T | undefined {
  return (phase === 'loading' ? images.loadingFile : images.readyFile) ?? images.stageFile;
}

/** The load-screen image paths a chart's headers name (`json.bms`, where the bmson parser puts its fields too). */
export function readLoadScreenImagePaths(
  bms: { readonly loadingFile?: string; readonly readyFile?: string } | undefined,
): { readonly loadingFile?: string; readonly readyFile?: string } {
  const loadingFile = bms?.loadingFile?.trim();
  const readyFile = bms?.readyFile?.trim();
  return {
    ...(loadingFile !== undefined && loadingFile.length > 0 ? { loadingFile } : {}),
    ...(readyFile !== undefined && readyFile.length > 0 ? { readyFile } : {}),
  };
}
