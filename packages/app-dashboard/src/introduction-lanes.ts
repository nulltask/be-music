import { html, nothing } from '@be-music/service-web-theme/server';

/*
 * The top page draws the lanes of its Play screenshot on above it, up to the header. Every coordinate here is a pixel of
 * assets/play-1920.webp: x as in the picture, and y from its top edge, so what lies above the picture is negative.
 */

/** The left and right edges of each lane: the scratch, then the keys from 1 to 7. */
const LANES = [
  [74, 166],
  [166, 220],
  [220, 263],
  [263, 317],
  [317, 360],
  [360, 414],
  [414, 456],
  [456, 510],
] as const;

const NOTE_HEIGHT = 11;
/** The distance between two 16th notes. */
const STEP_HEIGHT = 81;
/** The top of a note on the first step of the measure the screenshot shows. Step 7 is the first above the picture. */
const FIRST_STEP_TOP = 508;
const STEPS_PER_MEASURE = 16;

/** The steps of the demo chart's notes above the picture, lane by lane: the rest of that measure, then the next one. */
const NOTE_STEPS: readonly (readonly number[])[] = [
  [8, 16],
  [10, 13, 16, 22, 26],
  [9, 15, 18, 24, 30],
  [8, 12, 20, 28],
  [7, 11, 14, 16, 23, 26],
  [10, 13, 18, 21, 29],
  [9, 12, 17, 24, 27],
  [7, 11, 15, 16, 20, 26, 30],
];

/** The bands of colour of a note, from its top. */
const NOTE_COLOURS = {
  scratch: [
    [0, 4, '#ffaad0'],
    [4, 5, '#ff2b8a'],
    [9, 2, '#ff75b3'],
  ],
  white: [[0, 11, '#fff']],
  blue: [
    [0, 5, '#b7cfff'],
    [5, 4, '#4a86ff'],
    [9, 2, '#89b0ff'],
  ],
} as const;

/** How far up the lanes run. Taller than the words beside them at any text size. */
const HEIGHT = 4000;

/** The top edge of a note on `step`, in pixels from the top of the screenshot. */
export function noteTop(step: number): number {
  return FIRST_STEP_TOP - STEP_HEIGHT * step;
}

function rectangle(left: number, top: number, right: number, height: number): string {
  return `M${left} ${top}H${right}v${height}H${left}z`;
}

/** The notes above the screenshot as one path for each colour, the dark outline first. */
export function notePaths(): { colour: string; path: string }[] {
  const outline: string[] = [];
  const bands = new Map<string, string[]>();
  for (const [lane, steps] of NOTE_STEPS.entries()) {
    const [left, right] = LANES[lane]!;
    const colours = lane === 0 ? NOTE_COLOURS.scratch : lane % 2 === 1 ? NOTE_COLOURS.white : NOTE_COLOURS.blue;
    for (const step of steps) {
      const top = noteTop(step);
      outline.push(rectangle(left, top - 2, right, NOTE_HEIGHT + 4));
      for (const [offset, height, colour] of colours) {
        const paths = bands.get(colour) ?? [];
        paths.push(rectangle(left, top + offset, right, height));
        bands.set(colour, paths);
      }
    }
  }
  return [
    { colour: '#050109', path: outline.join('') },
    ...[...bands].map(([colour, paths]) => ({ colour, path: paths.join('') })),
  ];
}

/** The playfield's frame and lanes from `top` down to `bottom`, as they are at the top edge of the screenshot. */
function field(top: number, bottom: number) {
  const column = (left: number, right: number) => rectangle(left, top, right, bottom - top);
  const whiteKeys = LANES.filter((_, lane) => lane % 2 === 1).map(([left, right]) => column(left, right));
  return html`<path fill="#261409" d=${column(58, 522)} /><path fill="#160e07" d=${column(63, 519)} /><path
      fill="#a87a3e"
      d=${column(63, 65) + column(515, 517)}
    /><path fill="#050201" d=${column(70, 510)} /><path fill="#160b05" d=${whiteKeys.join('')} /><path
      fill="#50260b"
      d=${column(508, 510)}
    />`;
}

/**
 * The lanes above the screenshot, with the notes that come next in it (`notes`), or empty lanes that end in the
 * judgement line (`empty`). Decoration: the words beside it say what the page is about.
 */
export function introductionLanes(kind: 'notes' | 'empty') {
  // The lanes run on behind the picture's first rows, so no gap shows where the two meet at a fractional size.
  const overlap = kind === 'notes' ? 8 : 0;
  return html`<div class="intro-lanes" data-lanes=${kind} aria-hidden="true">
    <svg viewBox=${`0 ${-HEIGHT} 1920 ${HEIGHT}`} width="1920" height=${HEIGHT}>
      ${field(-HEIGHT, overlap)}
      ${
        kind === 'notes'
          ? html`<g class="intro-notes"
              ><path fill="#332d3c" d=${rectangle(74, noteTop(STEPS_PER_MEASURE) + 12, 510, 2)} />${notePaths().map(
                ({ colour, path }) => html`<path fill=${colour} d=${path} />`,
              )}</g
            >`
          : nothing
      }
      ${kind === 'empty' ? html`<path fill="#ffe5ad" d=${rectangle(74, -124, 510, 5)} />` : nothing}
    </svg>
  </div>`;
}
