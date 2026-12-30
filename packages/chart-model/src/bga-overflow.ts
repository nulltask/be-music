import type { BeMusicJSON } from '@be-music/chart-source';

/** The BMS BGA canvas an overflowing image is measured against, unless a bmson chart names another. */
const BMS_BGA_BASE_SIZE = 256;

/** The newest a song folder's oldest file may be for the BGA to overflow without a header: the end of 2010 (UTC). */
const AUTO_OVERFLOW_LATEST_FILE_TIME = Date.UTC(2011, 0, 1);

/**
 * KaleidBeat's BGA overflow (`#BGAOVERFLOW`, bmson `bga.overflow`): an image larger than the base canvas keeps its scale
 * and spills out of the BGA frame instead of being fitted into it.
 */
export interface BGAOverflow {
  /** `#BGAOVERFLOW Y` / bmson `center`: the image may spill above the frame too, centred on it. */
  readonly up: boolean;
  /** The canvas the BGA frame stands for, in image pixels: 256 x 256 for BMS. */
  readonly baseWidth: number;
  readonly baseHeight: number;
}

/**
 * The overflow the chart declares: a {@link BGAOverflow} when it turns it on, `null` when it turns it off, and
 * `undefined` when it says nothing, which leaves the choice to {@link detectBGAOverflow}. `#BGAOVERFLOW` takes `0`, `1`
 * or `Y` in any case; any other value says nothing. A bmson chart's `bga.overflow` is `true`, `false` or
 * `{ enabled, base_width, base_height, center }`.
 */
export function readBGAOverflowDeclaration(json: Pick<BeMusicJSON, 'bms' | 'bmson'>): BGAOverflow | null | undefined {
  const bmson = json.bmson?.bga?.extraFields?.overflow;
  if (bmson !== undefined) return readBmsonOverflow(bmson);
  switch (json.bms.bgaOverflow?.trim().toUpperCase()) {
    case '0':
      return null;
    case '1':
      return { up: false, baseWidth: BMS_BGA_BASE_SIZE, baseHeight: BMS_BGA_BASE_SIZE };
    case 'Y':
      return { up: true, baseWidth: BMS_BGA_BASE_SIZE, baseHeight: BMS_BGA_BASE_SIZE };
    case undefined:
    default:
      return undefined;
  }
}

function readBmsonOverflow(value: unknown): BGAOverflow | null | undefined {
  if (value === true) return { up: false, baseWidth: BMS_BGA_BASE_SIZE, baseHeight: BMS_BGA_BASE_SIZE };
  if (value === false) return null;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const fields = value as Record<string, unknown>;
  if (fields.enabled === false) return null;
  if (fields.enabled !== true) return undefined;
  return {
    up: fields.center === true,
    baseWidth: positiveSize(fields.base_width),
    baseHeight: positiveSize(fields.base_height),
  };
}

function positiveSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : BMS_BGA_BASE_SIZE;
}

/** What {@link detectBGAOverflow} looks at when a chart declares no overflow. */
export interface BGAOverflowEvidence {
  /** The paths of every `#BMPxx`. */
  readonly imagePaths: readonly string[];
  /** The pixel size of each image that loaded. */
  readonly imageSizes: ReadonlyArray<{ readonly width: number; readonly height: number }>;
  /** When the oldest file directly in the song folder was last changed (ms since the epoch); `undefined` if unknown. */
  readonly oldestFileTime: number | undefined;
}

/**
 * KaleidBeat's guess for a chart without `#BGAOVERFLOW`: the BGA overflows when every `#BMP` is a `.bmp` file (no
 * video, PNG or JPEG), the images include a 256 x 256 one and a larger one, and the oldest file in the song folder dates
 * from 2010 or earlier. An unknown date never passes.
 */
export function detectBGAOverflow(evidence: BGAOverflowEvidence): boolean {
  if (evidence.imagePaths.length === 0) return false;
  if (!evidence.imagePaths.every((path) => /\.bmp$/iu.test(path.trim()))) return false;
  const hasBase = evidence.imageSizes.some(
    ({ width, height }) => width === BMS_BGA_BASE_SIZE && height === BMS_BGA_BASE_SIZE,
  );
  const hasLarger = evidence.imageSizes.some(
    ({ width, height }) => width > BMS_BGA_BASE_SIZE || height > BMS_BGA_BASE_SIZE,
  );
  if (!hasBase || !hasLarger) return false;
  return evidence.oldestFileTime !== undefined && evidence.oldestFileTime < AUTO_OVERFLOW_LATEST_FILE_TIME;
}

/** The chart's overflow: its declaration, else KaleidBeat's guess from `evidence`; `undefined` when the BGA stays in. */
export function resolveBGAOverflow(
  json: Pick<BeMusicJSON, 'bms' | 'bmson'>,
  evidence: BGAOverflowEvidence,
): BGAOverflow | undefined {
  const declared = readBGAOverflowDeclaration(json);
  if (declared !== undefined) return declared ?? undefined;
  return detectBGAOverflow(evidence)
    ? { up: false, baseWidth: BMS_BGA_BASE_SIZE, baseHeight: BMS_BGA_BASE_SIZE }
    : undefined;
}
