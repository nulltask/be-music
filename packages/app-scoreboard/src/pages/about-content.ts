import type { PageContent } from './template.ts';
import { html, nothing } from '@be-music/service-web-theme/server';
/** The About page's text, one version per page language. */
import { ExternalLink } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { ProseSection as Section } from './components/prose.ts';
import type { Locale } from './i18n/index.ts';
import { SOURCE_URL } from './layout.ts';

interface Point {
  title: string;
  text: string;
  /** The section below that tells it in full. */
  more: string;
}

export interface AboutContent {
  title: string;
  description: string;
  heading: string;
  lead: string;
  apart: string;
  /** What the Scoreboard does that other Internet Rankings do not, for the top of the page. */
  highlights: ReadonlyArray<Point & { link: string }>;
  /** The rest of what it does differently, shown below the highlights. */
  also: ReadonlyArray<Point & { more: 'charts' | 'replays' | 'accounts' | 'bests' | 'open' }>;
  /** The sections: scoring, charts, accounts, checks, bests, replays, the open parts and the beta state. */
  body: () => PageContent;
}

function sourceButton(label: string) {
  return html`<a
    class="btn inline-flex items-center gap-2"
    data-variant="outline"
    href=${SOURCE_URL ?? nothing}
    rel="noopener noreferrer"
    target="_blank"
  >
    ${label}${Icon({ svg: ExternalLink })}
  </a>`;
}

