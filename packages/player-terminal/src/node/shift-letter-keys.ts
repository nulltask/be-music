/**
 * A letter for each Shift key, so the lane on it can be played in a terminal that does not report Shift on its own
 * (conventional input). Each is the free letter nearest to the keys of its side.
 */
const LETTER_BY_SHIFT_TOKEN = { 'shift-left': 'a', 'shift-right': 'l' } as const;

/**
 * Returns the rewrite of a key event's tokens that lets `a` stand for the left Shift and `l` for the right one: the
 * engine then sees the Shift key itself, so holds, releases and recorded keys work as they do on it. A letter stands
 * for nothing in a layout that plays a lane with it (24 / 48 KEY) or has no lane on that Shift, nor with Alt.
 */
export function createShiftLetterKeys(
  inputTokenToChannels: ReadonlyMap<string, readonly string[]>,
): (tokens: readonly string[]) => readonly string[] {
  const shiftByLetter = new Map<string, string>();
  for (const [shift, letter] of Object.entries(LETTER_BY_SHIFT_TOKEN)) {
    if (inputTokenToChannels.has(shift) && !inputTokenToChannels.has(letter)) shiftByLetter.set(letter, shift);
  }
  return (tokens) =>
    tokens.some((token) => shiftByLetter.has(token))
      ? tokens.map((token) => (tokens.includes(`alt+${token}`) ? token : (shiftByLetter.get(token) ?? token)))
      : tokens;
}
