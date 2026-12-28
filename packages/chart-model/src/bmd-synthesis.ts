import type { BeMusicEvent, WAVSlotSynthesis } from '@be-music/chart-source';
import { parseBMDSoundDefinition, type BMDSoundDefinition } from './bmd-sound.ts';
import type { ResolvedChart } from './resolved-chart.ts';

/** One sound a `.bmd` chart needs rendered: a definition at the BPM that gives its ticks their length. */
export interface BMDSoundRender {
  /** Names the render within the chart: equal ids are the same sound. */
  readonly id: string;
  readonly definition: BMDSoundDefinition;
  /**
   * The BPM that turns the definition's ticks into time, as a positive number. For a definition with a gate it is the
   * BPM that makes the gate last {@link gateMs}; for any other, the BPM at the object. A definition the BPM does not
   * change ({@link isBMDSoundTempoDependent}) is listed once, with the BPM of its first object.
   */
  readonly bpm: number;
  /**
   * How long the gate lasts, in whole milliseconds: from the object to the point the gate ends on the chart's timeline
   * ({@link bmdGateMilliseconds}). Absent for a sound without a gate and for a gate that never ends.
   */
  readonly gateMs?: number;
  /** The `#SOUNDFONT` file name of the chart the sound comes from, when it gives one. */
  readonly soundFont?: string;
  /** How many times as fast as {@link bpm} the chart plays the sound: a stage of a NONSTOP course played with FIT. */
  readonly rate?: number;
}

/** The synthesizer sounds of a `.bmd` chart and the objects that play them. */
export interface BMDSynthesisPlan {
  /** Every distinct sound, in the order the chart first plays it. */
  readonly renders: readonly BMDSoundRender[];
  /** The sound each sample object plays. An object whose `#WAVxx` is a file name is not listed. */
  readonly renderByEvent: ReadonlyMap<BeMusicEvent, BMDSoundRender>;
  /**
   * The voice each of those objects plays in, for monophonic playback in place of its `#WAVxx` slot: the slot and the
   * length of the gate ({@link bmdVoiceKey}). A later object of the same voice cuts the sound of an earlier one, while
   * objects of one slot whose gates last different times sound together.
   */
  readonly voiceByEvent: ReadonlyMap<BeMusicEvent, string>;
}

/** Ticks in a whole note: a gate of `G` ticks spans `G / 48` beats. */
const BEATS_PER_TICK = 4 / 192;

/**
 * How long a gate of `gate` ticks lasts from `beat`, in whole milliseconds and at least 1: the time on the chart's
 * timeline from the object to the point `gate` ticks later, so a BPM change, a STOP or a measure length inside the gate
 * counts. `undefined` for a gate below one tick and for a gate whose end the timeline never reaches.
 */
export function bmdGateMilliseconds(
  timing: Pick<ResolvedChart['timing'], 'beatToSeconds'>,
  beat: number,
  gate: number,
): number | undefined {
  if (!(gate >= 1)) return undefined;
  const seconds = Math.abs(timing.beatToSeconds(beat + gate * BEATS_PER_TICK) - timing.beatToSeconds(beat));
  if (!Number.isFinite(seconds)) return undefined;
  return Math.max(1, Math.round(seconds * 1000));
}

/**
 * The voice a synthesized object plays in: its `#WAVxx` slot and how long its gate lasts. A sound without a gate has
 * the slot to itself.
 */
