import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import { UPLOAD_LIMITS } from '../drafts/uploads.ts';
import { MAX_CHARTS } from '../scan/analyze.ts';
import { actionIcon } from './action-icon.ts';
import { informationFigure, settingsFigure, trackFigure, uploadFigure } from './guide-figures.ts';
import { STUDIO_PATH, TERMS_PATH } from './layout.ts';

interface Item {
  title: string;
  text: string;
}

interface Setting extends Item {
  /** What a new registration starts with. */
  initial: string;
}

/** Something else an author can do here, as its steps in order. */
interface Procedure {
  title: string;
  lead: string;
  steps: readonly string[];
}

interface GuideText {
  title: string;
  lead: string;
  paused: string;
  stepsHeading: string;
  steps: readonly Item[];
  /** That uploading agrees to the terms: the words around the link to them. */
  agreement: { before: string; link: string; after: string };
  settingsHeading: string;
  settingsLead: string;
  initial: string;
  settings: readonly Setting[];
  afterHeading: string;
  after: readonly Item[];
  moreHeading: string;
  more: readonly Procedure[];
  questionsHeading: string;
  questions: readonly Item[];
  filesHeading: string;
  files: readonly string[];
  /** What each picture shows. */
  figures: { upload: string; information: string; settings: string; track: string };
  studio: string;
  terms: string;
}

const gigabytes = (bytes: number) => `${bytes / 1024 ** 3} GB`;
const megabytes = (bytes: number) => `${bytes / 1024 ** 2} MB`;

/**
 * The guide for those who publish a BMS here, or are asked whether theirs may be: how it goes, what they decide and
 * what others may do with it. It explains what the Registry does now; the terms (`terms-pages.ts`) are what binds.
 */