const en: AboutContent = {
  title: 'About',
  description: 'What the Be-Music Scoreboard is and how it scores a play.',
  heading: 'About Be-Music Scoreboard',
  lead: 'Track your progress, compete with rivals and explore your Be-Music Play records from different angles.',
  apart: 'How Be-Music Scoreboard works',
  highlights: [
    {
      title: 'The server recalculates your score',
      text: 'The server replays your keystrokes to calculate the score used in rankings.',
      more: 'scoring',
      link: 'How scoring works',
    },
    {
      title: 'One play, three rulesets',
      text: 'Your settings determine which of the LR2, beatoraja and DX Mode rulesets can score your play. You can compare scores under the same rules, regardless of which ruleset you played with.',
      more: 'rulesets',
      link: 'About the rulesets',
    },
    {
      title: 'One ranking per chart',
      text: 'We identify charts by their note patterns and timing. Copies of the same chart share a ranking even if the files use different character encodings.',
      more: 'charts',
      link: 'How we identify charts',
    },
  ],
  also: [
    {
      title: 'When charts become public',
      text: 'A chart becomes public once at least two players with non-guest accounts have played it.',
      more: 'charts',
    },
    {
      title: 'Download replays',
      text: 'Download a replay from a play record to watch the play again.',
      more: 'replays',
    },
    {
      title: 'Save plays as a guest',
      text: 'You can start without signing up. Add a sign-in method later and keep all your play records.',
      more: 'accounts',
    },
    {
      title: 'Personal bests by category',
      text: 'We track your highest EX-Score, best clear lamp and fewest misses separately.',
      more: 'bests',
    },
    {
      title: 'Open source',
      text: 'You can explore the source code for Be-Music Play and Scoreboard on GitHub.',
      more: 'open',
    },
  ],
  body: () =>
    html`${Section({
      id: 'scoring',
      title: 'How scoring works',
      children: html`<h3 class="text-foreground font-semibold">Scoring from replays</h3>
        <p>
          If you enable score submission in Be-Music Play, the app sends the server a replay containing the notes in the
          chart and the timing of your keystrokes. The server runs the replay through the Be-Music engine to calculate
          your score.
        </p>
        <h3 id="rulesets" class="text-foreground scroll-mt-6 pt-2 font-semibold">Three rulesets</h3>
        <p>
          For each supported ruleset, the server applies the judgment windows, gauge behavior and clear lamp criteria of
          LR2, beatoraja and DX Mode.
        </p>
        <p>
          Your play record shows which ruleset you used. Switch rulesets in the header to see how the same play scores
          under different rules.
        </p>
        <p>
          A ruleset can’t score a play if it lacks the gauge you chose. For example, LR2 doesn’t score EX-HARD or ASSIST
          EASY plays. Plays with CUSTOM JUDGE are scored only under beatoraja.
        </p>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">Which plays are excluded from rankings?</summary>
          <p class="mt-2">Scoreboard saves these plays but leaves them out of the rankings.</p>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>Plays at a different playback speed</li>
            <li>Plays on bmson charts with a TOTAL of 0 and no gauge recovery</li>
            <li>Plays where Long Note Override changed the type of a long note</li>
            <li>
              Plays with ANY KEY, DX Mode BATTLE, LR2 ADD NOTES or LOUDNESS, or NOTES COPY or DBLCOPY that you turned on
            </li>
            <li>
              Plays that ended on an empty gauge but would have continued under another ruleset (unranked only under
              that ruleset)
            </li>
          </ul>
        </details>`,
    })}${Section({
      id: 'charts',
      title: 'Chart identification and publication',
      children: html`<h3 class="text-foreground font-semibold">One ranking for the same chart</h3>
        <p>
          Scoreboard generates a unique chart ID from the note patterns and timing. If you save the file again or change
          its character encoding, the chart keeps its ranking as long as its content stays the same.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">When charts become public</h3>
        <p>
          A new chart becomes public once at least two players with non-guest accounts have played it. This helps keep
          fictitious charts out of the rankings.
        </p>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">Chart IDs and file hashes</summary>
          <p class="mt-2">
            The chart ID (fingerprint) reflects the note patterns and timing across all branches of
            <code>#RANDOM</code>.
          </p>
          <p class="mt-2">Scoreboard records each file’s SHA-256 and MD5 hashes for two purposes.</p>
          <ul class="mt-2 list-disc ps-5">
            <li>Linking to LR2IR Archive, BMS-IR, Mocha-Repository, MinIR and BMS Search</li>
            <li>Filtering rankings by chart file</li>
          </ul>
        </details>`,
    })}${Section({
      id: 'accounts',
      title: 'Accounts',
      children: html`<h3 class="text-foreground font-semibold">Start as a guest</h3>
        <p>
          You can record plays right away without an email address or password. Your guest account works only in the
          browser you started with.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">Keep your play records</h3>
        <p>
          Register a passkey or link your Google or Discord account to sign in on other devices. You’ll keep all your
          previous play records.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">How guest plays appear in rankings</h3>
        <p>
          Turn on “Include guests” to see guest plays in the rankings. Once you add a passkey or link an account,
          eligible past plays also appear in the standard rankings.
        </p>`,
    })}${Section({
      id: 'checks',
      title: 'Score verification and ranking criteria',
      children: html`<h3 class="text-foreground font-semibold">Score verification</h3>
        <p>The server recalculates your score from the replay and checks that the play record matches the chart.</p>
        <h3 class="text-foreground pt-2 font-semibold">Ranking criteria</h3>
        <ul class="list-disc space-y-1 ps-5">
          <li>Scoreboard does not record autoplay.</li>
          <li>Scoreboard records failed plays. If you press Esc to quit early, the result counts as FAILED.</li>
          <li>Plays with assists such as auto scratch or wider judgment windows appear in separate rankings.</li>
        </ul>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">Replay verification levels</summary>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li><strong>L3</strong> — The server checks that the chart in the replay matches the chart ID.</li>
            <li>
              <strong>L4</strong> — It also checks that the play fingerprint matches the chart ID or the fingerprint of
              a previously recorded branch.
            </li>
            <li>
              <strong>L5</strong> — The server checks that the notes, judge rank and TOTAL match the chart you played.
            </li>
          </ul>
        </details>
        <p class="pt-2">
          Replay verification checks the consistency of the play record. It cannot determine whether a person made every
          keystroke.
        </p>`,
    })}${Section({
      id: 'bests',
      title: 'Personal bests',
      children: html`<p>Scoreboard tracks three personal bests for each chart.</p>
        <ul class="list-disc space-y-1 ps-5">
          <li><strong>EX-Score</strong> — Your highest score</li>
          <li><strong>Clear lamp</strong> — Your highest-ranked clear lamp</li>
          <li><strong>Miss count (BP)</strong> — Your fewest misses</li>
        </ul>
        <p>You keep all three personal bests even if you set them on different plays.</p>
        <p>Scoreboard tracks personal bests separately for each ruleset and for plays with and without assists.</p>`,
    })}${Section({
      id: 'replays',
      title: 'Replays and sharing',
      children: html`<h3 class="text-foreground font-semibold">Watch a replay</h3>
        <p>
          Scoreboard saves a replay for every play, including those that don’t set a personal best. Download the replay
          from the play record, then drag and drop it into Be-Music Play to watch it.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">Share your results with a score card</h3>
        <p>
          You can create a score card that shows your score, clear lamp and judgment breakdown in one image. Share it on
          social media or save it to your device.
        </p>`,
    })}${Section({
      id: 'open',
      title: 'Open source',
      children: html`<p>
          Be-Music Play and Scoreboard are open source. You can read the code to see how we calculate scores and compile
          rankings.
        </p>
        <div class="pt-2">${sourceButton('View on GitHub')}</div>`,
    })}${Section({
      id: 'beta',
      title: 'About the Public Beta',
      children: html`<p>Be-Music Scoreboard is currently in public beta.</p>
        <p>
          Because it is in beta, unavoidable circumstances, such as a change in how we identify charts or score plays,
          may require us to reset the rankings or delete scores and account data.
        </p>`,
    })}`,
};

