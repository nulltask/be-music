import type { Locale } from '@be-music/service-web-theme';
import type { TransferBlocker, TransferCounts, TransferDecision } from '../transfers/transfers.ts';

interface SideText {
  heading: string;
  lead: string;
  none: string;
}

/** The words of the pages that hand works over (docs/registry-spec.md section 3.9). */
export interface TransferText {
  heading: string;
  lead: string;
  /** What the link to the offers says while any is open. */
  waiting: (counts: TransferCounts) => string;
  view: string;
  offer: string;
  offerHeading: string;
  offerLead: string;
  incoming: SideText;
  outgoing: SideText;
  select: (title: string) => string;
  selectAll: string;
  to: string;
  more: (shown: number, total: number) => string;
  accept: string;
  decline: string;
  cancel: string;
  done: Record<TransferDecision | 'offer', (count: number) => string>;
  failed: (count: number) => string;
  blockers: Record<TransferBlocker, string>;
  nothingChosen: string;
  backToTracks: string;
  works: (count: number) => string;
  recipient: string;
  recipientPlaceholder: string;
  noRecipient: string;
  recipientErrors: Record<'unknown' | 'own', string>;
  terms: readonly string[];
  send: (count: number) => string;
  sending: string;
}

const items = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`;

const TEXT: Record<Locale, TransferText> = {
  en: {
    heading: 'Transfers',
    lead: 'Hand tracks and packages over to another creator, or take over what was offered to you.',
    waiting: ({ incoming, outgoing }) => {
      const transfers = (count: number) => `${count} ${count === 1 ? 'transfer' : 'transfers'}`;
      if (outgoing === 0) return `${transfers(incoming)} waiting for your answer`;
      if (incoming === 0) return `${transfers(outgoing)} waiting for the recipient`;
      return `${transfers(incoming)} waiting for your answer, ${outgoing} for the recipient`;
    },
    view: 'View transfers',
    offer: 'Transfer',
    offerHeading: 'Transfer to another creator',
    offerLead: 'Hand this over to another Artist or Team. It moves once they accept.',
    incoming: {
      heading: 'Offered to you',
      lead: 'Once you accept, you manage the work: you can edit, update and take it down.',
      none: 'Nothing is waiting for your answer.',
    },
    outgoing: {
      heading: 'Waiting for the recipient',
      lead: 'These stay yours until the recipient accepts.',
      none: 'You have not offered anything.',
    },
    select: (title) => `Select ${title}`,
    selectAll: 'Select all',
    to: 'to',
    more: (shown, total) => `Showing the first ${shown} of ${total}. The rest appear once you have answered these.`,
    accept: 'Accept selected',
    decline: 'Decline selected',
    cancel: 'Cancel selected',
    done: {
      accept: (count) => `You took over ${items(count)}.`,
      decline: (count) => `You declined ${items(count)}.`,
      cancel: (count) => `You cancelled the transfer of ${items(count)}.`,
      offer: (count) => `You offered ${items(count)}. We let the recipient know.`,
    },
    failed: (count) =>
      `${items(count)} could not be processed. The transfer may have been answered already, or the work cannot move right now.`,
    blockers: {
      gone: 'This no longer belongs to the sender.',
      'taken-down': 'This was taken down, so it cannot be transferred.',
      held: 'This is on hold while a report is reviewed.',
      updating: 'An update is in progress. Publish or delete it first.',
      offered: 'This is already offered to someone. Cancel that transfer first.',
    },
    nothingChosen: 'Choose tracks in your track list, or open a package, to transfer them.',
    backToTracks: 'Back to tracks',
    works: (count) => `${items(count)} to transfer`,
    recipient: 'Recipient',
    recipientPlaceholder: 'Name or @handle',
    noRecipient: 'No Artist or Team found.',
    recipientErrors: {
      unknown: 'No Artist or Team goes by this name. Choose one from the suggestions.',
      own: 'This already belongs to that creator. Choose someone else.',
    },
    terms: [
      'Once accepted, only the recipient can edit, update or take the work down.',
      'Links to the work keep working: the old page leads to the new one.',
      'Public tracks stay in the packages that list them. An unlisted track leaves the packages of any other creator.',
    ],
    send: (count) => `Offer ${items(count)}`,
    sending: 'Sending',
  },
  ja: {
    heading: '転送',
    lead: '楽曲やパッケージをほかのクリエイターに引き渡したり、自分宛てに届いたものを受け取ったりできます。',
    waiting: ({ incoming, outgoing }) => {
      if (outgoing === 0) return `承認待ちの転送が ${incoming} 件あります`;
      if (incoming === 0) return `相手の承認待ちの転送が ${outgoing} 件あります`;
      return `承認待ちの転送が ${incoming} 件、相手の承認待ちの転送が ${outgoing} 件あります`;
    },
    view: '転送の一覧を見る',
    offer: '転送',
    offerHeading: 'ほかのクリエイターに転送',
    offerLead: 'ほかのアーティストやチームに引き渡します。相手が承認すると、転送が完了します。',
    incoming: {
      heading: '自分宛ての転送',
      lead: '承認すると、自分の作品として編集・更新・取り下げができるようになります。',
      none: '承認待ちの転送はありません。',
    },
    outgoing: {
      heading: '相手の承認待ち',
      lead: '相手が承認するまでは、自分の作品のままです。',
      none: '申請中の転送はありません。',
    },
    select: (title) => `「${title}」を選択`,
    selectAll: 'すべて選択',
    to: '転送先',
    more: (shown, total) => `${total} 件のうち ${shown} 件を表示しています。残りは、これらに回答すると表示されます。`,
    accept: '選択した転送を承認',
    decline: '選択した転送を辞退',
    cancel: '選択した転送を取り消す',
    done: {
      accept: (count) => `${count} 件を受け取りました。`,
      decline: (count) => `${count} 件を辞退しました。`,
      cancel: (count) => `${count} 件の転送を取り消しました。`,
      offer: (count) => `${count} 件の転送を申請し、相手に通知しました。`,
    },
    failed: (count) => `${count} 件は処理できませんでした。すでに回答済みか、今は転送できない状態の可能性があります。`,
    blockers: {
      gone: 'すでに転送元の作品ではありません。',
      'taken-down': '取り下げ済みのため、転送できません。',
      held: '通報の確認中のため、転送できません。',
      updating: '更新の作業中です。先に公開するか、削除してください。',
      offered: 'すでに転送を申請しています。別の相手に転送するには、先に取り消してください。',
    },
    nothingChosen: '楽曲の一覧で楽曲を選ぶか、パッケージの編集ページを開いて、転送するものを選んでください。',
    backToTracks: '楽曲の一覧に戻る',
    works: (count) => `転送するもの（${count} 件）`,
    recipient: '転送先',
    recipientPlaceholder: '名前または @ユーザー名',
    noRecipient: 'アーティストやチームが見つかりません。',
    recipientErrors: {
      unknown: 'アーティストやチームが見つかりません。候補から選んでください。',
      own: 'すでにこのクリエイターの作品です。別の相手を選んでください。',
    },
    terms: [
      '承認されると、編集・更新・取り下げができるのは転送先だけになります。',
      'これまでのリンクはそのまま使えます。元のページを開くと、転送先のページに移動します。',
      '公開中の楽曲は、収録しているパッケージに残ります。限定公開の楽曲は、別のクリエイターのパッケージからは外れます。',
    ],
    send: (count) => `${count} 件の転送を申請`,
    sending: '申請しています',
  },
};

export const transferText = (locale: Locale): TransferText => TEXT[locale];
