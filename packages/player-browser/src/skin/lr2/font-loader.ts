import { Texture } from 'pixi.js';
import {
  decodeDDSImageData,
  decodeTGA,
  isTGAImage,
  parseLR2Font,
  type LR2BitmapFont,
  type LR2Skin,
  openDxaArchive,
  readLR2FileBytes,
  type LR2SkinFileEntry,
} from '@be-music/skin-lr2';
import { normalizePath } from '@be-music/shared-utils/core';
import type { LR2LoadedFont } from './bitmap-text.ts';
import { loadTextureFromBytes as loadImageTextureFromBytes } from '../../media/textures.ts';
import { yieldToTask } from '../../compute/yield.ts';
import { logger } from '../../logger.ts';

const log = logger('lr2-font');

/** The `#LR2FONT` slots an LR2 skin draws with: those of its texts and of the titles on its bars. */
export function listUsedLR2FontSlots(skin: Pick<LR2Skin, 'texts' | 'barLayout'>): Set<number> {
  const slots = new Set(skin.texts.map((text) => text.font));
  for (const title of skin.barLayout.titles) if (title !== undefined) slots.add(title.font);
  return slots;
}

/**
 * Loads the `#LR2FONT` declarations of a skin that are in `used` ({@link listUsedLR2FontSlots}); their sheets take
 * megabytes, and themes declare one list of fonts for all their screens.
 * Skipping a sheet preserves the original font indices referenced by `#SRC_TEXT`.
 *
 * Each declared path can resolve to either:
 *
 * - A bare `.lr2font` text file (with sibling PNGs / BMPs) — the most permissive path; works as long as the user has
 *   extracted the LR2 default theme's `.dxa` archives ahead of time using the bundled DXA extraction tool.
 * - A `.dxa` archive containing the `.lr2font` plus its images — we attempt to read it, but DXA decryption isn't
 *   implemented yet so encrypted archives (the LR2 default theme bundles) silently fall through to the system-font
 *   path.
 *
 * Failures are non-fatal: the returned map only contains fonts that loaded successfully. Missing entries make
 * `LR2SkinText` use the system-font fallback for that font index, which still produces readable text.
 */
export async function loadSkinBitmapFonts(
  fontPaths: ReadonlyArray<string>,
  files: ReadonlyMap<string, LR2SkinFileEntry>,
  used: ReadonlySet<number>,
): Promise<Map<number, LR2LoadedFont>> {
  const declared = fontPaths.filter((path) => path.length > 0).length;
  log.info(`start: ${declared}/${fontPaths.length} non-empty font slots, ${files.size} files in source`);
  const out = new Map<number, LR2LoadedFont>();
  await Promise.all(
    fontPaths.map(async (path, index) => {
      if (path.length === 0 || !used.has(index)) return;
      const loaded = await tryLoadFont(path, files);
      if (loaded) out.set(index, loaded);
    }),
  );
  log.info(`done: loaded ${out.size}/${declared} bitmap fonts`);
  return out;
}

async function tryLoadFont(
  declaredPath: string,
  files: ReadonlyMap<string, LR2SkinFileEntry>,
): Promise<LR2LoadedFont | undefined> {
  const lower = declaredPath.toLowerCase();
  const direct = lookupCaseInsensitive(files, declaredPath, readFontFile);
  // Direct hit on a `.dxa` declaration.
  if (lower.endsWith('.dxa')) {
    if (!direct) {
      log.info(`miss: declared .dxa not found in source: ${declaredPath}`);
      return undefined;
    }
    return loadFontFromDxa(direct, declaredPath);
  }
  // Direct hit on a bare `.lr2font` text file (already-extracted theme).
  if (lower.endsWith('.lr2font') && direct) {
    return loadFontFromBareFile(direct, declaredPath, files);
  }
  // LR2 default-theme convention: skin CSV references e.g. `Select/optionfont/font.lr2font` even though no such
  // directory exists — the actual content sits inside `Select/optionfont.dxa`. LR2 strips the trailing
  // `<basename>/<basename>.lr2font` suffix and tries the `.dxa` next to it. We mirror that here.
  if (lower.endsWith('.lr2font')) {
    const archivePath = collapseLR2FontDirectoryToDxa(declaredPath);
    if (archivePath) {
      const archive = lookupCaseInsensitive(files, archivePath, readFontFile);
      if (archive) return loadFontFromDxa(archive, archivePath);
      log.info(`miss: collapsed-dir .dxa not found: ${declaredPath} → tried ${archivePath}`);
    }
  }
  // Some themes name the path without an extension. Try both common siblings before giving up.
  const dxa = lookupCaseInsensitive(files, `${declaredPath}.dxa`, readFontFile);
  if (dxa) return loadFontFromDxa(dxa, declaredPath);
  const lr2font = lookupCaseInsensitive(files, `${declaredPath}.lr2font`, readFontFile);
  if (lr2font) return loadFontFromBareFile(lr2font, declaredPath, files);
  // Nothing matched — emit a diagnostic listing the candidate paths we tried so the user can match against their actual
  // file layout. The most common cause is a filename-encoding mismatch (Shift-JIS path in the CSV vs. UTF-8 keys in the
  // source files map) or a directory-loader that skipped binary files entirely.
  log.info(
    `miss: no matching file for declared path "${declaredPath}" ` +
      `(tried direct, collapsed .dxa, suffix .dxa, suffix .lr2font)`,
  );
  return undefined;
}

