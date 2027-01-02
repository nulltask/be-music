import type { Locale } from '@be-music/service-web-theme';

/** Name only the providers whose link buttons are available to this guest. */
export function guestAction(
  locale: Locale,
  options: { google: boolean; discord: boolean; linkedGoogle?: boolean; linkedDiscord?: boolean },
): string {
  const providers = [];
  if (options.google && !options.linkedGoogle) providers.push('Google');
  if (options.discord && !options.linkedDiscord) providers.push('Discord');
  if (providers.length === 0) return locale === 'ja' ? 'パスキーを追加してください。' : 'Add a passkey.';
  return locale === 'ja'
    ? `パスキーを追加するか、${providers.join(' または ')} と連携してください。`
    : `Add a passkey or link ${providers.join(' or ')}.`;
}
