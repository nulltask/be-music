/** One point of a `.bmd` curve: the tick (1/192 of a whole note, from the start of the sound) and the value there. */
export type BMDCurvePoint = readonly [tick: number, value: number];

/**
 * A synthesizer sound a KaleidBeat `.bmd` chart writes in place of a `#WAVxx` file name: one GM / GS note.
 *
 * Be-Music keeps the definition and does not synthesize it. Field names follow the meaning; the letters are KaleidBeat's.
 */
export interface BMDSoundDefinition {
  /** `D`: a drum sound (MIDI channel 10), where `note` selects the instrument. */
  readonly drum: boolean;
  /** `Pn`: the GM program, 0-127. Absent for a drum sound. */
  readonly program?: number;
  /** `Bn`: the bank, 0-16383; 0 when not written. */
  readonly bank: number;
  /** `Nn`: the MIDI note number, 0-127. */
  readonly note: number;
  /** `Vn`: the velocity, 1-127. */
  readonly velocity?: number;
  /** `Gn`: the gate length in 1/192 of a whole note. Absent for a one-shot sound. */
  readonly gate?: number;
  /** `An`: a fixed pan (0-127, 64 is the center), or `At=v,...`: a pan curve. */
  readonly pan?: number | readonly BMDCurvePoint[];
  /** `W...`: the pitch-bend curve, in cents. */
  readonly pitchBend?: readonly BMDCurvePoint[];
  /** `E...`: the volume (CC 11) curve, 0-127. */
  readonly expression?: readonly BMDCurvePoint[];
  /** `M...`: the vibrato (CC 1) curve, 0-127. */
  readonly modulation?: readonly BMDCurvePoint[];
  /** `C...`: controller values at the start of the sound, by controller number. */
  readonly controllers?: Readonly<Record<number, number>>;
}

const PAIR_LIST = /^-?\d+=-?\d+(?:,-?\d+=-?\d+)*$/u;
const UNSIGNED = /^\d+$/u;

/**
 * Reads a `.bmd` `#WAVxx` value as a sound definition, or returns `undefined` when it is a file name.
 *
 * KaleidBeat's manual gives the parameters but not how it tells the two apart, so the rule here is Be-Music's: the
 * value is a definition when every whitespace-separated token is a well-formed parameter in range, no parameter repeats,
 * the note (`N`) is given, and exactly one of the program (`P`) and the drum flag (`D`) is.
 */
export function parseBMDSoundDefinition(value: string): BMDSoundDefinition | undefined {
  const tokens = value.trim().split(/\s+/u);
  const seen = new Set<string>();
  const definition: { -readonly [K in keyof BMDSoundDefinition]: BMDSoundDefinition[K] } = {
    drum: false,
    bank: 0,
    note: -1,
  };
  for (const token of tokens) {
    const letter = token[0];
    if (letter === undefined || seen.has(letter)) return undefined;
    seen.add(letter);
    const body = token.slice(1);
    switch (letter) {
      case 'D':
        if (body.length > 0) return undefined;
        definition.drum = true;
        break;
      case 'P': {
        const program = parseRanged(body, 0, 127);
        if (program === undefined) return undefined;
        definition.program = program;
        break;
      }
      case 'B': {
        const bank = parseRanged(body, 0, 16383);
        if (bank === undefined) return undefined;
        definition.bank = bank;
        break;
      }
      case 'N': {
        const note = parseRanged(body, 0, 127);
        if (note === undefined) return undefined;
        definition.note = note;
        break;
      }
      case 'V': {
        const velocity = parseRanged(body, 1, 127);
        if (velocity === undefined) return undefined;
        definition.velocity = velocity;
        break;
      }
      case 'G': {
        const gate = parseRanged(body, 0, Number.MAX_SAFE_INTEGER);
        if (gate === undefined) return undefined;
        definition.gate = gate;
        break;
      }
      case 'A': {
        const pan = UNSIGNED.test(body) ? parseRanged(body, 0, 127) : parseCurve(body, 0, 127);
        if (pan === undefined) return undefined;
        definition.pan = pan;
        break;
      }
      case 'W': {
        const curve = parseCurve(body, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
        if (curve === undefined) return undefined;
        definition.pitchBend = curve;
        break;
      }
      case 'E':
      case 'M': {
        const curve = parseCurve(body, 0, 127);
        if (curve === undefined) return undefined;
        definition[letter === 'E' ? 'expression' : 'modulation'] = curve;
        break;
      }
      case 'C': {
        const pairs = parseCurve(body, 0, 127);
        if (pairs === undefined || pairs.some(([controller]) => controller > 127)) return undefined;
        definition.controllers = Object.fromEntries(pairs);
        break;
      }
      default:
        return undefined;
    }
  }
  if (definition.note < 0 || definition.drum === (definition.program !== undefined)) return undefined;
  return definition;
}

function parseRanged(text: string, min: number, max: number): number | undefined {
  if (!UNSIGNED.test(text)) return undefined;
  const value = Number.parseInt(text, 10);
  return value >= min && value <= max ? value : undefined;
}

/** `key=value,key=value`: keys are non-negative, values lie in `min..max`. */
function parseCurve(text: string, min: number, max: number): BMDCurvePoint[] | undefined {
  if (!PAIR_LIST.test(text)) return undefined;
  const points: BMDCurvePoint[] = [];
  for (const pair of text.split(',')) {
    const [key, value] = pair.split('=').map((part) => Number.parseInt(part, 10)) as [number, number];
    if (key < 0 || value < min || value > max) return undefined;
    points.push([key, value]);
  }
  return points;
}
