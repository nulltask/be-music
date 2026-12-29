import { normalizeObjectKey, type BeMusicJSON } from '@be-music/chart-source';
import type { ActiveControlFlowEntry } from './control-flow.ts';

/** A `#WAVxx` line, with the name it gives the id. */
export interface WAVDeclaration {
  readonly id: string;
  readonly path: string;
}

const WAV_COMMAND = /^WAV([0-9A-Z]{2})$/;

/**
 * The `#WAVxx` lines of a chart in file order (`bms.wavLines`), those a later line replaces included. Lines inside control
 * flow are not among them until it is resolved. An id the list does not have, as one added in an editor, comes after it.
 *
 * The last line of an id always has the name the chart plays (`resources.wav`), whatever `bms.wavLines` says: an edit can
 * leave the lines of a branch at another place than they had in the file.
 */
export function listWAVDeclarations({ bms, resources }: Pick<BeMusicJSON, 'bms' | 'resources'>): WAVDeclaration[] {
  const declarations: WAVDeclaration[] = [];
  const rest = new Set(Object.keys(resources.wav).sort());
  const lastLines = new Map((bms.wavLines ?? []).map(({ id }, index) => [id, index]));
  for (const [index, { id, path }] of (bms.wavLines ?? []).entries()) {
    const current = resources.wav[id];
    // An id that was taken out of the chart.
    if (current === undefined) continue;
    declarations.push({ id, path: path === undefined || lastLines.get(id) === index ? current : path });
    rest.delete(id);
  }
  for (const id of rest) declarations.push({ id, path: resources.wav[id]! });
  return declarations;
}

/** Keeps the order of `declarations`, every `#WAVxx` line of `json`, in its `bms.wavLines`. */
export function keepWAVDeclarations(json: BeMusicJSON, declarations: readonly WAVDeclaration[]): void {
  if (declarations.every(({ id }, index) => index === 0 || declarations[index - 1]!.id < id)) {
    delete json.bms.wavLines;
    return;
  }
  json.bms.wavLines = declarations.map(({ id, path }) => (path === json.resources.wav[id] ? { id } : { id, path }));
}

/**
 * The `#WAVxx` lines of a chart whose control flow takes the branches of `active`, each at its place in the file.
 * `undefined` when no branch taken has one, which leaves the order of `chart` as it is.
 */
export function mergeBranchWAVDeclarations(
  chart: BeMusicJSON,
  active: readonly ActiveControlFlowEntry[],
): WAVDeclaration[] | undefined {
  const branches: Array<WAVDeclaration & { readonly above: number }> = [];
  for (const entry of active) {
    if (entry.kind !== 'header' || entry.value.length === 0) continue;
    const id = WAV_COMMAND.exec(entry.command)?.[1];
    if (id === undefined) continue;
    branches.push({
      id: normalizeObjectKey(id),
      path: entry.value,
      above: entry.wavLinesAbove ?? Number.POSITIVE_INFINITY,
    });
  }
  if (branches.length === 0) return undefined;
  const outside = listWAVDeclarations(chart);
  const merged: WAVDeclaration[] = [];
  let next = 0;
  for (const { id, path, above } of branches) {
    while (next < outside.length && next < above) merged.push(outside[next++]!);
    merged.push({ id, path });
  }
  return merged.concat(outside.slice(next));
}
