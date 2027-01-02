import type { Locale } from '@be-music/service-web-theme';
import { html, type TemplateResult } from '@be-music/service-web-theme/server';
import { GUIDE_PATH } from './layout.ts';

interface TermsText {
  title: string;
  lead: string;
  sections: readonly { heading: string; items: readonly string[] }[];
  recordedHeading: string;
  recorded: string;
  guide: string;
}

/**
 * The terms of use an upload is made under (docs/registry-spec.md section 10.1). Changing what they ask of an
 * uploader means a new `DEFAULT_TERMS_VERSION` (or `TERMS_VERSION`), so a declaration always names the text it was
 * made under. Liability, governing law and jurisdiction are not written yet: the operator settles them first.
 */
const TEXT: Record<Locale, TermsText> = {
  en: {
    title: 'Terms of use for uploads',
    lead: 'By uploading a BMS, you agree to these terms.',
    sections: [
      {
        heading: 'What you may upload',
        items: [
          'Upload only what you made yourself, or what its rights holders allow to be redistributed. This covers every file: charts, sounds, images and videos.',
          'Ripped BMS (charts, sounds or images extracted or converted from commercial games or other commercial releases) is not allowed. Uploading it may get your account suspended.',
        ],
      },
      {
        heading: 'Rights to your work and how it is used',
        items: [
          'The rights to a work stay with its rights holders after it is uploaded.',
          'Be-Music stores, converts and distributes the files and makes previews, only as far as distributing the work requires.',
          'You choose which uses to allow, such as BMS downloads, when you register the work.',
        ],
      },
      {
        heading: 'Publishing and taking down',
        items: [
          'Once someone with publishing permission registers a work, it is published to the chosen audience as soon as processing finishes.',
          'You can take down a published track at any time. Files that were already downloaded cannot be recalled.',
        ],
      },
      {
        heading: 'How reports are handled',
        items: [
          'When a track is reported, the operators review the report. They may hold the track’s distribution until they finish.',
          'The review may end with the track being taken down.',
        ],
      },
    ],
    recordedHeading: 'What is recorded',
    recorded:
      'When you declare your rights to a work, your account, the creator, the date and time, and the version of these terms are recorded.',
    guide: 'Guide for authors',
  },
  ja: {
    title: 'アップロードの利用規約',
    lead: 'BMS をアップロードすると、この規約に同意したことになります。',
    sections: [
      {
        heading: 'アップロードできるもの',
        items: [
          '自分で制作したものか、権利者が再配布を許可しているものだけをアップロードできます。譜面・音声・画像・動画など、すべてのファイルが対象です。',
          '解析系 BMS（商用のゲームや作品から抽出・変換した譜面、音声、画像）は禁止です。アップロードすると、アカウント停止の対象になります。',
        ],
      },
      {
        heading: '作品の権利と利用範囲',
        items: [
          '作品の権利は、アップロード後も権利者に残ります。',
          'Be-Music は、作品の配信に必要な範囲で、ファイルの保存・変換・配信とプレビューの作成を行います。',
          'BMS のダウンロードなど、許可する用途は登録時に選べます。',
        ],
      },
      {
        heading: '公開と取り下げ',
        items: [
          '公開権限のある人が登録すると、処理が終わりしだい、選んだ範囲に公開されます。',
          '公開した楽曲は、いつでも取り下げられます。ただし、ダウンロード済みのファイルは回収できません。',
        ],
      },
      {
        heading: '通報への対応',
        items: [
          '通報を受けると、運営が内容を確認します。確認が終わるまで、楽曲の配信を保留することがあります。',
          '確認の結果、楽曲を取り下げることがあります。',
        ],
      },
    ],
    recordedHeading: '記録する情報',
    recorded: '権利の申告時に、アカウント、クリエイター、日時、規約の版を記録します。',
    guide: 'BMS を公開する方へ',
  },
};

export const termsTitle = (locale: Locale) => TEXT[locale].title;

/**
 * A terms version as people read it. A version that is a date is that calendar day for everyone, whatever their time
 * zone; any other, such as `draft-2` in an older declaration, reads as it was recorded.
 */
export function termsVersionLabel(version: string, locale: Locale): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(version) ? new Date(`${version}T00:00:00Z`) : undefined;
  const label =
    day === undefined || Number.isNaN(day.getTime())
      ? version
      : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(day);
  return locale === 'ja' ? `${label}版` : label;
}

/** The terms page: what may be uploaded, what happens to it, and what a declaration records. */
export function termsBody(locale: Locale, version: string): TemplateResult {
  const t = TEXT[locale];
  const heading = (text: string) => html`<h2 class="text-lg font-semibold">${text}</h2>`;
  return html`<article class="grid max-w-prose gap-6" data-terms>
    <header class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      <p class="text-muted-foreground text-sm" data-terms-version=${version}>${termsVersionLabel(version, locale)}</p>
      <p class="text-sm">${t.lead}</p>
    </header>
    ${t.sections.map(
      (section) =>
        html`<section class="grid gap-2">
          ${heading(section.heading)}
          <ul class="grid list-disc gap-2 pl-6 text-sm">
            ${section.items.map((item) => html`<li>${item}</li>`)}
          </ul>
        </section>`,
    )}
    <section class="grid gap-2">
      ${heading(t.recordedHeading)}
      <p class="text-sm">${t.recorded}</p>
    </section>
    <p class="text-sm"><a class="underline underline-offset-4" href=${GUIDE_PATH}>${t.guide}</a></p>
  </article>`;
}
