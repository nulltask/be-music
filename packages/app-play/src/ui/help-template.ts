import { playerFooter } from './shell-footer.ts';
import { localized } from './localized.ts';
import { html } from 'lit';
import { PUBLIC_BETA_DELETION, PUBLIC_BETA_LABEL } from '@be-music/service-web-theme';
import { HELP_SEARCH_EXAMPLES } from './help-search-examples.ts';

export const PLAYER_HELP_TEMPLATE = html`
  <dialog
    class="dialog help-dialog"
    id="help-modal"
    aria-labelledby="help-modal-title"
    aria-describedby="help-modal-description"
  >
    <div>
      <header>
        <h2 class="flex items-center gap-2" id="help-modal-title">
          <span>Be-Music Play</span><span class="badge" data-variant="outline">Beta</span>
        </h2>
        <div class="help-heading-row">
          <p id="help-modal-description">${localized('helpAbout')}</p>
          <div class="button-group help-lang-switch" role="group" aria-label=${localized('language')}>
            <button
              class="btn help-lang-toggle"
              data-size="sm"
              data-variant="secondary"
              type="button"
              data-lang="en"
              aria-pressed="true"
            >
              English
            </button>
            <button
              class="btn help-lang-toggle"
              data-size="sm"
              data-variant="outline"
              type="button"
              data-lang="ja"
              aria-pressed="false"
            >
              日本語
            </button>
          </div>
        </div>
      </header>
      <section class="tabs help-tabs">
        <nav role="tablist" aria-orientation="horizontal">
          <button
            type="button"
            role="tab"
            id="help-tab-usage"
            aria-controls="help-pane-usage"
            aria-selected="true"
            tabindex="0"
            data-pane="usage"
          >
            ${localized('usage')}
          </button>
          <button
            type="button"
            role="tab"
            id="help-tab-keyboard"
            aria-controls="help-pane-keyboard"
            aria-selected="false"
            tabindex="-1"
            data-pane="keyboard"
          >
            ${localized('keyboard')}
          </button>
          <button
            type="button"
            role="tab"
            id="help-tab-oss"
            aria-controls="help-pane-oss"
            aria-selected="false"
            tabindex="-1"
            data-pane="oss"
          >
            ${localized('acknowledgements')}
          </button>
        </nav>
        <div role="tabpanel" id="help-pane-usage" aria-labelledby="help-tab-usage" tabindex="-1" aria-selected="true">
          <div class="help-lang is-active" data-lang="en">
            <section class="help-about">
              <p class="help-about-summary">Be-Music Play is a BMS player that runs in your browser.</p>
              <p>
                Drop a folder or ZIP file containing BMS or bmson charts onto the page to start playing. You can also
                play tracks published on Be-Music Registry.
              </p>
              <p>You can play without installing an app or creating an account.</p>
            </section>
            <h3 class="help-section-title">Loading charts</h3>
            <ul class="help-list">
              <li>
                Drop a folder or ZIP file containing BMS or bmson charts anywhere on the page to add them to your
                library.
              </li>
              <li>
                You can also choose <strong>Open folder</strong> or <strong>Open ZIP</strong> on the start screen.
              </li>
              <li>Loading more tracks keeps your existing tracks and skin.</li>
              <li>In supported browsers, manage folders under <strong>Options → Library → Local folders</strong>.</li>
            </ul>

            <h3 class="help-section-title">Playing tracks from Registry</h3>
            <ul class="help-list">
              <li>Open <strong>Registry</strong> at the bottom of this dialog and find a track.</li>
              <li>
                On the track page, choose <strong>Open in Be-Music Play</strong>. To open a specific chart, choose
                <strong>Play</strong> next to it.
              </li>
              <li>On the chart select screen, select a chart and press <kbd class="kbd">Enter</kbd> to play.</li>
              <li>Playing a track does not add it to your library. Add it in Registry to find it again next time.</li>
            </ul>

            <h3 class="help-section-title">Chart select</h3>
            <table class="help-shortcuts">
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row"><kbd class="kbd">↑</kbd> / <kbd class="kbd">↓</kbd></th>
                  <td>Move the cursor</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">Enter</kbd></th>
                  <td>Open a folder or play a chart</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">Esc</kbd> / <kbd class="kbd">Backspace</kbd></th>
                  <td>Go back</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">/</kbd> / <kbd class="kbd">0</kbd></th>
                  <td>Search charts</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">2</kbd></th>
                  <td>Change the sort order</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">F9</kbd></th>
                  <td>Toggle favorite for a chart or fixed course (built-in skins)</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">F10</kbd></th>
                  <td>Switch between tracks and courses (built-in skins)</td>
                </tr>
              </tbody>
            </table>
            <ul class="help-list">
              <li>
                You can also click a chart or the PLAY button to start. At the top level, Esc asks whether to return to
                the start screen.
              </li>
              <li>
                With built-in and LR2 skins, tap Q (START), Space or Tab to open PLAY OPTION. Hold the key to show the
                panel only while pressed.
              </li>
              <li>
                See Controls for gamepad buttons. Change shortcuts under <strong>Options → Keys → Screens</strong>.
              </li>
            </ul>
            <h3 class="help-section-title">Searching charts</h3>
            <ul class="help-list">
              <li>
                Press / or 0 and type part of a title, subtitle, artist, sub-artist, genre or file name. Press Esc to
                clear the search.
              </li>
              <li>
                Search covers all charts at the top level and only the current folder inside a folder. MODE and
                difficulty filters still apply.
              </li>
              <li>Start with <code>?</code> to filter by level, BPM or other properties.</li>
              ${HELP_SEARCH_EXAMPLES.slice(0, 4).map((example) => html`<li><code>${example.query}</code> — ${example.en}</li>`)}
            </ul>
            <details class="help-details">
              <summary>More examples and filter syntax</summary>
              <ul class="help-list">
                ${HELP_SEARCH_EXAMPLES.slice(4).map((example) => html`<li><code>${example.query}</code> — ${example.en}</li>`)}
                <li>
                  Plain text is looked for as typed first. When nothing has all of it in one place, charts that hold
                  every word are listed. Quotes and OR are ordinary text. Letter case is ignored. Character width and
                  hiragana versus katakana matter.
                </li>
                <li>
                  Text that starts with <code>?</code> is a chart filter, written like an SQL <code>WHERE</code> clause
                  (beatoraja's random-course filters): <code>=</code> <code>!=</code> <code>&lt;</code>
                  <code>&lt;=</code> <code>&gt;</code> <code>&gt;=</code>, <code>BETWEEN … AND …</code>,
                  <code>IN (…)</code>, <code>LIKE</code> (<code>%</code> any text, <code>_</code> one character, case
                  ignored for A–Z), <code>IS NULL</code>, <code>AND</code> <code>OR</code> <code>NOT</code> and
                  parentheses, then an optional <code>ORDER BY … DESC</code> and <code>LIMIT n</code> (which replace the
                  sort). Put text in single quotes; <code>=</code> on text is exact and case-sensitive. Keywords may be
                  lower case. A filter that does not parse shows why under the search box and filters nothing.
                </li>
                <li>
                  Columns: <code>title</code> <code>subtitle</code> <code>artist</code> <code>subartist</code>
                  <code>genre</code> <code>path</code>, <code>level</code>, <code>difficulty</code> (1 BEGINNER … 5
                  INSANE), <code>song.mode</code> (keys: 5, 7, 9, 10, 14; 25 for 24 keys), <code>song.notes</code>,
                  <code>minbpm</code> / <code>maxbpm</code>, <code>length</code> (ms), <code>judge</code> (#RANK); your
                  best record <code>score.clear</code> (1 FAILED, 3 ASSIST EASY, 4 EASY, 5 NORMAL, 6 HARD, 7 EX HARD, 8
                  FULL COMBO; NULL when never played), <code>score.exscore</code>, <code>score.minbp</code>,
                  <code>playcount</code>; and <code>information.total</code>, <code>density</code>,
                  <code>mainbpm</code>. Write <code>song.mode</code> and <code>song.notes</code> in full. MD5 / SHA-256
                  cannot be searched.
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">Gameplay (default keys)</h3>
            <div class="help-keymap">
              <div class="help-keymap-row">
                <span class="help-keymap-side">1P</span>
                <span class="help-keymap-keys">
                  <kbd class="kbd">Shift</kbd>
                  <span class="help-keymap-sep">·</span>
                  <kbd class="kbd">Z</kbd> <kbd class="kbd">S</kbd> <kbd class="kbd">X</kbd> <kbd class="kbd">D</kbd>
                  <kbd class="kbd">C</kbd> <kbd class="kbd">F</kbd> <kbd class="kbd">V</kbd>
                </span>
              </div>
              <div class="help-keymap-row">
                <span class="help-keymap-side">2P</span>
                <span class="help-keymap-keys">
                  <kbd class="kbd">Shift</kbd> <span class="help-keymap-sep">·</span> <kbd class="kbd">B</kbd>
                  <kbd class="kbd">H</kbd> <kbd class="kbd">N</kbd> <kbd class="kbd">J</kbd> <kbd class="kbd">M</kbd>
                  <kbd class="kbd">K</kbd> <kbd class="kbd">,</kbd>
                </span>
              </div>
              <div class="help-keymap-note">
                Left Shift (Left Ctrl, Space) = 1P scratch · Right Shift (Right Ctrl) = 2P scratch · START / SELECT = Q
                / W (2P: O / P) · 9-button (PMS) charts use Z S X D C F V G B.
              </div>
            </div>
            <ul class="help-list">
              <li><kbd class="kbd">Pause</kbd> or <kbd class="kbd">Tab</kbd> pauses / resumes.</li>
              <li><kbd class="kbd">F5</kbd> restarts the current chart.</li>
              <li><kbd class="kbd">Esc</kbd> exits to the result screen (or back to chart select).</li>
              <li>
                Hold <kbd class="kbd">Backspace</kbd> for 0.5 s to quit the play the same way (works in fullscreen on
                every browser).
              </li>
              <li>In AUTO play, <kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> seek 5 s back / forward.</li>
            </ul>
            <details class="help-details">
              <summary>Hi-speed and lane covers</summary>
              <ul class="help-list">
                <li>
                  <kbd class="kbd">↑</kbd> / <kbd class="kbd">↓</kbd> adjusts hi-speed; hold to keep adjusting. On
                  beatoraja skins they move the lane cover instead, and on the others <kbd class="kbd">←</kbd> /
                  <kbd class="kbd">→</kbd> do (outside AUTO play).
                </li>
                <li>
                  START (<kbd class="kbd">Q</kbd>) + a key steps the hi-speed (odd keys down, even keys up; on LR2 skins
                  SELECT does too, and keys 6 / 7 move the lane cover while it shows); START + the turntable moves the
                  cover on beatoraja skins, and SELECT + a key changes the visible time (green number) by 1 ms. START
                  twice switches the lane cover. START + SELECT held for a second quits, and after the last note either
                  one ends the play.
                </li>
                <li>
                  Lane covers (Plain, Native, Synesthesia and beatoraja skins): <kbd class="kbd">PageUp</kbd> /
                  <kbd class="kbd">PageDown</kbd> move SUDDEN+, <kbd class="kbd">Home</kbd> /
                  <kbd class="kbd">End</kbd> the LIFT, <kbd class="kbd">H</kbd> switches HIDDEN+ and
                  <kbd class="kbd">J</kbd> / <kbd class="kbd">K</kbd> move it; hold <kbd class="kbd">Shift</kbd> for
                  larger steps. A key that a lane of the chart uses stays a lane key. Hold an adjustment key to keep
                  moving; H toggles once per press. With FLOATING HI-SPEED, PageUp / PageDown fine-adjust hi-speed when
                  SUDDEN+ and LIFT are both off.
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>Full screen, screenshots and frame rate</summary>
              <ul class="help-list">
                <li>
                  On every screen, <kbd class="kbd">F4</kbd> switches full screen and <kbd class="kbd">F6</kbd> takes a
                  screenshot; <kbd class="kbd">F7</kbd> (<kbd class="kbd">F1</kbd> on beatoraja skins) shows the frame
                  rate.
                </li>
                <li>
                  Double-click the playfield to enter or leave fullscreen. <kbd class="kbd">Esc</kbd> leaves fullscreen
                  first, then repeats the usual scene action. On Chrome / Edge, <kbd class="kbd">Esc</kbd> keeps its
                  usual scene action in fullscreen; hold <kbd class="kbd">Esc</kbd> to leave fullscreen.
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">Result</h3>
            <ul class="help-list">
              <li>Press Enter, Space or Esc to return to chart select.</li>
              <li>Press R to retry the chart with the same options. You can also hold Esc for half a second.</li>
            </ul>
            <details class="help-details">
              <summary>Retry with lane keys</summary>
              <ul class="help-list">
                <li>
                  LR2 skins: press any lane key to return. Hold a white and a black key together as you leave to retry.
                </li>
                <li>beatoraja skins: press keys 1–4 to return. Hold key 5 or 7 as you leave to retry.</li>
              </ul>
            </details>
            <h3 class="help-section-title">Courses</h3>
            <ul class="help-list">
              <li>Choose <strong>NEW COURSE</strong> in MY COURSES, MY DAN or MY NONSTOP to create a course.</li>
              <li>Rename, delete or export courses under <strong>Options → Course → My courses…</strong>.</li>
              <li>In course confirmation and retry dialogs, press 1P lane key 1 to confirm or 2 to go back.</li>
            </ul>
            <details class="help-details">
              <summary>Supported course files</summary>
              <ul class="help-list">
                <li>
                  Course files in a dropped folder appear as course folders. Supported formats include LR2
                  <code>.lr2crs</code>, beatoraja course <code>.json</code> and Nanasi Groove 2 <code>.n2x</code> chart
                  lists.
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">Replays</h3>
            <ul class="help-list">
              <li>
                Drop a replay file on the page or select it with <strong>Open ZIP</strong> on the start screen. Use
                <code>*.bmplay.json</code> for a chart or <code>*.bmcourse.json</code> for a course.
              </li>
            </ul>
            <h3 class="help-section-title">Loading from a URL</h3>
            <ul class="help-list">
              <li>
                Append <code>?music=https://…/song.zip</code> to the Be-Music Play URL to load charts or
                <code>?skin=https://…/theme.zip</code> to apply a skin. Combine both parameters with <code>&amp;</code>.
              </li>
              <li>Archives from other origins must use HTTPS. Be-Music Play fetches them through its proxy.</li>
            </ul>
            <h3 class="help-section-title">Skins</h3>
            <ul class="help-list">
              <li>Choose Synesthesia, Plain or Native under Options → Skin → Built-in skin.</li>
              <li>
                You can also use Lunatic Rave 2 skins (<code>.lr2skin</code>) and beatoraja skins (<code>.json</code> or
                <code>.luaskin</code>).
              </li>
              <li>
                Drop an <code>LR2files</code> folder, or a beatoraja <code>skin/</code> folder (or their contents), to
                apply a skin theme.
              </li>
            </ul>
            <details class="help-details">
              <summary>Tested skins</summary>
              <ul class="help-list">
                <li>
                  We tested the default Lunatic Rave 2 and beatoraja (skin/default) skins, ModernChic and GdbG Original
                  Skin. Other skins may have overlapping or misaligned elements or missing animations.
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>Built-in and LR2 chart select controls</summary>
              <ul class="help-list">
                <li>
                  White keys play and black keys go back. Press key 6 for AUTO or hold it for two seconds to play a
                  saved replay. Hold key 4 for Scoreboard rankings.
                </li>
                <li>Press → to open a folder. On a chart, press SELECT, 1 or → to cycle through difficulties.</li>
                <li>
                  F1 opens Help. Hold F3 and press the arrow keys to edit difficulty and level. F8 reloads dropped
                  folders.
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>beatoraja chart select controls</summary>
              <ul class="help-list">
                <li>
                  Key 1 plays, key 5 starts AUTO and key 2 or 4 closes the folder. START, SELECT and 5 open option
                  panels 1–3 respectively.
                </li>
                <li>
                  Navigate with PageUp, PageDown, Home and End. R selects a random chart. F10 plays the folder in AUTO.
                </li>
                <li>
                  F2 reloads dropped folders. Press 8 for the chart folder or 9 for its text file. Ctrl+F3 copies the
                  MD5 hash and Ctrl+Shift+F3 copies the SHA-256 hash.
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>Skin controls during play</summary>
              <ul class="help-list">
                <li>
                  LR2 skins: hold <kbd class="kbd">1</kbd> / <kbd class="kbd">2</kbd> with an arrow to move / scale the
                  play skin, or <kbd class="kbd">6</kbd> / <kbd class="kbd">7</kbd> to raise the 1P / 2P lanes.
                  beatoraja skins: in AUTO play, hold <kbd class="kbd">1</kbd>–<kbd class="kbd">4</kbd> to play slower
                  or faster.
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">Scoreboard</h3>
            <ul class="help-list">
              <li>
                Your personal bests are saved in this browser. Submissions are off by default. To share scores, enable
                <strong>Submit to Scoreboard</strong> under Options → Scoreboard.
              </li>
              <li>
                The player sends replays and judging data generated from the chart. For charts new to Scoreboard, it
                also sends data such as the note layout.
              </li>
              <li>
                Your browser processes chart files, audio and BGA locally. The player does not send the original files
                to Scoreboard.
              </li>
              <li>Because Scoreboard is a ${PUBLIC_BETA_LABEL.en}, ${PUBLIC_BETA_DELETION.en}</li>
            </ul>
            <h3 class="help-section-title">Author and source code</h3>
            <section class="help-about">
              <ul class="help-about-meta">
                <li>
                  <span class="help-about-key">Author</span>
                  <a href="https://nulltask.dev" target="_blank" rel="noopener noreferrer">nulltask · nulltask.dev</a>
                </li>
                <li>
                  <span class="help-about-key">Source</span>
                  <a href="https://github.com/nulltask/be-music" target="_blank" rel="noopener noreferrer">
                    github.com/nulltask/be-music
                  </a>
                </li>
              </ul>
              <ul class="help-about-notes">
                <li>Some features are still in development.</li>
                <li>Use at your own risk. No warranty is provided.</li>
              </ul>
            </section>
          </div>
          <div class="help-lang" data-lang="ja" hidden>
            <section class="help-about">
              <p class="help-about-summary">Be-Music Play は、ブラウザで遊べる BMS プレイヤーです。</p>
              <p>
                BMS・bmson の譜面が入ったフォルダや ZIP ファイルをドロップすると、すぐにプレイできます。Be-Music
                Registry で公開されている楽曲もプレイできます。
              </p>
              <p>アプリのインストールやアカウント登録は不要です。</p>
            </section>
            <h3 class="help-section-title">譜面の読み込み</h3>
            <ul class="help-list">
              <li>
                BMS・bmson の譜面が入ったフォルダや ZIP ファイルをページにドロップすると、ライブラリに追加されます。
              </li>
              <li>開始画面の「<strong>フォルダを開く</strong>」「<strong>ZIP を開く</strong>」からも読み込めます。</li>
              <li>楽曲を追加しても、読み込み済みの楽曲や現在のスキンはそのままです。</li>
              <li>
                対応ブラウザでは「<strong>オプション → ライブラリ → ローカルフォルダ</strong
                >」で読み込むフォルダを管理できます。
              </li>
            </ul>

            <h3 class="help-section-title">Registry からプレイする</h3>
            <ul class="help-list">
              <li>このヘルプの下部にある「<strong>Registry</strong>」を開き、遊びたい楽曲を探します。</li>
              <li>
                楽曲ページで「<strong>Be-Music Play で遊ぶ</strong
                >」を選びます。譜面を指定するには、譜面の横にある「<strong>遊ぶ</strong>」を選びます。
              </li>
              <li>選曲画面で譜面を選び、<kbd class="kbd">Enter</kbd> を押すとプレイが始まります。</li>
              <li>
                プレイした楽曲は自動ではライブラリに追加されません。次回も選曲画面から遊びたい場合は、Registry
                でライブラリに追加してください。
              </li>
            </ul>

            <h3 class="help-section-title">選曲画面</h3>
            <table class="help-shortcuts">
              <thead>
                <tr>
                  <th scope="col">キー</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row"><kbd class="kbd">↑</kbd> / <kbd class="kbd">↓</kbd></th>
                  <td>カーソルを移動</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">Enter</kbd></th>
                  <td>フォルダを開く・プレイを開始</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">Esc</kbd> / <kbd class="kbd">Backspace</kbd></th>
                  <td>前の画面に戻る</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">/</kbd> / <kbd class="kbd">0</kbd></th>
                  <td>譜面を検索</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">2</kbd></th>
                  <td>並び順を変更</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">F9</kbd></th>
                  <td>譜面や固定コースをお気に入りに登録・解除（内蔵スキン）</td>
                </tr>
                <tr>
                  <th scope="row"><kbd class="kbd">F10</kbd></th>
                  <td>楽曲とコースを切り替え（内蔵スキン）</td>
                </tr>
              </tbody>
            </table>
            <ul class="help-list">
              <li>
                譜面や PLAY ボタンをクリックしてもプレイできます。最上位で Esc
                を押すと、開始画面に戻るかどうかを確認します。
              </li>
              <li>
                内蔵スキンと LR2 スキンでは、Q（START）・Space・Tab で PLAY OPTION
                を開けます。長押しすると、押している間だけ表示されます。
              </li>
              <li>
                コントローラーの操作は「操作一覧」で確認できます。キーの割り当ては「<strong
                  >オプション → キー → 画面の操作</strong
                >」で変更できます。
              </li>
            </ul>
            <h3 class="help-section-title">譜面の検索</h3>
            <ul class="help-list">
              <li>
                / または 0
                を押して、タイトル、サブタイトル、アーティスト、サブアーティスト、ジャンル、ファイル名の一部を入力します。Esc
                で検索条件をクリアできます。
              </li>
              <li>
                最上位ではすべての譜面を、フォルダ内ではそのフォルダの譜面だけを検索します。検索中も MODE
                や難易度で絞り込めます。
              </li>
              <li>レベルや BPM などを指定して絞り込むには、先頭に <code>?</code> を付けます。</li>
              ${HELP_SEARCH_EXAMPLES.slice(0, 4).map((example) => html`<li><code>${example.query}</code> — ${example.ja}</li>`)}
            </ul>
            <details class="help-details">
              <summary>その他の検索例とフィルターの書き方</summary>
              <ul class="help-list">
                ${HELP_SEARCH_EXAMPLES.slice(4).map((example) => html`<li><code>${example.query}</code> — ${example.ja}</li>`)}
                <li>
                  通常の検索では、まず入力どおりの文字列を探します。見つからなければ、空白で区切ったすべての語を含むものを並べます。引用符や
                  OR
                  は通常の文字として扱います。大文字と小文字は区別しませんが、全角と半角、ひらがなとカタカナは区別します。
                </li>
                <li>
                  <code>?</code> で始めると譜面フィルターになり、SQL の <code>WHERE</code> 句 (beatoraja
                  のランダムコースのフィルター) の形で書きます。<code>=</code> <code>!=</code> <code>&lt;</code>
                  <code>&lt;=</code> <code>&gt;</code> <code>&gt;=</code>、<code>BETWEEN … AND …</code>、
                  <code>IN (…)</code>、<code>LIKE</code> (<code>%</code> は任意の文字列、<code>_</code> は 1 文字。A〜Z
                  の大文字と小文字は区別しません)、<code>IS NULL</code>、<code>AND</code> <code>OR</code>
                  <code>NOT</code> と括弧、続けて <code>ORDER BY … DESC</code> と <code>LIMIT n</code> を書けます
                  (ソートの代わりになります)。文字列は単一引用符で囲みます。文字列の <code>=</code>
                  は完全一致で、大文字と小文字を区別します。キーワードは小文字でもかまいません。解析できない式は、検索欄の下に理由を出し、何も絞り込みません。
                </li>
                <li>
                  列: <code>title</code> <code>subtitle</code> <code>artist</code> <code>subartist</code>
                  <code>genre</code> <code>path</code>、<code>level</code>、<code>difficulty</code> (1 BEGINNER 〜 5
                  INSANE)、<code>song.mode</code> (鍵盤数: 5・7・9・10・14、24 鍵は 25)、<code>song.notes</code>、
                  <code>minbpm</code> / <code>maxbpm</code>、<code>length</code> (ミリ秒)、<code>judge</code>
                  (#RANK)。自己ベストの <code>score.clear</code> (1 FAILED、3 ASSIST EASY、4 EASY、5 NORMAL、6 HARD、7
                  EX HARD、8 FULL COMBO。未プレイは
                  NULL)、<code>score.exscore</code>、<code>score.minbp</code>、<code>playcount</code>。
                  <code>information.total</code>・<code>density</code>・<code>mainbpm</code>。<code>song.mode</code> と
                  <code>song.notes</code> は省略せずに書きます。MD5 / SHA-256 では検索できません。
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">ゲームプレイ (デフォルトキー)</h3>
            <div class="help-keymap">
              <div class="help-keymap-row">
                <span class="help-keymap-side">1P</span>
                <span class="help-keymap-keys">
                  <kbd class="kbd">Shift</kbd>
                  <span class="help-keymap-sep">·</span>
                  <kbd class="kbd">Z</kbd> <kbd class="kbd">S</kbd> <kbd class="kbd">X</kbd> <kbd class="kbd">D</kbd>
                  <kbd class="kbd">C</kbd> <kbd class="kbd">F</kbd> <kbd class="kbd">V</kbd>
                </span>
              </div>
              <div class="help-keymap-row">
                <span class="help-keymap-side">2P</span>
                <span class="help-keymap-keys">
                  <kbd class="kbd">Shift</kbd> <span class="help-keymap-sep">·</span> <kbd class="kbd">B</kbd>
                  <kbd class="kbd">H</kbd> <kbd class="kbd">N</kbd> <kbd class="kbd">J</kbd> <kbd class="kbd">M</kbd>
                  <kbd class="kbd">K</kbd> <kbd class="kbd">,</kbd>
                </span>
              </div>
              <div class="help-keymap-note">
                左 Shift (左 Ctrl、Space) = 1P スクラッチ · 右 Shift (右 Ctrl) = 2P スクラッチ · START / SELECT = Q / W
                (2P は O / P) · 9 ボタン (PMS) の譜面は Z S X D C F V G B。
              </div>
            </div>
            <ul class="help-list">
              <li><kbd class="kbd">Pause</kbd> か <kbd class="kbd">Tab</kbd> でポーズ / 再開。</li>
              <li><kbd class="kbd">F5</kbd> で現在の譜面をリスタート。</li>
              <li><kbd class="kbd">Esc</kbd> でリザルト画面 (または選曲画面) へ戻ります。</li>
              <li>
                <kbd class="kbd">Backspace</kbd> を 0.5 秒長押しでも同じようにプレイを中断します
                (どのブラウザでもフルスクリーン中に使えます)。
              </li>
              <li>
                AUTO プレイでは <kbd class="kbd">←</kbd> / <kbd class="kbd">→</kbd> で 5 秒戻る / 進むことができます。
              </li>
            </ul>
            <details class="help-details">
              <summary>ハイスピードとレーンカバー</summary>
              <ul class="help-list">
                <li>
                  <kbd class="kbd">↑</kbd> /
                  <kbd class="kbd">↓</kbd> でハイスピード調整。長押しで連続調整できます。beatoraja
                  スキンでは代わりにレーンカバーを動かし、それ以外のスキンでは <kbd class="kbd">←</kbd> /
                  <kbd class="kbd">→</kbd>
                  でレーンカバーを動かします (AUTO プレイ以外)。
                </li>
                <li>
                  START (<kbd class="kbd">Q</kbd>) + 鍵盤でハイスピード調整 (奇数鍵で下げ、偶数鍵で上げ。LR2 スキンでは
                  SELECT でも同じで、レーンカバー表示中は鍵盤 6 / 7 でカバーを動かします)。beatoraja スキンでは START +
                  スクラッチでカバーを動かし、SELECT + 鍵盤で表示時間 (緑数字) を 1 ms ずつ変えます。START 2
                  回押しでレーンカバーの ON / OFF。START + SELECT を 1
                  秒押し続けると中断し、最後のノーツの後はどちらか一方だけでプレイを終えます。
                </li>
                <li>
                  レーンカバー (Plain / Native / Synesthesia と beatoraja スキン): <kbd class="kbd">PageUp</kbd> /
                  <kbd class="kbd">PageDown</kbd> で SUDDEN+、<kbd class="kbd">Home</kbd> /
                  <kbd class="kbd">End</kbd> で LIFT を動かし、<kbd class="kbd">H</kbd> で HIDDEN+ を切り替え、<kbd
                    class="kbd"
                    >J</kbd
                  >
                  / <kbd class="kbd">K</kbd> で動かします。<kbd class="kbd">Shift</kbd>
                  を押しながらだと大きく動きます。譜面のレーンに使われているキーはレーンの入力になります。
                  調整キーは長押しで連続して動きます。H は押すたびに 1 回だけ切り替わります。FLOATING HI-SPEED
                  では、SUDDEN+ と LIFT が両方 OFF のとき、PageUp / PageDown でハイスピードを微調整します。
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>フルスクリーン・スクリーンショット・フレームレート</summary>
              <ul class="help-list">
                <li>
                  どの画面でも <kbd class="kbd">F4</kbd> でフルスクリーンを切り替え、<kbd class="kbd">F6</kbd>
                  でスクリーンショットを撮り、<kbd>F7</kbd> (beatoraja スキンでは <kbd class="kbd">F1</kbd>)
                  でフレームレートを表示します。
                </li>
                <li>
                  プレイフィールドをダブルクリックするとフルスクリーンに入り / 解除します。<kbd class="kbd">Esc</kbd>
                  は先にフルスクリーンを解除し、もう一度押すと通常のシーン操作になります。Chrome / Edge
                  ではフルスクリーン中も <kbd class="kbd">Esc</kbd> は通常のシーン操作のままで、<kbd class="kbd"
                    >Esc</kbd
                  >
                  長押しでフルスクリーンを解除します。
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">リザルト</h3>
            <ul class="help-list">
              <li>Enter・Space・Esc で選曲画面に戻ります。</li>
              <li>R で同じオプションのまま再挑戦できます。Esc を 0.5 秒長押ししても再挑戦できます。</li>
            </ul>
            <details class="help-details">
              <summary>鍵盤での操作</summary>
              <ul class="help-list">
                <li>
                  LR2
                  スキンでは、どの鍵盤でも選曲画面に戻れます。画面を離れるときに白鍵と黒鍵を同時に押していると再挑戦できます。
                </li>
                <li>
                  beatoraja スキンでは、鍵盤 1〜4 で選曲画面に戻れます。画面を離れるときに鍵盤 5 か 7
                  を押していると再挑戦できます。
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">コース</h3>
            <ul class="help-list">
              <li>MY COURSES / MY DAN / MY NONSTOP で <strong>NEW COURSE</strong> を選ぶと、コースを作成できます。</li>
              <li>
                「<strong>オプション → コース → マイコース…</strong>」でコースの名前の変更、削除、書き出しができます。
              </li>
              <li>コースの確認画面と再試行画面では、1P の鍵盤 1 で決定、鍵盤 2 で戻ります。</li>
            </ul>
            <details class="help-details">
              <summary>対応するコースファイル</summary>
              <ul class="help-list">
                <li>
                  ドロップしたフォルダ内のコースファイルは、選曲画面にコースのフォルダとして表示されます。LR2 の
                  <code>.lr2crs</code>、beatoraja のコースの <code>.json</code>、ナナシグルーヴ2 の譜面リスト
                  <code>.n2x</code> に対応しています。
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">リプレイ</h3>
            <ul class="help-list">
              <li>
                リプレイ（単曲は <code>*.bmplay.json</code>、コースは
                <code>*.bmcourse.json</code>）をページにドロップするか、開始画面の「<strong>ZIP を開く</strong
                >」から選びます。
              </li>
            </ul>
            <h3 class="help-section-title">URL からの読み込み</h3>
            <ul class="help-list">
              <li>
                Be-Music Play の URL の末尾に <code>?music=https://…/song.zip</code> を付けると譜面を、<code
                  >?skin=https://…/theme.zip</code
                >
                を付けるとスキンを読み込めます。両方を指定する場合は、2 つのパラメータを
                <code>&amp;</code> でつなぎます。
              </li>
              <li>
                別のオリジンにある ZIP ファイルは、プレイヤーのプロキシ経由で取得します。URL には HTTPS
                を使ってください。
              </li>
            </ul>
            <h3 class="help-section-title">スキン</h3>
            <ul class="help-list">
              <li>
                「オプション → スキン →
                内蔵スキン」で、シナスタジア（Synesthesia）、プレーン（Plain）、ネイティブ（Native）から選べます。
              </li>
              <li>
                Lunatic Rave 2（<code>.lr2skin</code>）と
                beatoraja（<code>.json</code>、<code>.luaskin</code>）のスキンも使えます。
              </li>
              <li>
                <code>LR2files</code> フォルダか beatoraja の <code>skin/</code> フォルダ (またはその中身)
                をドロップするとスキンが適用されます。
              </li>
            </ul>
            <details class="help-details">
              <summary>動作確認済みのスキン</summary>
              <ul class="help-list">
                <li>
                  Lunatic Rave 2 と beatoraja（skin/default）のデフォルトスキン、ModernChic、GdbG Original Skin
                  で動作を確認しました。ほかのスキンでは、表示の重なりやずれ、一部のアニメーションの欠落が生じることがあります。
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>内蔵・LR2 スキンの選曲操作</summary>
              <ul class="help-list">
                <li>
                  白鍵でプレイ、黒鍵で戻ります。鍵盤 6 で AUTO、2 秒長押しで保存したリプレイを再生します。鍵盤 4
                  の長押しで Scoreboard のランキングを開きます。
                </li>
                <li>
                  → でフォルダを開きます。譜面を選んで SELECT・1・→
                  のいずれかを押すと、同じ楽曲の次の難易度に切り替わります。
                </li>
                <li>
                  F1 でヘルプを開きます。F3 を押しながら矢印キーで難易度とレベルを編集できます。F8
                  でドロップしたフォルダを読み直します。
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>beatoraja スキンの選曲操作</summary>
              <ul class="help-list">
                <li>
                  鍵盤 1 でプレイ、鍵盤 5 で AUTO、鍵盤 2・4 でフォルダを閉じます。START・SELECT・5
                  はそれぞれオプションパネル 1〜3 を開きます。
                </li>
                <li>
                  PageUp・PageDown・Home・End で移動できます。R で譜面をランダムに選び、F10 でフォルダ内の譜面を AUTO
                  で順に再生します。
                </li>
                <li>
                  F2 でドロップしたフォルダを読み直します。8 で譜面のフォルダ、9 でテキストファイルを開きます。Ctrl+F3
                  で譜面の MD5、Ctrl+Shift+F3 で SHA-256 をコピーできます。
                </li>
              </ul>
            </details>
            <details class="help-details">
              <summary>プレイ中のスキン操作</summary>
              <ul class="help-list">
                <li>
                  LR2 スキン: <kbd class="kbd">1</kbd> /
                  <kbd class="kbd">2</kbd> を押しながら矢印でプレイのスキンを動かす / 拡大縮小、<kbd>6</kbd> /
                  <kbd class="kbd">7</kbd> で 1P / 2P のレーンを上げ下げ。beatoraja スキン: AUTO プレイ中に
                  <kbd class="kbd">1</kbd>〜<kbd>4</kbd>
                  を押している間だけ遅く / 速く再生します。
                </li>
              </ul>
            </details>
            <h3 class="help-section-title">Scoreboard</h3>
            <ul class="help-list">
              <li>
                自己ベストはこのブラウザに保存されます。初期設定では送信はオフです。「オプション →
                Scoreboard」で「<strong>Scoreboard に送信</strong>」をオンにすると、スコアを共有できます。
              </li>
              <li>
                送信するのはリプレイと譜面から生成した判定用データです。Scoreboard
                に未登録の譜面では、ノーツ配置などのデータも送信します。
              </li>
              <li>
                読み込んだ譜面ファイル、音声、BGA はブラウザ内で処理します。元のファイルは Scoreboard に送信しません。
              </li>
              <li>Scoreboard は${PUBLIC_BETA_LABEL.ja}のため、${PUBLIC_BETA_DELETION.ja}</li>
            </ul>
            <h3 class="help-section-title">作者・ソースコード</h3>
            <section class="help-about">
              <ul class="help-about-meta">
                <li>
                  <span class="help-about-key">作者</span>
                  <a href="https://nulltask.dev" target="_blank" rel="noopener noreferrer">nulltask · nulltask.dev</a>
                </li>
                <li>
                  <span class="help-about-key">ソースコード</span>
                  <a href="https://github.com/nulltask/be-music" target="_blank" rel="noopener noreferrer">
                    github.com/nulltask/be-music
                  </a>
                </li>
              </ul>
              <ul class="help-about-notes">
                <li>一部の機能は開発中です。</li>
                <li>利用は自己責任でお願いします。本ソフトウェアは無保証で提供されます。</li>
              </ul>
            </section>
          </div>
        </div>
        <div
          role="tabpanel"
          id="help-pane-keyboard"
          aria-labelledby="help-tab-keyboard"
          tabindex="-1"
          aria-selected="false"
          hidden
        ></div>
        <div
          role="tabpanel"
          id="help-pane-oss"
          aria-labelledby="help-tab-oss"
          tabindex="-1"
          aria-selected="false"
          hidden
        >
          <ol class="help-oss-list" id="help-oss-list"></ol>
        </div>
      </section>
      ${playerFooter()}
      <button
        type="button"
        id="help-modal-close"
        aria-label=${localized('close')}
        data-tooltip=${localized('close')}
        data-side="bottom"
        data-align="end"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </svg>
      </button>
    </div>
  </dialog>
`;
