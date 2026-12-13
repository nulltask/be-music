import type { PageContent } from './template.ts';
import { html, nothing } from '@be-music/service-web-theme/server';
/** The About page's text, one version per page language. */
import { PUBLIC_BETA_DELETION, PUBLIC_BETA_LABEL } from '@be-music/service-web-theme';
import { PROSE_LINK, ProseSection as Section } from './components/prose.ts';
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
  lead: string;
  apart: string;
  moreBelow: string;
  /** What the Scoreboard does that other Internet Rankings do not, for the top of the page. */
  highlights: ReadonlyArray<Point>;
  /** The rest of what it does differently, one line each under the highlights. */
  also: ReadonlyArray<Point>;
  /** The sections: scoring, charts, accounts, checks, bests, replays, the open parts and the beta state. */
  body: () => PageContent;
}

const en: AboutContent = {
  title: 'About',
  description: 'What the Be-Music Scoreboard is and how it scores a play.',
  lead: 'Rankings for BMS charts played in Be-Music.',
  apart: 'What sets it apart',
  moreBelow: 'More below',
  highlights: [
    {
      title: 'The server calculates each score',
      text: 'The server runs your recorded inputs through the Be-Music engine. Editing a score on your device cannot change the rankings.',
      more: 'scoring',
    },
    {
      title: 'One play, three rulesets',
      text: 'The Scoreboard scores every play under LR2, beatoraja and That-Which-Must-Not-Be-Named rules. Each ranking compares all players under the same rules.',
      more: 'scoring',
    },
    {
      title: 'One ranking for matching charts',
      text: 'The Scoreboard identifies charts by their notes and timing across all #RANDOM branches. Saving a copy or changing its encoding preserves its ranking.',
      more: 'charts',
    },
  ],
  also: [
    {
      title: 'Chart visibility',
      text: 'a new chart is listed once two players with non-guest accounts have played it.',
      more: 'charts',
    },
    {
      title: 'Replays for every play',
      text: 'download any replay to watch the engine judge it again.',
      more: 'replays',
    },
    {
      title: 'No sign-up to start',
      text: 'start as a guest and add a sign-in method later.',
      more: 'accounts',
    },
    {
      title: 'Separate personal bests',
      text: 'your highest EX-Score, best clear lamp and fewest misses can come from different plays.',
      more: 'bests',
    },
    {
      title: 'Open-source browser player',
      text: 'play and submit results in your browser. The API and source code are public.',
      more: 'open',
    },
  ],
  body: () =>
    html`${Section({
      id: 'scoring',
      title: 'How a play is scored',
      children: html`<p>
          After each play, the app sends a <strong>replay</strong> containing the chart’s notes and the timing of each
          key press. The server runs the replay through the Be-Music engine to calculate the score.
        </p>
        <p>
          The server scores each replay under <strong>LR2</strong>, <strong>beatoraja</strong> and${' '}<strong
            >That-Which-Must-Not-Be-Named</strong
          >
          rules. Each ruleset has its own judgment windows, gauges and clear lamps. Eligible plays appear in all three
          rankings. The Scoreboard saves these plays without ranking them: plays at a different tempo, individual course
          stages, bmson plays with TOTAL 0 and no gauge recovery, and runs of unpublished courses (custom or random).
          Each result shows which rules you <em>played with</em>. Use the header to switch scoring rules. The ruleset
          describes how the Scoreboard scores a play, regardless of the app you used.
        </p>`,
    })}${Section({
      id: 'charts',
      title: 'Charts',
      children: html`<p>
          The Scoreboard identifies a chart by a <strong>fingerprint</strong> of its notes and timing. Copies saved with
          a different encoding share the same ranking. The Scoreboard also records each file’s SHA-256 and MD5 hashes so
          you can filter rankings by file and follow links to LR2IR Archive, Mocha-Repository, MinIR and BMS Search.
        </p>
        <p>
          A new chart is <strong>listed</strong> once two players with non-guest accounts have played it. This helps
          keep fictitious charts out of the rankings.
        </p>`,
    })}${Section({
      id: 'accounts',
      title: 'Accounts',
      children: html`<p>
          Sign in to submit a play. You can start as a <strong>guest</strong> without a passkey, Google or Discord.
          Guest accounts work only in the current browser. Turn on “Guests” to see guest plays in the rankings.
        </p>
        <p>
          <strong>Add a sign-in method</strong> to use your account on other devices and include your previous plays in
          the rankings. Add a passkey (fingerprint, face recognition or PIN) or link Google or Discord.
        </p>`,
    })}${Section({
      id: 'checks',
      title: 'What is checked',
      children: html`<ul class="space-y-1">
          <li>The server calculates each score from the inputs in the replay.</li>
          <li>
            The Scoreboard skips autoplay and records failed plays. If you quit with ESC, the result counts as FAILED in
            the rankings.
          </li>
          <li>Plays with an assist (auto scratch, a widened judgment window) are <strong>ranked apart</strong>.</li>
          <li>
            At <strong>L3</strong>, the chart in the replay matches its fingerprint. At <strong>L4</strong>, the play
            fingerprint also matches the chart fingerprint or a previously recorded branch of the chart. At
            <strong>L5</strong>, the notes, judge rank and TOTAL in the replay match the chart played too; a replay
            where they differ is refused.
          </li>
        </ul>
        <p>
          Machine-generated inputs cannot always be told from a person’s, and the Scoreboard does not check for them.
        </p>`,
    })}${Section({
      id: 'bests',
      title: 'Personal bests',
      children: html`<p>
        The Scoreboard saves every play and tracks three personal bests per chart independently. You can earn your
        highest EX-Score, best clear lamp and fewest misses (BP) in different plays.
      </p>`,
    })}${Section({
      id: 'replays',
      title: 'Replays',
      children: html`<p>
          Every play includes a <strong>replay</strong>. Download it from the play’s page and drop it into Be-Music Play
          to watch it again. The same engine judges the same inputs, so the judgments match the original play.
        </p>
        <p>
          Each play’s page also has a <strong>share card</strong>, an image of the result your browser draws for links
          on social sites.
        </p>`,
    })}${Section({
      id: 'open',
      title: 'Open-source browser player',
      children: html`<p>
          Drop a BMS folder into Be-Music Play, play a chart and submit your result from your browser. No installation
          is required.
        </p>
        <p>
          Be-Music is open source:${' '}<a
            class=${PROSE_LINK ?? nothing}
            href=${SOURCE_URL ?? nothing}
            rel="noopener noreferrer"
            target="_blank"
            >nulltask/be-music on GitHub</a
          >. The${' '}<a class=${PROSE_LINK ?? nothing} href="/api-reference">API</a>${' '}is open too.
        </p>`,
    })}${Section({
      id: 'beta',
      title: PUBLIC_BETA_LABEL.en,
      children: html`<p>
        The fingerprint (<code>bmfp0</code>) and the scoring rules are still version 0. While they settle, rankings may
        be reset. ${PUBLIC_BETA_DELETION.en}
      </p>`,
    })}`,
};

