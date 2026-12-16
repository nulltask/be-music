import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * KaleidBeat's `#OPTION` words: play conditions a chart declares for itself. `CONSTANT`, `FORECAST` and
 * `DISPLAYINVISIBLE` turn a display aid on (with the player's own setting, whichever is on); `STRICTMINE` asks for LR2's
 * mine handling on a key press. See docs/research/kaleidbeat-extensions.md.
 */
export const OPTION_WORDS = ['CONSTANT', 'FORECAST', 'DISPLAYINVISIBLE', 'STRICTMINE'] as const;
export type OptionWord = (typeof OPTION_WORDS)[number];

export interface OptionWordDeclaration {
  /** The known words of the line, uppercased, each once, in source order. */
  words: OptionWord[];
  /** The other words of the line as written; KaleidBeat ignores them. */
  unknown: string[];
}

/**
 * Reads one `#OPTION` value as KaleidBeat words: separated by whitespace or commas, in any case, with `-` and `_`
 * ignored (`display_invisible`, `Strict-Mine`). `undefined` for a line
 * that names no known word or that carries a source prefix (`774:`, `charatbeatHDX:`), so the nanasigroove and
 * charatbeatHDX declarations keep their own exact-case reading.
 */
export function parseOptionWordDeclaration(declaration: string): OptionWordDeclaration | undefined {
  if (declaration.includes(':')) return undefined;
  const words: OptionWord[] = [];
  const unknown: string[] = [];
  for (const token of declaration.split(/[\s,]+/)) {
    if (token.length === 0) continue;
    const word = token.replace(/[-_]/g, '').toUpperCase() as OptionWord;
    if (!OPTION_WORDS.includes(word)) unknown.push(token);
    else if (!words.includes(word)) words.push(word);
  }
  return words.length > 0 ? { words, unknown } : undefined;
}

/** The play conditions a chart declares with KaleidBeat's `#OPTION` words. */
export interface OptionWordFlags {
  /** `CONSTANT`: only the notes within a fixed time of the judgment line are drawn. */
  constant: boolean;
  /** `FORECAST`: the next BPM change is announced ahead of it. */
  forecast: boolean;
  /** `DISPLAYINVISIBLE`: invisible objects are drawn. */
  displayInvisible: boolean;
  /** `STRICTMINE`: a key press ahead of a mine sets it off, as in LR2. */
  strictMine: boolean;
}

/**
 * The KaleidBeat `#OPTION` words of a BMS or bmson chart (the bmson parser keeps its `info.options` there as one
 * declaration); every field is `false` for a chart that declares none.
 */
export function resolveOptionWordFlags(json: BeMusicJSON): OptionWordFlags {
  const declared = new Set<OptionWord>();
  if (json.sourceFormat === 'bms' || json.sourceFormat === 'bmson') {
    for (const declaration of json.bms.options ?? (json.bms.option ? [json.bms.option] : [])) {
      for (const word of parseOptionWordDeclaration(declaration)?.words ?? []) declared.add(word);
    }
  }
  return {
    constant: declared.has('CONSTANT'),
    forecast: declared.has('FORECAST'),
    displayInvisible: declared.has('DISPLAYINVISIBLE'),
    strictMine: declared.has('STRICTMINE'),
  };
}
