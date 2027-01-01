import type { Locale } from './locale.ts';

/** The service status, in its official capitalization. */
export const PUBLIC_BETA_LABEL: Readonly<Record<Locale, string>> = {
  en: 'Public Beta',
  ja: 'パブリックベータ',
};

/** Shown with the Public Beta label, where rankings are mentioned too. Promises neither to keep data nor to warn first. */
export const PUBLIC_BETA_DELETION: Readonly<Record<Locale, string>> = {
  en: 'Unavoidable circumstances may require us to reset rankings or delete data.',
  ja: 'やむを得ない事情により、ランキングをリセットしたり、データを削除したりする場合があります。',
};

/** Standalone warning for service footers and the Play start screen. */
export function publicBetaNotice(locale: Locale): string {
  if (locale === 'ja')
    return 'パブリックベータ期間中は、やむを得ない事情により、スコアや登録データを削除する場合があります。';
  return 'During the Public Beta, unavoidable circumstances may require us to delete scores and account data.';
}
