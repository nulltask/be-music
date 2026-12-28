/**
 * A POMYU character (a `.chp` file and its images) as a beatoraja skin draws it. beatoraja takes the character from the
 * skin's own pack, as a skin in LR2's CSV format does here; a chart may name one too (`#CHARFILE`).
 */

import { parsePomyuChara, type PomyuCharaFile, type PomyuCharaImageSlot } from '@be-music/skin-beatoraja';
import type { Texture } from 'pixi.js';
import { loadFileEntryBytes } from '@be-music/shared-utils/core';
import type { BrowserAssetSource } from '../../collection/types.ts';
import { logger } from '../../logger.ts';
import { textureFromBitmap } from '../../media/bitmap-texture.ts';
import { destroyTextureAndRevokeBlobURL, loadImageBitmapFromBytes } from '../../media/textures.ts';

const log = logger('beatoraja-tex');

/** A character file and the images of it that loaded. */
export interface BeatorajaPomyuChara {
  readonly file: PomyuCharaFile;
  readonly textures: ReadonlyMap<PomyuCharaImageSlot, Texture>;
}

/** The paths a `#CHARFILE` value may name: next to the chart (a leading slash dropped), then at the source's root. */
export function resolvePomyuCharaCandidates(chartPath: string, charFile: string): string[] {
  const chartDir = chartPath.includes('/') ? chartPath.slice(0, chartPath.lastIndexOf('/')) : '';
  const normalized = charFile.replaceAll('\\', '/').replace(/^\/+/, '');
  if (normalized.length === 0) return [];
  return chartDir.length > 0 ? [`${chartDir}/${normalized}`, normalized] : [normalized];
}

/**
 * The character file a path names, among `paths`: the file itself, or the first `.chp` (in path order) of the folder
 * the path names or lies in, as beatoraja finds a pack's file. Paths compare without case.
 */
export function findPomyuCharaFile(paths: Iterable<string>, candidate: string): string | undefined {
  const isChp = (path: string) => path.toLowerCase().endsWith('.chp');
  const wanted = candidate.toLowerCase();
  const all = [...paths];
  if (isChp(wanted)) {
    const exact = all.find((path) => path.toLowerCase() === wanted);
    if (exact !== undefined) return exact;
  }
  const folder = isChp(wanted) ? wanted.slice(0, wanted.lastIndexOf('/') + 1) : `${wanted.replace(/\/+$/, '')}/`;
  return all
    .filter((path) => isChp(path) && path.toLowerCase().startsWith(folder) && !path.slice(folder.length).includes('/'))
    .sort()[0];
}

/**
 * A character file by its name alone, anywhere among `paths` (the first in path order): pomu2 keeps characters in
 * their own folder apart from the charts, and a chart names only the file.
 */
export function findPomyuCharaFileByName(paths: Iterable<string>, charFile: string): string | undefined {
  const name = charFile.replaceAll('\\', '/').split('/').pop()?.toLowerCase() ?? '';
  if (!name.endsWith('.chp')) return undefined;
  return [...paths].filter((path) => path.toLowerCase().split('/').pop() === name).sort()[0];
}

/**
 * Loads a chart's character from `source`. Best-effort: `undefined` when the chart names none or the file is missing or
 * cannot be read, and an image that is missing, cannot be read or does not decode is left out.
 */
export async function loadBeatorajaPomyuChara(
  chartPath: string,
  charFile: string | undefined,
  source: BrowserAssetSource | undefined,
): Promise<BeatorajaPomyuChara | undefined> {
  if (source === undefined || charFile === undefined || charFile.length === 0) return undefined;
  let chpPath: string | undefined;
  for (const candidate of resolvePomyuCharaCandidates(chartPath, charFile)) {
    chpPath = findPomyuCharaFile(source.files.keys(), candidate);
    if (chpPath !== undefined) break;
  }
  chpPath ??= findPomyuCharaFileByName(source.files.keys(), charFile);
  return chpPath === undefined ? undefined : readPomyuChara(source.files, chpPath);
}

/**
 * Reads the character file at `chpPath` of `files` with the images it names, next to it; `undefined` when it is not
 * there or cannot be read.
 */
export async function readPomyuChara(
  files: ReadonlyMap<string, Uint8Array | Pick<File, 'arrayBuffer'>>,
  chpPath: string,
): Promise<BeatorajaPomyuChara | undefined> {
  const read = async (path: string): Promise<Uint8Array | undefined> => {
    try {
      return await loadFileEntryBytes(files.get(path));
    } catch (error) {
      log.info('POMYU character file read failed', { path, error });
      return undefined;
    }
  };
  const chpBytes = await read(chpPath);
  if (chpBytes === undefined) return undefined;
  const file = parsePomyuChara(new TextDecoder('shift_jis').decode(chpBytes));

  const folder = chpPath.slice(0, chpPath.lastIndexOf('/') + 1);
  const lookup = new Map([...files.keys()].map((path) => [path.toLowerCase(), path] as const));
  const textures = new Map<PomyuCharaImageSlot, Texture>();
  await Promise.all(
    (Object.entries(file.images) as [PomyuCharaImageSlot, string][]).map(async ([slot, relPath]) => {
      const path = lookup.get(`${folder}${relPath}`.toLowerCase());
      if (path === undefined) return;
      const bytes = await read(path);
      if (bytes === undefined) return;
      // The select icon is drawn whole; every other image keys out the colour of its bottom-right pixel.
      const texture = await decodeCharaImage(path, bytes, slot !== 'selectCG' && slot !== 'selectCG2P');
      if (texture !== undefined) textures.set(slot, texture);
      else log.info('POMYU character image decode failed', { path });
    }),
  );
  return { file, textures };
}

export function destroyBeatorajaPomyuChara(chara: BeatorajaPomyuChara | undefined): void {
  for (const texture of chara?.textures.values() ?? []) destroyTextureAndRevokeBlobURL(texture, true);
}

/** Makes every pixel of the colour of the bottom-right pixel transparent, in place (RGBA8). */
export function applyPomyuCharaColorKey(pixels: Uint8ClampedArray, width: number, height: number): void {
  if (width <= 0 || height <= 0 || pixels.length < width * height * 4) return;
  const last = (width * height - 1) * 4;
  const [r, g, b, a] = [pixels[last], pixels[last + 1], pixels[last + 2], pixels[last + 3]];
  for (let offset = 0; offset <= last; offset += 4) {
    if (pixels[offset] === r && pixels[offset + 1] === g && pixels[offset + 2] === b && pixels[offset + 3] === a) {
      pixels[offset] = 0;
      pixels[offset + 1] = 0;
      pixels[offset + 2] = 0;
      pixels[offset + 3] = 0;
    }
  }
}

async function decodeCharaImage(path: string, bytes: Uint8Array, colorKey: boolean): Promise<Texture | undefined> {
  let bitmap = await loadImageBitmapFromBytes(path, bytes);
  if (bitmap === undefined) return undefined;
  try {
    if (colorKey) {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context !== null) {
        context.drawImage(bitmap, 0, 0);
        const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
        applyPomyuCharaColorKey(image.data, image.width, image.height);
        bitmap.close();
        bitmap = await createImageBitmap(image);
      }
    }
    const texture = await textureFromBitmap(bitmap, path);
    texture.source.scaleMode = 'nearest';
    texture.label = path;
    texture.source.label = path;
    return texture;
  } catch (error) {
    bitmap.close();
    log.info('POMYU character image upload failed', { path, error });
    return undefined;
  }
}
