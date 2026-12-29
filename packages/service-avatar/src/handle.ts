/**
 * The words of a generated handle. A handle holds 15 characters at most, so an adjective has five letters at most, a
 * noun four, and the number four digits. Pick words that read well in any pair and suit anyone.
 */
const ADJECTIVES = (
  'brave brisk calm clear cool cozy crisp eager early epic fair fancy fast fresh funky glad gold grand great happy ' +
  'jazzy jolly keen kind light lucky lunar magic merry mild misty neat nice noble polar proud quick quiet rapid ' +
  'ready regal retro royal sharp shiny sleek smart snowy solar sonic sunny super sweet swift teal tidy tiny vivid ' +
  'warm wavy wise witty zesty'
).split(' ');
const NOUNS = (
  'beat note tune song drum bell harp lyre gong disc echo solo duet trio tone riff lane wave lark wren swan dove hawk ' +
  'owl fox cat bear wolf deer seal frog hare moth star moon lake leaf rain snow wind pine fern kite reef dune peak'
).split(' ');

/**
 * A random handle for an account that has not picked one: an adjective, a noun and four digits (`happy_note_0427`).
 * Handles hold no hyphens, so `_` joins the parts. There are about 30 million of them: the caller retries on a handle
 * that is taken.
 */
export function generateHandle(random: Uint32Array = crypto.getRandomValues(new Uint32Array(3))): string {
  const [adjective = 0, noun = 0, number = 0] = random;
  const digits = String(number % 10_000).padStart(4, '0');
  return `${ADJECTIVES[adjective % ADJECTIVES.length]}_${NOUNS[noun % NOUNS.length]}_${digits}`;
}
