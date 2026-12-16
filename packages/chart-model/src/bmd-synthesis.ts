import type { BeMusicEvent } from '@be-music/chart-source';
import { parseBMDSoundDefinition, type BMDSoundDefinition } from './bmd-sound.ts';
import type { ResolvedChart } from './resolved-chart.ts';

/** One sound a `.bmd` chart needs rendered: a definition at the BPM that gives its ticks their length. */
export interface BMDSoundRender {
  /** Names the render within the chart: equal ids are the same sound. */
  readonly id: string;
  readonly definition: BMDSoundDefinition;
  /**
   * The BPM that turns the definition's ticks into time: the BPM at the object, as a positive number. A definition
   * the BPM does not change ({@link isBMDSoundTempoDependent}) is listed once, with the BPM of its first object.
   */
  readonly bpm: number;
}

/** The synthesizer sounds of a `.bmd` chart and the objects that play them. */
export interface BMDSynthesisPlan {
  /** The chart's `#SOUNDFONT` file name, when it gives one. */
  readonly soundFont?: string;
  /** Every distinct sound, in the order the chart first plays it. */
  readonly renders: readonly BMDSoundRender[];
  /** The sound each sample object plays. An object whose `#WAVxx` is a file name is not listed. */
  readonly renderByEvent: ReadonlyMap<BeMusicEvent, BMDSoundRender>;
}

/**
 * Whether the BPM changes how a definition sounds: only a gate and the pan, pitch-bend and volume curves are written
 * in ticks. The vibrato curve (`M`) does not count: KaleidBeat's manual says it works with the Windows synthesizer
 * only, so a SoundFont rendering leaves it out.
 */
export function isBMDSoundTempoDependent(definition: BMDSoundDefinition): boolean {
  return (
    definition.gate !== undefined ||
    typeof definition.pan === 'object' ||
    definition.pitchBend !== undefined ||
    definition.expression !== undefined
  );
}

/**
 * Lists the sounds a KaleidBeat `.bmd` chart asks a synthesizer for, or returns `undefined` for any other chart and
 * for a `.bmd` chart whose objects play files only.
 *
 * KaleidBeat's manual sets a sound's length from the BPM where its object is placed, so one `#WAVxx` slot is a
 * different sound at each BPM it is played at. A later BPM change does not reach a sound that has started. A negative
 * BPM counts by its size, and a BPM of zero gives the ticks no length (Be-Music's reading: the manual has neither).
 */
export function planBMDSynthesis(
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>,
): BMDSynthesisPlan | undefined {
  const { source } = resolved;
  if (source.bms.bmd !== true) return undefined;
  const definitions = new Map<string, BMDSoundDefinition | null>();
  const rendersById = new Map<string, BMDSoundRender>();
  const renderByEvent = new Map<BeMusicEvent, BMDSoundRender>();
  for (const trigger of resolved.sampleTriggers) {
    const text = trigger.samplePath;
    if (text === undefined) continue;
    let definition = definitions.get(text);
    if (definition === undefined) {
      definition = parseBMDSoundDefinition(text) ?? null;
      definitions.set(text, definition);
    }
    if (definition === null) continue;
    const bpm = Math.abs(resolved.timing.bpmAtBeat(trigger.beat));
    const normalizedBPM = Number.isFinite(bpm) ? bpm : 0;
    const id = isBMDSoundTempoDependent(definition) ? `${text.trim()}@${normalizedBPM}` : text.trim();
    let render = rendersById.get(id);
    if (render === undefined) {
      render = { id, definition, bpm: normalizedBPM };
      rendersById.set(id, render);
    }
    renderByEvent.set(trigger.event, render);
  }
  if (rendersById.size === 0) return undefined;
  const soundFont = source.bms.soundFont?.trim();
  return {
    ...(soundFont === undefined || soundFont.length === 0 ? {} : { soundFont }),
    renders: [...rendersById.values()],
    renderByEvent,
  };
}
