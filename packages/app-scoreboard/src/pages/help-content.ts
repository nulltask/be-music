import { clearLampRank, compareClearLampRanks } from '@be-music/player-engine/ruleset';
import { ChartLevel, Delta, LampBar, LampLabel, List, Row, Score, wideOnly } from './components/lists.ts';
import { InfoButton, When } from './components/play-info.ts';
import type { PageContent } from './template.ts';
import { html, nothing } from '@be-music/service-web-theme/server';
/** The Help page's text, one version per page language. */
import { Lamp, Tag } from './components/basics.ts';
import { PROSE_LINK, ProseSection } from './components/prose.ts';
import { LAMP_STYLES, RULESET_LABELS } from './format.ts';
import { HELP_SECTIONS, type HelpId } from './help-topics.ts';
import type { Locale, Messages } from './i18n/index.ts';

export interface HelpContent {
  title: string;
  description: string;
  lead: PageContent;
  contents: string;
  /** Each section's title, in the order of `HELP_SECTIONS`. */
  sections: Readonly<Record<HelpId, string>>;
  body: (t: Messages) => PageContent;
}

/** One illustrative play, rendered with the same controls and formatters as the latest plays list. */
function PlayExample(t: Messages) {
  const ja = t.locale === 'ja';
  const title = ja ? 'プレイの表示例' : 'Example play';
  const info = {
    scoreId: 'example',
    createdAt: Date.UTC(2026, 0, 1, 12),
    playedRuleset: 'lr2',
    gauge: 'GROOVE',
    laneOption: 'RANDOM',
    bmd: false,
    assistFlags: [],
    durationMs: 120000,
    verification: 'L4',
    recordedBy: { name: 'Be-Music Play' },
    submittedBy: 'Be-Music Play/',
    serverEngine: ja ? 'サンプル' : 'example',
  };
  const lamp = clearLampRank('NORMAL');
  const bar = LampBar({ lamp }, t);
  const level = ChartLevel({ laneMode: '7keys', playLevel: '12', difficulty: 4 });
  const clear = LampLabel({ lamp, from: clearLampRank('EASY') }, t);
  const misses = html`BP 21${Delta({ delta: -5, better: true, title: t.lists.fewerMisses })}`;
  const rank = html`<span title=${t.lists.rankAmong(12)}>#3 / 12</span>`;
  const rules = t.rules.playedWith(t.rules.name(RULESET_LABELS.lr2!));
  const score = Score({ exScore: 1612, previous: 1589, noteCount: 1250 }, t);
  const examples: [PageContent, string][] = [
    [
      html`${bar}${clear}`,
      ja
        ? '左端のバーと丸の色はクリアランプを表します。前回までの最高ランプは EASY CLEAR、今回は CLEAR です。'
        : 'The bar and dot show the clear lamp. This play raised the previous best from EASY CLEAR to CLEAR.',
    ],
    [
      level,
      ja
        ? '7 キー、レベル 12 の譜面です。カーソルを合わせると難易度名が表示されます。'
        : 'This chart has 7 keys and a level of 12. Hover over the label to see the difficulty name.',
    ],
    [
      misses,
      ja
        ? '今回のミスは 21 回。これまでの最少記録の 26 回から 5 回減りました。'
        : 'This play had 21 misses, 5 fewer than the previous best of 26.',
    ],
    [
      info.laneOption,
      ja
        ? 'レーンオプションは RANDOM です。OFF は表示しません。ダブルプレイでは左右の設定を「/」で区切り、左右の入れ替えは FLIP と表示します。'
        : 'The player used RANDOM. OFF is omitted. In double play, a slash separates the left and right settings. FLIP means the sides were swapped.',
    ],
    [
      rank,
      ja ? 'この譜面の EX スコアは 12 人中 3 位です。' : 'This EX-Score ranks third among 12 players on this chart.',
    ],
    [
      rules,
      ja
        ? 'プレイ時に選んだ判定ルールです。表示する採点ルールを切り替えても、ここは LR2 のままです。'
        : 'The player used LR2 rules. This label stays the same when you switch the scoring rules in the header.',
    ],
    [
      score,
      ja
        ? '上段は自己ベストの更新幅（+23）と今回の EX スコア（1612 点）です。下段は DJ LEVEL とスコアレートです。1250 ノーツの満点は 2500 点なので、1612 点は 64.48% で B になります。'
        : 'The top line shows a gain of 23 points and a new best EX-Score of 1612. Below it are the DJ LEVEL and score rate. With 1250 notes, the maximum is 2500 points. Scoring 1612 earns 64.48%, or B.',
    ],
    [
      InfoButton({ info: { ...info, scoreId: 'example-details' } }, t),
      ja
        ? 'このボタンを押すと、ゲージ、レーンオプション、アシスト、プレイ時間、検証結果、使用アプリを確認できます。'
        : 'Select this button to see the gauge, lane option, assists, play duration, verification level and app used.',
    ],
  ];
  return html`<section id="rows" aria-labelledby="rows-title" class="scroll-mt-6 space-y-3">
    <h2 id="rows-title" class="text-base font-semibold tracking-tight">${HELP[t.locale as Locale].sections.rows}</h2>
    <p class="text-muted-foreground text-sm">
      ${ja ? '「最新のプレイ」の表示例です。画面が狭いときは一部の項目が省略されます。' : 'Here’s a sample entry from the latest plays list. Narrow screens hide some details.'}
    </p>
    ${List({
      label: title,
      children: Row(
        {
          href: '#scores',
          label: HELP[t.locale as Locale].sections.scores,
          start: bar,
          title,
          details: [
            level,
            clear,
            misses,
            wideOnly(info.laneOption),
            rank,
            wideOnly(rules),
            When({ at: info.createdAt }),
          ],
          end: score,
          play: { info },
        },
        t,
      ),
    })}
    <dl class="@container divide-border divide-y text-sm">
      ${examples.map(
        ([display, meaning]) =>
          html`<div class="grid gap-2 py-3 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-6">
            <dt class="flex flex-wrap items-center gap-2 font-medium">${display}</dt>
            <dd class="text-muted-foreground leading-relaxed">${meaning}</dd>
          </div>`,
      )}
    </dl>
  </section>`;
}

