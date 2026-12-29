/**
 * The icons of accounts and Teams without an upload, drawn from their ID. An account flies a signal flag: a few large
 * straight-edged fields, made to be told apart at a distance, which here is 20 px. A Team carries the same flags on a
 * crest, so it reads apart from a person by the picture as well as by its outline.
 */

/**
 * Marks the address of a generated icon (`?v=`), where an upload has its hash. Caches may keep a versioned address for
 * a year, so change it whenever {@link generatedAvatarSVG} or {@link generatedTeamAvatarSVG} comes to draw another
 * picture for the same seed.
 */
export const GENERATED_AVATAR_VERSION = 'g0';

/** Three colours that stand out from one another. The ground is what a Team's crest lies on. */
type AvatarPalette = readonly [ground: string, first: string, second: string];

const PALETTES: readonly AvatarPalette[] = [
  ['#1b1f3b', '#5b8cff', '#ffd23f'],
  ['#10312b', '#2ec4a0', '#ffe8b8'],
  ['#3a1230', '#ff5c8a', '#ffd9e4'],
  ['#2a1a4a', '#9b6bff', '#5ef0d0'],
  ['#402010', '#ff8a3d', '#ffe3c2'],
  ['#0d2b45', '#35b6ff', '#ff6b6b'],
  ['#3b0f14', '#f0454f', '#ffd0a6'],
  ['#1f2e12', '#93cf3f', '#fff3b0'],
  ['#232323', '#f2f2f2', '#ff4d5e'],
  ['#f4e9d8', '#d9432f', '#1e2a44'],
  ['#d8ecff', '#2563d9', '#ff7a45'],
  ['#ffe06b', '#27213c', '#f2545b'],
  ['#ffd3dc', '#b3205a', '#2c2350'],
  ['#cdf3e1', '#0b7a5c', '#f08a24'],
];

/** FNV-1a, 32 bits: a small stable hash to draw the generated icon from. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** What a picture draws from its seed, in order: the same seed always gives the same choices. */
interface SeededChoices {
  /** An integer from 0 up to but not including `limit`. */
  below(limit: number): number;
  /** One of `options`. */
  oneOf<T>(options: readonly T[]): T;
  /** A length from `min` to `max` in hundredths of a unit, fine enough that two seeds hardly ever draw the same picture. */
  length(min: number, max: number): number;
}

function seededChoices(seed: string): SeededChoices {
  let state = fnv1a(seed);
  // mulberry32
  const below = (limit: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000) * limit);
  };
  return {
    below,
    oneOf: (options) => options[below(options.length)]!,
    length: (min, max) => (min * 100 + below((max - min) * 100 + 1)) / 100,
  };
}

/** Half the side of the 64 by 64 icon. */
const HALF = 32;

/** Past the corners of the icon from its centre, however a flag is turned and scaled. */
const FAR = 64;

type Point = readonly [x: number, y: number];

function polygon(fill: string, ...points: readonly Point[]): string {
  const rounded = (value: number) => Math.round(value * 100) / 100;
  return `<path d="M${points.map(([x, y]) => `${rounded(x)} ${rounded(y)}`).join('L')}Z" fill="${fill}"/>`;
}

function box(fill: string, left: number, top: number, right: number, bottom: number): string {
  return polygon(fill, [left, top], [right, top], [right, bottom], [left, bottom]);
}

/** A square of `reach` from its centre to its sides. */
function square(fill: string, reach: number): string {
  return box(fill, -reach, -reach, reach, reach);
}

/** Everything below a right-angled peak at `top`. */
function peak(fill: string, top: number): string {
  return polygon(fill, [0, top], [FAR, top + FAR], [FAR, 2 * FAR], [-FAR, 2 * FAR], [-FAR, top + FAR]);
}

/** A triangle from the left edge to a tip at `x`. */
function pennant(fill: string, x: number): string {
  const reach = (x + FAR) / 2;
  return polygon(fill, [-FAR, -reach], [x, 0], [-FAR, reach]);
}

/** The ways a flag may be turned, in degrees. */
const QUARTER_TURNS = [0, 90, 180, 270];
const SLANTED_TURNS = [45, 135, 225, 315];
const ALL_TURNS = [...QUARTER_TURNS, ...SLANTED_TURNS];

interface FlagDesign {
  /**
   * Draws the flag around the origin, over a field that is already filled. Parts that meet overlap, the later one on
   * top: edges that only touch let the field through as a thin line.
   */
  draw: (choices: SeededChoices, colours: { field: string; first: string; second: string }) => string;
  turns: readonly number[];
  /** How a crest carries the design; without this, none does. */
  crest?: {
    turns: readonly number[];
    /**
     * What stands for the second colour. The crest lies on the ground, so only a part that never reaches its edge may
     * show the ground; elsewhere it would break the outline.
     */
    second: 'ground' | 'field' | 'first';
  };
}

