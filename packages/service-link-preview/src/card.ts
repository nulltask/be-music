import { sha256Hex } from '@be-music/shared-utils/hash';
import type { FontPack } from './font-pack.ts';
import type { CardPicture } from './pictures.ts';
import { ellipsize, fitLines } from './text-layout.ts';

/** The size of a card: what X, Discord, Facebook and LINE show large. */
export const LINK_CARD_WIDTH = 1200;
export const LINK_CARD_HEIGHT = 630;

/** A figure of a card, such as `LEVEL` and `3–12`. */
export interface LinkCardFact {
  label: string;
  value: string;
}

/** What the picture of a page's link preview says. */
export interface LinkCard {
  /** The service's name after `Be-Music`, such as `Registry`. */
  service: string;
  /** What the page is about, such as `Track`. */
  kind: string;
  title: string;
  /** Who made it, or another line that goes with the title. */
  subtitle?: string | undefined;
  /** The figures, the most telling first: one that does not fit is left out. */
  facts?: readonly LinkCardFact[];
  /** Tells which pictures go with the text, such as a Release's ID: it changes the version, and nothing shows it. */
  picturesOf?: string | undefined;
}

/** The pictures of a card, ready to draw (`LinkCardPictures` says what each is). */
export interface CardArt {
  avatar?: CardPicture | undefined;
  icon?: CardPicture | undefined;
  avatarShape?: 'circle' | 'squircle' | undefined;
  stageFile?: CardPicture | undefined;
  banner?: CardPicture | undefined;
}

/** Changes with the drawing, so caches drop the pictures of the earlier one. Raise it with every visible change. */
const LINK_CARD_REVISION = 3;

/** A short version for a card's URL: link previews fetch the picture again once what it says changes. */
export const linkCardVersion = (card: LinkCard): string =>
  sha256Hex(JSON.stringify([LINK_CARD_REVISION, card])).slice(0, 12);

/*
 * The layout follows the Scoreboard's share cards (docs/scoreboard.md section 11). Everything that matters keeps clear
 * of the edges, of the rounded corners and of the bottom left, where X lays the link's domain over the picture.
 */
const MARGIN = 72;
const CONTENT_WIDTH = LINK_CARD_WIDTH - MARGIN * 2;
const KIND_BASELINE = 86;
const TITLE_TOP = 110;
const FACT_LABEL_BASELINE = 426;
const FACT_VALUE_BASELINE = 474;
const FACT_GAP = 56;
const FACT_MAX_WIDTH = 460;
const JUDGE_LINE = 520;
const BRAND_BASELINE = 586;
/** Below the kind's line, above the figures. */
const ART_TOP = 48;
const ART_GAP = 48;
const ART_BOTTOM = 388;
/** A card with an avatar is centred: the avatar, the name on one line, the line under it and the figures. */
const AVATAR_SIZE = 200;
const AVATAR_TOP = 38;
const NAME_BASELINE = 308;
const NAME_SUBTITLE_BASELINE = 356;
const CENTRE = LINK_CARD_WIDTH / 2;
const ICON_SIZE = 52;

