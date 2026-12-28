import type { Locale } from './locale.ts';

/** The service status, in its official capitalization. */
export const PUBLIC_BETA_LABEL: Readonly<Record<Locale, string>> = {
  en: 'Public Beta',
  ja: 'パブリックベータ',
};

/** Shown with the Public Beta label. Stored data may be removed without a prior warning. */
export const PUBLIC_BETA_DELETION: Readonly<Record<Locale, string>> = {
  en: 'Data may be deleted without notice.',
  ja: 'データは予告なく削除されることがあります。',
};

/** Standalone warning for service footers and the Play start screen. */
export function publicBetaNotice(locale: Locale): string {
  if (locale === 'ja') return 'パブリックベータ期間中は、スコアや登録データを予告なく削除する場合があります。';
  return 'During the Public Beta, we may delete scores and account data without notice.';
}