const TEXT: Record<Locale, GuideText> = {
  en: {
    title: 'A guide for BMS authors',
    lead: 'How to publish a track on the Registry and decide how others may use it. In this guide, a track is one BMS work: its charts, sounds, images and videos.',
    paused: 'The Registry is not accepting new tracks right now.',
    stepsHeading: 'How publishing works',
    steps: [
      {
        title: 'Sign in',
        text: 'Use a passkey, Google or Discord. Guest accounts cannot publish.',
      },
      {
        title: 'Upload your files',
        text: 'In Studio, choose a ZIP file or a folder. The Registry checks it for missing sounds and other problems.',
      },
      {
        title: 'Review the details',
        text: 'Check the title and artist that the Registry read from your charts. Then choose who can access the track and how they may use it.',
      },
      {
        title: 'Register the track',
        text: 'When processing finishes, the track becomes available to the audience you chose. To try it yourself first, register it as unlisted, then make it public.',
      },
    ],
    agreement: {
      before: 'By uploading files, you agree to the ',
      link: 'terms of use for uploads',
      after: '. Read them before you upload.',
    },
    settingsHeading: 'What you decide',
    settingsLead: 'Choose these when you register a track. You can change them after you publish it.',
    initial: 'Initial setting',
    settings: [
      {
        title: 'Who can access it',
        text: 'Public tracks appear in lists and search results. Only people with the link can play unlisted tracks. Other players cannot access private tracks.',
        initial: 'Public',
      },
      {
        title: 'BMS downloads',
        text: 'Choose whether people can download your original files as a ZIP file. If you do not allow it, they can still play the track in the browser.',
        initial: 'Allowed',
      },
      {
        title: 'Inclusion in other packages',
        text: 'Choose whether other creators can include the track in their public packages. If you withdraw permission, those packages lose the track.',
        initial: 'Not allowed',
      },
      {
        title: 'Add-on charts',
        text: 'Choose what happens when someone submits a chart for your track: “Do not accept”, “Publish after approval” or “Publish automatically”. The Registry sends no email or other notice of a submission. Charts awaiting your approval appear on the track’s page, where you can try each one before you decide.',
        initial: 'Publish after approval',
      },
      {
        title: 'Distribution through Bemuse',
        text: 'Bemuse is another rhythm game that plays BMS in the browser. If you allow this, the Registry also distributes supported 5-key and 7-key charts, with their sounds, in Bemuse’s format. To play them, players add the URL on a creator’s or package’s page to Bemuse. The Registry does not distribute BGA or add-on charts this way.',
        initial: 'Not allowed',
      },
    ],
    afterHeading: 'After publishing',
    after: [
      {
        title: 'Update a track',
        text: 'To fix a mistake, upload only the files you changed and register them as a new revision. Its visibility starts as that of the current revision. The current revision stays available until the new one is published.',
      },
      {
        title: 'Stop for a while',
        text: 'Make the track private. You can make it public again at any time.',
      },
      {
        title: 'Take a track down',
        text: 'Take a track down to end its distribution. Nobody can play or download the published revision any more, and you cannot undo this. The Registry stops distributing the files but does not delete them from its servers. To stop only for a while, make the track private instead.',
      },
    ],
    moreHeading: 'Other things you can do',
    more: [
      {
        title: 'Submit an add-on chart',
        lead: 'You can add your own chart to a public track that accepts add-on charts.',
        steps: [
          'Open the track’s page and upload your chart under “Submit an add-on chart”. Leave out the original track’s sounds and images.',
          'Check the details and register the chart.',
          'The chart is published when processing finishes. If the track says “Approval required”, its creator must approve the chart first. Check the chart’s status in Studio.',
        ],
      },
      {
        title: 'Create a package',
        lead: 'A package is a collection of tracks, such as an album or the entries of an event.',
        steps: [
          'In Studio, open “Packages” and create a package. You can also select tracks in your track list and choose “Add to package”.',
          'Add tracks and put them in order. You can add your own tracks and any public tracks whose creators allow it.',
          'Choose who can access the package, then publish it. Later changes appear when you publish the next revision.',
        ],
      },
      {
        title: 'Create a team',
        lead: 'A team lets several people publish and manage tracks and packages under one name.',
        steps: [
          'Open “Teams” from the account menu and create a team. You become its owner.',
          'To invite a member, create an invitation link and send it yourself. To invite someone who has no account yet, leave the name blank. The Registry shows the link only once.',
          'To register something as the team, first switch the creator in Studio to the team. Only owners and admins can publish; editors can register and edit.',
        ],
      },
    ],
    questionsHeading: 'Common questions',
    questions: [
      {
        title: 'Who holds the rights to my track?',
        text: 'You keep them. The Registry stores, converts and distributes your files only as far as distributing the track requires.',
      },
      {
        title: 'Does the Registry change my files?',
        text: 'No. It keeps your original files as they are and makes separate sounds, images and videos for playing in the browser.',
      },
      {
        title: 'Can someone else register my track for me?',
        text: 'Yes, with your permission. They choose “I have permission from the rights holder to distribute this track”, and the Registry marks the track “Proxy upload”.',
      },
      {
        title: 'What if someone publishes my track without permission?',
        text: 'Report it from the track’s page. You need an account to report. The operators review the report, and may hold or end the track’s distribution.',
      },
      {
        title: 'What happens to files people already downloaded?',
        text: 'They stay with the people who downloaded them, even if you stop downloads or take the track down.',
      },
      {
        title: 'What happens to add-on charts if I stop my track?',
        text: 'The Registry keeps them, but nobody can play them. If you made your track unlisted or private, they become playable again when you make it public. If you took it down, they stay unplayable.',
      },
      {
        title: 'Can I manage tracks as a group?',
        text: 'Yes. Create a team and invite members. Only owners and admins can publish; editors can register and edit tracks.',
      },
    ],
    filesHeading: 'Files you can upload',
    files: [
      'Only files that you made or whose rights holders allow redistribution. Ripped BMS is forbidden.',
      'Charts: BMS, BME, BML, PMS, bmson and others',
      'Selection: a ZIP file or a folder. Extract RAR, 7z and LZH files first, then choose the folder.',
      'Left out: audio, images and videos that no chart uses. Audio files whose names start with “preview” and text files such as a README are uploaded.',
      `Size: up to ${gigabytes(UPLOAD_LIMITS.totalBytes)} per track, and ${megabytes(UPLOAD_LIMITS.fileBytes)} per file or ZIP file`,
      `Number: up to ${UPLOAD_LIMITS.files.toLocaleString('en')} files and ${MAX_CHARTS} charts per track`,
      'Be-Music is in public beta, and unavoidable circumstances may force us to delete registered data. Keep your original files.',
    ],
    figures: {
      upload: 'Choosing the files to upload',
      information: 'The title, artist and genre read from the charts (example)',
      settings: 'The choices you make when you register a track, at their initial settings',
      track: 'The page of a published track (example)',
    },
    studio: 'Open Studio',
    terms: 'Terms of use for uploads',
  },
  ja: {
    title: 'BMS を公開する方へ',
    lead: 'Registry で楽曲を公開する手順と、楽曲の使われ方について作者が決められることをまとめました。このガイドでは、譜面と音声・画像・動画をまとめた BMS 1 作品を「楽曲」と呼びます。',
    paused: '現在、楽曲の新規登録は受け付けていません。',
    stepsHeading: '公開までの流れ',
    steps: [
      {
        title: 'ログインする',
        text: 'パスキー、Google、Discord のいずれかでログインします。ゲストアカウントでは公開できません。',
      },
      {
        title: 'ファイルをアップロードする',
        text: 'Studio で ZIP かフォルダーを選びます。音声ファイルの不足などは、Registry が確認します。',
      },
      {
        title: '登録内容を確認する',
        text: '譜面から読み取った曲名やアーティスト名を確認し、公開範囲と許可する利用方法を選びます。',
      },
      {
        title: '登録する',
        text: '処理が終わると、選んだ公開範囲で公開されます。先に自分で試したい場合は、「限定公開」で登録し、確認してから「公開」に変更してください。',
      },
    ],
    agreement: {
      before: 'ファイルをアップロードすると、',
      link: 'アップロードの利用規約',
      after: 'に同意したことになります。アップロードの前にお読みください。',
    },
    settingsHeading: '作者が決められること',
    settingsLead: '楽曲の登録時に選びます。公開したあとでも変更できます。',
    initial: '初期設定',
    settings: [
      {
        title: '公開範囲',
        text: '「公開」の楽曲は、一覧と検索結果に表示されます。「限定公開」は、リンクを知っている人だけが遊べます。「非公開」は、ほかのプレイヤーには公開されません。',
        initial: '公開',
      },
      {
        title: 'BMS のダウンロード',
        text: '元のファイルを ZIP でダウンロードできるようにするかどうかを選べます。許可しなくても、ブラウザでは遊べます。',
        initial: '許可する',
      },
      {
        title: 'ほかのパッケージへの収録',
        text: 'ほかのクリエイターが公開するパッケージに、この楽曲を収録できるようにするかどうかを選べます。許可を取り消すと、収録済みのパッケージからも外れます。',
        initial: '許可しない',
      },
      {
        title: '差分譜面の受付',
        text: 'ほかの人がこの楽曲の差分譜面を投稿したときの扱いを、「受け付けない」「承認後に公開」「自動で公開」から選べます。投稿があっても、メールなどの通知は届きません。承認待ちの差分譜面は楽曲のページに表示されるので、試しに遊んでから、承認するかどうかを決められます。',
        initial: '承認後に公開',
      },
      {
        title: 'Bemuse での配信',
        text: 'Bemuse は、ブラウザで BMS を遊べる別の音楽ゲームです。許可すると、対応する 5 鍵・7 鍵の譜面と音声を Bemuse 用の形式でも配信します。クリエイターやパッケージのページにある URL を Bemuse に追加した人が遊べます。BGA と差分譜面は配信しません。',
        initial: '許可しない',
      },
    ],
    afterHeading: '公開したあとにできること',
    after: [
      {
        title: '楽曲を更新する',
        text: 'ファイルに誤りがあったときは、変更したファイルだけをアップロードして、新しいリビジョン（更新した版）として登録できます。公開範囲は、今のリビジョンと同じものが最初に選ばれています。新しいリビジョンが公開されるまでは、今のリビジョンを配信します。',
      },
      {
        title: '一時的に公開を止める',
        text: '公開範囲を「非公開」に変更します。いつでも公開に戻せます。',
      },
      {
        title: '楽曲を取り下げる',
        text: '配信をやめたいときに使います。取り下げると、公開中のリビジョンはプレイもダウンロードもできなくなります。この操作は元に戻せません。ファイルは配信されなくなりますが、Registry のサーバーからは削除されません。一時的に止める場合は「非公開」を使ってください。',
      },
    ],
    moreHeading: 'そのほかにできること',
    more: [
      {
        title: '差分譜面を投稿する',
        lead: '差分譜面を受け付けている公開中の楽曲に、自分で作った譜面を追加できます。',
        steps: [
          '楽曲のページを開き、「差分譜面を投稿する」から譜面をアップロードします。元の楽曲の音声や画像をアップロードする必要はありません。',
          '内容を確認して登録します。',
          '処理が終わると公開されます。「承認制」の楽曲では、そのあとクリエイターが承認すると公開されます。投稿した譜面の状況は、Studio で確認できます。',
        ],
      },
      {
        title: 'パッケージを作る',
        lead: 'パッケージは、アルバムやイベントの参加作品のように、複数の楽曲をまとめたものです。',
        steps: [
          'Studio の「パッケージ」で、パッケージを作成します。楽曲の一覧で楽曲を選択し、「パッケージに追加」を押しても作成できます。',
          '楽曲を追加して、順番を決めます。自分の楽曲のほか、収録が許可されている公開中の楽曲も追加できます。',
          '公開範囲を選んで公開します。公開したあとに変更した内容は、次のリビジョンを公開すると反映されます。',
        ],
      },
      {
        title: 'チームを作る',
        lead: 'チームを作ると、複数人で同じ名義の楽曲やパッケージを公開したり、管理したりできます。',
        steps: [
          'アカウントメニューの「チーム」で、チームを作成します。作成した人がオーナーになります。',
          'メンバーを招待します。招待リンクを作成し、招待する相手に自分で送ってください。アカウントを持っていない人を招待するときは、相手の欄を空欄にします。リンクは一度しか表示されません。',
          'チームの名義で登録するときは、先に Studio でクリエイターをチームに切り替えます。公開できるのは、オーナーと管理者です。登録と編集は、編集者もできます。',
        ],
      },
    ],
    questionsHeading: 'よくある質問',
    questions: [
      {
        title: '楽曲の権利はどうなりますか？',
        text: '公開後も、権利は作者に残ります。Registry は、配信に必要な範囲で、ファイルの保存と変換、配信を行います。',
      },
      {
        title: '元のファイルは変更されますか？',
        text: '元のファイルは変更しません。ブラウザで遊ぶための音声、画像、動画は、元のファイルとは別に作成します。',
      },
      {
        title: 'ほかの人に登録を任せられますか？',
        text: '作者が許可した人なら、代わりに登録できます。登録する人は「権利者から配布の許可を得た楽曲」を選びます。楽曲には「代理アップロード」と表示されます。',
      },
      {
        title: '自分の楽曲が無断で公開されていたら？',
        text: '楽曲のページから通報してください。通報にはアカウントが必要です。運営が内容を確認し、必要に応じて配信を保留するか、楽曲を取り下げます。',
      },
      {
        title: 'ダウンロード済みのファイルはどうなりますか？',
        text: 'ダウンロードの許可を取り消したり、楽曲を取り下げたりしても、ダウンロード済みのファイルは回収できません。',
      },
      {
        title: '楽曲の公開を止めると、差分譜面はどうなりますか？',
        text: '差分譜面は削除されませんが、遊べなくなります。「限定公開」や「非公開」にした場合は、楽曲を「公開」に戻すと、また遊べるようになります。取り下げた場合は、遊べないままです。',
      },
      {
        title: '複数人で管理できますか？',
        text: 'チームを作って、メンバーを招待できます。楽曲を公開できるのは、オーナーと管理者です。登録と編集は、編集者もできます。',
      },
    ],
    filesHeading: 'アップロードできるファイル',
    files: [
      '自分で制作したものか、権利者が再配布を許可しているものに限ります。解析系 BMS は禁止です。',
      '譜面の形式：BMS、BME、BML、PMS、bmson など',
      '選び方：ZIP かフォルダーを選びます。RAR・7z・LZH は、展開してからフォルダーを選んでください。',
      '除かれるファイル：どの譜面でも使われていない音声・画像・動画は、アップロードされません。名前が preview で始まる音声と、README などのテキストはアップロードされます。',
      `容量：1 曲あたり合計 ${gigabytes(UPLOAD_LIMITS.totalBytes)} まで。ZIP を含め、1 ファイル ${megabytes(UPLOAD_LIMITS.fileBytes)} まで`,
      `数：1 曲あたりファイル ${UPLOAD_LIMITS.files.toLocaleString('ja')} 個、譜面 ${MAX_CHARTS} 個まで`,
      'Be-Music はパブリックベータのため、やむを得ない事情により、登録したデータを削除する場合があります。元のファイルは手元にも保管してください。',
    ],
    figures: {
      upload: 'アップロードするファイルを選ぶ画面',
      information: '譜面から読み取った楽曲情報（表示例）',
      settings: '楽曲の登録時に選ぶ項目（初期設定の状態）',
      track: '公開した楽曲のページ（表示例）',
    },
    studio: 'Studio を開く',
    terms: 'アップロードの利用規約',
  },
};

