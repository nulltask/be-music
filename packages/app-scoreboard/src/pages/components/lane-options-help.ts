import { html } from '@be-music/service-web-theme/server';
import type { Locale } from '../i18n/index.ts';

type Entry = readonly [label: string, ja: string, en: string];

const common: Entry[] = [
  ['OFF', '元の譜面と同じ配置でプレイします。', 'Keeps the original layout.'],
  ['MIRROR', '鍵盤のレーンの並びを左右反転します。', 'Reverses the order of the key lanes.'],
  ['RANDOM', '譜面全体で一度だけレーンをランダムに入れ替えます。', 'Shuffles the lanes once for the whole chart.'],
  [
    'R-RANDOM',
    'レーンの並びをそのまま、または左右反転してから回転させます。',
    'Rotates the lane order, with or without reversing it first.',
  ],
  ['S-RANDOM', 'ノーツごとに配置をランダムに変更します。', 'Randomizes the placement of individual notes.'],
];

const doubles: Entry[] = [
  ['RANDOM', '左右ともに RANDOM', 'RANDOM on both sides'],
  ['MIRROR / RANDOM', '左側が MIRROR、右側が RANDOM', 'MIRROR on the left and RANDOM on the right'],
  ['MIRROR / RANDOM FLIP', '上記の設定に加えて左右を入れ替え', 'The same settings with the two sides swapped'],
];

const special: Entry[] = [
  ['SCATTER', '直前に使ったレーンを避けてノーツを振り分けます。', 'Avoids lanes used at the previous note time.'],
  ['LR2:CONVERGE', '指定した鍵盤にノーツを集めます。', 'Groups notes on the selected key when possible.'],
  [
    'BEATORAJA:CONVERGE',
    '9キー用。空いているレーンのうち、連打が最も長く続いているレーンを優先します。',
    'On 9-key charts, favors the available lane with the longest run of repeated notes.',
  ],
  [
    'SPIRAL',
    'レーンを順に回転させます。ロングノーツを押している間は回転が止まります。',
    'Rotates the lanes one step at a time, pausing during long notes.',
  ],
  [
    'H-RANDOM',
    '設定した BPM に応じて、同じ鍵盤の短い間隔での連打を避けます。',
    'Uses the BPM threshold to avoid rapid repeats on the same key.',
  ],
  [
    'ALL-SCR',
    'スクラッチが空いていれば、同じタイミングのノーツから1つを移します。',
    'Moves one note at each note time to an available scratch lane.',
  ],
  [
    'RANDOM-EX / S-RANDOM-EX',
    'スクラッチを含めて RANDOM または S-RANDOM を適用します。',
    'Includes the scratch lane in RANDOM or S-RANDOM.',
  ],
  [
    'RANDOM_PLAYABLE / S_RANDOM_PLAYABLE',
    '9キー用。押しにくい同時押しを避けるように配置します。',
    'On 9-key charts, avoids difficult chord shapes.',
  ],
  [
    'S-RANDOM-CORRECTED / SCATTER-CORRECTED',
    'LR2 の9キー用の修正版です。9つの鍵盤の範囲内にノーツを配置します。',
    'These LR2 variants keep notes within the nine playable lanes on 9-key charts.',
  ],
  [
    'CONVERGE-CORRECTED',
    'LR2 の修正版です。2P 側でも指定した鍵盤に集め、9キーでは9つの鍵盤内に配置します。',
    'This LR2 variant targets the selected key on the 2P side too and respects the nine lanes on 9-key charts.',
  ],
  [
    'SYNCHRONIZE-RANDOM / SYMMETRY-RANDOM',
    '左右に同じ譜面を配置するバトルプレイ用です。1P 側の配置を2P 側にそのまま、または左右反転して適用します。',
    'In battle play with a duplicated chart, the 2P side copies or mirrors the shuffled 1P layout, respectively.',
  ],
];

function optionTable(entries: Entry[], heading: string, meaning: string, locale: Locale) {
  return html`<table class="w-full table-fixed text-sm">
    <thead>
      <tr class="border-b">
        <th scope="col" class="w-2/5 py-2 pe-3 text-start">${heading}</th>
        <th scope="col" class="py-2 text-start">${meaning}</th>
      </tr>
    </thead>
    <tbody class="divide-y">
      ${entries.map(
        ([label, ja, en]) =>
          html`<tr class="align-top">
            <th scope="row" class="text-foreground py-2 pe-3 text-start font-medium [overflow-wrap:anywhere]">
              ${label}
            </th>
            <td class="py-2">${locale === 'ja' ? ja : en}</td>
          </tr>`,
      )}
    </tbody>
  </table>`;
}

export function LaneOptionsHelp(locale: Locale) {
  const ja = locale === 'ja';
  const option = ja ? 'オプション' : 'Option';
  const description = ja ? '説明' : 'Description';
  return html`<p>
      ${ja ? 'ノーツの配置を変更する設定です。プレイ記録では、プレイ時に使用したレーンオプションを確認できます。' : 'Lane options change how notes are arranged. Each play record shows the option used during play.'}
    </p>
    ${optionTable(common, option, description, locale)}
    <p class="text-xs leading-relaxed">
      ${ja ? '※ OFF の場合、プレイ記録の一覧ではレーンオプションの表示を省略します。' : 'The play list omits the lane option when it is OFF.'}
    </p>
    <h3 class="text-foreground pt-2 font-semibold">${ja ? 'ダブルプレイの表示' : 'Double play'}</h3>
    <p>
      ${ja ? '左右が同じ設定なら1つだけ、異なる場合は左側と右側の設定を「/」で区切って表示します。左右のプレイ領域を入れ替えた場合は、末尾に FLIP が付きます。' : 'Matching options appear once. If they differ, a slash separates the left and right options. FLIP at the end means the sides were swapped.'}
    </p>
    ${optionTable(doubles, ja ? '表示例' : 'Example', ja ? '設定' : 'Settings', locale)}
    <details>
      <summary class="text-foreground cursor-pointer font-medium">
        ${ja ? '特殊なレーンオプション' : 'Special lane options'}
      </summary>
      <p class="mt-2">
        ${ja ? '使用できるオプションは譜面やプレイモードによって異なります。LR2: や BEATORAJA: は、配置方法の基準を表します。' : 'Available options depend on the chart and play mode. Prefixes such as LR2: and BEATORAJA: identify the source of the arrangement rules.'}
      </p>
      ${optionTable(special, option, description, locale)}
    </details>`;
}
