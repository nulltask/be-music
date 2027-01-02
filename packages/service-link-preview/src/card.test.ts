import { expect, test } from 'vite-plus/test';
import {
  LINK_CARD_HEIGHT,
  LINK_CARD_WIDTH,
  linkCardSVG,
  linkCardVersion,
  type CardArt,
  type LinkCard,
} from './card.ts';
import { drawLinkCard, loadFontPack } from './node.ts';

const fonts = await loadFontPack();
const CARD: LinkCard = { service: 'Registry', kind: 'Track', title: 'Air', subtitle: 'Ann' };

/** The text elements of a card's SVG, with their boxes as the font pack measures them. */
const textsOf = (card: LinkCard, art?: CardArt) =>
  [...linkCardSVG(card, fonts, art).matchAll(/<text x="(\d+)" y="(\d+)" font-size="(\d+)"([^>]*)>(.*?)<\/text>/g)].map(
    ([, x, y, size, attributes, body]) => {
      const text = body!
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      const width = fonts.measure(text, Number(size));
      const left = Number(x) - width * (attributes!.includes('"end"') ? 1 : attributes!.includes('"middle"') ? 0.5 : 0);
      return { text, size: Number(size), left, right: left + width, baseline: Number(y) };
    },
  );

test('a card says what it is about and whose site it is on', () => {
  const texts = textsOf({ ...CARD, facts: [{ label: 'Level', value: '3–12' }] }).map(({ text }) => text);
  expect(texts).toEqual(['Track', 'Air', 'Ann', 'Level', '3–12', 'Registry', 'Be-Music']);
});

test('markup in a title is text', () => {
  const svg = linkCardSVG({ ...CARD, title: '<script>"A" & B</script>' }, fonts);
  expect(svg).toContain('&lt;script&gt;&quot;A&quot; &amp; B&lt;/script&gt;');
  expect(svg).not.toContain('<script>');
});

const AVATAR: CardArt = { avatar: { href: 'data:,', width: 256, height: 256 } };

test('the avatar, the name and the figures of a person stand in the centre', () => {
  const facts = [
    { label: 'Plays', value: '1,234' },
    { label: 'Charts', value: '5' },
  ];
  const card = { ...CARD, kind: 'Player', facts };
  const [, name, handle, ...rest] = textsOf(card, AVATAR);
  for (const { left, right } of [name!, handle!]) expect((left + right) / 2).toBeCloseTo(600, 3);
  const figures = rest.slice(0, 4);
  const row = (Math.min(...figures.map((t) => t.left)) + Math.max(...figures.map((t) => t.right))) / 2;
  expect(Math.abs(row - 600)).toBeLessThan(2);
  expect(linkCardSVG(card, fonts, AVATAR)).toContain('<image x="500" y="38" width="200" height="200"');
});

test.each([
  ['a card', undefined],
  ['a card with an avatar', AVATAR],
])('long text of %s stays inside the margins, apart, and clear of the domain X lays over the bottom left', (_, art) => {
  const long = '長い題名とLong Wordsが交互につづく譜面 '.repeat(8);
  const texts = textsOf(
    {
      service: 'Scoreboard',
      kind: long,
      title: long,
      subtitle: long,
      facts: Array.from({ length: 6 }, () => ({ label: long, value: long })),
    },
    art,
  );
  for (const { left, right, baseline } of texts) {
    expect(left).toBeGreaterThanOrEqual(48);
    expect(right).toBeLessThanOrEqual(LINK_CARD_WIDTH - 48);
    expect(baseline).toBeLessThanOrEqual(LINK_CARD_HEIGHT - 40);
    if (baseline > LINK_CARD_HEIGHT - 126) expect(left).toBeGreaterThanOrEqual(LINK_CARD_WIDTH / 2);
  }
  const baselines = [...new Set(texts.map(({ baseline }) => baseline))];
  const sizes = baselines.map((baseline) =>
    Math.max(...texts.filter((t) => t.baseline === baseline).map((t) => t.size)),
  );
  for (let index = 1; index < baselines.length; index += 1)
    expect(baselines[index]! - baselines[index - 1]!).toBeGreaterThanOrEqual(sizes[index]!);
});

test('a title that is a little too wide beside the pictures stays on one line', () => {
  const picture = { href: 'data:,', width: 640, height: 480 };
  const art: CardArt = { stageFile: picture, banner: { ...picture, height: 173 } };
  const [, title, subtitle] = textsOf({ ...CARD, title: '玉響サーチライト' }, art);
  expect(title!.text).toBe('玉響サーチライト');
  expect(title!.size).toBeGreaterThanOrEqual(64);
  expect(subtitle!.text).toBe('Ann');
  const wrapped = textsOf({ ...CARD, title: 'Coat Check (Warm Up Mix)' }, art).map(({ text }) => text);
  expect(wrapped.slice(1, 3)).toEqual(['Coat Check', '(Warm Up Mix)']);
});

test('no note is behind the title', () => {
  const notes = (title: string) =>
    [...linkCardSVG({ ...CARD, title }, fonts).matchAll(/<rect x="(\d+)" y="(\d+)" width="62"/g)].map(([, x, y]) => ({
      x: Number(x),
      y: Number(y),
    }));
  for (const title of ['A', 'Play BMS in your browser', '響きの彼方へ [ANOTHER]', 'W'.repeat(60)]) {
    const line = textsOf({ ...CARD, title }).filter(({ size }) => size >= 52);
    for (const { x, y } of notes(title))
      for (const { right, baseline, size } of line)
        expect(x >= right || y + 18 <= baseline - size || y >= baseline, title).toBe(true);
  }
  expect(notes('A').length).toBeGreaterThan(0);
});

test('a figure that does not fit is left out, and an empty one too', () => {
  const wide = { label: 'Genre', value: 'HARDCORE TECHNO AND MORE OF IT' };
  const values = textsOf({
    ...CARD,
    facts: [wide, { label: 'Empty', value: '' }, wide, wide, { label: 'BPM', value: '150' }],
  }).map(({ text }) => text);
  expect(values.filter((text) => text === 'Genre')).toHaveLength(2);
  expect(values).not.toContain('Empty');
});

test('the version follows what the card says', () => {
  expect(linkCardVersion(CARD)).toMatch(/^[0-9a-f]{12}$/);
  expect(linkCardVersion({ ...CARD })).toBe(linkCardVersion(CARD));
  expect(linkCardVersion({ ...CARD, title: 'Water' })).not.toBe(linkCardVersion(CARD));
});

test('a card is drawn as a PNG of 1200 x 630', async () => {
  const picture = Buffer.from(await drawLinkCard({ ...CARD, title: '響き ★ 한국어 髙' }));
  expect(picture.subarray(1, 4).toString()).toBe('PNG');
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([LINK_CARD_WIDTH, LINK_CARD_HEIGHT]);
});

test('every script is drawn with its own glyphs', async () => {
  const pictures = await Promise.all(
    ['響', '髙', '★', '♪', 'ｱ', '한', 'Ж', 'é', 'A'].map(async (title) =>
      Buffer.from(await drawLinkCard({ service: 'X', kind: 'X', title })).toString('base64'),
    ),
  );
  expect(new Set(pictures).size).toBe(pictures.length);
});
