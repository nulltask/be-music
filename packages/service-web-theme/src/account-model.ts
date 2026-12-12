import type { Locale } from './locale.ts';

/** Application adapters translate persisted account fields into this presentation shape. */
export interface ServiceAccountIdentity {
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarURL?: string;
}

export function resolveAccountIdentity(account: ServiceAccountIdentity, locale: Locale) {
  const guest = locale === 'ja' ? 'ゲスト' : 'guest';
  const label = account.handle === '' ? account.displayName : `@${account.handle}`;
  return {
    label,
    ariaLabel:
      account.handle === ''
        ? account.displayName
        : locale === 'ja'
          ? `@${account.handle} のアカウント`
          : `Account of @${account.handle}`,
    /** Names the avatar, which stands alone in a header. */
    tooltip: account.anonymous ? `${label} (${guest})` : label,
    guest,
  };
}