export function bmdVoiceKey(sampleKey: string, gateMs: number | undefined): string {
  return gateMs === undefined ? sampleKey : `${sampleKey}@${gateMs}ms`;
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
 * different sound at each BPM it is played at. A gate is measured on the chart's timeline ({@link bmdGateMilliseconds}),
 * which is that BPM unless the tempo changes within the gate; the sound is then rendered at the BPM that gives the gate
 * that length, its curves included. A sound that has started is not changed by what follows. Without a gate, a negative
 * BPM counts by its size, and a BPM of zero gives the curves' ticks no length.
 *
 * A stitched NONSTOP chart runs at one tempo, so its slots bring the length each sound has in its own stage and the
 * stage's font (`resources.wavSynthesis`).
 */
export function planBMDSynthesis(
  resolved: Pick<ResolvedChart, 'source' | 'sampleTriggers' | 'timing'>,
): BMDSynthesisPlan | undefined {
  const { source } = resolved;
  const slots = source.resources.wavSynthesis;
  if (source.bms.bmd !== true && slots === undefined) return undefined;
  const chartFont = source.bms.soundFont?.trim();
  const definitions = new Map<string, BMDSoundDefinition | null>();
  const definitionOf = (text: string): BMDSoundDefinition | null => {
    let definition = definitions.get(text);
    if (definition === undefined) {
      definition = parseBMDSoundDefinition(text) ?? null;
      definitions.set(text, definition);
    }
    return definition;
  };
  const rendersById = new Map<string, BMDSoundRender>();
  const renderByEvent = new Map<BeMusicEvent, BMDSoundRender>();
  const voiceByEvent = new Map<BeMusicEvent, string>();
  const add = (event: BeMusicEvent, sound: WAVSlotSynthesis, definition: BMDSoundDefinition): void => {
    const { gateMs, soundFont, rate, voice } = sound;
    const id = renderIdOf(sound, definition);
    let render = rendersById.get(id);
    if (render === undefined) {
      render = {
        id,
        definition,
        bpm: sound.bpm,
        ...(gateMs === undefined ? {} : { gateMs }),
        ...(soundFont === undefined ? {} : { soundFont }),
        ...(rate === undefined ? {} : { rate }),
      };
      rendersById.set(id, render);
    }
    renderByEvent.set(event, render);
    voiceByEvent.set(event, voice);
  };
  for (const trigger of resolved.sampleTriggers) {
    const slot = slots?.[trigger.sampleKey];
    if (slot !== undefined) {
      const definition = definitionOf(slot.definition);
      if (definition !== null) add(trigger.event, slot, definition);
      continue;
    }
    const text = trigger.samplePath;
    if (source.bms.bmd !== true || text === undefined) continue;
    const definition = definitionOf(text);
    if (definition === null) continue;
    const gateMs =
      definition.gate === undefined ? undefined : bmdGateMilliseconds(resolved.timing, trigger.beat, definition.gate);
    const bpm =
      gateMs === undefined
        ? Math.abs(resolved.timing.bpmAtBeat(trigger.beat))
        : // The BPM at which `gate` ticks last `gateMs`: a tick is 240 / (192 × BPM) seconds.
          (1250 * definition.gate!) / gateMs;
    add(
      trigger.event,
      {
        definition: text,
        bpm: Number.isFinite(bpm) ? bpm : 0,
        ...(gateMs === undefined ? {} : { gateMs }),
        voice: bmdVoiceKey(trigger.sampleKey, gateMs),
        ...(chartFont === undefined || chartFont.length === 0 ? {} : { soundFont: chartFont }),
      },
      definition,
    );
  }
  if (rendersById.size === 0) return undefined;
  return { renders: [...rendersById.values()], renderByEvent, voiceByEvent };
}

/**
 * Names a sound within its chart: the definition, with its gate's length or else its BPM when the tempo changes it, and
 * with the font and the rate where a NONSTOP stage gives its own.
 */
function renderIdOf(
  { definition: text, bpm, gateMs, soundFont, rate }: WAVSlotSynthesis,
  definition: BMDSoundDefinition,
): string {
  let id = text.trim();
  if (isBMDSoundTempoDependent(definition)) {
    id += gateMs === undefined ? `@${bpm}` : `@${gateMs}ms`;
    if (rate !== undefined) id += `*${rate}`;
  }
  return soundFont === undefined ? id : `${id} ${soundFont}`;
}
