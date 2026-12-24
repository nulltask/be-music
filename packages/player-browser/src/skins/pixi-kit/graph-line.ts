import type { BeMusicRect } from '@be-music/player-skin-sdk';

/**
 * The polyline `[x0, y0, x1, y1, …]` of a result graph in `rect`, up to `progress` (0..1) of its width: `points` run 0..1
 * both ways, `y` upward. The graphs sample on every judgment, so samples a few milliseconds apart (a judgment and an empty
 * POOR) sit within a fraction of a pixel: those are thinned out, as a near-zero-length segment breaks a stroke's joins
 * into stray fans. Always at least a segment, and empty without points or progress.
 */
export function resolveGraphLine(
  { x, y, w, h }: BeMusicRect,
  points: ReadonlyArray<{ x: number; y: number }>,
  progress: number,
): number[] {
  if (points.length === 0 || !(progress > 0)) return [];
  const clamp = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);
  const path: number[] = [];
  let previous = points[0]!;
  path.push(x + clamp(previous.x) * w, y + (1 - clamp(previous.y)) * h);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index]!;
    if (clamp(point.x) > progress) {
      const span = clamp(point.x) - clamp(previous.x);
      const t = span > 0 ? (progress - clamp(previous.x)) / span : 0;
      path.push(x + progress * w, y + (1 - (clamp(previous.y) + (clamp(point.y) - clamp(previous.y)) * t)) * h);
      break;
    }
    path.push(x + clamp(point.x) * w, y + (1 - clamp(point.y)) * h);
    previous = point;
  }
  const line = thinPolyline(path, 1);
  if (line.length < 4) line.push(line[0]! + 0.5, line[1]!);
  return line;
}

/**
 * The polyline `[x0, y0, x1, y1, …]` without the points closer than `minGap` to the last point kept. The first and last
 * points stay: the last replaces a kept point too close to it, so the line still ends where it did.
 */
export function thinPolyline(path: readonly number[], minGap: number): number[] {
  if (path.length <= 4) return [...path];
  const line = [path[0]!, path[1]!];
  const near = (x: number, y: number) => Math.hypot(x - line[line.length - 2]!, y - line[line.length - 1]!) < minGap;
  for (let index = 2; index < path.length - 2; index += 2) {
    if (!near(path[index]!, path[index + 1]!)) line.push(path[index]!, path[index + 1]!);
  }
  const lastX = path[path.length - 2]!;
  const lastY = path[path.length - 1]!;
  if (line.length > 2 && near(lastX, lastY)) line.length -= 2;
  line.push(lastX, lastY);
  return line;
}