/**
 * Returns the `.dxa` archive path corresponding to LR2's "directory-pretending-to-be-an-archive" convention. The skin
 * CSV references e.g. `Select/optionfont/font.lr2font` and LR2, when the directory doesn't exist, falls back to
 * `Select/optionfont.dxa` (the parent directory's name becomes the archive name; the leaf `.lr2font` filename is
 * whatever the archive packs internally).
 */
function collapseLR2FontDirectoryToDxa(declaredPath: string): string | undefined {
  const normalized = declaredPath.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash <= 0) return undefined;
  return `${normalized.slice(0, lastSlash)}.dxa`;
}

/**
 * The characters of the fonts read so far, by the file of a skin they come from: a `.lr2font`, or a `.dxa` that holds
 * one. A Japanese font lists thousands, and every screen of a song loads its fonts anew.
 */
const readFonts = new WeakMap<LR2SkinFileEntry, LR2BitmapFont>();

/** A file a font is declared by. */
interface FontFile {
  readonly entry: LR2SkinFileEntry;
  /** Its bytes, unless its font was read before: a file in an archive is unpacked at every read. */
  readonly bytes: Uint8Array | undefined;
}

function readFontFile(entry: LR2SkinFileEntry | undefined): FontFile | undefined {
  if (entry === undefined) return undefined;
  if (readFonts.has(entry)) return { entry, bytes: undefined };
  const bytes = readLR2FileBytes(entry);
  return bytes && { entry, bytes };
}

/** The font of a file, read from the text of its `.lr2font` the first time; `undefined` for one that cannot be. */
function readFontOnce(file: FontFile, readText: () => Uint8Array | undefined): LR2BitmapFont | undefined {
  const known = readFonts.get(file.entry);
  if (known !== undefined) return known;
  const bytes = readText();
  const text = bytes && decodeText(bytes);
  if (!text) return undefined;
  const font = parseLR2Font(text);
  readFonts.set(file.entry, font);
  return font;
}

async function loadFontFromBareFile(
  file: FontFile,
  fontPath: string,
  files: ReadonlyMap<string, LR2SkinFileEntry>,
): Promise<LR2LoadedFont | undefined> {
  const font = readFontOnce(file, () => file.bytes);
  if (font === undefined) return undefined;
  const fontDir = directoryOf(fontPath);
  const textures = await loadFontTextures(font, fontPath, (relPath) => {
    const resolved = joinRelative(fontDir, relPath);
    return lookupCaseInsensitive(files, resolved, readLR2FileBytes);
  });
  return { font, textures };
}

