type Measure = (text: string, size: number) => number;

/** `text`, cut with an ellipsis where it would pass `maxWidth`. */
export function ellipsize(measure: Measure, text: string, size: number, maxWidth: number): string {
  if (measure(text, size) <= maxWidth) return text;
  const characters = Array.from(text);
  while (characters.length > 0 && measure(`${characters.join('').trimEnd()}…`, size) > maxWidth) characters.pop();
  return `${characters.join('').trimEnd()}…`;
}

/** Scripts written without spaces, whose lines may break between any two characters. */
const BREAKS_ANYWHERE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\u30fc\uff00-\uffef]/u;
/** What may not start a line, and what may not end one. */
const NO_LINE_START =
  /^[、。，．・：；？！゛゜ヽヾゝゞ々ー’”）〕］｝〉》」』】〜～…ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ!?,.:;)\]}]/u;
const NO_LINE_END = /[‘“（〔［｛〈《「『【([{]$/u;

/** `text` cut where a line may break; a piece keeps the space after it. */
export function breakable(text: string): string[] {
  const pieces: string[] = [];
  for (const character of text) {
    const last = pieces.at(-1);
    const breaks =
      last !== undefined &&
      !NO_LINE_START.test(character) &&
      !NO_LINE_END.test(last) &&
      character !== ' ' &&
      (last.endsWith(' ') || BREAKS_ANYWHERE.test(character) || BREAKS_ANYWHERE.test(Array.from(last).at(-1)!));
    if (last === undefined || breaks) pieces.push(character);
    else pieces[pieces.length - 1] = last + character;
  }
  return pieces;
}

/** `text` on lines of at most `maxWidth`, or `undefined` when a piece of it is wider than a line. */
function wrap(measure: Measure, text: string, size: number, maxWidth: number): string[] | undefined {
  const lines = [''];
  for (const piece of breakable(text)) {
    if (measure(piece.trimEnd(), size) > maxWidth) return undefined;
    const line = lines.at(-1)! + piece;
    if (measure(line.trimEnd(), size) <= maxWidth) lines[lines.length - 1] = line;
    else lines.push(piece);
  }
  return lines.map((line) => line.trimEnd());
}

/**
 * The largest size at which `text` takes at most `maxLines` lines. Text that fits on one line at `oneLineSize` or larger
 * is made smaller for it instead, so that a last character or two do not stand alone on a second line. At the smallest size it is cut: text that wraps into
 * too many lines after the last of them, text with a word wider than a line on a single line.
 */
export function fitLines(
  measure: Measure,
  text: string,
  options: { maxWidth: number; maxLines: number; maxSize: number; minSize: number; oneLineSize?: number },
): { lines: string[]; size: number } {
  const { maxWidth, maxLines, maxSize, minSize, oneLineSize = maxSize } = options;
  for (let size = maxSize; size >= oneLineSize; size -= 2)
    if (measure(text, size) <= maxWidth) return { lines: [text], size };
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrap(measure, text, size, maxWidth);
    if (lines !== undefined && lines.length <= maxLines) return { lines, size };
  }
  const lines = wrap(measure, text, minSize, maxWidth);
  if (lines === undefined) return { lines: [ellipsize(measure, text, minSize, maxWidth)], size: minSize };
  const kept = lines.slice(0, maxLines - 1);
  const rest = lines.slice(maxLines - 1).join(' ');
  return { lines: [...kept, ellipsize(measure, rest, minSize, maxWidth)], size: minSize };
}
