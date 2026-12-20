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
  type BeMusicClearLamp,
  type BeMusicDOMSelectFrame,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { BeMusicElement } from '../base.ts';
import { structureStyles } from '../styles/structure.ts';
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
  protected override willUpdate(changed: PropertyValues): void {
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
  private renderLamps(entry: LibraryEntry): TemplateResult | typeof nothing {
    if (entry.kind !== 'chart') return nothing;
    const lamp = (of: BeMusicClearLamp | undefined, name: string) =>
      of === undefined || of === 'NO_PLAY'
        ? nothing
        : html`<span
            class=${name}
            data-lamp=${of}
            style=${`--lamp: #${CLEAR_LAMP_COLORS[of].toString(16).padStart(6, '0')}`}
          ></span>`;
    return html`${lamp(this.bestRecord?.(entry.chart)?.lamp, 'lamp')}${lamp(
      this.scoreboard?.(entry.chart)?.rival?.lamp,
      'lamp rival',
    )}`;
  }
  protected override render(): TemplateResult {
    const entries = this.entries ?? [];
    return html`<ul class="rows" part="list" aria-label="Charts and folders">
        ${repeat(
          entries,
          (e) =>
            e.kind === 'chart'
              ? `chart:${e.chart.id}`
              : e.kind === 'course'
                ? `course:${e.course.id}`
                : `folder:${e.folder.label}`,
          (entry, index) => html`
            <li>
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
                ${this.renderLamps(entry)}
                <span class="kind" part="row-kind"
                  >${entry.kind === 'folder' ? folderIcon(entry.folder) : browseEntryBadge(entry)}</span
                ><span class="text"
                  ><strong>${browseEntryTitle(entry)}</strong
                  ><span class="muted"
                    >${entry.kind === 'chart' ? [entry.note, entry.chart.artist].filter(Boolean).join(' · ') : (browseEntryCount(entry) ?? '')}</span
                  ></span
                >
              </button>
            </li>
          `,
        )}
      </ul>
      ${entries.length === 0 ? html`<p class="muted empty-list">No matching charts.</p>` : ''}`;
  }
}
