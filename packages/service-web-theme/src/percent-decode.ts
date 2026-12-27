/**
 * The text a percent-encoded part of an address stands for, or undefined when an escape is malformed (`%`, `%E3%81`),
 * which `decodeURIComponent` throws on. Paths, fragments and cookies come from outside, so read them with this and answer
 * undefined as an unknown address. Hono has decoded `c.req.param()` already: decoding it again breaks a literal `%`.
 */
export function percentDecoded(text: string): string | undefined {
  try {
    return decodeURIComponent(text);
  } catch {
    return undefined;
  }
}