async function loadFontFromDxa(file: FontFile, fontPath: string): Promise<LR2LoadedFont | undefined> {
  const bytes = file.bytes ?? readLR2FileBytes(file.entry);
  const archive = bytes && openDxaArchive(bytes);
  if (!archive) {
    // Decode failed — most often because the archive is encrypted (the LR2 default theme bundles use a non-default key
    // we can't recover) or because the format isn't a DXA V3 we recognize. The renderer falls back to a system font so
    // the scene is still legible. Logged once per font path at INFO since this is expected on
    // user-shipped themes; not a warning.
    log.info(`DXA decode failed: ${fontPath} (encrypted or unsupported)`);
    return undefined;
  }
  // Build an in-archive lookup map so the .lr2font's relative image references resolve to the archive's files.
  const archiveFiles = new Map(archive.files.map((file) => [normalizePath(file.path).toLowerCase(), file]));
  const lr2FontFile = archive.files.find((file) => file.path.toLowerCase().endsWith('.lr2font'));
  if (!lr2FontFile) {
    log.info(`DXA decoded OK but contained no .lr2font: ${fontPath}`);
    return undefined;
  }
  const font = readFontOnce(file, () => lr2FontFile.read());
  if (font === undefined) {
    log.info(`DXA .lr2font text decode failed: ${fontPath}`);
    return undefined;
  }
  const textures = await loadFontTextures(font, fontPath, (relPath) => {
    const normalized = normalizePath(relPath).toLowerCase();
    return archiveFiles.get(normalized)?.read();
  });
  // Success path — log so the user can confirm which fonts came through the DXA pipeline at runtime. Also emits the
  // texture count, which is the easiest cue when a font decodes but its sibling images don't (zero textures → no glyph
  // is drawn even though the layout is correct).
  log.info(`DXA decoded OK: ${fontPath} (${archive.files.length} entries, ${textures.size} textures)`);
  return { font, textures };
}

async function loadFontTextures(
  font: LR2BitmapFont,
  fontPath: string,
  resolver: (relativePath: string) => Uint8Array | undefined,
): Promise<Map<number, Texture>> {
  const out = new Map<number, Texture>();
  // A font may declare sheets no character is on; tricoro's bar font declares six it does not ship.
  const drawn = new Set([...font.glyphs.values()].map((glyph) => glyph.gr));
  const lost: string[] = [];
  await Promise.all(
    [...font.images.entries()].map(async ([gr, relPath]) => {
      // One sheet a task: a font has megabytes of them, and unpacking them all at once holds up the frames of the screen.
      await yieldToTask();
      const bytes = resolver(relPath);
      const texture = bytes && (await loadTextureFromBytes(bytes, relPath));
      if (texture) out.set(gr, texture);
      else if (drawn.has(gr)) lost.push(`${relPath} (${bytes ? 'cannot be decoded' : 'not found'})`);
    }),
  );
  // The characters on a lost sheet are not drawn, which reads as a hole in the text.
  if (lost.length > 0) log.warn(`font ${fontPath} lacks sheets: ${lost.sort().join(', ')}`);
  return out;
}

async function loadTextureFromBytes(bytes: Uint8Array, relPath: string): Promise<Texture | undefined> {
  const ext = (relPath.toLowerCase().split('.').pop() ?? 'png').replace(/[^a-z0-9]/g, '');
  // TGA branch — browsers don't natively decode TrueVision Targa, so we run our own decoder and upload the raw RGBA
  // pixels via `createImageBitmap`. The LR2 default theme ships every font texture as `.tga`, so this is the hot path
  // for that bundle.
  if (ext === 'tga' || isTGAImage(bytes)) {
    return loadTGATexture(bytes, relPath);
  }
  // DDS branch — modern LR2 themes (LITONE4 etc.) ship bitmap-font textures as `.dds` (typically uncompressed
  // 32-bit BGRA inside a DXA archive). Browsers don't decode DDS natively; running it through `Assets.load(blobURL)`
  // makes Pixi resolve the URL with a null texture (the loader treats unrecognised payloads as a soft failure),
  // which then crashed `attachBlobURLToTexture(null, url)` with `Cannot set properties of null (...)`. Pre-decode via
  // {@link decodeDDSImageData} bypasses Pixi's URL pipeline entirely and produces the same texture shape as the TGA
  // branch — same canvas → `Texture.from(canvas)` chain so chroma keying / nearest sampling stays consistent.
  if (ext === 'dds') {
    return loadDDSTexture(bytes, relPath);
  }
  // Blob URLs carry no extension for Pixi's asset parser selection. Use the shared byte decoder,
  // which detects PNG/BMP/JPEG directly (WMIX_HD mixes PNG and TGA sheets in a single font).
  return loadImageTextureFromBytes(relPath, bytes);
}

