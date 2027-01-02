import { distributionPathCollisionKey } from '@be-music/registry-schema';
import { chartFormatOf } from '../src/scan/chart-format.ts';

/** The folder, with its slash, that holds every path; '' when they share none. */
function commonFolder(paths: readonly string[]): string {
  const folders = paths.map((path) => path.split('/').slice(0, -1));
  const first = folders[0] ?? [];
  let length = first.length;
  for (const folder of folders) {
    let same = 0;
    while (same < length && folder[same] === first[same]) same += 1;
    length = same;
  }
  return first
    .slice(0, length)
    .map((name) => `${name}/`)
    .join('');
}

/** The folder a BMS is in: the one that holds its charts, or every file when there is no chart. */
function trackFolder(paths: readonly string[]): string {
  const charts = paths.filter((path) => chartFormatOf(path) !== undefined);
  return commonFolder(charts.length > 0 ? charts : paths);
}

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/**
 * The paths picked files take in a draft that has files (docs/registry-spec.md section 3.1). A pick's own paths depend
 * on how it was made: the same chart is `rain.bms` from a file pick and `rain-fixed/rain.bms` from a renamed folder,
 * while the draft holds `rain/rain.bms`. Of the readings that make sense, the one that replaces the most files wins;
 * without a file to replace, a pick with charts stands in for the BMS's folder and any other goes into it. A file
 * whose path differs from the draft's only in case or normalization takes the draft's.
 */
export function alignPaths(picked: readonly string[], existing: readonly string[]): string[] {
  if (existing.length === 0) return [...picked];
  const held = new Map(existing.map((path) => [distributionPathCollisionKey(path), path]));
  const root = trackFolder(existing);
  const own = trackFolder(picked);
  const moved = picked.map((path) => root + (path.startsWith(own) ? path.slice(own.length) : path));
  const inside = picked.map((path) => root + path);
  const matches = (paths: readonly string[]) =>
    paths.filter((path) => held.has(distributionPathCollisionKey(path))).length;
  const hasChart = picked.some((path) => chartFormatOf(path) !== undefined);
  let best: readonly string[] = hasChart ? moved : inside;
  for (const reading of [picked, moved, inside]) if (matches(reading) > matches(best)) best = reading;
  if (matches(picked) === matches(best) && matches(best) > 0) best = picked;

  // A file picked without its folder replaces the only file of its name, wherever that is.
  const byName = new Map<string, string | undefined>();
  for (const path of existing) {
    const name = distributionPathCollisionKey(fileName(path));
    byName.set(name, byName.has(name) ? undefined : path);
  }
  const loose = picked.every((path) => !path.includes('/'));
  const aligned = best.map((path, index) => {
    const same = held.get(distributionPathCollisionKey(path));
    return same ?? (loose ? byName.get(distributionPathCollisionKey(picked[index]!)) : undefined) ?? path;
  });
  return new Set(aligned.map(distributionPathCollisionKey)).size === aligned.length ? aligned : [...picked];
}

/**
 * The draft's files a pick leaves out when the pick looks like the whole BMS: it has a chart, and it is a folder or a
 * ZIP or holds at least half of the draft's files. The author then says whether those files stay. Nothing for any
 * other pick, which only adds and replaces.
 */
export function leftOut<T extends { path: string }>(
  picked: readonly string[],
  existing: readonly T[],
  packed: boolean,
): T[] {
  const paths = new Set(picked);
  const rest = existing.filter((file) => !paths.has(file.path));
  const whole = packed || (existing.length - rest.length) * 2 >= existing.length;
  return whole && picked.some((path) => chartFormatOf(path) !== undefined) ? rest : [];
}

/** What happens to the files a whole BMS leaves out: they stay, they go, or the author picks again. */
export type RestChoice = 'keep' | 'replace' | 'cancel';

/** The files an author picked for one draft, and what becomes of the files the draft has already. */
export class PickedBMS<T extends { path: string; unreferenced?: boolean }> {
  files: T[];
  /** The draft's files the pick leaves out, while the author has yet to say whether they stay. */
  rest: string[] | undefined;
  /** The uploads that leave the draft once the picked files are in. */
  removing: string[] = [];
  /** The files of the pick that are not uploaded, as no chart names them. */
  unreferenced: string[] = [];
  /** Whether the pick was searched for such files. */
  checked = false;
  readonly #packed: boolean;
  #aligned = false;
  #choice: 'keep' | 'replace' | undefined;

  constructor(files: T[], packed = false) {
    this.files = files;
    this.#packed = packed;
  }

  /**
   * Gives the files their paths in the draft and settles which of `existing` go. Returns false, with `rest` set, when
   * the author has to choose first.
   */
  settle(existing: readonly { id: string; path: string }[]): boolean {
    // What is left out of the upload was still picked: the draft's file of that path is none the pick lacks.
    const paths = () => [...this.files.map((file) => file.path), ...this.unreferenced];
    if (!this.#aligned) {
      const aligned = alignPaths(
        this.files.map((file) => file.path),
        existing.map((file) => file.path),
      );
      this.files = this.files.map((file, index) => ({ ...file, path: aligned[index]! }));
      this.#aligned = true;
    }
    const rest = leftOut(paths(), existing, this.#packed);
    if (rest.length > 0 && this.#choice === undefined) {
      this.rest = rest.map((file) => file.path);
      return false;
    }
    const replace = this.#choice === 'replace';
    const picked = new Set(paths());
    // A chart of the draft that the pick lacks, and that stays, may name the files the picked charts do not.
    const judged = replace || !existing.some(({ path }) => chartFormatOf(path) !== undefined && !picked.has(path));
    if (judged) this.dropUnreferenced();
    const dropped = new Set(this.unreferenced);
    this.removing = [...(replace ? rest : []), ...existing.filter(({ path }) => dropped.has(path))].map(({ id }) => id);
    return true;
  }

  /** Marks the files at `paths`, which no picked chart names. They go once it is clear that no other chart does. */
  markUnreferenced(paths: ReadonlySet<string>): void {
    this.checked = true;
    this.files = this.files.map((file) => (paths.has(file.path) ? { ...file, unreferenced: true } : file));
  }

  /** Leaves the marked files out of the upload. */
  dropUnreferenced(): void {
    const dropped = this.files.filter((file) => file.unreferenced);
    if (dropped.length === 0) return;
    this.unreferenced.push(...dropped.map((file) => file.path));
    this.files = this.files.filter((file) => !file.unreferenced);
  }

  /** Takes the author's choice, which holds for every retry of this pick. */
  decide(choice: RestChoice): void {
    this.rest = undefined;
    if (choice === 'cancel') this.files = [];
    else this.#choice = choice;
  }
}
