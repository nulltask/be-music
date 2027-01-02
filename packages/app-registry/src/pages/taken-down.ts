import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { CREATE_ITEMS } from './layout.ts';
import { listHref } from './list-pagination.ts';

/** The parameter of the author's own lists that shows the works that were taken down, too. */
export const TAKEN_DOWN_PARAM = 'takenDown';

type Kind = (typeof CREATE_ITEMS)[number][0];

const TEXT = {
  en: {
    show: (n: number) => `Show ${n.toLocaleString('en')} taken down`,
    hide: {
      tracks: 'Hide taken down tracks',
      packages: 'Hide taken down packages',
      courses: 'Hide taken down courses',
      tables: 'Hide taken down difficulty tables',
    } satisfies Record<Kind, string>,
    all: {
      tracks: 'All your tracks were taken down.',
      packages: 'All your packages were taken down.',
      courses: 'All your courses were taken down.',
      tables: 'All your difficulty tables were taken down.',
    } satisfies Record<Kind, string>,
  },
  ja: {
    show: {
      tracks: (n: string) => `取り下げた楽曲も表示（${n}曲）`,
      packages: (n: string) => `取り下げたパッケージも表示（${n}件）`,
      courses: (n: string) => `取り下げたコースも表示（${n}件）`,
      tables: (n: string) => `取り下げた難易度表も表示（${n}件）`,
    } satisfies Record<Kind, (n: string) => string>,
    hide: {
      tracks: '取り下げた楽曲を隠す',
      packages: '取り下げたパッケージを隠す',
      courses: '取り下げたコースを隠す',
      tables: '取り下げた難易度表を隠す',
    } satisfies Record<Kind, string>,
    all: {
      tracks: '楽曲はすべて取り下げ済みです。',
      packages: 'パッケージはすべて取り下げ済みです。',
      courses: 'コースはすべて取り下げ済みです。',
      tables: '難易度表はすべて取り下げ済みです。',
    } satisfies Record<Kind, string>,
  },
} as const;

/** The list's own parameters, which its pages keep. */
export const takenDownParams = (shown: boolean | undefined): Record<string, string> =>
  shown ? { [TAKEN_DOWN_PARAM]: '1' } : {};

/** What stands in for a list whose every work was taken down. */
export const allTakenDown = (locale: Locale, kind: Kind): TemplateResult =>
  html`<p class="text-muted-foreground">${TEXT[locale].all[kind]}</p>`;

/** The link under a list that shows the `count` works that were taken down, or hides them again; nothing without any. */
export function takenDownLink(
  locale: Locale,
  kind: Kind,
  input: { count: number; shown: boolean | undefined; q?: string | undefined },
): TemplateResult | typeof nothing {
  if (input.count === 0) return nothing;
  const path = CREATE_ITEMS.find(([name]) => name === kind)![1];
  const show = locale === 'ja' ? TEXT.ja.show[kind](input.count.toLocaleString('ja')) : TEXT.en.show(input.count);
  return html`<p class="text-sm">
    <a
      class="underline underline-offset-4"
      href=${listHref(path, input.q, undefined, takenDownParams(!input.shown))}
      data-taken-down
      >${input.shown ? TEXT[locale].hide[kind] : show}</a
    >
  </p>`;
}