/** Label / meaning rows. */
function Terms(props: { rows: Array<[PageContent, PageContent]> }) {
  return html`<dl class="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr] sm:gap-y-2">
    ${props.rows.map(
      ([term, meaning]) =>
        html`<dt class="text-foreground">${term}</dt>
          <dd class="mb-2 sm:mb-0">${meaning}</dd>`,
    )}
  </dl>`;
}

/** Every clear lamp with its meaning, lowest first. */
function LampTerms(messages: Messages) {
  return html`<dl class="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr] sm:gap-y-2">
    ${Object.keys(LAMP_STYLES)
      .map(Number)
      .sort(compareClearLampRanks)
      .map(
        (lamp) =>
          html`<dt>${Lamp({ lamp }, messages)}</dt>
            <dd class="mb-2 sm:mb-0">${messages.lampMeanings[lamp]}</dd>`,
      )}
  </dl>`;
}

/** The DJ LEVEL steps: ninths of the maximum EX-Score. */
const DJ_LEVELS: Array<[string, number]> = [
  ['AAA', 8],
  ['AA', 7],
  ['A', 6],
  ['B', 5],
  ['C', 4],
  ['D', 3],
  ['E', 2],
];

function DjLevels(props: { below: string }) {
  return html`<div class="flex flex-wrap gap-x-4 gap-y-1">
    ${DJ_LEVELS.map(
      ([label, ninths]) =>
        html`<span
          ><span class="text-foreground font-medium">${label}</span> ${((ninths / 9) * 100).toFixed(2)}%+</span
        >`,
    )}<span><span class="text-foreground font-medium">F</span> ${props.below}</span>
  </div>`;
}

