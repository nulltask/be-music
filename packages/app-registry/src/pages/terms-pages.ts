import type { Locale } from '@be-music/service-web-theme';
import { html, type TemplateResult } from '@be-music/service-web-theme/server';

/**
 * The terms of use an upload is made under (docs/registry-spec.md section 10.1). Changing what they ask of an
 * uploader means a new `DEFAULT_TERMS_VERSION` (or `TERMS_VERSION`), so a declaration always names the text it was
 * made under.
 */
const TEXT = {
  en: {
    title: 'Terms of use for uploads',
    version: (version: string) => `Version ${version}`,
    lead: 'Uploading to Be-Music Registry means you agree to these terms. Your Account, the Publisher you upload as and the time are recorded with the version above.',
    rulesHeading: 'What you may upload',
    rules: [
      'Upload only works you made yourself, or works whose redistribution their rights holders permit. That covers every file in the package: charts, sounds, images and videos.',
      'Do not upload ripped BMS: charts, sounds or images extracted or converted from commercial games or other commercial releases. Uploading one gets your Account suspended.',
    ],
    usesHeading: 'What Be-Music does with an upload',
    uses: [
      'An upload is prepared so that it can be played in the browser, which includes converting its sounds, images and videos and generating previews. You can change what you allow under Rights on the registration page.',
      'Nothing is published until you publish it, and you can take a release down at any time.',
      'A release that is reported may be held or taken down while it is reviewed.',
    ],
  },
  ja: {
    title: 'アップロードの利用規約',
    version: (version: string) => `バージョン ${version}`,
    lead: 'Be-Music Registry にアップロードすると、この規約に同意したことになります。アップロードしたアカウントと Publisher、日時を、上のバージョンとともに記録します。',
    rulesHeading: 'アップロードできるもの',
    rules: [
      'アップロードできるのは、自分の著作物か、権利者が再配布を許可しているものだけです。譜面・音声・画像・動画など、パッケージに含まれるすべてのファイルが対象です。',
      '解析系 BMS（商用のゲームや作品から抽出・変換した譜面、音声、画像）はアップロードしないでください。アップロードした場合、アカウント停止の対象になります。',
    ],
    usesHeading: 'アップロードされたものの扱い',
    uses: [
      'ブラウザでプレイできるように準備します。準備には、音声・画像・動画の変換とプレビューの生成が含まれます。許可する用途は、登録ページの「権利」で変更できます。',
      '自分で公開するまでは、誰にも公開されません。公開したリリースは、いつでも取り下げられます。',
      '通報を受けたリリースは、確認のあいだ配信を止めたり、取り下げたりすることがあります。',
    ],
  },
} as const;

export const termsTitle = (locale: Locale) => TEXT[locale === 'ja' ? 'ja' : 'en'].title;

/** The terms page: the two rules an upload must meet, and what happens to it. */
export function termsBody(locale: Locale, version: string): TemplateResult {
  const t = TEXT[locale === 'ja' ? 'ja' : 'en'];
  const list = (items: readonly string[]) =>
    html`<ul class="grid list-disc gap-2 pl-6 text-sm">
      ${items.map((item) => html`<li>${item}</li>`)}
    </ul>`;
  return html`<article class="grid max-w-3xl gap-4" data-terms>
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      <p class="text-muted-foreground text-sm" data-terms-version>${t.version(version)}</p>
    </div>
    <p class="text-sm">${t.lead}</p>
    <h2 class="font-medium">${t.rulesHeading}</h2>
    ${list(t.rules)}
    <h2 class="font-medium">${t.usesHeading}</h2>
    ${list(t.uses)}
  </article>`;
}
