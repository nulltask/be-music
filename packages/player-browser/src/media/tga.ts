export interface TGADecodeOptions {
  /** The colour made transparent in a true-colour picture. */
  transparentColor?: { readonly r: number; readonly g: number; readonly b: number } | undefined;
  /** Makes the pure black of a true-colour picture transparent. */
  keyOutBlack?: boolean;
  /** Takes a 32-bit picture whose descriptor declares no alpha bits as opaque. */
  ignoreUndeclaredAlpha?: boolean;
}

export interface TGAPixels {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

/**
 * Decodes an uncompressed or RLE true-colour / grayscale TGA into RGBA pixels from the top left. `undefined` for a
 * truncated file and for variants it doesn't handle (colour-mapped, 15/16-bit); an RLE one that ends between two packets
 * keeps the pixels it has.
 */
export function decodeTGAPixels(bytes: Uint8Array, options: TGADecodeOptions = {}): TGAPixels | undefined {
  if (bytes.length < 18) return undefined;
  const colorMapType = bytes[1]!;
  const imageType = bytes[2]!;
  const width = bytes[12]! | (bytes[13]! << 8);
  const height = bytes[14]! | (bytes[15]! << 8);
  const bitsPerPixel = bytes[16]!;
  const descriptor = bytes[17]!;
  const isRLE = imageType === 10 || imageType === 11;
  const isGrayscale = (imageType === 3 || imageType === 11) && bitsPerPixel === 8;
  const isTrueColor = (imageType === 2 || imageType === 10) && (bitsPerPixel === 24 || bitsPerPixel === 32);
  if (colorMapType !== 0 || width === 0 || height === 0 || !(isGrayscale || isTrueColor)) return undefined;

  const pixelCount = width * height;
  const data = new Uint8ClampedArray(pixelCount * 4);
  const bytesPerPixel = bitsPerPixel / 8;
  const readsAlpha = bitsPerPixel === 32 && !(options.ignoreUndeclaredAlpha === true && (descriptor & 15) === 0);
  const key = isTrueColor ? options.transparentColor : undefined;
  const keyOutBlack = isTrueColor && options.keyOutBlack === true;
  // The pixels are stored from any corner: `target` steps along a row and turns to the next one at `rowEnd`.
  const step = (descriptor & 0x10) !== 0 ? -4 : 4;
  const rowStep = (descriptor & 0x20) !== 0 ? width * 4 : width * -4;
  const turn = rowStep - step * width;
  let target = (rowStep > 0 ? 0 : (height - 1) * width * 4) + (step > 0 ? 0 : (width - 1) * 4);
  let rowEnd = width;
  let written = 0;
  let source = 18 + bytes[0]!;

  while (written < pixelCount) {
    // An uncompressed picture is one packet of all its pixels.
    let count = pixelCount - written;
    let repeats = false;
    if (isRLE) {
      if (source >= bytes.length) break;
      const packet = bytes[source]!;
      source += 1;
      repeats = (packet & 0x80) !== 0;
      if ((packet & 0x7f) + 1 > count) return undefined;
      count = (packet & 0x7f) + 1;
    }
    if (source + (repeats ? 1 : count) * bytesPerPixel > bytes.length) return undefined;
    const sourceStep = repeats ? 0 : bytesPerPixel;
    for (const end = written + count; written < end; source += sourceStep) {
      const blue = bytes[source]!;
      const green = isGrayscale ? blue : bytes[source + 1]!;
      const red = isGrayscale ? blue : bytes[source + 2]!;
      data[target] = red;
      data[target + 1] = green;
      data[target + 2] = blue;
      data[target + 3] =
        (key !== undefined && red === key.r && green === key.g && blue === key.b) ||
        (keyOutBlack && (red | green | blue) === 0)
          ? 0
          : readsAlpha
            ? bytes[source + 3]!
            : 255;
      target += step;
      written += 1;
      if (written === rowEnd) {
        target += turn;
        rowEnd += width;
      }
    }
    if (repeats) source += bytesPerPixel;
  }
  return { data, width, height };
}
