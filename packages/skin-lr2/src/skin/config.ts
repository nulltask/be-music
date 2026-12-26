/** How far the player moves, scales and fades what a skin's `#CUSTOMOFFSET` names (beatoraja's `SkinOffset`). */
export interface LR2SkinOffset {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly r: number;
  readonly a: number;
}

/** What the player picked for a skin: each `#CUSTOMOPTION`, `#CUSTOMFILE` and `#CUSTOMOFFSET` by its name or offset id. */
export interface LR2SkinConfig {
  /** The op picked, by the option's name. */
  readonly options?: Readonly<Record<string, number>>;
  /** The file picked, by the entry's name. */
  readonly files?: Readonly<Record<string, string>>;
  /** The values set, by the offset's id. */
  readonly offsets?: Readonly<Record<string, Partial<LR2SkinOffset>>>;
}
