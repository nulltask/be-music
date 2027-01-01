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

interface GuideText {
  title: string;
  lead: string;
  paused: string;
  stepsHeading: string;
  steps: readonly Item[];
  settingsHeading: string;
  settingsLead: string;
  initial: string;
  settings: readonly Setting[];
  afterHeading: string;
  after: readonly Item[];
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
    lead: 'How to publish a BMS on the Registry, and what you decide about how it is used.',
    paused: 'The Registry is not accepting new tracks at the moment.',
    stepsHeading: 'How publishing works',
    steps: [
      {
        title: 'Sign in',
        text: 'Use a passkey or your Google or Discord account. You cannot publish with a guest account.',
      },
      {
        title: 'Upload your files',
        text: 'Choose a ZIP file or a folder in Studio. The Registry checks for missing sounds and other problems.',
      },
      {
        title: 'Review the details',
        text: 'Check the title and artist read from the charts, then choose who can access the track and how it may be used.',
      },
      {
        title: 'Register the track',
        text: 'The track is published to the audience you chose once processing finishes. To try it yourself first, register it as unlisted, then change it to public.',
      },
    ],
    settingsHeading: 'What you decide',
    settingsLead: 'You choose these when you register a track, and can change them after it is published.',
    initial: 'Initial setting',
    settings: [
      {
        title: 'Who can access it',
        text: 'Public tracks appear in lists and search results. Unlisted tracks can be played only by people who have the link. Private tracks are not available to other players.',
        initial: 'Public',
      },
      {
        title: 'BMS downloads',
        text: 'Choose whether people can download the original files as a ZIP file. The track can still be played in the browser without this.',
        initial: 'Allowed',
      },
      {
        title: 'Inclusion in other packages',
        text: 'Choose whether other creators can include the track in their public packages. If you withdraw this, the track is removed from those packages.',
        initial: 'Not allowed',
      },
      {
        title: 'Add-on charts',
        text: 'Choose whether to accept charts that others make for your track: not at all, only those you approve, or automatically.',
        initial: 'Only those you approve',
      },
      {
        title: 'Distribution through Bemuse',
        text: 'Choose whether supported 5-key and 7-key charts can also be played in Bemuse.',
        initial: 'Not allowed',
      },
    ],
    afterHeading: 'After publishing',
    after: [
      {
        title: 'Update a track',
        text: 'Upload only the files you changed and register them as a new revision. The current one stays available until the new one is published.',
      },
      {
        title: 'Stop for a while',
        text: 'Change the track to private. You can make it public again at any time.',
      },
      {
        title: 'Take a track down',
        text: 'This ends distribution of the published revision and cannot be undone. To stop only for a while, make the track private instead.',
      },
    ],
    questionsHeading: 'Common questions',
    questions: [
      {
        title: 'Who holds the rights to my work?',
        text: 'They stay with you. The Registry stores, converts and distributes your files only as far as distributing the work requires.',
      },
      {
        title: 'Are my files changed?',
        text: 'Your original files are not modified. The Registry makes separate copies of sounds, images and videos for playing in the browser.',
      },
      {
        title: 'Can someone else register my work for me?',
        text: 'Yes, if you allow them to. They register it as a track they have permission to distribute, and it is marked as a proxy upload.',
      },
      {
        title: 'What if my work is published without permission?',
        text: 'Report the track from its page. Reporting requires an account. Distribution stops when a rights report is received, and the operators then review it.',
      },
      {
        title: 'What happens to files people already downloaded?',
        text: 'They cannot be recalled, even if you stop downloads or take the track down.',
      },
      {
        title: 'What happens to add-on charts if I stop my track?',
        text: 'Add-on charts on the Registry cannot be played unless your track is public.',
      },
      {
        title: 'Can I manage tracks as a group?',
        text: 'Yes. Create a team and invite members. Owners and admins can publish; editors can register and edit tracks.',
      },
    ],
    filesHeading: 'Files you can upload',
    files: [
      'Only files you made yourself, or whose rights holders allow redistribution. Ripped BMS is not allowed.',
      'Charts: BMS, BME, BML, PMS, bmson and others',
      'How to choose them: a ZIP file or a folder. Extract RAR, 7z or LZH files and choose the folder.',
      `Size: up to ${gigabytes(UPLOAD_LIMITS.totalBytes)} per track, and ${megabytes(UPLOAD_LIMITS.fileBytes)} per file or ZIP file`,
      `Number: up to ${UPLOAD_LIMITS.files.toLocaleString('en')} files and ${MAX_CHARTS} charts per track`,
      'Because Be-Music is in public beta, unavoidable circumstances may require us to delete registered data. Keep your original files.',
    ],
    figures: {
      upload: 'Choosing the files to upload',
      information: 'The title, artist and genre read from the charts (example)',
      settings: 'The choices when registering a track, with the initial settings',
      track: 'The page of a published track (example)',
    },
    studio: 'Open Studio',
    terms: 'Terms of use for uploads',
  },
  ja: {
    title: 'BMS を公開する方へ',
    lead: 'Registry で BMS を公開する手順と、作品の使われ方について作者が決められることをまとめました。',
    paused: '現在、楽曲の新規登録は受け付けていません。',
    stepsHeading: '公開までの流れ',
    steps: [
      {
        title: 'ログインする',
        text: 'パスキー、Google、Discord のいずれかでログインします。ゲストアカウントでは公開できません。',
      },
      {
        title: 'ファイルをアップロードする',
        text: 'Studio で ZIP かフォルダーを選びます。音声ファイルの不足などがないか、Registry が確認します。',
      },
      {
        title: '登録内容を確認する',
        text: '譜面から読み取った曲名やアーティスト名を確認し、公開範囲と許可する利用方法を選びます。',
      },
      {
        title: '登録する',
        text: '処理が終わると、選んだ範囲に公開されます。先に自分で試したい場合は、「限定公開」で登録し、確認してから「公開」に変更してください。',
      },
    ],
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
        text: '元のファイルを ZIP でダウンロードできるようにするかを選べます。許可しなくても、ブラウザでは遊べます。',
        initial: '許可する',
      },
      {
        title: 'ほかのパッケージへの収録',
        text: 'ほかのクリエイターが公開するパッケージに、この楽曲を収録できるようにするかを選べます。許可を取り消すと、収録済みのパッケージからも外れます。',
        initial: '許可しない',
      },
      {
        title: '差分譜面の受付',
        text: 'この楽曲の差分譜面をほかの人が投稿できるようにするかを、「受け付けない」「承認後に公開」「自動で公開」から選べます。',
        initial: '承認後に公開',
      },
      {
        title: 'Bemuse での配信',
        text: '対応する 5 鍵・7 鍵の譜面を、Bemuse でも遊べるようにするかを選べます。',
        initial: '許可しない',
      },
    ],
    afterHeading: '公開したあとにできること',
    after: [
      {
        title: '楽曲を更新する',
        text: '変更したファイルだけをアップロードして、新しいリビジョンとして登録できます。新しいリビジョンが公開されるまでは、今の内容で配信を続けます。',
      },
      {
        title: '一時的に公開を止める',
        text: '公開範囲を「非公開」に変更します。いつでも公開に戻せます。',
      },
      {
        title: '楽曲を取り下げる',
        text: '公開中のリビジョンの配信を終了します。取り下げは元に戻せないため、一時的に止める場合は「非公開」を使ってください。',
      },
    ],
    questionsHeading: 'よくある質問',
    questions: [
      {
        title: '作品の権利はどうなりますか？',
        text: '公開後も、権利は作者に残ります。Registry は、作品の配信に必要な範囲でファイルを保存、変換、配信します。',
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
        title: '自分の作品が無断で公開されていたら？',
        text: '楽曲のページから通報してください。通報にはアカウントが必要です。権利侵害の通報を受けると配信を止め、運営が内容を確認します。',
      },
      {
        title: 'ダウンロード済みのファイルはどうなりますか？',
        text: 'ダウンロードの許可をやめたり、楽曲を取り下げたりしても、ダウンロード済みのファイルは回収できません。',
      },
      {
        title: '楽曲の公開を止めると、差分譜面はどうなりますか？',
        text: 'Registry に投稿された差分譜面は、元の楽曲が「公開」のときだけ遊べます。',
      },
      {
        title: '複数人で管理できますか？',
        text: 'チームを作って、メンバーを招待できます。楽曲の公開はオーナーと管理者が、登録と編集は編集者も行えます。',
      },
    ],
    filesHeading: 'アップロードできるファイル',
    files: [
      '自分で制作したものか、権利者が再配布を許可しているものに限ります。解析系 BMS は禁止です。',
      '譜面の形式：BMS、BME、BML、PMS、bmson など',
      '選び方：ZIP かフォルダーを選びます。RAR・7z・LZH は、展開してからフォルダーを選んでください。',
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
      </ol>`,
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