/**
 * Decodes a DDS font sheet into a Pixi `Texture`. The (compressed) variants that aren't supported yet return `undefined`
 * (a soft failure: the glyphs on that sheet are not drawn).
 */
function loadDDSTexture(bytes: Uint8Array, relPath: string): Texture | undefined {
  const decoded = decodeDDSImageData(bytes);
  if (!decoded) {
    // `decodeDDSImageData` returns undefined for DXT-compressed / non-32-bit / DX10-header DDS variants. Logged at
    // INFO since "unsupported variant" is expected for some themes and the chrome stays usable via system-font
    // fallback.
    log.info(`unsupported DDS variant: ${relPath} (compressed or non-BGRA32) — falling back`);
    return undefined;
  }
  return textureOfPixels(decoded.rgba, decoded.width, decoded.height);
}

function loadTGATexture(bytes: Uint8Array, relPath: string): Texture | undefined {
  const decoded = decodeTGA(bytes);
  if (!decoded) {
    log.warn(`failed to decode TGA ${relPath}`);
    return undefined;
  }
  return textureOfPixels(decoded.data, decoded.width, decoded.height);
}

/**
 * Paints decoded RGBA pixels on an offscreen canvas and hands that to Pixi as a texture source. Returns `undefined`
 * where the runtime has no `OffscreenCanvas` (Node test environments).
 */
function textureOfPixels(rgba: Uint8ClampedArray, width: number, height: number): Texture | undefined {
  if (typeof OffscreenCanvas === 'undefined') return undefined;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  // The decoders fill a regular `ArrayBuffer`, which `ImageData` takes over as it is.
  ctx.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return Texture.from(canvas as unknown as HTMLCanvasElement);
}

function decodeText(bytes: Uint8Array): string | undefined {
  // `.lr2font` files are SHIFT-JIS in practice (FontUtil's output uses the LR2-era default codepage). Fall back to
  // UTF-8 so a hand-edited UTF-8 file still parses.
  try {
    const sjis = new TextDecoder('shift-jis', { fatal: false }).decode(bytes);
    if (looksLikeFontText(sjis)) return sjis;
  } catch {
    // not available in the runtime — fall through
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return undefined;
  }
}

function looksLikeFontText(text: string): boolean {
  return /^\s*#[STMR]\b/m.test(text);
}

function directoryOf(path: string): string {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return slash >= 0 ? path.slice(0, slash) : '';
}

function joinRelative(base: string, rel: string): string {
  // `.lr2font` references use Windows conventions (`..\foo\bar.png`). Normalize to forward slashes and resolve `.` /
  // `..` segments against `base`.
  const segments = `${base}/${rel}`.replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const seg of segments) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      stack.pop();
      continue;
    }
    stack.push(seg);
  }
  return stack.join('/');
}

/** What `read` gives of the file of a path; one it gives nothing for, as it is damaged, makes way for the next match. */
function lookupCaseInsensitive<Value>(
  files: ReadonlyMap<string, LR2SkinFileEntry>,
  path: string,
  read: (entry: LR2SkinFileEntry | undefined) => Value | undefined,
): Value | undefined {
  const direct = read(files.get(path));
  if (direct !== undefined) return direct;
  const target = normalizePath(path).toLowerCase();
  // Suffix-match fallback. Common case: the user dropped the `LR2beta3/` parent folder, so file keys look like
  // `LR2beta3/LR2files/Theme/LR2/Select/barfnt.dxa` while the skin CSV declares `LR2files/Theme/LR2/Select/barfnt.dxa`.
  // Treat any key that ends with `/<target>` as a match. Among multiple candidates we pick the shortest — the one whose
  // extra prefix is the smallest, which is the most-specific mount under the user-dropped root.
  const suffix = `/${target}`;
  const exact: string[] = [];
  const nested: string[] = [];
  for (const key of files.keys()) {
    const normalized = normalizePath(key).toLowerCase();
    if (normalized === target) exact.push(key);
    else if (normalized.endsWith(suffix)) nested.push(key);
  }
  // Only the match taken is read: a file in an archive is unpacked as it is.
  for (const key of [...exact, ...nested.sort((left, right) => left.length - right.length)]) {
    const found = read(files.get(key));
    if (found !== undefined) return found;
  }
  return undefined;
}
