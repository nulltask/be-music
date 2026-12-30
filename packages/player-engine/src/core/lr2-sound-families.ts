import { listWAVDeclarations, wavNameBytePrefixOfText } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * LR2's loader groups WAV declarations by the first two original filename bytes, in file order. `chart` is one whose
 * control flow is resolved, which puts the lines of the branches taken among the others.
 */
export function resolveLR2SoundFamilies(chart: BeMusicJSON): number[] {
  const families = Array<number>(1296).fill(0);
  const groups = new Map<string, number>();
  const prefixes = chart.bms.wavNameBytePrefixes ?? {};
  for (const { id, path } of listWAVDeclarations(chart)) {
    // Only a name whose text does not tell its bytes is listed; an unlisted one may read as a member of every object.
    let prefix = Object.hasOwn(prefixes, path) ? prefixes[path] : wavNameBytePrefixOfText(path);
    if (prefix === undefined) {
      // A text-only caller must supply the original bytes of a name that is not ASCII.
      throw new RangeError(
        'LR2 sound-family conversion requires original filename bytes; parse the source with parseBMSBytes.',
      );
    }
    if (!/^(?:[0-9a-f]{2}){1,2}$/i.test(prefix)) throw new RangeError('Invalid original WAV filename byte prefix.');
    prefix = prefix.toLowerCase();
    let group = groups.get(prefix);
    if (group === undefined) {
      group = groups.size;
      groups.set(prefix, group);
    }
    families[Number.parseInt(id, 36)] = group;
  }
  return families;
}