const ja: AboutContent = {
  title: 'このサイトについて',
  description: 'Be-Music Scoreboard の特長と、プレイの採点方法。',
  heading: 'Be-Music Scoreboard について',
  lead: '自分の成長を振り返ったり、ライバルとスコアを競ったり。Be-Music Play でのプレイ記録を、さまざまな角度から楽しめます。',
  apart: 'Be-Music Scoreboard のしくみ',
  highlights: [
    {
      title: 'サーバーでスコアを再計算',
      text: 'プレイ中のキー入力をサーバー上で再現し、ランキングに使用するスコアを計算します。',
      more: 'scoring',
      link: '採点のしくみを見る',
    },
    {
      title: '1回のプレイを3つの判定ルールで採点',
      text: 'LR2・beatoraja・DX Mode のうち、プレイ時の設定に対応するルールで採点します。プレイ時の判定ルールにかかわらず、同じ基準でスコアを比較できます。',
      more: 'rulesets',
      link: '判定ルールについて',
    },
    {
      title: '同じ譜面はひとつのランキングに',
      text: 'ノーツの配置やタイミングから譜面を識別します。ファイルの文字コードが異なっていても、同じ譜面ならひとつのランキングにまとめられます。',
      more: 'charts',
      link: '譜面の識別について',
    },
  ],
  also: [
    {
      title: '譜面の公開条件',
      text: 'ゲスト以外のプレイヤーが2人以上プレイすると、譜面が公開されます。',
      more: 'charts',
    },
    {
      title: 'リプレイをダウンロード',
      text: 'プレイ記録からリプレイをダウンロードして、プレイの様子を振り返れます。',
      more: 'replays',
    },
    {
      title: 'ゲストでも記録できる',
      text: 'アカウント登録は不要です。あとからログイン方法を追加しても、プレイ記録はそのまま残ります。',
      more: 'accounts',
    },
    {
      title: '項目ごとに自己ベストを記録',
      text: 'EX スコア、クリアランプ、ミス数は、それぞれのベスト記録が残ります。',
      more: 'bests',
    },
    {
      title: 'オープンソース',
      text: 'Be-Music Play と Scoreboard のソースコードを GitHub で公開しています。',
      more: 'open',
    },
  ],
  body: () =>
    html`${Section({
      id: 'scoring',
      title: '採点のしくみ',
      children: html`<h3 class="text-foreground font-semibold">リプレイからスコアを計算</h3>
        <p>
          Be-Music Play
          でスコア送信を有効にすると、プレイ終了後に譜面のノーツやキー入力のタイミングを記録したリプレイがサーバーに送信されます。サーバーは
          Be-Music エンジンでリプレイを再生し、スコアを計算します。
        </p>
        <h3 id="rulesets" class="text-foreground scroll-mt-6 pt-2 font-semibold">3つの判定ルール</h3>
        <p>LR2・beatoraja・DX Mode それぞれの判定幅、ゲージ、クリアランプの仕様に従って採点します。</p>
        <p>
          プレイ時に使用した判定ルールは、プレイ記録に表示されます。ヘッダーから判定ルールを切り替えると、同じプレイを別のルールで採点した結果も確認できます。
        </p>
        <p>
          選んだゲージがない判定ルールでは採点しません。たとえば、EX-HARD と ASSIST EASY のプレイは LR2
          では採点しません。CUSTOM JUDGE を使ったプレイは beatoraja だけで採点します。
        </p>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">ランキングに反映されないプレイ</summary>
          <p class="mt-2">以下のプレイは記録として保存されますが、ランキングには反映されません。</p>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>楽曲の再生速度を変更したプレイ</li>
            <li>TOTAL が 0 でゲージが回復しない bmson 譜面でのプレイ</li>
            <li>Long Note Override でロングノーツの種類が変わったプレイ</li>
            <li>
              ANY KEY、DX Mode の BATTLE、LR2 の ADD NOTES・LOUDNESS、自分で選んだ NOTES COPY・DBLCOPY を使ったプレイ
            </li>
            <li>途中でゲージが空になって終了し、別の判定ルールなら続いていたプレイ（その判定ルールでのみ対象外）</li>
          </ul>
        </details>`,
    })}${Section({
      id: 'charts',
      title: '譜面の識別と公開',
      children: html`<h3 class="text-foreground font-semibold">同じ譜面をひとつにまとめる</h3>
        <p>
          ノーツの配置やタイミングから、譜面を識別するための固有の ID
          を生成します。ファイルを保存し直したり、文字コードを変更したりしても、譜面の内容が同じならランキングは共通です。
        </p>
        <h3 class="text-foreground pt-2 font-semibold">譜面の公開条件</h3>
        <p>
          新しい譜面は、ゲスト以外のプレイヤーが2人以上プレイすると公開されます。実在する譜面だけをランキングに掲載するためのしくみです。
        </p>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">譜面 ID とファイルのハッシュ値</summary>
          <p class="mt-2">
            譜面 ID（フィンガープリント）は、ノーツの配置やタイミングをもとに生成されます。<code>#RANDOM</code>
            を含む譜面では、すべての分岐が考慮されます。
          </p>
          <p class="mt-2">また、ファイルごとに SHA-256 と MD5 を記録し、以下の用途に使用します。</p>
          <ul class="mt-2 list-disc ps-5">
            <li>LR2IR Archive、BMS-IR、Mocha-Repository、MinIR、BMS Search へのリンク</li>
            <li>特定の譜面ファイルに絞り込んだランキングの表示</li>
          </ul>
        </details>`,
    })}${Section({
      id: 'accounts',
      title: 'アカウント',
      children: html`<h3 class="text-foreground font-semibold">ゲストとして始める</h3>
        <p>
          メールアドレスやパスワードの登録は不要です。ゲストとしてすぐにプレイを記録できます。ゲストアカウントは、利用を開始したブラウザでのみ使用できます。
        </p>
        <h3 class="text-foreground pt-2 font-semibold">プレイ記録を引き継ぐ</h3>
        <p>
          パスキーを登録するか、Google または Discord
          と連携すると、ほかの端末からもログインできます。これまでのプレイ記録はそのまま引き継がれます。
        </p>
        <h3 class="text-foreground pt-2 font-semibold">ランキングへの掲載</h3>
        <p>
          ゲストのプレイ記録は、ランキングで「ゲストを含める」をオンにすると表示されます。パスキーの登録や外部アカウントとの連携後は、過去の記録も掲載条件を満たせば通常のランキングに表示されます。
        </p>`,
    })}${Section({
      id: 'checks',
      title: 'スコアの検証とランキングの掲載基準',
      children: html`<h3 class="text-foreground font-semibold">スコアの検証</h3>
        <p>サーバーはリプレイからスコアを再計算し、譜面の内容とプレイ記録に矛盾がないかを確認します。</p>
        <h3 class="text-foreground pt-2 font-semibold">ランキングの掲載基準</h3>
        <ul class="list-disc space-y-1 ps-5">
          <li>オートプレイは記録されません。</li>
          <li>クリアできなかったプレイも記録されます。ESC キーで途中終了した場合は FAILED として扱われます。</li>
          <li>オートスクラッチや判定幅の拡大など、アシストを使用したプレイは通常のランキングと分けて集計されます。</li>
        </ul>
        <details class="pt-2">
          <summary class="text-foreground cursor-pointer font-medium">リプレイの検証レベル</summary>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li><strong>L3</strong> — リプレイに含まれる譜面と譜面 ID の一致を確認します。</li>
            <li>
              <strong>L4</strong> — さらに、プレイのフィンガープリントが譜面 ID
              または過去に記録された分岐のフィンガープリントと一致することを確認します。
            </li>
            <li><strong>L5</strong> — ノーツ、判定ランク、TOTAL が実際にプレイした譜面と一致することを確認します。</li>
          </ul>
        </details>
        <p class="pt-2">
          リプレイの検証は、プレイ記録の整合性を確認するものです。すべてのキー入力が人の操作によるものかどうかは判定できません。
        </p>`,
    })}${Section({
      id: 'bests',
      title: '自己ベスト',
      children: html`<p>譜面ごとに、以下の3項目の自己ベストを個別に記録します。</p>
        <ul class="list-disc space-y-1 ps-5">
          <li><strong>EX スコア</strong> — 最も高いスコア</li>
          <li><strong>クリアランプ</strong> — 最も上位のクリアランプ</li>
          <li><strong>ミス数（BP）</strong> — 最も少ないミス数</li>
        </ul>
        <p>それぞれの記録を別々のプレイで達成しても、すべて自己ベストとして残ります。</p>
        <p>自己ベストは、判定ルールやアシストの有無ごとに記録されます。</p>`,
    })}${Section({
      id: 'replays',
      title: 'リプレイとシェア',
      children: html`<h3 class="text-foreground font-semibold">リプレイでプレイを振り返る</h3>
        <p>
          自己ベストに限らず、すべてのプレイにリプレイが保存されます。プレイ記録からリプレイをダウンロードし、Be-Music
          Play にドラッグ＆ドロップすると再生できます。
        </p>
        <h3 class="text-foreground pt-2 font-semibold">スコアカードで結果をシェア</h3>
        <p>
          スコアやクリアランプ、判定の内訳を1枚の画像にまとめたスコアカードを生成できます。SNS
          でシェアしたり、画像として保存したりできます。
        </p>`,
    })}${Section({
      id: 'open',
      title: 'オープンソース',
      children: html`<p>
          Be-Music Play と Scoreboard
          は、オープンソースで開発されています。スコアの計算方法やランキングの集計方法も、ソースコードから確認できます。
        </p>
        <div class="pt-2">${sourceButton('GitHub で見る')}</div>`,
    })}${Section({
      id: 'beta',
      title: 'パブリックベータについて',
      children: html`<p>Be-Music Scoreboard は現在、パブリックベータ版として提供しています。</p>
        <p>
          パブリックベータのため、譜面の識別方法や採点ルールの変更など、やむを得ない事情により、ランキングをリセットしたり、スコアや登録データを削除したりする場合があります。
        </p>`,
    })}`,
};

export const ABOUT: Readonly<Record<Locale, AboutContent>> = { en, ja };