/** The flags. None has a cross: in red and white it would be the emblem of the Red Cross. */
const FLAGS: readonly FlagDesign[] = [
  // Three bands. Upright or level, they would look like a national flag.
  {
    draw: (choices, { first, second }) =>
      box(first, -FAR, -choices.length(8, 15), FAR, FAR) + box(second, -FAR, choices.length(6, 14), FAR, FAR),
    turns: SLANTED_TURNS,
  },
  // Two bars.
  {
    draw: (choices, { first, second }) => {
      const inner = choices.length(3, 7);
      const outer = inner + choices.length(9, 15);
      return box(first, -FAR, -outer, FAR, -inner) + box(second, -FAR, inner, FAR, outer);
    },
    turns: ALL_TURNS,
    crest: { turns: ALL_TURNS, second: 'first' },
  },
  // A stripe under a block.
  {
    draw: (choices, { first, second }) => {
      const stripe = choices.length(4, 9);
      return box(first, -FAR, -stripe, FAR, stripe) + square(second, choices.length(13, 18));
    },
    turns: ALL_TURNS,
  },
  // Quarters under a block, with the field in its middle.
  {
    draw: (choices, { field, first, second }) =>
      box(first, 0, -FAR, FAR, 0) +
      box(first, -FAR, 0, 0, FAR) +
      square(second, choices.length(9, 13)) +
      square(field, choices.length(4, 6)),
    turns: ALL_TURNS,
    crest: { turns: ALL_TURNS, second: 'ground' },
  },
  // Halves under a diamond.
  {
    draw: (choices, { first, second }) => {
      const width = choices.length(10, 15);
      const height = choices.length(19, 25);
      return box(first, -FAR, 0, FAR, FAR) + polygon(second, [0, -height], [width, 0], [0, height], [-width, 0]);
    },
    turns: ALL_TURNS,
    // The diamond lies on its side: upright, it would run into the notch of the banner.
    crest: { turns: [90, 270], second: 'ground' },
  },
  // A square in a square.
  {
    draw: (choices, { first, second }) => square(first, choices.length(17, 21)) + square(second, choices.length(7, 12)),
    turns: ALL_TURNS,
    crest: { turns: ALL_TURNS, second: 'ground' },
  },
  // A pennant in a pennant.
  {
    draw: (choices, { first, second }) => {
      const tip = choices.length(12, 24);
      return pennant(first, tip) + pennant(second, tip - choices.length(20, 28));
    },
    turns: ALL_TURNS,
    crest: { turns: QUARTER_TURNS, second: 'field' },
  },
  // A peak under a peak.
  {
    draw: (choices, { first, second }) => {
      const top = -choices.length(12, 21);
      return peak(first, top) + peak(second, top + choices.length(15, 22));
    },
    turns: ALL_TURNS,
    crest: { turns: QUARTER_TURNS, second: 'field' },
  },
  // Right-angled teeth on a base.
  {
    draw: (choices, { first, second }) => {
      const tooth = choices.length(9, 13);
      const tips = -choices.length(11, 17);
      const edge: Point[] = [];
      for (let i = -7; i <= 7; i++) edge.push([i * tooth, i % 2 === 0 ? tips : tips + tooth]);
      return (
        polygon(first, ...edge, [7 * tooth, FAR], [-7 * tooth, FAR]) +
        box(second, -FAR, tips + tooth + choices.length(5, 11), FAR, FAR)
      );
    },
    turns: QUARTER_TURNS,
  },
];

const CREST_FLAGS = FLAGS.flatMap(({ draw, crest }) => (crest === undefined ? [] : [{ draw, crest }]));

/** The outlines of a crest: a shield, a hexagon, a swallow-tailed banner and an octagon. */
const CRESTS = [
  'M10 9H54V36L32 58L10 36Z',
  'M32 4L56 18V46L32 60L8 46V18Z',
  'M11 8H53V57L32 48L11 57Z',
  'M21 6H43L58 21V43L43 58H21L6 43V21Z',
];

/** How much smaller a flag is drawn to fit a crest. */
const CREST_SCALE = 0.75;

function icon(field: string, body: string): string {
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    `<rect width="64" height="64" fill="${field}"/>${body}</svg>`
  );
}

/**
 * The generated icon of an account: a flag whose design, turn and colours come from `seed` (the account ID), so it stays
 * the same when the handle changes. It fits the circle a person's avatar is cut to. Services serve the icon under
 * `default-src 'none'`, so it uses presentation attributes only.
 */
export function generatedAvatarSVG(seed: string): string {
  const choices = seededChoices(seed);
  const colours = [...choices.oneOf(PALETTES)];
  const [field] = colours.splice(choices.below(3), 1) as [string];
  if (choices.below(2) === 1) colours.reverse();
  const [first, second] = colours as [string, string];
  const flag = choices.oneOf(FLAGS);
  const turn = choices.oneOf(flag.turns);
  return icon(
    field,
    `<g transform="translate(${HALF} ${HALF}) rotate(${turn})">${flag.draw(choices, { field, first, second })}</g>`,
  );
}

/**
 * The generated icon of a Team: a flag of two colours on a crest, drawn from `seed` (the Team ID) under the same rules
 * as {@link generatedAvatarSVG}. The ground around the crest fills the corners of the squircle a Team's avatar is cut to.
 */
export function generatedTeamAvatarSVG(seed: string): string {
  const choices = seededChoices(seed);
  const [ground, ...colours] = choices.oneOf(PALETTES);
  if (choices.below(2) === 1) colours.reverse();
  const [field, first] = colours as [string, string];
  const { draw, crest } = choices.oneOf(CREST_FLAGS);
  const turn = choices.oneOf(crest.turns);
  const flag = draw(choices, { field, first, second: { ground, field, first }[crest.second] });
  // The ground covers the flag except for the crest. A clip path would need a reference by `url()`.
  return icon(
    field,
    `<g transform="translate(${HALF} ${HALF}) rotate(${turn}) scale(${CREST_SCALE})">${flag}</g>` +
      `<path d="M0 0H64V64H0Z${choices.oneOf(CRESTS)}" fill="${ground}" fill-rule="evenodd"/>`,
  );
}