/** The long-note modes as name / meaning rows, from the catalog's "LN — meaning" lines. */
function lnModeRows(t: Messages): Array<[PageContent, PageContent]> {
  return ([1, 2, 3, 4] as const).map((mode) => {
    const [name, meaning] = t.lnModes[mode].split(' — ');
    return [
      name,
      meaning === undefined
        ? ''
        : `${meaning.charAt(0).toUpperCase()}${meaning.slice(1)}${t.locale === 'ja' ? '。' : '.'}`,
    ];
  });
}

const en: HelpContent = {
  title: 'Help',
  description: 'What the figures and marks on the Be-Music Scoreboard mean.',
  // One span: the header's line is a flex row, which would set the full stop apart from the link.
  lead: html`<span
    >Learn how to read scores and symbols. For details on scoring, see${' '}<a
      class=${PROSE_LINK ?? nothing}
      href="/about"
      >About</a
    >.</span
  >`,
  contents: 'Contents',
  sections: Object.fromEntries(HELP_SECTIONS.map((section) => [section.id, section.title])) as Record<HelpId, string>,
  body: (t) =>
    html`${PlayExample(t)}${Section({
      id: 'lamps',
      t: t,
      children: html`<p>Clear lamps appear from lowest to highest. The highest possible lamp depends on the ruleset.</p>
        ${LampTerms(t)}`,
    })}${Section({
      id: 'scores',
      t: t,
      children: html`<p>
          <strong>EX-Score</strong> is 2 for each PGREAT and 1 for each GREAT, so the maximum is twice the note count.
          The <strong>rate</strong> is the EX-Score over that maximum. Rankings use EX-Score. Tied scores share a rank.
        </p>
        <p>The <strong>DJ LEVEL</strong> marks the rate in ninths:</p>
        ${DjLevels({ below: 'below 22.22%' })}`,
    })}${Section({
      id: 'judgments',
      t: t,
      children: html`${Terms({
        rows: [
          ['PG · GR · GD', 'PGREAT, GREAT and GOOD: hits, best first. They keep the combo.'],
          ['BD · PR', 'BAD and POOR (a missed note). They break the combo.'],
          ['EPR', 'Empty POOR: a press with no note to hit.'],
          ['BP', 'Misses: BAD + POOR + empty POOR, as LR2 and beatoraja count them. Lower is better.'],
        ],
      })}`,
    })}${Section({
      id: 'rules',
      t: t,
      children: html`<p>
          The Scoreboard scores each play under the three rulesets below, even if you played under plugout rules. Choose
          a ruleset in the header to see its results. The site remembers your choice.
        </p>
        ${Terms({
          rows: [
            [
              t.rules.name(RULESET_LABELS.lr2!),
              'LR2’s judgment windows, gauges and lamps; FULL COMBO is the top lamp.',
            ],
            [
              t.rules.name(RULESET_LABELS.beatoraja!),
              'beatoraja adds PERFECT (no GOOD) and MAX (all PGREAT) above FULL COMBO.',
            ],
            [
              t.rules.name(RULESET_LABELS.____!),
              'That-Which-Must-Not-Be-Named uses charge notes. FULL COMBO is the highest lamp.',
            ],
            [Tag({ children: t.score.selected }), 'The ruleset used to display the result.'],
            [Tag({ children: t.score.playedWith }), 'The ruleset used during play.'],
          ],
        })}`,
    })}${Section({
      id: 'gauges',
      t: t,
      children: html`<p>
          Gauge names follow the selected ruleset. GROOVE is beatoraja’s NORMAL. For failed plays, you can see how much
          gauge remained.
        </p>
        <p>
          Under LR2 rules, DEATH requires at least 80% at the end of a single chart, while DEATH corrected clears by
          surviving. Both award the CLEAR lamp for a standard clear. Under beatoraja rules, HAZARD awards FULL COMBO
          when the gauge determines the lamp.
        </p>`,
    })}${Section({
      id: 'long-notes',
      t: t,
      children: html`${Terms({ rows: lnModeRows(t) })}
        <p>
          The #LNMODE directive sets the long-note mode. It defaults to LN and only affects charts with long notes.
        </p>`,
    })}${Section({
      id: 'filters',
      t: t,
      children: html`${Terms({
        rows: [
          [
            t.filters.everyPlay,
            'Show every play on a separate row. Turn this off to see only each player’s best result.',
          ],
          [
            t.filters.assisted,
            'Plays with an assist (auto scratch, a widened judgment window), ranked apart from the rest.',
          ],
          [t.filters.anonymous, 'Turn this on to include guest accounts.'],
          [t.filters.file, 'If a chart has multiple files, select one to rank only plays from that file.'],
        ],
      })}`,
    })}${Section({
      id: 'verification',
      t: t,
      children: html`<p>
          The Scoreboard does not publish the score an app sends. It judges the key presses in the replay again and
          calculates the score itself, under three rulesets: LR2, beatoraja and That-Which-Must-Not-Be-Named. Each
          ruleset has its own result.
        </p>
        <p>
          The Scoreboard checks a replay in steps L0 to L5. Every play it keeps has passed L0 to L3; a play’s
          verification level, L3, L4 or L5, shows how far the chart in the replay was checked.
        </p>
        ${Terms({
          rows: [
            ['L0', 'The replay can be read, and each key press names the kind of device it came from.'],
            ['L1', 'The score is calculated again from the key presses, not taken from the replay.'],
            [
              'L2',
              'Plays on AUTO are refused. Plays with an assist are ranked apart, and plays that change the tempo are not ranked.',
            ],
            ['L3', 'The chart in the replay matches its fingerprint.'],
            ['L4', 'The play fingerprint matches the chart fingerprint or a previously recorded branch of the chart.'],
            ['L5', 'The notes, judge rank and TOTAL in the replay also match the chart played.'],
          ],
        })}
        <p>
          The Scoreboard refuses a replay whose notes, judge rank or TOTAL differ from the chart, and a play of a chart
          with <code>#RANDOM</code> that is none of the chart’s outcomes. A play stays at L4 where it cannot compare
          them: plays with an option that builds another chart (such as EXTRA NOTE or BATTLE), NONSTOP courses and
          charts with a negative BPM or STOP.
        </p>
        <p>The Scoreboard does not check whether a person played.</p>`,
    })}${Section({
      id: 'visibility',
      t: t,
      children: html`<p>
          When you play a listed chart with a non-guest account, your <strong>public</strong> results appear in the
          rankings, Latest and on your player page. If you see ${Tag({ children: t.visibility.notPublic })} or
          ${Tag({ children: t.visibility.hidden })}, select “?” to find out why.
        </p>
        ${Terms({
          rows: [
            [
              'Chart not listed yet',
              'A new chart is listed once two players who are not guests have played it. Until then, only you can see your plays in lists and rankings. Search engines do not index them.',
            ],
            [
              'Guest',
              'Plays by a guest account show in the rankings and Latest only with “Guests” on. Add a passkey or link Google or Discord to make previous guest plays public.',
            ],
            [
              'Hidden',
              'Only you can open a play you hide. It stays saved but disappears from rankings, personal bests, statistics and lists. You can restore it from the play’s page.',
            ],
            [t.filters.assisted, 'Plays with an assist are public, but ranked apart from the rest.'],
          ],
        })}`,
    })}`,
};

