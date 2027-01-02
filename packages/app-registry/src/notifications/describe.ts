import type { NotificationItem, NotificationText } from '@be-music/service-notifications';
import type { KindLabel } from '@be-music/service-notifications/page';
import type { Locale } from '@be-music/service-web-theme';
import type { TeamRole } from '../db/schema.ts';
import { publisherText } from '../pages/publisher-text.ts';
import type { ModerationAction, NotificationKind, RegistrationResult, TransferAction } from './notices.ts';

/** A sentence about one track by its name, or about several by their number. */
type Sentence = (what: string, many: boolean) => string;

interface Text {
  untitled: string;
  kinds: Record<NotificationKind, string>;
  registration: Record<RegistrationResult, Sentence>;
  moderation: Record<ModerationAction, Sentence>;
  /** `who` offered `what`, or answered its offer. */
  transfer: Record<TransferAction, (who: string, what: string) => string>;
  works: (count: number) => string;
  one: (title: string) => string;
  many: (count: number) => string;
  list: string;
  invitation: (team: string) => string;
  role: (role: string) => string;
  report: (title: string) => string;
  reports: (count: number) => string;
}

const TEXT: Record<Locale, Text> = {
  en: {
    untitled: 'Untitled track',
    kinds: {
      registration: 'Registrations that finished or failed',
      invitation: 'Invitations to a Team',
      transfer: 'Transfers of tracks and packages',
      moderation: 'Your tracks put on hold, restored or taken down',
      report: 'New reports (moderators)',
    },
    registration: {
      published: (what, many) => `${what} ${many ? 'were' : 'was'} registered`,
      ready: (what, many) => `${what} ${many ? 'are' : 'is'} ready to publish`,
      'needs-fix': (what, many) => `${what} ${many ? 'need' : 'needs'} fixes before registration`,
      failed: (what) => `${what} could not be registered`,
      blocked: (what) => `Registration of ${what} could not be completed`,
    },
    moderation: {
      held: (what, many) => `${what} ${many ? 'are' : 'is'} on hold while we review a report`,
      restored: (what, many) => `${what} ${many ? 'are' : 'is'} available again after the review`,
      'taken-down': (what, many) => `${what} ${many ? 'were' : 'was'} taken down by a moderator`,
    },
    transfer: {
      offered: (who, what) => `${who} wants to transfer ${what} to you`,
      accepted: (who, what) => `${who} accepted the transfer of ${what}`,
      declined: (who, what) => `${who} declined the transfer of ${what}`,
    },
    works: (count) => `${count} items`,
    one: (title) => `“${title}”`,
    many: (count) => `${count} tracks`,
    list: ', ',
    invitation: (team) => `You are invited to join ${team}`,
    role: (role) => `Role: ${role}`,
    report: (title) => `New report on “${title}”`,
    reports: (count) => `${count} new reports`,
  },
  ja: {
    untitled: '無題の楽曲',
    kinds: {
      registration: '登録処理の完了と失敗',
      invitation: 'チームへの招待',
      transfer: '楽曲・パッケージの転送',
      moderation: '公開した楽曲の保留・再開・取り下げ',
      report: '新しい通報（モデレーター向け）',
    },
    registration: {
      published: (what) => `${what}の登録が完了しました`,
      ready: (what) => `${what}を公開できるようになりました`,
      'needs-fix': (what) => `${what}のファイルに修正が必要です`,
      failed: (what) => `${what}を登録できませんでした`,
      blocked: (what) => `${what}の登録を完了できませんでした`,
    },
    moderation: {
      held: (what) => `通報を確認するため、${what}の配信を保留しました`,
      restored: (what) => `通報の確認が終わり、${what}の配信を再開しました`,
      'taken-down': (what) => `モデレーターが${what}を取り下げました`,
    },
    transfer: {
      offered: (who, what) => `${who} から${what}の転送の申請が届きました`,
      accepted: (who, what) => `${who} が${what}の転送を承認しました`,
      declined: (who, what) => `${who} が${what}の転送を辞退しました`,
    },
    works: (count) => ` ${count} 件`,
    one: (title) => `「${title}」`,
    many: (count) => `${count} 曲`,
    list: '、',
    invitation: (team) => `チーム「${team}」に招待されました`,
    role: (role) => `役割: ${role}`,
    report: (title) => `「${title}」に新しい通報があります`,
    reports: (count) => `新しい通報が ${count} 件あります`,
  },
};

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
  const titleOf = ({ title }: NotificationItem) => (typeof title === 'string' && title !== '' ? title : t.untitled);
  // Several revisions of one track are one track, under its latest name; so are several events of one Release.
  const works = new Map(items.map((item) => [String(item.distributionId ?? item.href), titleOf(item)]));
  const counted = (sentence: Sentence): NotificationText =>
    works.size === 1
      ? { title: sentence(t.one(titleOf(latest)), false), href }
      : {
          title: sentence(t.many(works.size), true),
          body: [...works.values()].join(t.list),
          href: '/studio/tracks',
        };
  switch (kind as NotificationKind) {
    case 'registration':
      return counted(t.registration[latest.result as RegistrationResult]);
    case 'moderation':
      return counted(t.moderation[latest.action as ModerationAction]);
    case 'transfer': {
      const sentence = t.transfer[latest.action as TransferAction];
      const who = String(latest.publisher);
      return items.length === 1
        ? { title: sentence(who, t.one(titleOf(latest))), href }
        : { title: sentence(who, t.works(items.length)), body: items.map(titleOf).join(t.list), href };
    }
    case 'invitation':
      return {
        title: t.invitation(String(latest.team)),
        body: t.role(publisherText(locale).roles[latest.role as TeamRole]),
        href,
      };
    case 'report':
      return items.length === 1
        ? { title: t.report(titleOf(latest)), href }
        : { title: t.reports(items.length), body: [...new Set(items.map(titleOf))].join(t.list), href };
  }
}
