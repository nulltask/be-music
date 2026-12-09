/**
 * The track information a draft starts with, read from its charts (docs/registry-spec.md section 3.1): the part every
 * chart's title, artist and genre agree on. The author can replace any of it; nothing here overwrites what they set.
 */

export interface TrackInformation {
  title?: string;
  artist?: string;
  genre?: string;
}

/** What a difference between two charts' names starts with: brackets, dashes and other joining marks, and spaces. */
const TRAILING_JOINER = /[\s\-‐–—―~〜～_/／|｜:：,，、.・*＊+＋(（[［{｛<＜「『【〔]+$/u;

/** A text's characters (code points), so a comparison or a cut never splits a surrogate pair. */
const charactersOf = (text: string) => Array.from(text);

const BRACKETS: Record<string, string> = {
  '(': ')',
  '（': '）',
  '[': ']',
  '［': '］',
  '{': '}',
  '｛': '｝',
  '<': '>',
  '＜': '＞',
  '「': '」',
  '『': '』',
  '【': '】',
  '〔': '〕',
};

/** `text` up to its first bracket left open: a shared beginning that ends inside `(SP` names nothing past `(`. */
function withoutOpenBracket(text: string): string {
  const open: { closer: string; at: number }[] = [];
  let at = 0;
  for (const character of text) {
    const closer = BRACKETS[character];
    if (closer !== undefined) open.push({ closer, at });
    else if (open.at(-1)?.closer === character) open.pop();
    at += character.length;
  }
  return open.length === 0 ? text : text.slice(0, open[0]!.at);
}

/**
 * The part the texts agree on: the text itself when they are all the same, otherwise their common beginning without
 * the marks that lead into the differing part (`Song [NORMAL]` and `Song [HYPER]` give `Song`). `undefined` when
 * there is no text or they share nothing worth a name.
 */
export function commonText(values: readonly string[]): string | undefined {
  const texts = values.map((value) => value.normalize('NFC').trim()).filter((value) => value !== '');
  if (texts.length === 0) return undefined;
  const first = charactersOf(texts[0]!);
  let length = first.length;
  for (const text of texts.slice(1)) {
    const characters = charactersOf(text);
    let shared = 0;
    while (shared < length && shared < characters.length && characters[shared] === first[shared]) shared += 1;
    length = shared;
  }
  const whole = texts.every((text) => text === texts[0]);
  const common = first.slice(0, length).join('');
  const trimmed = whole ? common : withoutOpenBracket(common).replace(TRAILING_JOINER, '').trim();
  return trimmed === '' ? undefined : trimmed;
}

/** The title, artist and genre the charts agree on; a field they do not agree on at all is left out. */
export function inferTrackInformation(
  charts: readonly { title: string; artist?: string; genre?: string }[],
): TrackInformation {
  const of = (name: 'title' | 'artist' | 'genre') =>
    commonText(charts.map((chart) => chart[name]).filter((value): value is string => value !== undefined));
  const title = of('title');
  const artist = of('artist');
  const genre = of('genre');
  return {
    ...(title === undefined ? {} : { title }),
    ...(artist === undefined ? {} : { artist }),
    ...(genre === undefined ? {} : { genre }),
  };
}

/**
 * The draft's track settings with the fields the author left empty filled in from the charts. Returns `undefined`
 * when nothing changes, so the caller writes only when there is something to add.
 */
export function fillTrackInformation(
  current: TrackInformation | undefined,
  inferred: TrackInformation,
  limit = 256,
): TrackInformation | undefined {
  const next: TrackInformation = { ...current };
  let changed = false;
  for (const name of ['title', 'artist', 'genre'] as const) {
    const value = inferred[name];
    if (next[name] !== undefined || value === undefined) continue;
    next[name] = charactersOf(value).slice(0, limit).join('');
    changed = true;
  }
  return changed ? next : undefined;
}