const ja: HelpContent = {
  title: 'ヘルプ',
  description: 'Be-Music Scoreboard の数字や記号の意味。',
  lead: html`<span
    >このサイトの数字や記号の意味です。プレイの採点方法は<a class=${PROSE_LINK ?? nothing} href="/about"
      >このサイトについて</a
    >をご覧ください。</span
  >`,
  contents: '目次',
  sections: {
    rows: 'プレイの見方',
    lamps: 'クリアランプ',
    scores: 'EX スコア・レート・DJ LEVEL',
    judgments: '判定と BP',
    rules: '採点ルール',
    gauges: 'ゲージ',
    'long-notes': 'ロングノーツ',
    filters: 'ランキングの切り替え',
    verification: '検証',
    visibility: 'プレイの公開範囲',
  },
  body: (t) =>
    html`${PlayExample(t)}${Section({
      id: 'lamps',
      t: t,
      children: html`<p>
          プレイが到達した最高のランプを、低い順に並べています。ルールごとに最上位のランプが異なります。
        </p>
        ${LampTerms(t)}`,
    })}${Section({
      id: 'scores',
      t: t,
      children: html`<p>
          <strong>EX スコア</strong>は PGREAT 1 つにつき 2、GREAT 1 つにつき 1 で、最大はノーツ数の 2
          倍です。<strong>レート</strong>は EX スコアをその最大で割ったもの。ランキングは EX
          スコア順で、同点は同順位です。
        </p>
        <p><strong>DJ LEVEL</strong> はレートを 9 分の 1 刻みで表します。</p>
        ${DjLevels({ below: '22.22% 未満' })}`,
    })}${Section({
      id: 'judgments',
      t: t,
      children: html`${Terms({
        rows: [
          ['PG · GR · GD', 'PGREAT・GREAT・GOOD: ヒット（良い順）。コンボが続きます。'],
          ['BD · PR', 'BAD と POOR（見逃し）。コンボが途切れます。'],
          ['EPR', '空 POOR: ノーツのない所での空打ち。'],
          ['BP', 'ミス数: BAD + POOR + 空 POOR（LR2 と beatoraja の数え方）。少ないほど良い。'],
        ],
      })}`,
    })}${Section({
      id: 'rules',
      t: t,
      children: html`<p>
          plugout で遊んだ場合も、次の 3
          つのルールで採点して順位を付けます。判定幅・ゲージ・ランプはルールごとに異なります。ページに表示するルールはヘッダーのメニューで選べ、次に来たときも引き継がれます。
        </p>
        ${Terms({
          rows: [
            [t.rules.name(RULESET_LABELS.lr2!), 'LR2 の判定幅・ゲージ・ランプ。最上位のランプは FULL COMBO。'],
            [
              t.rules.name(RULESET_LABELS.beatoraja!),
              'beatoraja のもの。FULL COMBO の上に PERFECT（GOOD なし）と MAX（すべて PGREAT）があります。',
            ],
            [
              t.rules.name(RULESET_LABELS.____!),
              '名前を言ってはいけないあのゲームのもの（チャージノート付き）。最上位のランプは FULL COMBO。',
            ],
            [Tag({ children: t.score.selected }), '現在の結果表示に使っているルール。'],
            [Tag({ children: t.score.playedWith }), 'プレイ時に選んだルール。'],
          ],
        })}`,
    })}${Section({
      id: 'gauges',
      t: t,
      children: html`<p>
          プレイで選んだゲージを、ルールごとの呼び名で表示します。GROOVE は beatoraja の NORMAL です。FAILED
          のプレイには、ゲージがどこまで残ったかを表示します。
        </p>
        <p>
          LR2 の単曲プレイでは、DEATH は終了時に 80% 以上でクリアし、DEATH corrected
          は生き残ればクリアします。どちらも通常クリアのランプは CLEAR です。beatoraja
          ルールでゲージからランプを決める場合、HAZARD は FULL COMBO になります。
        </p>`,
    })}${Section({
      id: 'long-notes',
      t: t,
      children: html`${Terms({ rows: lnModeRows(t) })}
        <p>
          譜面は #LNMODE でモードを指定します。指定がなければ LN です。ロングノーツのある譜面でのみ意味があります。
        </p>`,
    })}${Section({
      id: 'filters',
      t: t,
      children: html`${Terms({
        rows: [
          [
            t.filters.everyPlay,
            'プレイを 1 行ずつ表示します。同じプレイヤーが複数回並ぶことがあります。オフにすると各プレイヤーの自己ベストだけを表示します。',
          ],
          [
            t.filters.assisted,
            'アシスト（オートスクラッチ、判定幅の拡大）を使ったプレイ。アシストなしのプレイとは別に順位を付けます。',
          ],
          [t.filters.anonymous, 'オンにするとゲストのプレイも表示します。'],
          [
            t.filters.file,
            '同じ譜面のファイルが複数ある場合、1 つ選ぶと、そのファイルでのプレイだけに順位を付けます。',
          ],
        ],
      })}`,
    })}${Section({
      id: 'verification',
      t: t,
      children: html`<p>
          Scoreboard
          は、アプリが送ってきたスコアをそのまま載せず、リプレイに記録された打鍵を判定し直して計算します。判定には
          LR2、beatoraja、名前を言ってはいけないあのゲームの 3 つのルールを使い、結果をルールごとに表示します。
        </p>
        <p>
          リプレイは L0 から L5 までの段階で確認します。保存されるプレイはすべて L0〜L3
          を通っています。プレイの検証レベル（L3、L4、L5）は、リプレイの譜面をどこまで確認できたかを表します。
        </p>
        ${Terms({
          rows: [
            ['L0', 'リプレイを読み込めて、各打鍵にどの種類の機器から入力したかが記録されています。'],
            ['L1', 'スコアはリプレイに書かれた値を使わず、打鍵から計算し直します。'],
            [
              'L2',
              'AUTO のプレイは受け付けません。アシストを使ったプレイは別に順位を付け、テンポを変えたプレイには順位を付けません。',
            ],
            ['L3', 'リプレイに含まれる譜面が譜面 ID と一致します。'],
            ['L4', 'プレイのフィンガープリントが、譜面 ID または過去に記録した分岐のフィンガープリントと一致します。'],
            ['L5', 'さらに、リプレイのノーツ・判定ランク・TOTAL が、遊んだ譜面と一致します。'],
          ],
        })}
        <p>
          ノーツ・判定ランク・TOTAL が譜面と食い違うリプレイや、<code>#RANDOM</code>
          を含む譜面でどの分岐結果にも当たらないプレイは受け付けません。別の譜面を作るオプション（EXTRA NOTE、BATTLE
          など）を使ったプレイ、NONSTOP のコース、負の BPM や STOP を含む譜面は照合できないため、L4 のままです。
        </p>
        <p>人が演奏したかどうかは確認していません。</p>`,
    })}${Section({
      id: 'visibility',
      t: t,
      children: html`<p>
          ゲスト以外のアカウントで公開済みの譜面を遊ぶと、<strong>公開</strong>された結果がランキング、最新のプレイ、プレイヤーページに載ります。${Tag({ children: t.visibility.notPublic })}または${Tag({ children: t.visibility.hidden })}と表示された場合は、「?」で理由を確認できます。
        </p>
        ${Terms({
          rows: [
            [
              '譜面が公開前',
              '新しい譜面は、ゲストでないプレイヤー 2 人が遊ぶと公開されます。それまでは、そのプレイはリストとランキングで本人にだけ表示され、検索エンジンにも載りません。',
            ],
            [
              'ゲスト',
              'ゲストアカウントのプレイは、「ゲスト」をオンにしたときだけランキングと最新のプレイに表示されます。パスキーを追加するか、Google または Discord と連携すると、これまでのプレイも公開されます。',
            ],
            [
              '非表示',
              'プレイヤーが非表示にしたプレイ。プレイは保存されたまま、ランキング・自己ベスト・集計・すべてのリストから外れ、本人だけが見られます。プレイのページから表示に戻せます。',
            ],
            [
              t.filters.assisted,
              'アシストを使ったプレイも公開されますが、アシストなしのプレイとは別に順位を付けます。',
            ],
          ],
        })}`,
    })}`,
};

export const HELP: Readonly<Record<Locale, HelpContent>> = { en, ja };

/** A help section, titled in the page's language. */
function Section(props: { id: HelpId; t: Messages; children: PageContent }) {
  return ProseSection({
    id: props.id,
    title: HELP[props.t.locale as Locale].sections[props.id],
    loose: true,
    children: html`${props.children}`,
  });
}