const ja: AboutContent = {
  title: 'このサイトについて',
  description: 'Be-Music Scoreboard の特長と、プレイの採点方法。',
  lead: 'Be-Music で遊んだ BMS 譜面のランキング。',
  apart: 'ほかのランキングとの違い',
  moreBelow: '詳しくは下へ',
  highlights: [
    {
      title: 'スコアはサーバーが計算',
      text: 'アプリが送信した打鍵の記録をサーバーが Be-Music エンジンで再生し、ランキングに使うスコアを計算します。',
      more: 'scoring',
    },
    {
      title: '1 プレイを 3 つのルールで採点',
      text: 'すべてのプレイを LR2・beatoraja・名前を言ってはいけないあのゲームのルールで採点します。どのルールで遊んでも、各ランキングでは全員のスコアを同じ基準で比較できます。',
      more: 'scoring',
    },
    {
      title: '譜面は中身で見分ける',
      text: '譜面はファイルではなく、ノーツとタイミング（#RANDOM のすべての分岐を含む）で見分けます。保存し直したり再エンコードしたりしたファイルも、同じランキングにまとまります。',
      more: 'charts',
    },
  ],
  also: [
    {
      title: '譜面の確認',
      text: '新しい譜面は、ゲスト以外のプレイヤー 2 人が遊ぶと公開されます。',
      more: 'charts',
    },
    {
      title: '全プレイのリプレイ',
      text: 'どのプレイもリプレイをダウンロードして、もう一度見られます。',
      more: 'replays',
    },
    {
      title: '登録なしで始められる',
      text: 'ゲストで始めても、あとから同じアカウントにログイン方法を追加できます。',
      more: 'accounts',
    },
    {
      title: '自己ベストは項目ごと',
      text: '最高 EX スコア、最高クリアランプ、最少ミス数は、別々のプレイで達成してもすべて自己ベストとして残ります。',
      more: 'bests',
    },
    {
      title: 'オープンソースのブラウザプレイヤー',
      text: 'ブラウザで遊んでそのまま送信。API もソースコードも公開しています。',
      more: 'open',
    },
  ],
  body: () =>
    html`${Section({
      id: 'scoring',
      title: 'プレイの採点',
      children: html`<p>
          プレイが終わると、アプリは<strong>リプレイ</strong>（譜面のノーツと、すべての打鍵とその時刻）を送ります。サーバーはこのリプレイを
          Be-Music エンジンで再生してスコアを計算し直します。
        </p>
        <p>
          この計算を
          <strong>LR2</strong>・<strong>beatoraja</strong>・<strong>名前を言ってはいけないあのゲーム</strong>
          の採点ルール（判定幅・ゲージ・クリアランプ）でそれぞれ行います。順位が付くプレイは 3
          つのランキングすべてに載ります。別のテンポで遊んだプレイ、単体で送られたコースのステージ、bmson の TOTAL 0
          で回復しないプレイは保存されますがランキングには載りません。公開されていないコース（自作またはランダム）のプレイも同じです。プレイヤーが<em>実際に遊んだ</em>ルールはプレイごとに表示され、ページに表示するルールはヘッダーで切り替えられます。ルールはスコアの計算方法を表すもので、プレイしたソフトとは関係ありません。
        </p>`,
    })}${Section({
      id: 'charts',
      title: '譜面',
      children: html`<p>
          譜面はファイルではなく、ノーツとタイミングから求める<strong>譜面 ID</strong
          >（フィンガープリント）で見分けます。保存し直したり再エンコードしたりしたファイルも、同じランキングにまとまります。譜面ファイルごとの
          SHA-256 と MD5 も記録しており、LR2IR Archive・Mocha-Repository・MinIR・BMS Search へのリンクや、ランキングを 1
          ファイルに絞り込むのに使います。
        </p>
        <p>
          新しい譜面は、ゲスト以外のプレイヤー 2
          人が遊ぶと<strong>公開</strong>されます。実在する譜面だけがランキングに並ぶようにするためです。
        </p>`,
    })}${Section({
      id: 'accounts',
      title: 'アカウント',
      children: html`<p>
          プレイの送信にはログインが必要です。パスキーや Google、Discord
          のアカウントがなくても、<strong>ゲスト</strong>として始められます。ゲストアカウントはこのブラウザでのみ使えます。ランキングでゲストのプレイを見るには「ゲスト」をオンにしてください。
        </p>
        <p>
          <strong>ログイン方法を追加</strong
          >すると、ほかの端末からもログインでき、これまでのプレイもランキングに載ります。パスキー（端末の指紋認証、顔認証、PIN）を追加するか、Google
          または Discord と連携してください。
        </p>`,
    })}${Section({
      id: 'checks',
      title: '確認していること',
      children: html`<ul class="space-y-1">
          <li>サーバーがリプレイに記録された打鍵からスコアを計算し直します。</li>
          <li>
            オートプレイは記録されません。FAILED のプレイと、ESC で途中終了したプレイは記録されます。ESC
            で途中終了したプレイは FAILED として順位が付きます。
          </li>
          <li>
            アシスト（オートスクラッチ、判定幅の拡大）を使ったプレイは<strong>別枠のランキング</strong>になります。
          </li>
          <li>
            リプレイに含まれる譜面が譜面 ID と一致すると
            <strong>L3</strong> です。さらに、プレイのフィンガープリントが譜面 ID
            または過去に記録した分岐のフィンガープリントと一致すると
            <strong>L4</strong> になります。リプレイのノーツ・判定ランク・TOTAL も遊んだ譜面と一致すると
            <strong>L5</strong> です。食い違うリプレイは受け付けません。
          </li>
        </ul>
        <p>機械的に作られた打鍵を人の打鍵と確実に見分けることはできず、Scoreboard もそれを確かめません。</p>`,
    })}${Section({
      id: 'bests',
      title: '自己ベスト',
      children: html`<p>
        譜面ごとの EX
        スコア、クリアランプ、ミス数（BP）の自己ベストを個別に記録します。最高ランプと最高スコアを別々のプレイで達成しても、両方が自己ベストとして残ります。
      </p>`,
    })}${Section({
      id: 'replays',
      title: 'リプレイ',
      children: html`<p>
          ベストだけでなく、すべてのプレイを<strong>リプレイ</strong>付きで保存しています。プレイのページからダウンロードして
          Be-Music Play
          にドロップすると、もう一度見られます。同じエンジンで同じ打鍵を再生するので、判定もそのときと同じです。
        </p>
        <p>
          各プレイのページには<strong>共有カード</strong>もあります。SNS
          でリンクを共有したときに表示される結果の画像で、ブラウザが描画します。
        </p>`,
    })}${Section({
      id: 'open',
      title: 'オープンソースのブラウザプレイヤー',
      children: html`<p>
          Be-Music はブラウザで動きます。BMS
          のフォルダをドロップして遊び、そのままプレイを送信できます。インストールは要りません。
        </p>
        <p>
          Be-Music はオープンソースです:${' '}<a
            class=${PROSE_LINK ?? nothing}
            href=${SOURCE_URL ?? nothing}
            rel="noopener noreferrer"
            target="_blank"
            >GitHub の nulltask/be-music</a
          >。<a class=${PROSE_LINK ?? nothing} href="/api-reference">API</a>${' '}も公開しています。
        </p>`,
    })}${Section({
      id: 'beta',
      title: PUBLIC_BETA_LABEL.ja,
      children: html`<p>
        譜面 ID（<code>bmfp0</code>）と採点ルールはまだバージョン 0
        です。内容が固まるまでの間、ランキングがリセットされることがあります。${PUBLIC_BETA_DELETION.ja}
      </p>`,
    })}`,
};

export const ABOUT: Readonly<Record<Locale, AboutContent>> = { en, ja };
