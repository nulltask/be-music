import type { NotificationItem, NotificationText } from '@be-music/service-notifications';
import type { KindLabel } from '@be-music/service-notifications/page';
import type { Locale } from '@be-music/service-web-theme';
import type { TeamRole } from '../db/schema.ts';
import { publisherText } from '../pages/publisher-text.ts';
import type { ModerationAction, NotificationKind, RegistrationResult } from './notices.ts';

const TEXT = {
  en: {
    untitled: 'Untitled track',
    kinds: {
      registration: 'Registrations that finished or failed',
      invitation: 'Invitations to a Team',
      moderation: 'Holds and take-downs of your releases',
      report: 'New reports (moderators)',
    },
    registration: {
      published: ['was registered', 'tracks were registered'],
      ready: ['is ready to publish', 'tracks are ready to publish'],
      'needs-fix': ['needs fixes before it can be registered', 'tracks need fixes before they can be registered'],
      failed: ['could not be registered', 'tracks could not be registered'],
      blocked: ['could not be published', 'tracks could not be published'],
    },
    moderation: {
      held: ['is on hold while a report is reviewed', 'releases are on hold while reports are reviewed'],
      restored: ['is available again after the review', 'releases are available again after the review'],
      'taken-down': ['was taken down by a moderator', 'releases were taken down by a moderator'],
    },
    one: (title: string, text: string) => `“${title}” ${text}`,
    many: (count: number, text: string) => `${count} ${text}`,
    list: ', ',
    invitation: (team: string) => `You are invited to join ${team}`,
    role: (role: string) => `Role: ${role}`,
    report: (title: string) => `New report on “${title}”`,
    reports: (count: number) => `${count} new reports`,
  },
  ja: {
    untitled: '無題の楽曲',
    kinds: {
      registration: '登録処理の完了と失敗',
      invitation: 'Team への招待',
      moderation: '公開した作品の保留と公開停止',
      report: '新しい通報（モデレーター向け）',
    },
    registration: {
      published: ['の登録が完了しました', '曲の登録が完了しました'],
      ready: ['を公開できるようになりました', '曲を公開できるようになりました'],
      'needs-fix': ['は修正が必要です', '曲に修正が必要です'],
      failed: ['を登録できませんでした', '曲を登録できませんでした'],
      blocked: ['を公開できませんでした', '曲を公開できませんでした'],
    },
    moderation: {
      held: ['は通報の確認中のため、公開を保留しています', '件の作品は通報の確認中のため、公開を保留しています'],
      restored: ['は確認が終わり、公開を再開しました', '件の作品は確認が終わり、公開を再開しました'],
      'taken-down': ['はモデレーターが公開を停止しました', '件の作品はモデレーターが公開を停止しました'],
    },
    one: (title: string, text: string) => `「${title}」${text}`,
    many: (count: number, text: string) => `${count} ${text}`,
    list: '、',
    invitation: (team: string) => `${team} に招待されました`,
    role: (role: string) => `役割: ${role}`,
    report: (title: string) => `「${title}」に新しい通報があります`,
    reports: (count: number) => `新しい通報が ${count} 件あります`,
  },
} as const;

/** The kinds the Account can turn pushes on and off by: reports only go to moderators. */
export function kindLabels(locale: Locale, moderator: boolean): KindLabel[] {
  const labels = Object.entries(TEXT[locale].kinds).map(([kind, label]) => ({ kind, label }));
  return moderator ? labels : labels.filter(({ kind }) => kind !== 'report');
}

/** A stored notification in words; several events of one group become one line with their titles below. */
export function describeNotification(
  kind: string,
  items: readonly NotificationItem[],
  locale: Locale,
): NotificationText {
  const t = TEXT[locale];
  const latest = items.at(-1)!;
  const href = String(latest.href);
  const titles = items.map(({ title }) => (typeof title === 'string' && title !== '' ? title : t.untitled));
  const counted = ([one, many]: readonly [string, string]): NotificationText =>
    items.length === 1
      ? { title: t.one(titles[0]!, one), href }
      : { title: t.many(items.length, many), body: titles.join(t.list), href: '/studio/tracks' };
  switch (kind as NotificationKind) {
    case 'registration':
      return counted(t.registration[latest.result as RegistrationResult]);
    case 'moderation':
      return counted(t.moderation[latest.action as ModerationAction]);
    case 'invitation':
      return {
        title: t.invitation(String(latest.team)),
        body: t.role(publisherText(locale).roles[latest.role as TeamRole]),
        href,
      };
    case 'report':
      return items.length === 1
        ? { title: t.report(titles[0]!), href }
        : { title: t.reports(items.length), body: titles.join(t.list), href };
  }
}
