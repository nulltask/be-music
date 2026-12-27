import {
  parseBMDSoundDefinition,
  parseBMSExWAV,
  parseBmsWAVCmd,
  planBMDSynthesis,
  resolveBmsExWAVDeclarations,
  resolveBmsWAVResources,
  volWAVToLinearGain,
  type ResolvedChart,
} from '@be-music/chart-model';
import { resolveBMSBase, type BeMusicEvent, type BeMusicJSON } from '@be-music/chart-source';
import type { NonstopKeyAllocator } from './ids.ts';

/** The stitched key of a stage's WAV slot, for the object that plays it when there is one; `undefined` when keys ran out. */
export type StageSampleKey = (key: string, event?: BeMusicEvent) => string | undefined;

/**
 * One stage's keysound allocator: maps a source key to its stitched key, carrying the slot's file, gain, EXWAV and
 * `#WAVCMD` lines over the first time the key is met.
 *
 * With `synthesis` (rule version 7), a `.bmd` stage's synthesizer sounds come along. The stitched chart runs at one
 * tempo, so a slot whose sound lasts differently from object to object becomes one stitched slot for each length, which
 * keeps the length, the font and the voice it has in the stage (`resources.wavSynthesis`).
 */
export function createNonstopWAVAllocator(params: {
  resolved: ResolvedChart;
  target: BeMusicJSON;
  stage: number;
  keys: NonstopKeyAllocator;
  stageKeys: string[];
  assetPath: (kind: 'wav' | 'soundfont', path: string) => string;
  /** The rate the stage plays at (FIT). */
  rate: number;
  /** Whether the slots of a BMS stage keep BMS playback, one voice to a slot, in bmson output. */
  keepsBMSPlayback: boolean;
  synthesis: boolean;
}): StageSampleKey {
  const { resolved, target, stage, keys, stageKeys, assetPath, rate, keepsBMSPlayback, synthesis } = params;
  const { source } = resolved;
  const wavResources = resolveBmsWAVResources(source);
  const wavCommands = source.bms.wavCmds.map((line) => parseBmsWAVCmd(line, resolveBMSBase(source)));
  const plan = synthesis ? planBMDSynthesis(resolved) : undefined;
  // A `#WAVxx` of a `.bmd` chart that defines a sound names no file.
  const pathOf = (path: string): string =>
    synthesis && source.bms.bmd === true && parseBMDSoundDefinition(path) !== undefined ? path : assetPath('wav', path);
  // Every source key gets its own stitched key, even one without a file (it then stays silent), so two stages'
  // keys never meet.
  const known = new Set<string>();
  return (key, event) => {
    const render = event === undefined ? undefined : plan?.renderByEvent.get(event);
    const stitched = keys.keyFor(stage, render === undefined ? key : `${key}@${render.id}`);
    if (stitched === undefined || known.has(stitched)) return stitched;
    known.add(stitched);
    stageKeys.push(stitched);
    if (keepsBMSPlayback) (target.resources.wavSourceFormat ??= {})[stitched] = 'bms';
    const path = wavResources[key];
    if (path !== undefined) target.resources.wav[stitched] = pathOf(path);
    if (render !== undefined && path !== undefined) {
      (target.resources.wavSynthesis ??= {})[stitched] = {
        definition: path,
        bpm: render.bpm,
        ...(render.gateMs !== undefined ? { gateMs: render.gateMs } : {}),
        voice: `${stage}:${plan!.voiceByEvent.get(event!)!}`,
        ...(render.soundFont !== undefined ? { soundFont: assetPath('soundfont', render.soundFont) } : {}),
        ...(rate !== 1 ? { rate } : {}),
      };
    }
    const intrinsicGain = (source.resources.wavGain?.[key] ?? 1) * volWAVToLinearGain(source.bms.volWAV);
    if (!Number.isFinite(intrinsicGain) || intrinsicGain < 0) throw new RangeError(`Invalid stage WAV gain: ${key}`);
    if (intrinsicGain !== 1) (target.resources.wavGain ??= {})[stitched] = intrinsicGain;
    // Only an EXWAV no later #WAV of the slot redefined carries over (#1197).
    const rawExWAV = resolveBmsExWAVDeclarations(source)[key];
    const exWAV = rawExWAV === undefined ? undefined : parseBMSExWAV(rawExWAV);
    if (exWAV && rawExWAV !== undefined) {
      const parameters = [
        ['p', exWAV.pan],
        ['v', exWAV.volumeMillibels],
        ['f', exWAV.frequencyHz],
        ['r', exWAV.rate],
      ].filter((entry) => entry[1] !== undefined);
      target.bms.exWAV[stitched] =
        `${parameters.map(([flag]) => flag).join('')} ${parameters.map(([, value]) => value).join(' ')} ${assetPath('wav', exWAV.filename)}`;
    }
    for (const command of wavCommands) {
      if (command?.slot !== key) continue;
      const parameter = command.param === 'pitch' ? '00' : command.param === 'volume' ? '01' : '02';
      target.bms.wavCmds.push(`${parameter} ${stitched} ${command.value}`);
    }
    return stitched;
  };
}