export const guideTitle = (locale: Locale): string => TEXT[locale].title;
export const guideLead = (locale: Locale): string => TEXT[locale].lead;

/** `/guide`: publishing a BMS, explained to its author. */
export function guideBody(locale: Locale, input: { intakePaused: boolean }): TemplateResult {
  const t = TEXT[locale];
  const section = (id: string, heading: string, content: TemplateResult) =>
    html`<section class="grid gap-3" aria-labelledby=${id}>
      <h2 class="text-lg font-semibold" id=${id}>${heading}</h2>
      ${content}
    </section>`;
  const items = (list: readonly Item[]) =>
    html`<dl class="grid gap-4">
      ${list.map(
        (item) =>
          html`<div class="grid gap-1">
            <dt class="font-medium">${item.title}</dt>
            <dd class="text-muted-foreground text-sm leading-relaxed">${item.text}</dd>
          </div>`,
      )}
    </dl>`;
  // The pictures of the steps, by index: signing in needs none.
  const stepFigures = [
    nothing,
    uploadFigure(locale, t.figures.upload),
    informationFigure(locale, t.figures.information),
    trackFigure(locale, t.figures.track),
  ];
  return html`<article class="grid max-w-3xl gap-10" data-guide>
    <header class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
      <p class="text-muted-foreground text-sm">${t.lead}</p>
      ${input.intakePaused ? html`<p class="text-sm font-medium" data-intake-paused>${t.paused}</p>` : nothing}
    </header>
    ${section(
      'guide-steps',
      t.stepsHeading,
      html`<ol class="grid gap-4">
          ${t.steps.map(
            (step, index) =>
              html`<li class="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2">
                <span class="text-muted-foreground font-medium tabular-nums" aria-hidden="true">${index + 1}</span>
                <div class="grid gap-1">
                  <h3 class="font-medium">${step.title}</h3>
                  <p class="text-muted-foreground text-sm leading-relaxed">${step.text}</p>
                  ${stepFigures[index]}
                </div>
              </li>`,
          )}
        </ol>
        <p class="text-sm leading-relaxed" data-guide-agreement>
          ${t.agreement.before}<a class="underline underline-offset-4" href=${TERMS_PATH}>${t.agreement.link}</a
          >${t.agreement.after}
        </p>`,
    )}
    ${section(
      'guide-settings',
      t.settingsHeading,
      html`<p class="text-muted-foreground text-sm">${t.settingsLead}</p>
        <dl class="divide-y border-y">
          ${t.settings.map(
            (setting) =>
              html`<div class="grid items-baseline gap-x-6 gap-y-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
                <dt class="font-medium">${setting.title}</dt>
                <dd class="grid gap-1 text-sm leading-relaxed">
                  <p class="text-muted-foreground">${setting.text}</p>
                  <p>${t.initial}${locale === 'ja' ? '：' : ': '}${setting.initial}</p>
                </dd>
              </div>`,
          )}
        </dl>
        ${settingsFigure(locale, t.figures.settings)}`,
    )}
    ${section('guide-after', t.afterHeading, items(t.after))}
    ${section(
      'guide-more',
      t.moreHeading,
      html`${t.more.map(
        (procedure) =>
          html`<div class="grid gap-1">
            <h3 class="font-medium">${procedure.title}</h3>
            <p class="text-muted-foreground text-sm leading-relaxed">${procedure.lead}</p>
            <ol class="text-muted-foreground grid list-decimal gap-1 pl-6 text-sm leading-relaxed">
              ${procedure.steps.map((step) => html`<li>${step}</li>`)}
            </ol>
          </div>`,
      )}`,
    )}
    ${section('guide-questions', t.questionsHeading, items(t.questions))}
    ${section(
      'guide-files',
      t.filesHeading,
      html`<ul class="text-muted-foreground grid list-disc gap-2 pl-6 text-sm leading-relaxed">
        ${t.files.map((item) => html`<li>${item}</li>`)}
      </ul>`,
    )}
    <p class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      ${input.intakePaused ? nothing : html`<a class="btn" href=${STUDIO_PATH}>${t.studio}${actionIcon('ArrowUpRight')}</a>`}
      <a class="underline underline-offset-4" href=${TERMS_PATH}>${t.terms}</a>
    </p>
  </article>`;
}
