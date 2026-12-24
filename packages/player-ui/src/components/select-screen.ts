import { html, nothing, type CSSResultGroup, type TemplateResult } from 'lit';
import { FrameElement } from '../base.ts';
import type { BeMusicDOMSelectFrame } from '@be-music/player-skin-sdk';
import { screenStyles } from '../styles/screen.ts';

export class BeMusicSelectScreenElement extends FrameElement<BeMusicDOMSelectFrame> {
  static override styles: CSSResultGroup = screenStyles;
  private focusPending = false;
  private narrow = false;
  private filtersOpen = false;
  private sizeObserver: ResizeObserver | undefined;
  override connectedCallback(): void {
    super.connectedCallback();
    this.sizeObserver = new ResizeObserver(([entry]) => {
      const narrow = entry!.contentRect.width <= 640;
      if (this.narrow !== narrow) {
        this.narrow = narrow;
        this.requestUpdate();
      }
    });
    this.sizeObserver.observe(this);
  }
  override disconnectedCallback(): void {
    this.sizeObserver?.disconnect();
    super.disconnectedCallback();
  }
  public focusSearch(): void {
    const search = this.renderRoot.querySelector<HTMLInputElement>('input[type=search]');
    if (search) {
      search.focus();
      search.select();
    } else this.focusPending = true;
  }
  protected override updated(): void {
    if (this.focusPending) {
      this.focusPending = false;
      this.focusSearch();
    }
  }
  private folderFilters(frame: BeMusicDOMSelectFrame) {
    if (frame.folderFilter === undefined) return nothing;
    const ja = this.matches(':lang(ja)');
    const filter = frame.folderFilter ?? { text: '', source: '', playableOnly: false };
    const playable = ja ? 'プレイ可能のみ' : 'Playable only';
    const hidden = filter.playableOnly ? (frame.hiddenOfflineCount ?? 0) : 0;
    const offline = ja ? `オフラインのため非表示 ${hidden} 件` : `${hidden} hidden while offline`;
    const bounds = [
      ['minBPM', ja ? '初期BPM 下限' : 'Minimum initial BPM'],
      ['maxBPM', ja ? '初期BPM 上限' : 'Maximum initial BPM'],
      ['minNotes', ja ? 'ノーツ数 下限' : 'Minimum notes'],
      ['maxNotes', ja ? 'ノーツ数 上限' : 'Maximum notes'],
      ['minLevel', ja ? '譜面レベル 下限' : 'Minimum chart level'],
      ['maxLevel', ja ? '譜面レベル 上限' : 'Maximum chart level'],
    ] as const;
    const choices = [
      [
        'lamp',
        ja ? 'クリアランプ' : 'Clear lamp',
        [
          'NO_PLAY',
          'FAILED',
          'ASSIST_EASY',
          'LIGHT_ASSIST_EASY',
          'EASY',
          'NORMAL',
          'HARD',
          'EX_HARD',
          'FULL_COMBO',
          'PERFECT',
          'MAX',
        ],
      ],
      ['djLevel', ja ? 'DJレベル' : 'DJ level', ['AAA', 'AA', 'A', 'B', 'C', 'D', 'E', 'F']],
    ] as const;
    const active = [
      ...choices.map(([key, label]) => (filter[key] ? label + ' ' + filter[key].replaceAll('_', ' ') : '')),
      filter.text,
      filter.source,
      ...bounds.map(([key, label]) => (filter[key] === undefined ? '' : label + ' ' + filter[key])),
      filter.playableOnly ? playable : '',
      hidden > 0 ? offline : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const edit = (field: 'source' | 'text', event: Event) => {
      const value = (event.currentTarget as HTMLInputElement).value;
      this.emit('folder-filter-change', { ...filter, [field]: value });
    };
    return html`<details class="folder-filters">
      <summary>${ja ? 'このフォルダを絞り込む' : 'Filter this folder'}${active ? ' · ' + active : ''}</summary>
      <fieldset ?disabled=${frame.launching}>
        <label
          >${ja ? 'フォルダ内検索' : 'Search this folder'}<input
            class="input"
            .value=${filter.text}
            @input=${(event: InputEvent) => {
              if (!event.isComposing) edit('text', event);
            }}
            @compositionend=${(e: Event) => edit('text', e)}
        /></label>
        <label
          >${ja ? '取得元・フォルダ名' : 'Source or folder name'}<input
            class="input"
            .value=${filter.source}
            @input=${(event: InputEvent) => {
              if (!event.isComposing) edit('source', event);
            }}
            @compositionend=${(e: Event) => edit('source', e)}
        /></label>
        ${choices.map(
          ([key, label, values]) =>
            html`<label
              >${label}<select
                class="select"
                aria-label=${label}
                @change=${(event: Event) => {
                  const value = (event.currentTarget as HTMLSelectElement).value;
                  const next = { ...filter };
                  delete next[key];
                  this.emit('folder-filter-change', value ? { ...next, [key]: value } : next);
                }}
              >
                <option value="" .selected=${!filter[key]}>${ja ? 'すべて' : 'All'}</option>
                ${values.map((value) => html`<option value=${value} .selected=${filter[key] === value}>${value.replaceAll('_', ' ')}</option>`)}
              </select></label
            >`,
        )}
        ${bounds.map(
          ([key, label]) =>
            html`<label
              >${label}<input
                class="input"
                type="number"
                min="0"
                step=${key.endsWith('Notes') ? '1' : 'any'}
                .value=${String(filter[key] ?? '')}
                @change=${(event: Event) => {
                  const input = event.currentTarget as HTMLInputElement;
                  if (!input.reportValidity()) return;
                  const next = { ...filter };
                  if (input.value === '') delete next[key];
                  else next[key] = input.valueAsNumber;
                  this.emit('folder-filter-change', next);
                }}
            /></label>`,
        )}
        <label
          ><input
            type="checkbox"
            .checked=${filter.playableOnly}
            @change=${(e: Event) => this.emit('folder-filter-change', { ...filter, playableOnly: (e.currentTarget as HTMLInputElement).checked })}
          />${playable}</label
        >
        ${
          hidden > 0
            ? html`<button
                type="button"
                class="btn"
                data-size="sm"
                @click=${() => this.emit('folder-filter-change', { ...filter, playableOnly: false })}
              >
                ${ja ? 'プレイ不可も表示' : 'Include unplayable charts'}
              </button>`
            : nothing
        }
        <button type="button" class="btn" data-size="sm" @click=${() => this.emit('folder-filter-change', undefined)}>
          ${ja ? '条件を解除' : 'Clear filters'}
        </button>
        ${filter.text.trim() ? html`<button type="button" class="btn" data-size="sm" @click=${() => this.emit('search-change', { value: filter.text })}>${ja ? '全体を検索' : 'Search everywhere'}</button>` : nothing}
      </fieldset>
    </details>`;
  }
  protected override render(): TemplateResult | typeof nothing {
    const f = this.frame;
    if (!f) return nothing;
    return html`<section class="screen" part="screen" @pointerdown=${() => this.emit('gesture-request', undefined)}>
      <header part="header">
        <div class="heading">
          <p class="eyebrow" part="eyebrow"><slot name="eyebrow"></slot></p>
          <h1 part="title"><slot name="title">Collection</slot></h1>
        </div>
        <div class="search" part="search">
          <input
            class="input"
            type="search"
            aria-label="Search charts"
            aria-describedby="search-error"
            aria-invalid=${f.searchError !== undefined ? 'true' : 'false'}
            placeholder="Search title, artist… (? for a filter)"
            .value=${f.searchQuery}
            ?disabled=${f.launching}
            @input=${(e: InputEvent) => {
              if (!e.isComposing) this.emit('search-change', { value: (e.currentTarget as HTMLInputElement).value });
            }}
            @compositionend=${(e: CompositionEvent) => this.emit('search-change', { value: (e.currentTarget as HTMLInputElement).value })}
            @keydown=${(e: KeyboardEvent) => {
              if (e.isComposing) return;
              const input = e.currentTarget as HTMLInputElement;
              if (e.key === 'Escape') {
                e.preventDefault();
                input.value = '';
                this.emit('search-change', { value: '' });
                input.blur();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
              }
            }}
          />
          <p id="search-error" class="search-error" role="status">${f.searchError ?? ''}</p>
        </div>
      </header>
      <div class="columns" part="columns">
        <section class="browse">
          <div class="actions folder" part="folder">
            <button
              class="btn"
              data-size="sm"
              data-variant="outline"
              ?disabled=${f.launching}
              @click=${() => this.emit('back-request', undefined)}
            >
              Back
            </button>
            <p class="muted">${f.folderLabel ?? 'All folders'}</p>
          </div>
          ${
            f.folderMenu
              ? html`<p role="status">
                  ${this.matches(':lang(ja)') ? '1・7 カテゴリ移動 ／ 6 並び順 ／ SELECT 閉じる' : '1/7 Category · 6 Sort · SELECT Close'}
                  ${f.folderFilter === undefined ? nothing : this.matches(':lang(ja)') ? ' ／ 2 解除 ／ 3 プレイ可能 ／ 4 ランプ ／ 5 DJレベル' : ' · 2 Reset · 3 Playable · 4 Lamp · 5 DJ level'}
                </p>`
              : nothing
          }
          ${this.folderFilters(f)}
          <details
            class="select-filters"
            .open=${!this.narrow || this.filtersOpen}
            @toggle=${(event: Event) => {
              if (this.narrow) this.filtersOpen = (event.currentTarget as HTMLDetailsElement).open;
            }}
          >
            <summary>Play settings &amp; filters</summary>
            <be-music-play-options
              .options=${f.playOptions}
              .choices=${f.playOptionChoices}
              .disabled=${f.launching}
            ></be-music-play-options>
          </details>
          <be-music-chart-list
            exportparts="list,row"
            .entries=${f.entries}
            .selectedIndex=${f.selectedIndex}
            .bestRecord=${f.chartBestRecord}
            .scoreboard=${f.chartScoreboard}
            .disabled=${f.launching}
          ></be-music-chart-list>
        </section>
        <be-music-chart-details
          exportparts="panel:details-panel,title:chart-title"
          .entry=${f.entries[f.selectedIndex]}
          .bestRecord=${f.chartBestRecord}
          .scoreboard=${f.chartScoreboard}
          .launching=${f.launching}
          .readmeAvailable=${f.hasReadme}
        ></be-music-chart-details>
      </div>
      <slot></slot>
    </section>`;
  }
}