const COLORS = {
  text: '#ffffff',
  muted: '#9aa4bf',
  accent: '#4ec9ff',
  judge: '#ff3850',
  frame: '#39415f',
} as const;

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXML = (text: string) => text.replace(/[&<>"]/g, (character) => ESCAPES[character]!);

function textElement(
  fonts: FontPack,
  text: string,
  at: { x: number; baseline: number; size: number; fill: string; anchor?: 'middle' | 'end' },
): string {
  const spans = fonts
    .runs(text)
    .map((run) => `<tspan font-family="${run.family}">${escapeXML(run.text)}</tspan>`)
    .join('');
  return `<text x="${at.x}" y="${at.baseline}" font-size="${at.size}" font-weight="700" fill="${at.fill}"${at.anchor === undefined ? '' : ` text-anchor="${at.anchor}"`} xml:space="preserve">${spans}</text>`;
}

const LANE = 70;
const LANES = 7;
const PLAYFIELD_WIDTH = LANE * LANES;
/** Where the playfield of a card starts: at the right edge, or behind the avatar of a centred card. */
const PLAYFIELD_X = LINK_CARD_WIDTH - PLAYFIELD_WIDTH;
const CENTRED_PLAYFIELD_X = CENTRE - PLAYFIELD_WIDTH / 2;
/** Rows of notes, which end above the figures. */
const NOTE_ROWS = 7;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A dim 7-key playfield behind the text, its notes placed by what the card says. A note behind one of `texts` is left
 * out; `texts` is `undefined` for a card with a picture, which has no notes.
 */
function playfield(card: LinkCard, left: number, texts?: readonly Box[]): string {
  const digest = sha256Hex(JSON.stringify([card.kind, card.title, card.subtitle ?? '']));
  const lanes = Array.from({ length: LANES }, (_, lane) => {
    const fill = lane % 2 === 0 ? '#1c2138' : '#0e1326';
    return `<rect x="${left + lane * LANE}" width="${LANE}" height="${JUDGE_LINE}" fill="${fill}"/>`;
  });
  const notes = Array.from({ length: texts === undefined ? 0 : NOTE_ROWS }, (_, row) => {
    const lane = Number.parseInt(digest.slice(row * 2, row * 2 + 2), 16) % LANES;
    const fill = lane % 2 === 0 ? '#ffffff' : COLORS.accent;
    const x = left + lane * LANE + 4;
    const y = 20 + row * 50;
    if (texts?.some((text) => x < text.x + text.width + 16 && y < text.y + text.height && y + 18 > text.y)) return '';
    return `<rect x="${x}" y="${y}" width="${LANE - 8}" height="18" fill="${fill}"/>`;
  });
  return `<g mask="url(#edge)">${lanes.join('')}<g opacity="0.3">${notes.join('')}</g></g>`;
}

/** The largest box of `picture`'s shape within `maxWidth` x `maxHeight`, its top right corner at the margin and `y`. */
function artBox(picture: CardPicture, y: number, maxWidth: number, maxHeight: number): Box {
  const scale = Math.min(maxWidth / picture.width, maxHeight / picture.height);
  const width = Math.max(1, Math.round(picture.width * scale));
  return {
    x: LINK_CARD_WIDTH - MARGIN - width,
    y,
    width,
    height: Math.max(1, Math.round(picture.height * scale)),
  };
}

const imageElement = (picture: CardPicture, { x, y, width, height }: Box, attributes = '') =>
  `<image x="${x}" y="${y}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" href="${picture.href}"${attributes}/>`;

/** A chart's picture, framed so a dark one still stands out from the background. */
const framed = (picture: CardPicture, box: Box) =>
  `<rect x="${box.x - 2}" y="${box.y - 2}" width="${box.width + 4}" height="${box.height + 4}" fill="${COLORS.frame}"/>${imageElement(picture, box)}`;

/** An avatar cut to its shape. */
function avatarElement(picture: CardPicture, box: Box, shape: CardArt['avatarShape'], id: string): string {
  const radius = box.width * (shape === 'squircle' ? 0.3 : 0.5);
  return `<clipPath id="${id}"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${radius}"/></clipPath>${imageElement(picture, box, ` clip-path="url(#${id})"`)}`;
}

/** A chart's pictures at the right, the left edge the text beside them keeps clear of, and where they end. */
function artElements(art: CardArt): { elements: string; left: number; bottom: number } {
  const { stageFile, banner } = art;
  const right = LINK_CARD_WIDTH - MARGIN;
  if (stageFile !== undefined && banner !== undefined) {
    const stage = artBox(stageFile, ART_TOP, 416, 312);
    const strip = artBox(banner, stage.y + stage.height + 16, 416, 112);
    return {
      elements: framed(stageFile, stage) + framed(banner, strip),
      left: Math.min(stage.x, strip.x),
      bottom: strip.y + strip.height,
    };
  }
  const single = stageFile ?? banner;
  if (single !== undefined) {
    const box = artBox(single, ART_TOP, 480, ART_BOTTOM - ART_TOP);
    return { elements: framed(single, box), left: box.x, bottom: box.y + box.height };
  }
  return { elements: '', left: right + ART_GAP, bottom: 0 };
}

/** The figures that fit between the margin and `right`, in a row that starts at the margin or stands in the centre. */
function factElements(card: LinkCard, fonts: FontPack, right: number, centred = false): string {
  const columns: { label: string; value: string; x: number; width: number }[] = [];
  let x = MARGIN;
  for (const fact of card.facts ?? []) {
    const label = ellipsize(fonts.measure, fonts.drawable(fact.label), 24, FACT_MAX_WIDTH);
    const value = ellipsize(fonts.measure, fonts.drawable(fact.value), 40, FACT_MAX_WIDTH);
    const width = Math.ceil(Math.max(fonts.measure(label, 24), fonts.measure(value, 40)));
    if (value === '' || x + width > right) continue;
    columns.push({ label, value, x, width });
    x += width + FACT_GAP;
  }
  const shift = centred ? Math.round(CENTRE - (MARGIN + x - FACT_GAP) / 2) : 0;
  return columns
    .map((column) => {
      const at = centred
        ? { x: Math.round(column.x + shift + column.width / 2), anchor: 'middle' as const }
        : { x: column.x };
      return (
        textElement(fonts, column.label, { ...at, baseline: FACT_LABEL_BASELINE, size: 24, fill: COLORS.muted }) +
        textElement(fonts, column.value, { ...at, baseline: FACT_VALUE_BASELINE, size: 40, fill: COLORS.text })
      );
    })
    .join('');
}

/** The title on one line where it nearly fits at full size, or else over two lines, or over three smaller ones where it is long and a picture leaves it little width. */
function titleLines(card: LinkCard, fonts: FontPack, maxWidth: number) {
  const text = fonts.drawable(card.title);
  const title = fitLines(fonts.measure, text, { maxWidth, maxLines: 2, maxSize: 84, minSize: 52, oneLineSize: 64 });
  if (maxWidth === CONTENT_WIDTH || !title.lines.at(-1)?.endsWith('…')) return title;
  return fitLines(fonts.measure, text, { maxWidth, maxLines: 3, maxSize: 52, minSize: 44 });
}

/** What a card about a person or a team shows above the judge line: their avatar in the middle, and the text under it. */
function centredBody(card: LinkCard, fonts: FontPack, avatar: CardPicture, shape: CardArt['avatarShape']): string {
  const box = { x: CENTRE - AVATAR_SIZE / 2, y: AVATAR_TOP, width: AVATAR_SIZE, height: AVATAR_SIZE };
  const kind = ellipsize(fonts.measure, fonts.drawable(card.kind), 30, box.x - ART_GAP - MARGIN);
  const name = fitLines(fonts.measure, fonts.drawable(card.title), {
    maxWidth: CONTENT_WIDTH,
    maxLines: 1,
    maxSize: 68,
    minSize: 48,
  });
  const subtitle = ellipsize(fonts.measure, fonts.drawable(card.subtitle ?? ''), 34, CONTENT_WIDTH);
  const middle = { x: CENTRE, anchor: 'middle' } as const;
  return [
    playfield(card, CENTRED_PLAYFIELD_X),
    avatarElement(avatar, box, shape, 'avatar'),
    textElement(fonts, kind, { x: MARGIN, baseline: KIND_BASELINE, size: 30, fill: COLORS.accent }),
    textElement(fonts, name.lines[0] ?? '', {
      ...middle,
      baseline: NAME_BASELINE,
      size: name.size,
      fill: COLORS.text,
    }),
    textElement(fonts, subtitle, { ...middle, baseline: NAME_SUBTITLE_BASELINE, size: 34, fill: COLORS.muted }),
    factElements(card, fonts, LINK_CARD_WIDTH - MARGIN, true),
  ].join('');
}

/** What every other card shows above the judge line: the text from the left, and a chart's pictures at the right. */
function leadingBody(card: LinkCard, fonts: FontPack, art: CardArt): string {
  const shown = artElements(art);
  const textWidth = shown.left - ART_GAP - MARGIN;
  const kind = ellipsize(fonts.measure, fonts.drawable(card.kind), 30, textWidth);
  const title = titleLines(card, fonts, textWidth);
  const leading = Math.round(title.size * 1.2);
  const titleBaseline = TITLE_TOP + Math.round(title.size * 0.94);
  const subtitleX = MARGIN + (art.icon === undefined ? 0 : ICON_SIZE + 16);
  const subtitle = ellipsize(fonts.measure, fonts.drawable(card.subtitle ?? ''), 38, textWidth - (subtitleX - MARGIN));
  const subtitleBaseline = titleBaseline + leading * (title.lines.length - 1) + Math.round(title.size * 0.24) + 46;
  // Centred on the subtitle's capitals, which are about 0.73 of its size high.
  const icon = { x: MARGIN, y: subtitleBaseline - 14 - ICON_SIZE / 2, width: ICON_SIZE, height: ICON_SIZE };
  const textBox = (text: string, x: number, baseline: number, size: number): Box => ({
    x,
    y: baseline - size,
    width: fonts.measure(text, size),
    height: Math.round(size * 1.25),
  });
  const texts = [
    ...title.lines.map((line, index) => textBox(line, MARGIN, titleBaseline + leading * index, title.size)),
    textBox(subtitle, subtitleX, subtitleBaseline, 38),
  ];
  return [
    playfield(card, PLAYFIELD_X, shown.elements === '' ? texts : undefined),
    shown.elements,
    textElement(fonts, kind, { x: MARGIN, baseline: KIND_BASELINE, size: 30, fill: COLORS.accent }),
    ...title.lines.map((line, index) =>
      textElement(fonts, line, {
        x: MARGIN,
        baseline: titleBaseline + leading * index,
        size: title.size,
        fill: COLORS.text,
      }),
    ),
    textElement(fonts, subtitle, { x: subtitleX, baseline: subtitleBaseline, size: 38, fill: COLORS.muted }),
    art.icon === undefined ? '' : avatarElement(art.icon, icon, art.avatarShape, 'icon'),
    factElements(card, fonts, shown.bottom > ART_BOTTOM ? shown.left - ART_GAP : LINK_CARD_WIDTH - MARGIN),
  ].join('');
}

/** `card` as an SVG of 1200 x 630 pixels whose text is set in `fonts`, with the pictures of `art`. */
export function linkCardSVG(card: LinkCard, fonts: FontPack, art: CardArt = {}): string {
  const centred = art.avatar !== undefined;
  const playfieldX = centred ? CENTRED_PLAYFIELD_X : PLAYFIELD_X;
  // Dark at the left, and for a centred playfield at the right too.
  const fade = centred
    ? '<stop offset="0" stop-color="#000000"/><stop offset="0.5" stop-color="#ffffff"/><stop offset="1" stop-color="#000000"/>'
    : '<stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#ffffff"/>';
  const brandX = LINK_CARD_WIDTH - MARGIN;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LINK_CARD_WIDTH} ${LINK_CARD_HEIGHT}" width="${LINK_CARD_WIDTH}" height="${LINK_CARD_HEIGHT}">`,
    '<defs><linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a0e18"/><stop offset="1" stop-color="#141a33"/></linearGradient>',
    `<linearGradient id="fade" x1="0" y1="0" x2="1" y2="0">${fade}</linearGradient>`,
    `<mask id="edge" maskUnits="userSpaceOnUse" x="${playfieldX}" y="0" width="${PLAYFIELD_WIDTH}" height="${JUDGE_LINE}"><rect x="${playfieldX}" width="${PLAYFIELD_WIDTH}" height="${JUDGE_LINE}" fill="url(#fade)"/></mask></defs>`,
    `<rect width="${LINK_CARD_WIDTH}" height="${LINK_CARD_HEIGHT}" fill="url(#sky)"/>`,
    art.avatar === undefined ? leadingBody(card, fonts, art) : centredBody(card, fonts, art.avatar, art.avatarShape),
    `<rect y="${JUDGE_LINE - 4}" width="${LINK_CARD_WIDTH}" height="4" fill="${COLORS.judge}" opacity="0.45"/><rect y="${JUDGE_LINE}" width="${LINK_CARD_WIDTH}" height="6" fill="${COLORS.judge}"/>`,
    textElement(fonts, card.service, {
      x: brandX,
      baseline: BRAND_BASELINE,
      size: 36,
      fill: COLORS.muted,
      anchor: 'end',
    }),
    textElement(fonts, 'Be-Music', {
      x: Math.round(brandX - fonts.measure(` ${card.service}`, 36)),
      baseline: BRAND_BASELINE,
      size: 36,
      fill: COLORS.text,
      anchor: 'end',
    }),
    '</svg>',
  ].join('');
}
