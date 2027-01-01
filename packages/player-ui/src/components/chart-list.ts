import {
  html,
  css,
  nothing,
  type CSSResultGroup,
  type PropertyDeclarations,
  type PropertyValues,
  type TemplateResult,
} from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import {
  browseEntryBadge,
  browseEntryCount,
  browseEntryTitle,
  CLEAR_LAMP_COLORS,
  COURSE_KIND_LABELS,
  type BeMusicClearLamp,
  type BeMusicDOMSelectFrame,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { BeMusicElement } from '../base.ts';
import { structureStyles } from '../styles/structure.ts';
import { selectionStatus } from './selection-status.ts';
import { folderIcon } from './folder-icon.ts';

export class BeMusicChartListElement extends BeMusicElement {
  static override properties: PropertyDeclarations = {
    entries: { attribute: false },
    selectedIndex: { type: Number },
    disabled: { type: Boolean },
    bestRecord: { attribute: false },
    scoreboard: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        min-height: 0;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        flex: 1 1 auto;
        min-height: 0;
        max-height: var(--be-music-list-height, 55vh);
        overflow: auto;
        overscroll-behavior: contain;
      }
      ul.windowed {
        position: relative;
        overflow-anchor: none;
        --row-step: 3.75rem;
      }
      ul.windowed::before {
        content: '';
        display: block;
        height: calc(var(--count) * var(--row-step));
      }
      ul.windowed li {
        position: absolute;
        inset-inline: 0;
        top: calc(var(--index) * var(--row-step));
        height: calc(var(--row-step) - 2px);
        margin: 0;
      }
      ul.windowed button.btn {
        height: 100%;
      }
      li + li {
        margin-top: 2px;
      }
      /* Basecoat's .btn is one line high; a row is two lines, the title over the artist. */
      button.btn {
        display: grid;
        grid-template-columns: var(--be-music-row-kind-width, 3.5ch) minmax(0, 1fr);
        align-items: center;
        justify-content: stretch;
        gap: var(--be-music-gap, 8px);
        width: 100%;
        height: auto;
        min-height: 2.75rem;
        padding: 6px var(--be-music-gap, 8px);
        text-align: left;
        white-space: normal;
      }
      /* The player's lamp and the opponent's lie over the row's leading padding, so neither moves the text. */
      button.btn {
        position: relative;
      }
      .spoken {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .lamp {
        position: absolute;
        inset: 4px auto 4px 1px;
        width: 3px;
        background: var(--lamp);
      }
      .lamp.rival {
        inset: 10px auto 10px 6px;
        width: 2px;
      }
      button.btn[aria-disabled='true'] {
        opacity: 0.45;
      }
      .text {
        display: grid;
        min-width: 0;
      }
      strong {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .text .muted {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .kind {
        font-size: 0.85em;
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
      /* A folder's icon in place of the badge, at the badge's right edge and about its cap height. */
      .folder-icon {
        display: block;
        width: 1.25em;
        height: 1.25em;
        margin-left: auto;
      }
      /* The loading bar's icon turns while more of the folder is read. */
      .folder-icon[data-folder-kind='loading'] {
        animation: be-music-loading-turn 1s linear infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .folder-icon[data-folder-kind='loading'] {
          animation: none;
        }
      }
      @keyframes be-music-loading-turn {
        to {
          transform: rotate(360deg);
        }
      }
      .empty-list {
        padding: var(--be-music-gap, 8px);
      }
    `,
  ];
  declare entries: readonly LibraryEntry[] | undefined;
  declare selectedIndex: number;
  declare disabled: boolean;
  /** The player's best on a chart, whose lamp lights the row's leading edge. */
  declare bestRecord: BeMusicDOMSelectFrame['chartBestRecord'];
  /** What the Scoreboard knows of a chart: the opponent's lamp lights beside the player's. */
  declare scoreboard: BeMusicDOMSelectFrame['chartScoreboard'];
  private restoreListFocus = false;
  private first = 0;
  private visible = 16;
  private observer?: ResizeObserver;

  override connectedCallback(): void {
    super.connectedCallback();
    this.observer = new ResizeObserver(() => this.measureWindow());
    this.observer.observe(this);
  }
  override disconnectedCallback(): void {
    this.observer?.disconnect();
    super.disconnectedCallback();
  }
  private measureWindow(): void {
    const list = this.renderRoot.querySelector('ul.windowed');
    const count = this.entries?.length;
    if (!list || !count || !list.scrollHeight) return;
    const step = list.scrollHeight / count;
    const first = Math.max(0, Math.floor(list.scrollTop / step));
    const visible = Math.ceil(list.clientHeight / step) + 1;
    if (first === this.first && visible === this.visible) return;
    this.first = first;
    this.visible = visible;
    this.requestUpdate();
  }
  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('selectedIndex') || changed.has('entries')) {
      if (this.selectedIndex < this.first || this.selectedIndex >= this.first + this.visible) {
        this.first = Math.max(0, this.selectedIndex - Math.floor(this.visible / 2));
      }
    }
    this.restoreListFocus =
      (changed.has('selectedIndex') || changed.has('entries')) &&
      (this.renderRoot as ShadowRoot).activeElement?.tagName === 'BUTTON';
  }
  protected override updated(changed: PropertyValues): void {
    if (!changed.has('selectedIndex') && !changed.has('entries')) return;
    const current = this.renderRoot.querySelector<HTMLButtonElement>('[aria-current=true]');
    current?.scrollIntoView({ block: 'nearest' });
    if (this.restoreListFocus) current?.focus({ preventScroll: true });
  }
  private select(index: number, activate = false): void {
    this.emit('selection-change', { index });
    const entry = this.entries?.[index];
    if (activate && !(entry?.kind === 'folder' && entry.folder.disabled)) this.emit('activate-request', { index });
  }
  private renderLamps(own?: BeMusicClearLamp, rival?: BeMusicClearLamp): TemplateResult | typeof nothing {
    if (!own && !rival) return nothing;
    const lamp = (of: BeMusicClearLamp | undefined, name: string) =>
      of === undefined || of === 'NO_PLAY'
        ? nothing
        : html`<span
            class=${name}
            data-lamp=${of}
            style=${`--lamp: #${CLEAR_LAMP_COLORS[of].toString(16).padStart(6, '0')}`}
          ></span>`;
    return html`${lamp(own, 'lamp')}${lamp(rival, 'lamp rival')}`;
  }
  protected override render(): TemplateResult {
    const entries = this.entries ?? [];
    const lang = this.matches(':lang(ja)') ? 'ja' : 'en';
    const windowed = entries.length > 128;
    const start = windowed ? Math.max(0, this.first - 8) : 0;
    const end = windowed ? Math.min(entries.length, this.first + this.visible + 8) : entries.length;
    const indices = Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
    // Keep the tab stop mounted even when the user scrolls away from the selection.
    if (entries[this.selectedIndex]) {
      if (this.selectedIndex < start) indices.unshift(this.selectedIndex);
      if (this.selectedIndex >= end) indices.push(this.selectedIndex);
    }
    return html`<ul
        class=${windowed ? 'rows windowed' : 'rows'}
        style=${windowed ? '--count:' + entries.length : nothing}
        @scroll=${() => this.measureWindow()}
        part="list"
        aria-label=${lang === 'ja' ? '譜面、コース、フォルダ' : 'Charts, courses and folders'}
      >
        ${repeat(
          indices,
          (index) => {
            const e = entries[index]!;
            return e.kind === 'chart'
              ? `chart:${e.chart.id}`
              : e.kind === 'course'
                ? `course:${e.course.id}`
                : `folder:${e.folder.label}`;
          },
          (index) => {
            const entry = entries[index]!;
            const own = entry.kind === 'chart' ? this.bestRecord?.(entry.chart)?.lamp : undefined;
            const rival = entry.kind === 'chart' ? this.scoreboard?.(entry.chart)?.rival?.lamp : undefined;
            const { kind, facts, availability } = selectionStatus(entry, lang === 'ja', own, rival);
            const title = browseEntryTitle(entry);
            const badge = browseEntryBadge(entry);
            const secondary =
              entry.kind === 'chart'
                ? [availability, entry.note, entry.chart.artist].filter(Boolean).join(' · ')
                : entry.kind === 'course'
                  ? `${COURSE_KIND_LABELS[entry.course.definition.kind]} · ${browseEntryCount(entry, lang)}`
                  : browseEntryCount(entry, lang);
            const extra =
              entry.kind === 'folder'
                ? nothing
                : [kind, facts, entry.kind === 'course' ? availability : ''].filter(Boolean).join(' · ');
            return html`
              <li
                style=${windowed ? '--index:' + index : nothing}
                aria-posinset=${index + 1}
                aria-setsize=${entries.length}
              >
                <button
                  class="btn"
                  data-variant="ghost"
                  part="row"
                  aria-current=${String(index === this.selectedIndex)}
                  aria-disabled=${String(entry.kind === 'folder' && entry.folder.disabled === true)}
                  .tabIndex=${index === this.selectedIndex ? 0 : -1}
                  ?disabled=${this.disabled}
                  @focus=${() => this.emit('selection-change', { index })}
                  @click=${() => this.select(index, entry.kind === 'folder')}
                  @dblclick=${() => {
                    if (entry.kind !== 'folder') this.select(index, true);
                  }}
                  @keydown=${(event: KeyboardEvent) => {
                    if (event.key === 'Enter' && !event.isComposing && !event.repeat) {
                      event.preventDefault();
                      event.stopPropagation();
                      this.select(index, true);
                    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.isComposing) {
                      event.preventDefault();
                      event.stopPropagation();
                      const count = entries.length;
                      if (count) this.select((index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
                    }
                  }}
                >
                  ${this.renderLamps(own, rival)}
                  <span class="kind" part="row-kind">${entry.kind === 'folder' ? folderIcon(entry.folder) : badge}</span
                  ><span class="text"><strong>${title}</strong><span class="muted">${secondary}</span></span>
                  ${extra === nothing ? nothing : html`<span class="spoken">${extra}</span>`}
                </button>
              </li>
            `;
          },
        )}
      </ul>
      ${entries.length === 0 ? html`<p class="muted empty-list">No matching charts.</p>` : ''}`;
  }
}
