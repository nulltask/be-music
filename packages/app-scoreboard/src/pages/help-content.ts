import { Check } from 'lucide-static';
import { Icon } from './components/icon.ts';
import { LaneOptionsHelp } from './components/lane-options-help.ts';
import { JUDGE_ROWS } from './components/judge-rows.ts';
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
        ? '左端のバーと丸の色はクリアランプを表します。この例では、自己ベストが EASY CLEAR から CLEAR に更新されています。'
        : 'The bar on the left and the colored dot show the clear lamp. Here, the player improved their best lamp from EASY CLEAR to CLEAR.',
    ],
    [
      level,
      ja
        ? '7キー、難易度レベル12の譜面です。カーソルを合わせると難易度名を確認できます。'
        : 'This is a level 12 chart with 7 keys. Hover over the label to see the difficulty name.',
    ],
    [
      misses,
      ja
        ? '今回のミス数は21回。これまでの自己ベストより5回少なくなっています。'
        : 'The player made 21 misses, 5 fewer than their previous best.',
    ],
    [
      info.laneOption,
      ja
        ? 'プレイ時のレーンオプションです。OFF の場合は表示されません。'
        : 'This shows the lane option used during play. The label is hidden when the option is OFF.',
    ],
    [
      rank,
      ja
        ? 'この譜面の EX スコアランキングで、12人中3位であることを表します。'
        : 'This EX-Score ranks third among 12 players on this chart.',
    ],
    [
      rules,
      ja
        ? 'プレイ時に使用した判定ルールです。ヘッダーで判定ルールを切り替えても、この表示は変わりません。'
        : 'This is the ruleset used during play. Switching rulesets in the header leaves this label unchanged.',
    ],
    [
      score,
      ja
        ? '今回の EX スコアは1612点。自己ベストを23点更新しています。下段には DJ LEVEL と達成率が表示されます。'
        : 'The EX-Score of 1612 beats the previous best by 23 points. The second line shows the DJ LEVEL and score percentage.',
    ],
    [
      InfoButton({ info: { ...info, scoreId: 'example-details' } }, t),
      ja
        ? 'プレイ時のゲージやオプション、アシスト、プレイ時間、検証結果、使用アプリを確認できます。'
        : 'Select this button to see the gauge, options, assists, play duration, verification result and app used.',
    ],
  ];
  return html`<section id="rows" aria-labelledby="rows-title" class="scroll-mt-6 space-y-3">
    <h2 id="rows-title" class="text-base font-semibold tracking-tight">${HELP[t.locale as Locale].sections.rows}</h2>
    <p class="text-muted-foreground text-sm">
      ${ja ? '「みんなのプレイ」の表示例をもとに、スコアやクリアランプ、自己ベストからの変化の見方を解説します。' : 'This example from the community feed shows how to read scores, clear lamps and changes from a previous personal best.'}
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
    <p class="text-muted-foreground text-xs">
      ${ja ? '※ 画面の幅によって、一部の項目は省略されます。' : 'Some details are hidden on smaller screens.'}
    </p>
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

function Gauges(locale: Locale) {
  const ja = locale === 'ja';
  const rows = [
    [
      'ASSIST EASY / ASSISTED EASY',
      ja ? 'EASY よりも少ないゲージ残量でクリアできます。' : 'Requires less gauge at the end than EASY.',
    ],
    [
      'EASY',
      ja
        ? '標準ゲージとクリアに必要な残量は同じですが、ミスによる減少量が抑えられます。'
        : 'Has the same clear threshold as the standard gauge, but misses cost less.',
    ],
    [
      'GROOVE / NORMAL',
      ja
        ? '標準のゲージです。曲の終了時に規定の残量があればクリアです。'
        : 'The standard gauge. Finish the chart at or above the clear threshold.',
    ],
    [
      'HARD',
      ja
        ? '満タンで始まり、最後までゲージを残すとクリアです。'
        : 'Starts full. Keep the gauge from running out to clear the chart.',
    ],
    [
      'EX-HARD',
      ja
        ? 'HARD よりもミスによる減少量が大きく、最後までゲージを残す必要があります。'
        : 'Misses cost more than on HARD. Keep the gauge from running out to clear the chart.',
    ],
    [
      'HAZARD',
      ja
        ? 'BAD または見逃し POOR が1回でも発生するとゲージが空になります。'
        : 'A single BAD or missed POOR empties the gauge.',
    ],
  ] as const;
  return html`<p>
      ${ja ? 'ゲージは、プレイ中の判定に応じて増減します。使用するゲージによって、回復量や減少量、クリア条件が異なります。' : 'Judgments affect your gauge during play. The gauge type determines how much you gain or lose and what you need to clear the chart.'}
    </p>
    <p>
      ${ja ? 'プレイ記録では、終了時のゲージの種類と残量を確認できます。' : 'Your play record shows the gauge you finished with and how much remained.'}
    </p>
    <table class="w-full text-sm">
      <thead>
        <tr class="border-b">
          <th scope="col" class="w-1/3 py-2 pe-3 text-start">${ja ? 'ゲージ' : 'Gauge'}</th>
          <th scope="col" class="py-2 text-start">${ja ? '説明' : 'How it works'}</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        ${rows.map(
          ([label, text]) =>
            html`<tr class="align-top">
              <th scope="row" class="text-foreground py-2 pe-3 text-start font-medium">${label}</th>
              <td class="py-2">${text}</td>
            </tr>`,
        )}
      </tbody>
    </table>
    <details>
      <summary class="text-foreground cursor-pointer font-medium">
        ${ja ? '判定ルールと自動切り替えによる違い' : 'Ruleset differences and automatic gauge switching'}
      </summary>
      <ul class="mt-2 list-disc space-y-1 ps-5">
        <li>
          ${ja ? '標準ゲージの名称は LR2 では GROOVE、beatoraja と DX Mode では NORMAL です。ASSIST EASY は DX Mode では ASSISTED EASY と表示されます。' : 'The standard gauge is GROOVE in LR2 and NORMAL in beatoraja and DX Mode. DX Mode calls ASSIST EASY “ASSISTED EASY”.'}
        </li>
        <li>
          ${ja ? 'beatoraja の標準ゲージは、7キーでは80%、5キーでは75%、9キー（PMS）では120目盛り中85目盛り以上でクリアです。' : 'The standard beatoraja gauge requires 80% on 7-key charts, 75% on 5-key charts and 85 of 120 units on 9-key (PMS) charts.'}
        </li>
        <li>
          ${ja ? 'LR2 の単曲プレイでは、DEATH は終了時に80%以上残す必要があります。DEATH corrected は最後までゲージを残せばクリアです。どちらも通常クリアのランプは CLEAR です。' : 'On a single LR2 chart, DEATH requires at least 80% at the end. DEATH corrected only requires surviving to the end. Both award CLEAR for a standard clear.'}
        </li>
        <li>
          ${ja ? 'beatoraja の HAZARD を5キー・10キー・9キー（PMS）で使用すると、空 POOR でもゲージが空になります。ゲージでランプが決まる場合、クリアランプは FULL COMBO です。' : 'On 5-key, 10-key and 9-key (PMS) charts, an empty POOR also empties the beatoraja HAZARD gauge. A HAZARD clear earns FULL COMBO when the gauge determines the lamp.'}
        </li>
        <li>
          ${ja ? '自動切り替えがオフの場合、HARD・EX-HARD・HAZARD はゲージが空になるとプレイが終了します。設定によっては、そのまま続けたり、別のゲージに切り替えたりできます。' : 'With automatic switching off, play ends when HARD, EX-HARD or HAZARD runs out. Other settings let you continue with an empty gauge or switch to another gauge.'}
        </li>
      </ul>
    </details>`;
}

/** The gauges some rulesets lack, whose plays those rulesets do not score (`findReplayNotSimulatedReason`). */
function UnscoredGauges(locale: Locale) {
  const ja = locale === 'ja';
  const rows = [
    ['EX-HARD / ASSIST EASY', 'LR2'],
    ['DEATH / HAZARD', 'DX Mode'],
    ['P-ATTACK / G-ATTACK', ja ? 'beatoraja・DX Mode' : 'beatoraja, DX Mode'],
  ] as const;
  return html`<details>
    <summary class="text-foreground cursor-pointer font-medium">
      ${ja ? '採点できないプレイ' : 'Plays a ruleset can’t score'}
    </summary>
    <p class="mt-2">
      ${ja ? '選んだゲージがない判定ルールでは採点しません。ただし、コースの DEATH / HAZARD は DX Mode でも採点します。' : 'A ruleset can’t score a play if it lacks the gauge you chose. In courses, however, DX Mode scores DEATH / HAZARD too.'}
    </p>
    <table class="mt-2 w-full text-sm">
      <thead>
        <tr class="border-b">
          <th scope="col" class="w-1/2 py-2 pe-3 text-start">${ja ? 'ゲージ' : 'Gauge'}</th>
          <th scope="col" class="py-2 text-start">${ja ? '採点しない判定ルール' : 'Not scored under'}</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        ${rows.map(
          ([gauge, rulesets]) =>
            html`<tr>
              <th scope="row" class="text-foreground py-2 pe-3 text-start font-medium">${gauge}</th>
              <td class="py-2">${rulesets}</td>
            </tr>`,
        )}
      </tbody>
    </table>
    <p class="mt-2">
      ${ja ? '別の判定ルールのゲージを指定してプレイした場合は、どの判定ルールでも採点します。CUSTOM JUDGE を使ったプレイは beatoraja だけで採点します。' : 'If you picked a gauge from another ruleset, every ruleset scores the play with that gauge. Plays with CUSTOM JUDGE are scored only under beatoraja.'}
    </p>
  </details>`;
}

function Judgments(locale: Locale) {
  const ja = locale === 'ja';
  return html`<h3 class="text-foreground font-semibold">${ja ? '判定' : 'Judgments'}</h3>
    <p>
      ${ja ? 'ノーツを操作したタイミングや見逃しに応じて、以下の判定が記録されます。' : 'The timing of each input and any notes you miss determine the judgments below.'}
    </p>
    <table class="w-full text-sm max-sm:text-xs">
      <thead>
        <tr class="border-b">
          <th scope="col" class="py-2 text-start">${ja ? '判定' : 'Judgment'}</th>
          <th scope="col" class="px-1 text-start">${ja ? '略称' : 'Label'}</th>
          <th scope="col" class="px-1 text-end">${ja ? 'EX スコア' : 'EX-Score'}</th>
          <th scope="col" class="ps-2 text-start">${ja ? 'コンボ' : 'Combo'}</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        ${JUDGE_ROWS.map(({ key, label, name, color }) => {
          const points = key === 'pgreat' ? 2 : key === 'great' ? 1 : 0;
          const breaks = key === 'bad' || key === 'poor';
          const judgment =
            key === 'poor'
              ? ja
                ? 'POOR（見逃し）'
                : 'POOR (miss)'
              : key === 'emptyPoor'
                ? ja
                  ? 'POOR（空打ち）'
                  : 'Empty POOR'
                : name;
          return html`<tr>
            <th scope="row" class="py-2 text-start font-semibold" style=${`color:${color}`}>${judgment}</th>
            <td class="px-1">${label}</td>
            <td class="px-1 text-end">${points}${ja ? '点' : ''}</td>
            <td class="ps-2">
              ${ja ? (breaks ? '途切れる' : '継続') : breaks ? 'Breaks' : 'Continues'}${key === 'emptyPoor' ? '*' : ''}
            </td>
          </tr>`;
        })}
      </tbody>
    </table>
    <p class="text-xs leading-relaxed">
      ${ja ? '* beatoraja の5キー・10キー・9キー（PMS）では、空 POOR でもコンボが途切れます。' : '* Under beatoraja rules, an empty POOR breaks the combo on 5-key, 10-key and 9-key (PMS) charts.'}
    </p>
    <h3 class="text-foreground pt-2 font-semibold">${ja ? 'ミス数（BP）' : 'Miss count (BP)'}</h3>
    <p>
      ${ja ? 'BP はミスの合計です。少ないほど良い記録になります。' : 'BP counts your misses. A lower count is better.'}
    </p>
    <p>
      <strong
        >${ja ? 'BP ＝ BAD ＋ 見逃し POOR ＋ 空 POOR ＋ 未判定のノーツ数' : 'BP = BAD + missed POOR + empty POOR + unjudged notes'}</strong
      >
    </p>
    <p>
      ${ja ? 'どの判定ルールでも、コンボが続いた場合の空 POOR も BP に含まれます。途中でプレイが終了した場合は、判定されずに残ったノーツも1つにつき1回のミスとして数えます。' : 'All rulesets count empty POORs toward BP even when the combo continues. If a play ends early, each remaining unjudged note also counts as one miss.'}
    </p>`;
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

function DjLevels(locale: Locale) {
  const ja = locale === 'ja';
  return html`<table class="w-full max-w-sm text-sm" aria-label="DJ LEVEL">
      <thead>
        <tr class="border-b">
          <th scope="col" class="py-2 text-start font-medium">DJ LEVEL</th>
          <th scope="col" class="py-2 text-end font-medium">${ja ? '達成率の目安' : 'Approximate score percentage'}</th>
        </tr>
      </thead>
      <tbody class="divide-y">
        ${DJ_LEVELS.map(([label, ninths]) => {
          const percent = ((ninths / 9) * 100).toFixed(2);
          return html`<tr>
            <th scope="row" class="text-foreground/80 py-1.5 text-start font-medium">${label}</th>
            <td class="py-1.5 text-end">${ja ? `${percent}% 以上` : `${percent}% or higher`}</td>
          </tr>`;
        })}
        <tr>
          <th scope="row" class="text-foreground/80 py-1.5 text-start font-medium">F</th>
          <td class="py-1.5 text-end">${ja ? '22.22% 未満' : 'below 22.22%'}</td>
        </tr>
      </tbody>
    </table>
    <p class="text-xs leading-relaxed">
      ${ja ? '※ 実際の判定基準は満点の9分の1刻みです。表の数値は小数第2位までの概算です。' : 'The cutoffs are exact multiples of one ninth of the maximum EX-Score. The table shows percentages rounded to two decimal places.'}
    </p>`;
}

function LongNotes(locale: Locale) {
  const ja = locale === 'ja';
  const modes = [
    [
      'LN',
      false,
      false,
      ja ? 'ロングノーツ' : 'Long Note',
      ja
        ? '終点までキーを押し続けます。キーを離すタイミングは独立して判定されません。'
        : 'Hold the key until the end. The release timing is not judged separately.',
    ],
    [
      'CN',
      true,
      false,
      ja ? 'チャージノーツ' : 'Charge Note',
      ja
        ? 'キーを押すタイミングと離すタイミングの両方が判定されます。'
        : 'Both the key press and the release are judged.',
    ],
    [
      'HCN',
      true,
      true,
      ja ? 'ヘルチャージノーツ' : 'Hell Charge Note',
      ja
        ? 'CN の判定に加えて、長押し中もゲージが増減します。'
        : 'Both ends are judged as in CN, and the gauge also rises or falls during the hold.',
    ],
    [
      'HLN',
      false,
      true,
      ja ? 'ヘルロングノーツ' : 'Hell Long Note',
      ja
        ? 'LN の判定に加えて、長押し中もゲージが増減します。'
        : 'The note is judged as in LN, and the gauge also rises or falls during the hold.',
    ],
  ] as const;
  return html`<p>
      ${ja ? '始点から終点までキーを押し続けるノーツです。モードによって、キーを離すタイミングが判定されるかどうかや、長押し中のゲージの増減方法が異なります。' : 'Hold the key from the start of a long note to its end. The mode determines whether the release is judged and whether the gauge changes during the hold.'}
    </p>
    <table class="w-full table-fixed text-center text-sm max-sm:text-xs">
      <thead class="text-foreground">
        <tr>
          <th scope="col" class="w-1/6 py-2 text-left">${ja ? 'モード' : 'Mode'}</th>
          <th scope="col">${ja ? '始点の判定' : 'Start judged'}</th>
          <th scope="col">${ja ? '終点の判定' : 'Release judged'}</th>
          <th class="w-1/3" scope="col">${ja ? '長押し中のゲージ増減' : 'Gauge changes during hold'}</th>
        </tr>
      </thead>
      <tbody>
        ${modes.map(
          ([mode, release, gauge]) =>
            html`<tr class="border-t border-border">
              <th scope="row" class="py-2 text-left text-foreground">${mode}</th>
              ${[true, release, gauge].map((active) => html`<td><span class="sr-only">${active ? (ja ? 'あり' : 'Yes') : ja ? 'なし' : 'No'}</span>${active ? Icon({ svg: Check, class: 'align-middle text-foreground' }) : html`<span aria-hidden="true">—</span>`}</td>`)}
            </tr>`,
        )}
      </tbody>
    </table>
    ${Terms({ rows: modes.map(([mode, , , name, description]) => [ja ? `${mode}（${name}）` : `${mode} (${name})`, description]) })}
    <details>
      <summary class="cursor-pointer text-foreground">
        ${ja ? 'ロングノーツのモードについて' : 'Long note modes'}
      </summary>
      <p class="mt-2">
        ${ja ? html`BMS では <code>#LNMODE</code>、bmson では <code>info.ln_type</code> でモードを指定できます。指定がない場合は LN として扱われます。プレイ時の Long Note Override でモードを変更することもできますが、ロングノーツの種類が変わったプレイはランキングに反映されません。` : html`BMS charts use <code>#LNMODE</code> and bmson charts use <code>info.ln_type</code> to set the mode. The default is LN. Long Note Override in the play options changes the mode, but plays with changed long notes are not ranked.`}
      </p>
    </details>`;
}

const en: HelpContent = {
  title: 'Help',
  description: 'What the figures and marks on the Be-Music Scoreboard mean.',
  // One span: the header's line is a flex row, which would set the full stop apart from the link.
  lead: html`<span
    >Learn how to read play records and understand clear lamps, scores and judgment rulesets.<br />For details on how
    scores are calculated, see${' '}<a class=${PROSE_LINK ?? nothing} href="/about#scoring">How scoring works</a>.</span
  >`,
  contents: 'Contents',
  sections: Object.fromEntries(HELP_SECTIONS.map((section) => [section.id, section.title])) as Record<HelpId, string>,
  body: (t) =>
    html`${PlayExample(t)}${Section({
      id: 'lamps',
      t: t,
      children: html`<p>
          Your gauge and play result determine your clear lamp. Each ruleset defines which lamps you can earn and how to
          earn them.
        </p>
        ${LampTerms(t)}
        <details>
          <summary class="text-foreground cursor-pointer font-medium">Differences between rulesets</summary>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>FULL COMBO is the highest lamp under LR2 and DX Mode rules.</li>
            <li>Under beatoraja rules, you can also earn PERFECT and MAX.</li>
            <li>Clearing with DEATH or DEATH corrected under LR2 rules earns CLEAR.</li>
            <li>Clearing with HAZARD under beatoraja rules earns FULL COMBO.</li>
            <li>
              With assists, LR2 caps the lamp at EASY CLEAR. beatoraja awards LIGHT ASSIST EASY or ASSIST EASY,
              depending on the option, and DX Mode awards ASSIST EASY. LR2 sets no cap if D-BATTLE, SP TO DP or EXTRA
              MODE is the only assist.
            </li>
            <li>
              ASSIST EASY clears recorded before LIGHT ASSIST EASY became a separate lamp still appear as ASSIST EASY.
            </li>
          </ul>
        </details>`,
    })}${Section({
      id: 'scores',
      t: t,
      children: html`<h3 class="text-foreground font-semibold">EX-Score</h3>
        <p>Each note adds points to your EX-Score based on its judgment.</p>
        <ul class="list-disc space-y-1 ps-5">
          <li><strong>PGREAT</strong> — 2 points</li>
          <li><strong>GREAT</strong> — 1 point</li>
          <li><strong>All other judgments</strong> — 0 points</li>
        </ul>
        <p>
          The maximum EX-Score is twice the note count. Rankings list higher EX-Scores first. Tied scores share a rank.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">Score percentage</h3>
        <p>Your score percentage shows how much of the maximum EX-Score you earned.</p>
        <p><strong>Score percentage = EX-Score ÷ maximum EX-Score × 100</strong></p>
        <p>
          For example, if you score 1612 points on a chart with 1250 notes, your score percentage is 1612 ÷ 2500 × 100 =
          64.48%.
        </p>
        <h3 class="text-foreground pt-2 font-semibold">DJ LEVEL</h3>
        <p>
          Your score percentage determines your DJ LEVEL, one of eight grades from AAA to F. In the example above,
          64.48% earns a B.
        </p>
        ${DjLevels('en')}`,
    })}${Section({
      id: 'judgments',
      t: t,
      children: Judgments('en'),
    })}${Section({
      id: 'rules',
      t: t,
      children: html`<p>
          Scoreboard scores each play under up to three rulesets — LR2, beatoraja and DX Mode. Differences in judgment
          windows, gauges and clear lamps can give the same play different results.
        </p>
        <p>
          Switch rulesets in the header to compare scores and rankings. On a phone, open the header menu to find the
          ruleset selector. Scoreboard remembers your choice.
        </p>
        ${UnscoredGauges('en')}
        ${Terms({
          rows: [
            [t.rules.name(RULESET_LABELS.lr2!), 'Uses LR2 rules. FULL COMBO is the highest clear lamp.'],
            [t.rules.name(RULESET_LABELS.beatoraja!), 'Uses beatoraja rules. PERFECT and MAX rank above FULL COMBO.'],
            [
              t.rules.name(RULESET_LABELS.dx!),
              'The judgment windows don’t change with the chart’s judgment rank. FULL COMBO is the highest clear lamp.',
            ],
            [Tag({ children: t.score.selected }), 'The ruleset used for the scores and rankings you’re viewing.'],
            [Tag({ children: t.score.playedWith }), 'The ruleset you used when you played.'],
          ],
        })}`,
    })}${Section({
      id: 'gauges',
      t: t,
      children: Gauges('en'),
    })}${Section({
      id: 'lane-options',
      t: t,
      children: LaneOptionsHelp('en'),
    })}${Section({
      id: 'long-notes',
      t: t,
      children: LongNotes('en'),
    })}${Section({
      id: 'filters',
      t: t,
      children: html`<p>
          On each chart’s leaderboard, you can show only personal bests or compare rankings among your rivals.
        </p>
        ${Terms({
          rows: [
            [t.filters.everyPlay, 'Show each play on its own row, including plays that didn’t set a personal best.'],
            [
              t.filters.assisted,
              'Show only plays that used assists such as auto-scratch or a wider judgment window. These plays are ranked separately from unassisted plays.',
            ],
            [t.filters.anonymous, 'Include plays by guest accounts in the rankings.'],
            [
              t.filters.rivals,
              'Show only players you’ve added as rivals and rank them against each other. Sign in to use this filter.',
            ],
            [t.filters.file, 'If a chart has multiple files, rank only plays from the file you select.'],
          ],
        })}`,
    })}${Section({
      id: 'verification',
      t: t,
      children: html`<p>Scoreboard recalculates your score from the key inputs recorded in your replay.</p>
        <p>
          It judges the same play under each of the three rulesets (LR2, beatoraja and DX Mode) that can score it and
          shows a separate result for each.
        </p>
        <p>The verification level shows how closely Scoreboard could check the replay against the chart.</p>
        ${Terms({
          rows: [
            ['L3', 'The chart in the replay matches the chart ID.'],
            ['L4', 'The chart you played matches a registered chart or one of its recorded branches.'],
            ['L5', 'The note layout, judge rank and TOTAL also match the chart you played.'],
          ],
        })}
        <details>
          <summary class="cursor-pointer text-foreground">How replay verification works</summary>
          <div class="mt-3 space-y-3">
            <p>Every saved play has passed checks L0 through L3.</p>
            ${Terms({
              rows: [
                ['L0', 'Scoreboard can read the replay and identify the device type for each key input.'],
                ['L1', 'Scoreboard recalculates the score from the recorded inputs.'],
                [
                  'L2',
                  'Scoreboard rejects AUTO plays, ranks assisted plays separately and excludes plays with tempo changes from rankings.',
                ],
              ],
            })}
            <p>
              At L4, Scoreboard compares the play fingerprint with the chart ID and the fingerprints of previously
              recorded branches. For charts with <code>#RANDOM</code>, it rejects plays that match none of the possible
              branches.
            </p>
            <p>
              At L5, Scoreboard rejects replays if the note layout, judge rank or TOTAL differs from the chart.
              Verification stops at L4 when this comparison is unavailable, for example if EXTRA NOTE or BATTLE creates
              a different chart or the chart contains a negative BPM or negative STOP.
            </p>
          </div>
        </details>
        <p class="text-xs leading-relaxed">Verification does not guarantee that a human played the chart.</p>`,
    })}${Section({
      id: 'visibility',
      t: t,
      children: html`<p>Public plays appear in the rankings, in ${t.latest.title} and on your player page.</p>
        <p>
          If a play is marked ${Tag({ children: t.visibility.notPublic })} or ${Tag({ children: t.visibility.hidden })},
          select “?” next to the label to find out why.
        </p>
        ${Terms({
          rows: [
            [
              'Unlisted charts',
              'A new chart becomes public once two players with non-guest accounts have played it. Until then, only you can see your plays in rankings and lists. Search engines won’t index them.',
            ],
            [
              'Guest accounts',
              html`<p>
                  To see guest plays, turn on “${t.filters.anonymous}” in the rankings or “${t.latest.includeGuests}” in
                  ${t.latest.title}.
                </p>
                <p class="mt-2">
                  Add a passkey or link your Google or Discord account to make your previous guest plays public.
                </p>`,
            ],
            [
              'Hidden plays',
              'Only you can view a play you hide. It no longer counts toward rankings, personal bests or statistics. The record stays saved, and you can make it visible again at any time from the play details page.',
            ],
            ['Assisted plays', 'Assisted plays are public but ranked separately from unassisted plays.'],
          ],
        })}`,
    })}`,
};

const ja: HelpContent = {
  title: 'ヘルプ',
  description: 'Be-Music Scoreboard の数字や記号の意味。',
  lead: html`<span
    >プレイ記録の見方や、クリアランプ、スコア、判定ルールなどについて解説します。<br />スコアの計算方法については「<a
      class=${PROSE_LINK ?? nothing}
      href="/about#scoring"
      >採点のしくみ</a
    >」をご覧ください。</span
  >`,
  contents: '目次',
  sections: {
    rows: 'プレイ記録の見方',
    lamps: 'クリアランプ',
    scores: 'EX スコア・達成率・DJ LEVEL',
    judgments: '判定とミス数（BP）',
    rules: '判定ルール',
    gauges: 'ゲージ',
    'lane-options': 'レーンオプション',
    'long-notes': 'ロングノーツ',
    filters: 'ランキングの絞り込み',
    verification: 'リプレイの検証',
    visibility: 'プレイ記録の公開範囲',
  },
  body: (t) =>
    html`${PlayExample(t)}${Section({
      id: 'lamps',
      t: t,
      children: html`<p>
          クリアランプは、使用したゲージやプレイ結果に応じて決まります。判定ルールによって、獲得できるランプやその条件が異なります。
        </p>
        ${LampTerms(t)}
        <details>
          <summary class="text-foreground cursor-pointer font-medium">判定ルールごとの違い</summary>
          <ul class="mt-2 list-disc space-y-1 ps-5">
            <li>LR2 と DX Mode では FULL COMBO が最上位のランプです。</li>
            <li>beatoraja では PERFECT と MAX も獲得できます。</li>
            <li>LR2 の DEATH・DEATH corrected でのクリアは CLEAR として扱われます。</li>
            <li>beatoraja の HAZARD でのクリアは FULL COMBO として扱われます。</li>
            <li>
              アシストを使ってクリアした場合、LR2 のランプは EASY CLEAR が上限です。beatoraja ではオプションに応じて
              LIGHT ASSIST EASY か ASSIST EASY、DX Mode では ASSIST EASY になります。LR2 の D-BATTLE・SP TO DP・EXTRA
              MODE だけを使った場合、LR2 での上限はありません。
            </li>
            <li>LIGHT ASSIST EASY が独立する前の ASSIST EASY でのクリアは、ASSIST EASY として表示されます。</li>
          </ul>
        </details>`,
    })}${Section({
      id: 'scores',
      t: t,
      children: html`<h3 class="text-foreground font-semibold">EX スコア</h3>
        <p>ノーツごとの判定に応じて加算されるスコアです。</p>
        <ul class="list-disc space-y-1 ps-5">
          <li><strong>PGREAT</strong> — 2点</li>
          <li><strong>GREAT</strong> — 1点</li>
          <li><strong>その他の判定</strong> — 0点</li>
        </ul>
        <p>満点はノーツ数の2倍です。ランキングは EX スコアの高い順に並び、同点の場合は同順位になります。</p>
        <h3 class="text-foreground pt-2 font-semibold">達成率</h3>
        <p>満点に対する EX スコアの割合をパーセントで表したものです。</p>
        <p><strong>達成率 ＝ EX スコア ÷ 満点 × 100</strong></p>
        <p>例えば、1250ノーツの譜面で1612点を獲得した場合、達成率は 1612 ÷ 2500 × 100 = 64.48% になります。</p>
        <h3 class="text-foreground pt-2 font-semibold">DJ LEVEL</h3>
        <p>達成率に応じて、AAA から F までの8段階で評価します。先ほどの例では、達成率が64.48%なので B になります。</p>
        ${DjLevels('ja')}`,
    })}${Section({
      id: 'judgments',
      t: t,
      children: Judgments('ja'),
    })}${Section({
      id: 'rules',
      t: t,
      children: html`<p>
          LR2・beatoraja・DX Mode
          のうち、プレイ時の設定に対応するルールで採点します。判定幅やゲージ、クリアランプの仕様が異なるため、同じプレイでも結果が変わることがあります。
        </p>
        <p>
          ヘッダーで判定ルールを切り替えると、スコアやランキングを比較できます。スマートフォンでは、ヘッダーのメニューから切り替えられます。選んだルールは次回も使われます。
        </p>
        ${UnscoredGauges('ja')}
        ${Terms({
          rows: [
            [
              t.rules.name(RULESET_LABELS.lr2!),
              'LR2 に準拠した判定ルールです。最上位のクリアランプは FULL COMBO です。',
            ],
            [
              t.rules.name(RULESET_LABELS.beatoraja!),
              'beatoraja に準拠した判定ルールです。FULL COMBO の上に PERFECT と MAX があります。',
            ],
            [
              t.rules.name(RULESET_LABELS.dx!),
              '判定幅が譜面の判定ランクで変わらない判定ルールです。最上位のクリアランプは FULL COMBO です。',
            ],
            [Tag({ children: t.score.selected }), '現在表示しているスコアやランキングに適用されている判定ルールです。'],
            [Tag({ children: t.score.playedWith }), '実際にプレイしたときに使用した判定ルールです。'],
          ],
        })}`,
    })}${Section({
      id: 'gauges',
      t: t,
      children: Gauges('ja'),
    })}${Section({
      id: 'lane-options',
      t: t,
      children: LaneOptionsHelp('ja'),
    })}${Section({
      id: 'long-notes',
      t: t,
      children: LongNotes('ja'),
    })}${Section({
      id: 'filters',
      t: t,
      children: html`<p>
          譜面ごとのランキングでは、自己ベストだけを表示したり、ライバル同士で順位を比較したりできます。
        </p>
        ${Terms({
          rows: [
            [t.filters.everyPlay, '自己ベストに限らず、すべてのプレイを1件ずつ表示します。'],
            [
              t.filters.assisted,
              'オートスクラッチや判定幅の拡大など、アシストを使ったプレイだけを表示します。アシストなしのプレイとは別に順位を付けます。',
            ],
            [t.filters.anonymous, 'ゲストアカウントのプレイもランキングに含めます。'],
            [t.filters.rivals, '登録したライバルだけを表示し、その中で順位を付けます。ログイン時に利用できます。'],
            [
              t.filters.file,
              '同じ譜面に複数のファイルがある場合、選んだファイルでのプレイだけをランキングに含めます。',
            ],
          ],
        })}`,
    })}${Section({
      id: 'verification',
      t: t,
      children: html`<p>Scoreboard では、リプレイに記録されたキー入力をもとに、スコアを再計算しています。</p>
        <p>同じプレイを LR2、beatoraja、DX Mode のうち、採点できる判定ルールで判定し、それぞれの結果を表示します。</p>
        <p>検証レベルは、リプレイと譜面の一致をどこまで確認できたかを表します。</p>
        ${Terms({
          rows: [
            ['L3', 'リプレイに含まれる譜面と譜面 ID の一致を確認しました。'],
            ['L4', 'プレイした譜面が、登録済みの譜面またはその分岐と一致することを確認しました。'],
            ['L5', 'ノーツの配置や判定ランク、TOTAL まで一致することを確認しました。'],
          ],
        })}
        <details>
          <summary class="cursor-pointer text-foreground">リプレイ検証の仕組み</summary>
          <div class="mt-3 space-y-3">
            <p>保存されたプレイはすべて、L0〜L3 の検証を通過しています。</p>
            ${Terms({
              rows: [
                ['L0', 'リプレイを読み込めることと、キー入力ごとに入力機器の種類が記録されていることを確認します。'],
                ['L1', '記録されたキー入力からスコアを再計算します。'],
                [
                  'L2',
                  'AUTO を使ったプレイは受け付けません。アシストを使ったプレイは別に順位を付け、テンポを変更したプレイはランキングの対象外とします。',
                ],
              ],
            })}
            <p>
              L4 では、プレイのフィンガープリントを譜面 ID や過去に記録された分岐のフィンガープリントと照合します。<code
                >#RANDOM</code
              >
              を含む譜面で、どの分岐にも一致しないプレイは受け付けません。
            </p>
            <p>
              L5 では、ノーツの配置、判定ランク、TOTAL のいずれかが譜面と異なるリプレイは受け付けません。EXTRA NOTE や
              BATTLE などで別の譜面を生成した場合や、譜面に負の BPM や負の STOP が含まれる場合は照合できないため、検証は
              L4 までです。
            </p>
          </div>
        </details>
        <p class="text-xs leading-relaxed">※ 検証レベルは、実際に人が演奏したことを保証するものではありません。</p>`,
    })}${Section({
      id: 'visibility',
      t: t,
      children: html`<p>公開されたプレイ記録は、ランキングや「${t.latest.title}」、プレイヤーページに表示されます。</p>
        <p>
          ${Tag({ children: t.visibility.notPublic })}または${Tag({ children: t.visibility.hidden })}と表示されている場合は、隣の「?」から理由を確認できます。
        </p>
        ${Terms({
          rows: [
            [
              '公開前の譜面',
              '新しい譜面は、ゲスト以外のプレイヤーが2人以上プレイすると公開されます。それまでは、ランキングやプレイ一覧に自分の記録だけが表示され、検索エンジンにも掲載されません。',
            ],
            [
              'ゲストアカウント',
              html`<p>
                  ゲストのプレイを表示するには、ランキングでは「${t.filters.anonymous}」、「${t.latest.title}」では「${t.latest.includeGuests}」をオンにします。
                </p>
                <p class="mt-2">
                  パスキーを追加するか、Google または Discord と連携すると、これまでのプレイ記録も公開されます。
                </p>`,
            ],
            [
              '非表示にしたプレイ',
              '非表示にしたプレイは自分だけが閲覧でき、ランキングや自己ベスト、集計の対象から外れます。記録は削除されず、プレイ詳細ページからいつでも表示に戻せます。',
            ],
            [
              'アシストを使ったプレイ',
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
