import type { LR2Skin } from './types.ts';

/** A note part's slot in {@link LR2Skin.notes}. */
export type LR2NoteSourceKind = keyof LR2Skin['notes'];

/** Which long-note images a long note takes: the mode it plays in, with KaleidBeat's HLN apart from HCN. */
export type LR2LongNoteFamily = 'ln' | 'cn' | 'hcn' | 'hln';

/**
 * Which body image a long note takes. `active`: held; `inactive`: not held (not reached yet, let go or over);
 * `reactive`: a hell charge note pressed again while it passes the judgment line; `damage`: a hell charge note let go
 * while it passes, losing the gauge.
 */
export type LR2LongNoteBodyState = 'active' | 'inactive' | 'reactive' | 'damage';

const FAMILY_CHAINS: Readonly<Record<LR2LongNoteFamily, readonly LR2LongNoteFamily[]>> = {
  ln: ['ln'],
  cn: ['cn', 'ln'],
  hcn: ['hcn', 'ln'],
  hln: ['hln', 'hcn', 'ln'],
};

const CACHE = new Map<string, readonly LR2NoteSourceKind[]>();

/**
 * The note slots a long-note part tries, first to last, following KaleidBeat's LR2 skin extension: each part falls back
 * on its own, CN and HCN to LN, HLN to HCN and then LN. A body with a state tries that family's state image before its
 * plain body, and only then the next family: `reactive` falls back to the held image and `damage` to the image of a
 * body not held, as the state is a held or a let-go one. The fallback of the state images is Be-Music's reading.
 */
export function listLR2LongNoteSourceKinds(
  part: 'start' | 'body' | 'end',
  family: LR2LongNoteFamily,
  bodyState?: LR2LongNoteBodyState,
): readonly LR2NoteSourceKind[] {
  const key = `${part}:${family}:${part === 'body' ? (bodyState ?? '') : ''}`;
  let kinds = CACHE.get(key);
  if (kinds === undefined) {
    kinds = FAMILY_CHAINS[family].flatMap((member) =>
      part === 'body' ? bodyKinds(member, bodyState) : [`${member}${part}` as LR2NoteSourceKind],
    );
    CACHE.set(key, kinds);
  }
  return kinds;
}

function bodyKinds(family: LR2LongNoteFamily, state: LR2LongNoteBodyState | undefined): LR2NoteSourceKind[] {
  const charge = family === 'hcn' || family === 'hln';
  const held = `${family}bodyactive` as LR2NoteSourceKind;
  const free = `${family}bodyinactive` as LR2NoteSourceKind;
  const body = `${family}body` as LR2NoteSourceKind;
  switch (state) {
    case 'active':
      return [held, body];
    case 'inactive':
      return [free, body];
    case 'reactive':
      return charge ? [`${family}reactive` as LR2NoteSourceKind, held, body] : [held, body];
    case 'damage':
      return charge ? [`${family}damage` as LR2NoteSourceKind, free, body] : [free, body];
    case undefined:
      return [body];
  }
}
