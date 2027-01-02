import type { Locale } from '@be-music/service-web-theme';
import { html, renderHTML, unsafeHTML, type TemplateResult } from '@be-music/service-web-theme/server';
import type { PublicTrack } from '../browse/browse.ts';
import { summarizeCharts } from '../browse/chart-summary.ts';
import { trackBody } from './browse-pages.ts';
import { registrationOptions, uploadControls } from './draft-pages.ts';
import { informationFields } from './information-fields.ts';
import { pageText } from './text.ts';

/**
 * The pictures of the guide for authors: the Registry's own controls, drawn by the code that draws them where they
 * work, so a picture follows its screen, the reader's language and the color scheme. A screenshot would do none of it.
 */

const EXAMPLE = { title: 'First Light', artist: 'Be-Music', genre: 'DEMO' } as const;

/**
 * What a picture must not carry: links and forms that lead somewhere, the hooks of the client script, and the ids and
 * names that would collide with the page's own. What is left is markup, classes and the attributes CSS reads.
 */
const BEHAVIOR =
  /^(?:href|id|name|for|form|action|method|target|download|command|commandfor|tabindex|aria-(?:labelledby|describedby|controls|live|atomic)|hx-.+|data-(?:upload|draft-id|play|library|tooltip|drop-zone|folder).*)$/;
/** A start tag and each attribute in it, with quoted values whole: a class may hold `>` or a word such as `form`. */
const START_TAG = /<[a-z](?:[^>"']|"[^"]*"|'[^']*')*>/g;
const ATTRIBUTE = /\s+([\w-]+)(?:=(?:"[^"]*"|'[^']*'|[^\s>"']+))?/g;

/** `content` as a picture of itself: nothing in it can be used, and its headings are not the page's. */
export const pictureOf = (content: unknown): string =>
  renderHTML(content)
    .replace(START_TAG, (tag) =>
      tag.replace(ATTRIBUTE, (attribute, name: string) => (BEHAVIOR.test(name) ? '' : attribute)),
    )
    .replace(/<(\/?)h[1-6]\b/g, '<$1div');

/**
 * A picture and the caption that says what it shows; the picture itself is left out for assistive technology. It is
 * drawn smaller than the real screen on a mat of another shade, so nobody takes it for the page's own controls.
 */
const figure = (name: string, caption: string, content: unknown): TemplateResult =>
  html`<figure class="mt-2 grid min-w-0 gap-2" data-guide-figure=${name}>
    <div class="bg-muted min-w-0 rounded-md border p-4 sm:p-6">
      <div
        class="bg-background grid min-w-0 gap-4 rounded-md border p-4 shadow-md select-none [zoom:0.8] [&_div:empty]:hidden"
        inert
      >
        ${unsafeHTML(pictureOf(content))}
      </div>
    </div>
    <figcaption class="text-muted-foreground text-xs">${caption}</figcaption>
  </figure>`;

export const uploadFigure = (locale: Locale, caption: string): TemplateResult => {
  const t = pageText(locale);
  return figure('upload', caption, uploadControls(t, { draftId: 'example', lead: t.newTrackLead }));
};

export const informationFigure = (locale: Locale, caption: string): TemplateResult =>
  figure(
    'information',
    caption,
    html`<div class="grid gap-3">${informationFields(pageText(locale), (name) => EXAMPLE[name])}</div>`,
  );

/** The registration's choices as a new one starts with them. */
export const settingsFigure = (locale: Locale, caption: string): TemplateResult =>
  figure('settings', caption, registrationOptions(pageText(locale), locale));

const chart = (subtitle: string, level: string): PublicTrack['releases'][number]['charts'][number] => ({
  chartId: `example-${level}`,
  md5: '',
  sha256: '',
  chartFingerprint: '',
  sourcePath: '',
  title: EXAMPLE.title,
  subtitle,
  mode: '7',
  difficulty: null,
  level,
  bpm: '150',
  playable: true,
});

/** A published track as a player meets it, with what a new registration allows: playing and downloading. */
export function trackFigure(locale: Locale, caption: string): TemplateResult {
  const charts = [chart('[NORMAL]', '4'), chart('[HYPER]', '7')];
  const track: PublicTrack = {
    id: 'example',
    ...EXAMPLE,
    publisher: { id: 'example', kind: 'artist', name: EXAMPLE.artist, slug: 'example' },
    releases: [
      {
        id: 'example',
        distributionId: 'example',
        revision: 1,
        manifestURL: '',
        publishedAt: '2027-01-01T00:00:00.000Z',
        filesModifiedAt: null,
        charts,
        summary: summarizeCharts(charts.map(({ mode, level }) => ({ mode, level: Number(level) }))),
        bpm: '150',
        originalArchive: { url: '', size: 24 * 1024 * 1024 },
      },
    ],
  };
  const { body } = trackBody(locale, {
    track,
    scoreboardOrigin: 'https://scoreboard.example/',
    library: { addURL: '', reasons: [] },
    playURL: () => '',
  });
  return figure('track', caption, body);
}
